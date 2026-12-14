import { blackboardAdapter } from './blackboardAdapter';
import { brightspaceAdapter } from './brightspaceAdapter';
import { canvasAdapter } from './canvasAdapter';
import { moodleAdapter } from './moodleAdapter';
import type { LmsAdapter, LmsId } from './types';

const BUILTIN_NON_BB_IDS = new Set(['canvas', 'moodle', 'brightspace']);
const BUILTIN_ADAPTERS: LmsAdapter[] = [
  canvasAdapter,
  moodleAdapter,
  brightspaceAdapter,
  blackboardAdapter
];

const adapters: LmsAdapter[] = [...BUILTIN_ADAPTERS];

/** Registers (or replaces) an LMS adapter. User recipes lead all built-ins; other adapters evaluate ahead of Blackboard. */
export function registerAdapter(adapter: LmsAdapter): void {
  const idx = adapters.findIndex(a => a.id === adapter.id);
  if (idx !== -1) {
    adapters[idx] = adapter;
    return;
  }
  if (String(adapter.id).startsWith('recipe:')) {
    const firstNonRecipe = adapters.findIndex(a => !String(a.id).startsWith('recipe:'));
    if (firstNonRecipe === -1) adapters.push(adapter);
    else adapters.splice(firstNonRecipe, 0, adapter);
    return;
  }
  if (adapter.id === 'blackboard' || BUILTIN_NON_BB_IDS.has(String(adapter.id))) {
    const bbIndex = adapters.findIndex(a => a.id === 'blackboard');
    if (adapter.id === 'blackboard' || bbIndex === -1) adapters.push(adapter);
    else adapters.splice(bbIndex, 0, adapter);
    return;
  }
  const firstBuiltIn = adapters.findIndex(a => !String(a.id).startsWith('recipe:'));
  if (firstBuiltIn === -1) adapters.push(adapter);
  else adapters.splice(firstBuiltIn, 0, adapter);
}

export function unregisterAdapter(id: LmsId): boolean {
  const idx = adapters.findIndex(a => a.id === id);
  if (idx === -1) return false;
  adapters.splice(idx, 1);
  return true;
}

export function getRegisteredAdapters(): readonly LmsAdapter[] {
  return [...adapters];
}

export function getAdapterById(id: LmsId): LmsAdapter | null {
  return adapters.find(a => a.id === id) || null;
}

/** Resolves the first adapter matching `(origin, url, doc)`, or null when unknown. */
export function resolveLmsAdapter(origin: string, url?: string, doc?: Document): LmsAdapter | null {
  for (const adapter of adapters) {
    try {
      if (adapter.detect(origin, url, doc)) return adapter;
    } catch {}
  }
  return null;
}

/** Resolves a matching adapter or falls back to BlackboardAdapter when an origin matches legacy config. */
export function resolveLmsAdapterWithDefault(origin: string, url?: string, doc?: Document): LmsAdapter {
  return resolveLmsAdapter(origin, url, doc) || blackboardAdapter;
}

/** Restores the default built-in adapter list (for unit test isolation). */
export function resetRegisteredAdaptersForTests(): void {
  adapters.length = 0;
  adapters.push(...BUILTIN_ADAPTERS);
}
