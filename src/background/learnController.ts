/**
 * Manages Portal Learning Mode inside an explicit origin-permitted browser tab:
 * arms the content-script bridge (`learnObserver.ts`) and injects a same-origin
 * passive `fetch`/`XHR` JSON observer into the page MAIN world for the duration
 * of the session.
 */
export async function startTabLearnSession(tabId: number, reset: boolean = false): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'LEARN_PING' });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  }
  await chrome.tabs.sendMessage(tabId, { type: 'LEARN_START', reset });
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [true],
    func: (active: boolean) => {
      const win = window as any;
      win.__COURSEBOARDER_LEARN_ACTIVE__ = active;
      if (!active || win.__COURSEBOARDER_LEARN_INSTALLED__) return;
      win.__COURSEBOARDER_LEARN_INSTALLED__ = true;
      const maxBodyBytes = 1.5 * 1024 * 1024;
      const emit = (method: string, rawUrl: string, status: number, ctype: string, bodyText: string, reqBody?: unknown) => {
        if (!win.__COURSEBOARDER_LEARN_ACTIVE__) return;
        if (status < 200 || status >= 300) return;
        if (ctype && !ctype.toLowerCase().includes('json')) return;
        if (!bodyText || bodyText.length > maxBodyBytes) return;
        try {
          const u = new URL(rawUrl, window.location.origin);
          if (u.origin !== window.location.origin) return;
          const json = JSON.parse(bodyText);
          if (!json || typeof json !== 'object') return;
          window.postMessage({
            __courseboarderLearnCapture: true,
            capture: {
              method: String(method || 'GET').toUpperCase(),
              pathWithQuery: u.pathname + u.search,
              body: reqBody,
              json
            }
          }, window.location.origin);
        } catch {}
      };
      if (typeof window.fetch === 'function') {
        const origFetch = window.fetch.bind(window);
        window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
          const res = await origFetch(input, init);
          try {
            if (win.__COURSEBOARDER_LEARN_ACTIVE__) {
              const rawUrl = typeof input === 'string' ? input : (input instanceof Request ? input.url : String(input || ''));
              const method = init?.method || (input instanceof Request ? input.method : 'GET') || 'GET';
              let reqBody: unknown;
              if (init && typeof init.body === 'string') {
                try { reqBody = JSON.parse(init.body); } catch {}
              }
              const ctype = res.headers?.get('content-type') || '';
              if (res.ok && (!ctype || ctype.toLowerCase().includes('json'))) {
                res.clone().text().then(txt => emit(method, rawUrl, res.status, ctype, txt, reqBody)).catch(() => {});
              }
            }
          } catch {}
          return res;
        };
      }
      if (typeof XMLHttpRequest !== 'undefined') {
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: any[]) {
          (this as any).__cbMethod = method;
          (this as any).__cbUrl = String(url || '');
          return origOpen.apply(this, [method, url, ...rest] as any);
        };
        XMLHttpRequest.prototype.send = function (body?: any) {
          if (win.__COURSEBOARDER_LEARN_ACTIVE__) {
            let reqBody: unknown;
            if (typeof body === 'string') {
              try { reqBody = JSON.parse(body); } catch {}
            }
            this.addEventListener('load', function () {
              try {
                const ctype = this.getResponseHeader('content-type') || '';
                if (typeof this.responseText === 'string') {
                  emit((this as any).__cbMethod || 'GET', (this as any).__cbUrl || '', this.status, ctype, this.responseText, reqBody);
                }
              } catch {}
            });
          }
          return origSend.apply(this, arguments as any);
        };
      }
    }
  }).catch(() => {});
}

export function stopTabLearnSession(tabId: number | undefined, clear: boolean = false): void {
  if (tabId === undefined) return;
  chrome.tabs.sendMessage(tabId, { type: 'LEARN_STOP', clear }).catch(() => {});
  chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: () => {
      (window as any).__COURSEBOARDER_LEARN_ACTIVE__ = false;
    }
  }).catch(() => {});
}
