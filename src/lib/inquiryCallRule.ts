// The numbers and the note format of a call picked with a demo request
// (src/lib/inquiryCall.ts). Pure: the admin list reads the note too.

/** Length of a call where the host set no session length. */
export const CALL_MINUTES = 30;
/** Nobody is booked for "in ten minutes", whatever the host's own rules say. */
export const CALL_NOTICE_MINUTES = 120;
export const CALL_DAYS = 14;
export const CALL_SLOTS_MAX = 60;

/** `asked`: an admin still has to arrange it. `booked`: it is in the owner's calendar. */
export type CallState = 'asked' | 'booked';

export function callNote(state: CallState, at: Date): string {
  return `call-${state}:${at.toISOString()}`;
}

export function readCallNote(note: string | null | undefined): { state: CallState; at: string } | null {
  const found = /^call-(asked|booked):(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/.exec(note ?? '');
  return found ? { state: found[1] as CallState, at: found[2] } : null;
}
