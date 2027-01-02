// What somebody has typed and not sent yet, kept in this tab only. Used by the public
// forms (useKeptForm.ts) and the first-run wizards. Two hours: longer than somebody
// looks something up, shorter than somebody else sits down at the open tab.
const KEEP_MS = 2 * 60 * 60 * 1000;

/** The mentees ticked on the mentee list, or the pairs on the mentorship list, on their way to the e-mail form (`/admin/email?picked=1`). */
export const PICKED_RECIPIENTS = 'picked-recipients';

const storageKey = (name: string) => ['kept-form', name].join('.');

/** Null when nothing is kept, it is too old, or the browser refuses storage: the form then starts as it always did. */
export function readKept<T>(name: string): T | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(storageKey(name)) ?? 'null') as { at: number; what: T } | null;
    return kept && Date.now() - kept.at < KEEP_MS ? kept.what : null;
  } catch {
    return null;
  }
}

export function keep(name: string, what: unknown): void {
  try {
    window.sessionStorage.setItem(storageKey(name), JSON.stringify({ at: Date.now(), what }));
  } catch {
    // Storage refused or full.
  }
}

export function forgetKept(name: string): void {
  try {
    window.sessionStorage.removeItem(storageKey(name));
  } catch {
    // Refused: then nothing was kept either.
  }
}

/** Signing out: the next person at this tab starts with empty forms. */
export function forgetAllKept(): void {
  try {
    for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(storageKey(''))) window.sessionStorage.removeItem(key);
  } catch {
    // Refused: then nothing was kept either.
  }
}
