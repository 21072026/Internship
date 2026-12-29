// Handing a lead to a colleague from the board (the rep strip above the sales
// and admin boards): drop a card on a person, say what they should do next.
//
// WHAT IT IS. One write with two halves, both existing rules:
//   • the owner changes through the ONE transfer operation
//     (src/lib/mentorTransfer.ts, docs/mentor-transfer.md) — 'corrected' in
//     place when the record has no history, 'transferred' with a successor
//     otherwise — never a hand-rolled `mentorId` update;
//   • the instruction lands in the record's follow-up columns
//     (src/lib/nextActionRule.ts): the new owner is reminded on the day and
//     the record joins their attention queue from the day after. A hand-off is
//     therefore not a second task system; it is "your record now, and this is
//     its next step".
//
// The lead never hears about it: who works a deal inside the seller's team is
// not the prospect's business, so the transfer runs with the mentee side quiet.
//
// Dependency-free (no `@/` imports) so scripts/test/lead-handoff-rule.test.mjs
// can load it under plain `node --experimental-strip-types`.

/** The quick picks in the dialog. `other` is the free-text one. */
export const HANDOFF_ACTIONS = ['call', 'email', 'meeting', 'demo', 'other'] as const;

export type HandoffAction = (typeof HANDOFF_ACTIONS)[number];

export function isHandoffAction(value: unknown): value is HandoffAction {
  return typeof value === 'string' && (HANDOFF_ACTIONS as readonly string[]).includes(value);
}

/**
 * The reason code the transfer records on the closed predecessor
 * (`endReasonCode`). Its own code rather than borrowing an admin one: "a
 * colleague passed it on" is neither a mis-assignment nor a mentor who left,
 * and a report that cannot tell them apart answers neither question.
 */
export const SALES_HANDOFF_REASON = 'sales_handoff';

/** Same width as the follow-up note column it is written into. */
export const HANDOFF_NOTE_MAX = 280;

export type HandoffNoteResult =
  | { ok: true; value: string }
  | { ok: false; error: 'note_required' | 'too_long' };

/**
 * The follow-up note the new owner reads: the picked action's label, then the
 * sender's words — "Call: ask about the pricing tier". The words are required
 * for every pick (#4102): the new owner must be able to read on the record why
 * the lead came to them and what to do, without phoning the sender. `other` IS
 * the words. Over the column width is refused, never cut: a truncated
 * instruction is a wrong one. (Keeping the current follow-up writes no new step
 * and so asks for no words; that branch never calls this.)
 */
export function composeHandoffNote(action: HandoffAction, actionLabel: string, note: string | null | undefined): HandoffNoteResult {
  const text = (note ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return { ok: false, error: 'note_required' };
  const value = action === 'other' ? text : `${actionLabel.trim()}: ${text}`;
  if (value.length > HANDOFF_NOTE_MAX) return { ok: false, error: 'too_long' };
  return { ok: true, value };
}

/** Today as `YYYY-MM-DD` in UTC — the dialog's default due day. */
export function todayIso(now: Date | number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * The interaction a hand-off's quick pick turns into once it is done (#3821):
 * "Complete follow-up" opens the interaction form on this type. A demo is held
 * as a meeting; `other` has no type of its own and is not listed (the form's
 * default, a call, applies). Plain strings — keys of the `InteractionType` enum
 * (src/lib/interactionTypes.ts), kept dependency-free here.
 */
export const HANDOFF_INTERACTION_TYPE = {
  call: 'Call',
  email: 'Email',
  meeting: 'Meeting',
  demo: 'Meeting',
} as const satisfies Partial<Record<HandoffAction, string>>;

export type HandoffInteractionType = (typeof HANDOFF_INTERACTION_TYPE)[keyof typeof HANDOFF_INTERACTION_TYPE];

/**
 * Which quick pick a follow-up note was composed from, read back from the note
 * (#3821). The hand-off stores only the composed text (`composeHandoffNote`:
 * the label alone, or `label: note`), in the SENDER's language, so every
 * locale's labels are tried — the longest first, so a label that is a prefix
 * of another cannot shadow it. A note that starts with no label (`other`, or a
 * follow-up the owner wrote themselves) is null.
 */
export function handoffActionFromNote(
  note: string | null | undefined,
  labelsByLocale: readonly Readonly<Record<HandoffAction, string>>[],
): Exclude<HandoffAction, 'other'> | null {
  const text = (note ?? '').trim();
  if (!text) return null;
  const candidates: { action: Exclude<HandoffAction, 'other'>; label: string }[] = [];
  for (const labels of labelsByLocale) {
    for (const action of Object.keys(HANDOFF_INTERACTION_TYPE) as Exclude<HandoffAction, 'other'>[]) {
      const label = labels[action]?.trim();
      if (label) candidates.push({ action, label });
    }
  }
  candidates.sort((a, b) => b.label.length - a.label.length);
  const hit = candidates.find(({ label }) => text === label || text.startsWith(`${label}:`));
  return hit?.action ?? null;
}

/**
 * `MentorshipRelation.nextActionType` for a follow-up write (#3900): the pick
 * the writer sent, else the pick the note's label names, else null (a step in
 * free text says nothing about what it is). A note of null is no step at all.
 * The deploy backfill (prisma/backfill-next-action-type.mjs) applies the same
 * reading to the rows written before the column; the unit test keeps the two
 * in step.
 */
export function nextActionTypeFor(
  explicit: HandoffAction | null | undefined,
  note: string | null | undefined,
  labelsByLocale: readonly Readonly<Record<HandoffAction, string>>[],
): HandoffAction | null {
  if (explicit) return explicit;
  return handoffActionFromNote(note, labelsByLocale);
}

/**
 * The interaction type "Complete follow-up" opens with: the stored pick
 * (#3900), else the one the note's label names (rows the backfill has not
 * reached), else a call.
 */
export function followUpInteractionType(
  note: string | null | undefined,
  labelsByLocale: readonly Readonly<Record<HandoffAction, string>>[],
  stored?: string | null,
): HandoffInteractionType {
  const action = isHandoffAction(stored) ? stored : handoffActionFromNote(note, labelsByLocale);
  return action && action !== 'other' ? HANDOFF_INTERACTION_TYPE[action] : 'Call';
}

/**
 * The follow-up's own words, without the pick label a hand-off composed into it
 * (#3903): "Call: ask about pricing" → "ask about pricing", "Call" → "". The
 * sales follow-up panel shows the pick as its own label (from
 * `nextActionType`, in the reader's language) and edits the words alone, so
 * the label must not be shown — or saved back — twice. Every locale's labels
 * are tried, as in `handoffActionFromNote`; a note with no leading label is
 * returned as it is.
 */
export function handoffNoteText(
  note: string | null | undefined,
  labelsByLocale: readonly Readonly<Record<HandoffAction, string>>[],
): string {
  const text = (note ?? '').trim();
  if (!text) return '';
  const labels = labelsByLocale
    .flatMap((l) => (Object.keys(HANDOFF_INTERACTION_TYPE) as Exclude<HandoffAction, 'other'>[]).map((a) => l[a]?.trim()))
    .filter((l): l is string => !!l)
    .sort((a, b) => b.length - a.length);
  for (const label of labels) {
    if (text === label) return '';
    if (text.startsWith(`${label}:`)) return text.slice(label.length + 1).trim();
  }
  return text;
}

/**
 * What the hand-off notices (bell and mail) call the next step (#4101): the
 * step's CURRENT kind in the recipient's words, then the follow-up's own words.
 * The note keeps the label it was composed with, so once the kind is changed
 * on the lead ("call" → "e-mail") the note's label is stale; the kind is the
 * truth the lead page shows. `other` and an unknown kind are the words alone;
 * with no words and no kind, the day.
 */
export function handoffStepText(
  step: { type: HandoffAction | null; note: string | null; at: Date | null },
  labels: Readonly<Record<HandoffAction, string>>,
  labelsByLocale: readonly Readonly<Record<HandoffAction, string>>[],
): string {
  const words = handoffNoteText(step.note, labelsByLocale);
  const label = step.type && step.type !== 'other' ? labels[step.type]?.trim() : '';
  if (label) return words ? `${label}: ${words}` : label;
  if (words) return words;
  if (step.note?.trim()) return step.note.trim();
  return step.at ? step.at.toISOString().slice(0, 10) : '';
}

/**
 * The hand-off dialog's check for a NEW step (#4102): words are required for
 * every pick — the same `note_required` `composeHandoffNote` answers on the
 * server. Keeping the current follow-up asks for none.
 */
export function handoffNoteMissing(note: string | null | undefined): boolean {
  return !(note ?? '').trim();
}

/**
 * The one check both follow-up forms make before they write (#3903): `other`
 * IS the words, so it needs some — the same `note_required` the hand-off
 * route answers.
 */
export function followUpNoteMissing(action: HandoffAction | null | undefined, note: string | null | undefined): boolean {
  return action === 'other' && !(note ?? '').trim();
}

/**
 * Whether a lead may be handed to this person (#3979). An org admin can turn
 * hand-offs to someone off (`User.acceptsLeadHandoffs`); a colleague then may
 * not pass them a lead, but taking a lead onto your own book is always yours to
 * do. One rule for the strip, the dialog's list and the write.
 */
export function mayReceiveHandoff(input: { recipientId: string; acceptsLeadHandoffs: boolean; actorId: string }): boolean {
  return input.acceptsLeadHandoffs || input.recipientId === input.actorId;
}

/**
 * "Handed on by me" on the team board (#3980): a record counts when the LAST
 * hand-off it went through took it from the viewer, or was done by the viewer
 * (the dispatcher or an admin passing a lead on), and it is not back with the
 * viewer now. Only the last one: a lead the viewer passed to B, which B then
 * passed to C, is C's colleague's business, not the viewer's.
 */
export function handedOnBy(
  lastHandoff: { fromUserId: string | null; actorId: string | null } | null | undefined,
  currentOwnerId: string,
  viewerId: string,
): boolean {
  if (!lastHandoff || currentOwnerId === viewerId) return false;
  return lastHandoff.fromUserId === viewerId || lastHandoff.actorId === viewerId;
}

/** How many leads a notice about several names before it counts the rest. */
const NAMED_LEADS = 3;

/**
 * Several leads on one line (#4273): "Ada, Bo, Cem +4". No words in it, so it
 * goes into the notice's `{menteeName}` slot in every language.
 */
export function leadNamesLine(names: readonly string[]): string {
  const rest = names.length - NAMED_LEADS;
  return names.slice(0, NAMED_LEADS).join(', ') + (rest > 0 ? ` +${rest}` : '');
}
