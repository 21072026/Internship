// Which way a call went and how long it took (#4162): two optional facts of a
// logged Call (`InteractionLog.callDirection`, `.callMinutes`).
//
// Both are nullable and never guessed: a call logged without them says nothing
// about its direction, and it is left out of the sum of minutes rather than
// counted as zero. Only a Call carries them (a WhatsApp is a chat, a meeting
// has its own length), and a call nobody answered has no length.
//
// Dependency-free, so a unit test loads it under plain Node.

export const CALL_DIRECTIONS = ['OUT', 'IN'] as const;
export type CallDirection = (typeof CALL_DIRECTIONS)[number];

/** Ten hours: past it the number is a typing mistake, not a call. */
export const CALL_MINUTES_MAX = 600;

export interface CallDetails {
  callDirection?: string | null;
  callMinutes?: number | null;
}

/** Whether these details may stand on a log of this type and outcome. */
export function callDetailsAllowed(type: string, outcome: string | null | undefined, details: CallDetails): boolean {
  if (type !== 'Call') return details.callDirection == null && details.callMinutes == null;
  return outcome !== 'NOT_REACHED' || details.callMinutes == null;
}

/**
 * What an edit leaves behind: a log that stops being a Call loses both facts,
 * one that becomes an attempt loses its length — without the editor having to
 * name fields its form no longer shows.
 */
export function clearedCallDetails(type: string, outcome: string | null | undefined): { callDirection?: null; callMinutes?: null } {
  if (type !== 'Call') return { callDirection: null, callMinutes: null };
  return outcome === 'NOT_REACHED' ? { callMinutes: null } : {};
}

export interface CallTotals {
  calls: number;
  reached: number;
  incoming: number;
  outgoing: number;
  /** Sum of the known lengths, and how many reached calls have one. */
  minutes: number;
  timed: number;
}

/** Adds up `groupBy(outcome, callDirection)` rows: the count, the number with a length and their sum. */
export function callTotals(
  groups: readonly { outcome: string; callDirection: string | null; count: number; timed: number; minutes: number | null }[],
): CallTotals {
  const total: CallTotals = { calls: 0, reached: 0, incoming: 0, outgoing: 0, minutes: 0, timed: 0 };
  for (const g of groups) {
    total.calls += g.count;
    if (g.outcome !== 'NOT_REACHED') total.reached += g.count;
    if (g.callDirection === 'IN') total.incoming += g.count;
    if (g.callDirection === 'OUT') total.outgoing += g.count;
    total.minutes += g.minutes ?? 0;
    total.timed += g.timed;
  }
  return total;
}
