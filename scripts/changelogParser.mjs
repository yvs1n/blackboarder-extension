export const PRIVATE_CHANGELOG_LINE = /hosting guide|self-host|cloudflare|vercel|wrangler|PUSH_TICK|VAPID|AI_KEY_SECRET|FIREBASE_AUTH|_worker|worker\.js|cron trigger|database\.rules/i;

/**
 * Normalizes a CHANGELOG.md bullet into clean student-facing prose matching the
 * extension's What's New modal & Settings > Updates list.
 */
export function cleanReadableChangelogLine(rawLine) {
  let text = String(rawLine || '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s*\([^)]*(?:src\/|mobile-web\/|scripts\/|tests\/|updater\/|widgets\/|\.ts\b|\.js\b|\.mjs\b|\.html\b|\.css\b|\.json\b|\.ps1\b|\.sh\b|\.bat\b)[^)]*\)/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.endsWith(':')) text = text.slice(0, -1).trim();
  return text;
}

/**
 * Extracts readable bullet strings from a single release section in CHANGELOG.md.
 * Prefers `### Highlights` / `### What's New` (matching the extension's popup),
 * falling back to cleaned top-level and descriptive leaf bullets for older releases.
 */
export function extractSectionChangelogItems(section, options = {}) {
  const maxItems = typeof options.maxItems === 'number' ? options.maxItems : 0;
  const highlightsMatch = String(section || '').match(/^###\s+(?:Highlights|What's New)\s*\n([\s\S]*?)(?=\n###\s|\n---|(?![\s\S]))/m);
  if (highlightsMatch) {
    const cleanHighlights = highlightsMatch[1]
      .split('\n')
      .map(line => (/^\s*-\s+(.+)$/.exec(line)?.[1] || ''))
      .map(cleanReadableChangelogLine)
      .filter(Boolean);
    if (cleanHighlights.length > 0) {
      return maxItems > 0 ? cleanHighlights.slice(0, maxItems) : cleanHighlights;
    }
  }

  const lines = String(section || '').split('\n');
  const items = [];
  const leafBullets = [];

  for (let i = 0; i < lines.length; i++) {
    const topMatch = /^-\s+(.+)$/.exec(lines[i]);
    if (!topMatch) continue;
    const rawTop = topMatch[1];
    if (PRIVATE_CHANGELOG_LINE.test(rawTop)) continue;

    const cleanedTop = cleanReadableChangelogLine(rawTop);
    if (!cleanedTop) continue;

    const childRaw = [];
    let j = i + 1;
    while (j < lines.length && (/^\s{2,}-\s+(.+)$/.test(lines[j]) || /^\s*$/.test(lines[j]))) {
      const subMatch = /^\s{2,}-\s+(.+)$/.exec(lines[j]);
      if (subMatch) childRaw.push(subMatch[1]);
      j++;
    }

    const colonPos = cleanedTop.indexOf(':');
    const hasInlineBody = colonPos > 0 && colonPos < cleanedTop.length - 1;
    if (hasInlineBody || childRaw.length === 0) {
      items.push(cleanedTop);
    } else {
      const cleanChildren = childRaw
        .filter(raw => !PRIVATE_CHANGELOG_LINE.test(raw))
        .map(cleanReadableChangelogLine)
        .filter(Boolean);
      if (cleanChildren.length > 0) {
        for (const child of cleanChildren) {
          leafBullets.push(child);
        }
        if (options.includeChildDetails && cleanChildren.length === 1) {
          items.push(`${cleanedTop}: ${cleanChildren[0]}`);
        } else if (options.includeChildDetails && cleanChildren.length > 1) {
          items.push(`${cleanedTop}: ${cleanChildren[0]}`);
          for (const extra of cleanChildren.slice(1)) {
            items.push(extra);
          }
        } else {
          items.push(cleanedTop);
        }
      } else {
        items.push(cleanedTop);
      }
    }
  }

  const chosen = items.length > 0 ? items : leafBullets;
  return maxItems > 0 ? chosen.slice(0, maxItems) : chosen;
}

/**
 * Parses every `## [version]` section in CHANGELOG.md newest-first.
 */
export function parseChangelogReleases(markdown, options = {}) {
  const text = String(markdown || '').replace(/\r\n?/g, '\n');
  const headerRe = /^## \[([^\]]+)\](?:\s*-\s*([^\n(]+?))?(?:\s*\(([^)]+)\))?\s*$/gm;
  const headers = [];
  let m;
  while ((m = headerRe.exec(text)) !== null) {
    headers.push({
      index: m.index,
      end: m.index + m[0].length,
      version: m[1].trim(),
      date: (m[2] || '').trim(),
      tag: (m[3] || '').trim()
    });
  }

  const releases = [];
  for (let i = 0; i < headers.length; i++) {
    const cur = headers[i];
    const nextStart = i + 1 < headers.length ? headers[i + 1].index : text.length;
    const body = text.slice(cur.end, nextStart);
    const items = extractSectionChangelogItems(body, {
      maxItems: options.maxItemsPerRelease || 0,
      includeChildDetails: options.includeChildDetails !== false
    });
    releases.push({
      version: cur.version,
      date: cur.date,
      tag: cur.tag,
      items: items.length > 0 ? items : ['Stability improvements and bug fixes.']
    });
  }
  return releases;
}

/**
 * Latest release highlights for the extension's What's New modal and buildInfo.ts.
 */
export function extractLatestChangelog(markdown) {
  const releases = parseChangelogReleases(markdown, {
    maxItemsPerRelease: 6,
    includeChildDetails: false
  });
  return releases[0]?.items.slice(0, 6) || [];
}
