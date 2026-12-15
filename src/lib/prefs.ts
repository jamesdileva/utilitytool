/** Preferences-only persistence. Keys are prefixed `utilityhub:`.
 *  Never store user file contents here — those stay in memory (see ARCHITECTURE.md). */

const FAVS = "utilityhub:favorites";
const RECENTS = "utilityhub:recents";
const RECENT_LIMIT = 6;

function readList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // storage full/blocked — preferences are best-effort, never fatal
  }
}

export function loadFavorites(): string[] {
  return readList(FAVS);
}

export function saveFavorites(favs: string[]): void {
  writeList(FAVS, favs);
}

export function loadRecents(): string[] {
  return readList(RECENTS);
}

/** Most-recent first, de-duplicated. */
export function pushRecent(id: string): string[] {
  const next = [id, ...readList(RECENTS).filter((x) => x !== id)].slice(0, RECENT_LIMIT);
  writeList(RECENTS, next);
  return next;
}
