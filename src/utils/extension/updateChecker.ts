import { BUILD_INFO, BuildInfo } from '../../buildInfo';

/** The version.json that scripts/build.js writes next to the built extension (dist/version.json). */
export interface RemoteVersionInfo {
  version?: string;
  build: string;
  commit?: string;
  shortCommit?: string;
  timestamp?: string;
  message?: string;
}

export const GITHUB_REPO_URL = 'https://github.com/yvs1n/courseboarder-extension';
export const GITHUB_ZIP_URL = 'https://github.com/yvs1n/courseboarder-extension/releases/latest/download/blackboarder-extension.zip';
export const CHROME_WEB_STORE_URL = 'https://chromewebstore.google.com/detail/kciflchaejgedgjookkmnkgjhbhhabjb';
export const EDGE_ADDONS_URL = 'https://microsoftedge.microsoft.com/addons/detail/blackboarder-academic-ca/ibgabkiphnfkfpkkbljhofagodomfhom';
export const FIREFOX_ADDONS_URL = 'https://addons.mozilla.org/en-US/firefox/addon/courseboarder/';
export const PRIVACY_POLICY_URL = 'https://courseboarder.pages.dev/privacy.html';
export const TERMS_OF_SERVICE_URL = 'https://courseboarder.pages.dev/terms.html';
export const FEEDBACK_URL = 'https://github.com/yvs1n/courseboarder-extension/issues/new';

export const STORE_VERSIONS_API_URL = 'https://courseboarder.pages.dev/api/store-versions?fresh=1';
export const COMPANION_VERSION_URL = 'https://courseboarder.pages.dev/companion/version.json';

/** Compares two semver strings (`1.2.3` vs `1.2.2`), returning 1, 0, or -1. */
export function compareSemver(a?: string | null, b?: string | null): number {
  const pa = String(a || '').trim().replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').trim().replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/** Returns the browser-appropriate official store listing (Edge, Firefox, or Chrome Web Store). */
export function storeForBrowser(
  userAgent?: string,
  isBraveFlag?: boolean
): {
  key: 'chrome' | 'edge' | 'firefox';
  name: string;
  shortName: string;
  url: string;
  browserName: string;
  extensionsUrl: string;
} {
  const ua = typeof userAgent === 'string' ? userAgent : (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const braveDetected = Boolean(isBraveFlag) || /\bBrave\b/i.test(ua);
  if (/EdgA?|Edge/i.test(ua)) {
    return {
      key: 'edge',
      name: 'Microsoft Edge Add-ons',
      shortName: 'Edge Add-ons',
      url: EDGE_ADDONS_URL,
      browserName: 'Edge',
      extensionsUrl: 'edge://extensions'
    };
  }
  if (/Firefox|FxiOS/i.test(ua)) {
    return {
      key: 'firefox',
      name: 'Firefox Add-ons',
      shortName: 'Firefox Add-ons',
      url: FIREFOX_ADDONS_URL,
      browserName: 'Firefox',
      extensionsUrl: 'about:addons'
    };
  }
  const browserName = braveDetected
    ? 'Brave'
    : /OPR\//i.test(ua)
      ? 'Opera'
      : /Vivaldi/i.test(ua)
        ? 'Vivaldi'
        : 'Chrome';
  const extensionsUrl = braveDetected
    ? 'brave://extensions'
    : browserName === 'Opera'
      ? 'opera://extensions'
      : browserName === 'Vivaldi'
        ? 'vivaldi://extensions'
        : 'chrome://extensions';
  return {
    key: 'chrome',
    name: 'Chrome Web Store',
    shortName: 'Chrome Web Store',
    url: CHROME_WEB_STORE_URL,
    browserName,
    extensionsUrl
  };
}
const RAW_BASE_URL = 'https://raw.githubusercontent.com/yvs1n/courseboarder-extension/main/';
const GITHUB_CONTENTS_VERSION_URL = 'https://api.github.com/repos/yvs1n/courseboarder-extension/contents/dist/version.json?ref=main';
// dist/version.json describes the extension; the root copy is the same file for older layouts
const REMOTE_VERSION_PATHS = ['dist/version.json', 'version.json'];

async function fetchJson(url: string, timeoutMs = 8000, headers: Record<string, string> = {}): Promise<any> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache, no-store', ...headers },
      signal: controller.signal
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Reads live published store versions from the Courseboarder edge API (bypassing stale edge cache). */
export async function fetchLiveStoreVersions(): Promise<{ chrome?: string | null; edge?: string | null; firefox?: string | null } | null> {
  const data = await fetchJson(STORE_VERSIONS_API_URL, 6000);
  if (data && data.ok && data.stores && typeof data.stores === 'object') {
    return data.stores as { chrome?: string | null; edge?: string | null; firefox?: string | null };
  }
  return null;
}

/** Reads the latest released Courseboarder version from Cloudflare Pages (works even in store builds without GitHub permissions). */
export async function fetchReleasedVersion(): Promise<string | null> {
  const data = await fetchJson(`${COMPANION_VERSION_URL}?t=${Date.now()}`, 5000);
  if (data && typeof data.version === 'string' && data.version.trim()) return data.version.trim();
  return null;
}

/** Reads the extension's version.json from the main branch on GitHub, bypassing Fastly raw CDN cache when needed. */
export async function fetchRemoteVersion(): Promise<RemoteVersionInfo | null> {
  let rawMatch: RemoteVersionInfo | null = null;
  for (const path of REMOTE_VERSION_PATHS) {
    // The query string skips GitHub's few-minute CDN cache
    const data = await fetchJson(`${RAW_BASE_URL}${path}?t=${Date.now()}`);
    if (data && typeof data.build === 'string' && data.build) {
      rawMatch = data as RemoteVersionInfo;
      break;
    }
  }
  // If raw matched our installed build/version (CDN might still be serving the previous push), cross-check GitHub API
  if (!rawMatch || rawMatch.build === BUILD_INFO.build) {
    const apiData = await fetchJson(GITHUB_CONTENTS_VERSION_URL, 6000, {
      Accept: 'application/vnd.github.raw+json'
    });
    if (apiData && typeof apiData.build === 'string' && apiData.build) {
      return apiData as RemoteVersionInfo;
    }
  }
  return rawMatch;
}

/**
 * True when GitHub has a newer version or a different build that is not older than the installed one.
 * The build id is a hash of the extension's source, so pushes that only touch the web app never count.
 */
export function isRemoteNewer(
  remote: RemoteVersionInfo | null | undefined,
  local: Pick<BuildInfo, 'build' | 'timestamp'> & { version?: string } = BUILD_INFO
): boolean {
  if (!remote?.build || !local?.build) return false;
  if (remote.version && local.version && compareSemver(remote.version, local.version) > 0) return true;
  if (remote.build === local.build) return false;
  const remoteTime = Date.parse(remote.timestamp || '') || 0;
  const localTime = Date.parse(local.timestamp || '') || 0;
  // A stale cached copy of an older build is not an update
  return !(remoteTime && localTime && remoteTime < localTime);
}
