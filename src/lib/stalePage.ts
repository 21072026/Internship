/**
 * A page that stayed open while a new version went live asks for parts that the
 * server no longer has: every build names its files anew, and a deploy replaces
 * them all. webpack answers with a ChunkLoadError (a lost connection gives the
 * same one). Trying again fails for as long as the page lives; only a reload helps.
 *
 * Dependency-free: `global-error.tsx` reads it too.
 */
export function isMissingPart(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === 'ChunkLoadError' || (typeof message === 'string' && /^Loading (CSS )?chunk \S+ failed/.test(message));
}

const KEY = 'reloaded-for-missing-part';
const AGAIN_AFTER_MS = 60_000;

/**
 * Reloads the page, at most once a minute, so a part that is really gone does not
 * turn into a loop. False when it did not reload: a browser without storage
 * cannot count, and is asked instead.
 */
export function reloadForMissingPart(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < AGAIN_AFTER_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
