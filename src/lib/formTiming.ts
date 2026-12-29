// The spam filter every public form shares: a filled honeypot, or a form sent
// sooner than a person could fill it. A caught submission is answered like a
// good one and dropped, so a WRONG catch is a visitor who reads "thank you"
// and never hears from us. Pure and dependency-free (scripts/test/form-timing.test.mjs).

/** Minimum time between showing a form and sending it. */
export const MIN_FILL_MS = 3000;

export interface FormSignals {
  honeypot?: unknown;
  /** How long the form was open, measured by the browser alone (useFormTimer). */
  elapsedMs?: unknown;
  /**
   * The older signal, still sent by a page opened before a deploy: the wall
   * clock of the VISITOR'S device. Compared with ours it also measures how
   * wrong that clock is, which is why `elapsedMs` replaced it.
   */
  renderedAt?: unknown;
  now?: number;
}

export function looksAutomated({ honeypot, elapsedMs, renderedAt, now = Date.now() }: FormSignals): boolean {
  if (typeof honeypot === 'string' && honeypot.trim() !== '') return true;
  if (typeof elapsedMs === 'number') return elapsedMs < MIN_FILL_MS;
  if (typeof renderedAt !== 'number') return false;
  // A form cannot have been opened in the future: that is a clock running
  // ahead, and it says nothing about who is typing.
  const age = now - renderedAt;
  return age >= 0 && age < MIN_FILL_MS;
}
