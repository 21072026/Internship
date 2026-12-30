// The error ledger's rules: what counts as one error, what is noise, and the
// in-memory buffer between a throw and the database. Dependency-free (it is
// imported by `errorTracking.ts`, which the edge build of the instrumentation
// hook also compiles) and unit-tested in e2e/error-ledger.unit.spec.ts.
//
// WHY A LEDGER OF OUR OWN. The tracker (`errorTracking.ts`) sends to an external
// receiver, and only once an operator has set a DSN. Until then an uncaught
// error existed in the container's stdout and nowhere else, which is the same as
// nobody seeing it. The ledger needs no account: one `ErrorGroup` row per
// distinct error, with a count. It stores what the tracker event carries and
// nothing more, because it is BUILT FROM that event (the allowlist and the
// masking in `errorTrackingRule.ts`).
//
// NEVER A WRITE PER ERROR. A capture only bumps a counter in this process; the
// job worker's tick flushes the buffer every few seconds (`errorLedger.ts`). A
// route that throws on every request costs one UPDATE per flush, and an error
// caused BY the database does not try to write to it on the way out.
import { EXTENSION_FILE, type TrackerEvent } from './errorTrackingRule';
import { routeTemplate } from './webVitalsRule';

/** Distinct errors held between two flushes. Past it new ones are dropped, counts still grow. */
export const LEDGER_BUFFER_MAX = 100;
const FRAMES_KEPT = 12;

export interface LedgerEntry {
  /** What makes two errors the same one; the row id is its hash. */
  key: string;
  source: string;
  level: string;
  type: string;
  message: string;
  route: string | null;
  job: string | null;
  /** Innermost frame first, one per line, masked. */
  stack: string | null;
  version: string | null;
  requestId: string | null;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

/** Ids, numbers and quoted values differ per occurrence of the same error. */
export function messagePattern(message: string): string {
  return message
    .replace(/"[^"]*"|'[^']*'/g, '"…"')
    .replace(/\b(?=[a-z0-9-]*\d)[a-z0-9-]{12,}\b/gi, '#')
    // Whole numbers only: the 2002 in a code like P2002 tells errors apart.
    .replace(/\b\d+\b/g, '#')
    .slice(0, 200);
}

// Things a browser throws that no change of ours would stop: a request cut off
// by leaving the page or losing the network, the ResizeObserver notice, a
// cross-origin script that hides its error, and code injected by an extension.
const NOISE_MESSAGE =
  /^(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|network error|cancelled|The network connection was lost\.?|Script error\.?|ResizeObserver loop .*)$/i;

export function isNoise(event: TrackerEvent): boolean {
  const ex = event.exception.values[0];
  if (ex.type === 'AbortError' || ex.type === 'ResponseAborted') return true;
  // The visitor closed the connection while the server was still answering.
  if (event.tags.source === 'server' && ex.value === 'aborted') return true;
  if (event.tags.source !== 'browser') return false;
  // A server component's throw reaches the browser as a digest with its message
  // removed. The server recorded the real one already.
  if (event.tags.digest) return true;
  if (NOISE_MESSAGE.test(ex.value)) return true;
  return (ex.stacktrace?.frames ?? []).some((f) => f.filename === EXTENSION_FILE);
}

export function ledgerEntry(event: TrackerEvent): LedgerEntry {
  const ex = event.exception.values[0];
  const at = new Date(event.timestamp * 1000);
  const source = event.tags.source ?? 'server';
  const route = event.tags.route ? routeTemplate(event.tags.route).slice(0, 190) : null;
  const job = event.tags.job ?? null;
  // The protocol orders frames caller first; a person reads the throw first.
  const frames = [...(ex.stacktrace?.frames ?? [])].reverse().slice(0, FRAMES_KEPT);
  return {
    key: [source, ex.type, messagePattern(ex.value), route ?? '', job ?? ''].join('|'),
    source,
    level: event.level,
    type: ex.type,
    message: ex.value,
    route,
    job,
    stack: frames.length ? frames.map((f) => `${f.function} (${f.filename}:${f.lineno ?? '?'}:${f.colno ?? '?'})`).join('\n') : null,
    version: event.tags.version ?? null,
    requestId: event.tags.requestId ?? null,
    count: 1,
    firstSeenAt: at,
    lastSeenAt: at,
  };
}

export class LedgerBuffer {
  private entries = new Map<string, LedgerEntry>();

  add(entry: LedgerEntry): void {
    const seen = this.entries.get(entry.key);
    if (!seen) {
      if (this.entries.size < LEDGER_BUFFER_MAX) this.entries.set(entry.key, { ...entry });
      return;
    }
    const newer = entry.lastSeenAt >= seen.lastSeenAt ? entry : seen;
    this.entries.set(entry.key, {
      ...newer,
      // A retry that ended in the dead-letter queue is an error, not a warning.
      level: seen.level === 'error' || entry.level === 'error' ? 'error' : newer.level,
      count: seen.count + entry.count,
      firstSeenAt: entry.firstSeenAt < seen.firstSeenAt ? entry.firstSeenAt : seen.firstSeenAt,
    });
  }

  /** Everything collected so far; the buffer is empty afterwards. */
  drain(): LedgerEntry[] {
    const out = [...this.entries.values()];
    this.entries.clear();
    return out;
  }

  size(): number {
    return this.entries.size;
  }
}
