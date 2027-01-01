import { CONTRACT_STAGE_KEY } from './contractEndRule';
import { TRIAL_ACTIVE_STAGE_KEY, TRIAL_REMINDER_THRESHOLDS } from './trialReminderRule';

// The two days a MARKETING record runs towards, as list filters for an admin:
// trials about to end (or past their end and still running), and won customers
// who gave notice. The owner gets a bell for each; this is the whole book.

export const TRIAL_ENDING_FILTER = 'trial-ending';
export const NOTICE_GIVEN_FILTER = 'notice-given';

/** A trial is "ending" from the day its first reminder is due. */
export const TRIAL_ENDING_DAYS = Math.max(...TRIAL_REMINDER_THRESHOLDS);

/** The relation `where` of those two; null for any other value. */
export function customerDateWhere(value: string | null | undefined, now: Date = new Date()) {
  if (value === TRIAL_ENDING_FILTER) {
    const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + TRIAL_ENDING_DAYS);
    return { status: 'ACTIVE' as const, pipelineStatus: TRIAL_ACTIVE_STAGE_KEY, trialEndsAt: { lte: new Date(day) } };
  }
  if (value === NOTICE_GIVEN_FILTER) {
    return { status: 'ACTIVE' as const, pipelineStatus: CONTRACT_STAGE_KEY, contractEndsAt: { not: null } };
  }
  return null;
}
