import { CONTRACT_STAGE_KEY } from './contractEndRule';
import { TRIAL_ACTIVE_STAGE_KEY, TRIAL_REMINDER_THRESHOLDS } from './trialReminderRule';

// The days a MARKETING record runs towards, as list filters for an admin: trials
// about to end (or past their end and still running), won customers who gave
// notice, and open deals past their expected close. The owner has each in the
// own queue; this is the whole book.

export const TRIAL_ENDING_FILTER = 'trial-ending';
export const NOTICE_GIVEN_FILTER = 'notice-given';
export const CLOSE_LATE_FILTER = 'close-late';

/** A trial is "ending" from the day its first reminder is due. */
export const TRIAL_ENDING_DAYS = Math.max(...TRIAL_REMINDER_THRESHOLDS);

/**
 * Open deals whose expected close day is behind them: the forecast's `overdue`
 * (src/lib/dealForecast.ts) with names. `stages` says which stages are closed.
 */
export function closeLateWhere(stages: readonly { key: string; isTerminal: boolean; isOffPath: boolean }[], now: Date = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return {
    status: 'ACTIVE' as const,
    pipelineStatus: { notIn: stages.filter((s) => s.isTerminal || s.isOffPath).map((s) => s.key) },
    value: { is: { expectedCloseOn: { lt: today } } },
  };
}

/** The relation `where` of the first two; null for any other value. */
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
