import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { findDormantFirstContacts } from '@/lib/dormantFirstContact';
import { getLastContacts } from '@/lib/lastContact';
import { reminderDaysReader } from '@/lib/relationHealthLive';
import { SUBMITTED_WEEKLY_REPORT_STATUSES } from '@/lib/weeklyReports';
import { scoreRelation } from '@/lib/relationHealth';
import { relationsWithOpenWork } from '@/lib/openWork';
import { TRIAL_EXPIRED_STAGE_KEY } from '@/lib/programTemplates';
import { DEFAULT_DECISION_WINDOW_DAYS, decisionWindowEndsAt, isDecisionWindowClosing, isTrialMissingEndDate, parseDecisionWindowDays } from '@/lib/trialReminderRule';
import { settingByOrg } from '@/lib/settingsOrg';
import { isNextActionOverdue } from '@/lib/nextActionRule';
import { usageSignalsFor, type UsageNote } from '@/lib/usageSignals';
import { isCloseDatePassed } from '@/lib/dealForecast';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { isCancellationPending } from '@/lib/contractEndRule';
import { activeRelationWhere } from '@/lib/relationLifecycle';
import { notBenched } from '@/lib/participantState';
import { loadPairMeetings } from '@/lib/meetingCadenceData';
import { relationCadence } from '@/lib/meetingCadence';
import { cadenceStatus } from '@/lib/relationEnding';

export type AttentionReason = 'inactive' | 'overdue' | 'unanswered_question' | 'pending_meeting' | 'no_open_goal' | 'missing_weekly_reports' | 'trial_expired' | 'trial_no_end_date' | 'next_action_due' | 'evaluation_due' | 'usage_drop' | 'trial_inactive' | 'cancellation_pending' | 'decision_window_closing' | 'free_quota_exceeded' | 'behind_cadence' | 'close_date_passed';

// The relationship-health flags this queue shows (#1898) — every one the
// table raises except `stage_stalled`, which belongs to the admin monitor.
const QUEUE_HEALTH_REASONS = ['inactive', 'overdue', 'unanswered_question', 'pending_meeting', 'no_open_goal', 'missing_weekly_reports'] as const;

export interface AttentionItem {
  relationId: string;
  menteeId: string;
  menteeName: string;
  reasons: AttentionReason[];
  daysSinceLastInteraction: number | null;
  /** The day a won customer's contract ends, when they gave notice (#2841). */
  contractEndsAt?: Date | null;
  /** The day an expired trial's decision window closes (#2843). */
  decisionWindowEndsAt?: Date | null;
  /** The day the open deal was expected to close (`close_date_passed`, #4273). */
  expectedCloseOn?: Date | null;
  /** `behind_cadence` (#1786): the agreed interval and the days since the pair last met. */
  cadence?: { intervalDays: number; daysSince: number } | null;
}

export interface AttentionQueue {
  items: AttentionItem[];
  /**
   * How many relations were left out because they are dormant first contacts
   * (see lib/dormantFirstContact.ts) — surfaced as a footnote so a filtered
   * queue never looks like a broken one.
   */
  dormantCount: number;
  /**
   * The usage signals' footnote (#2449): whether a usage feed exists for the
   * org at all, how many of the caller's accounts were left out for too short
   * a history, and how many dropping accounts nobody actively owns. Null when
   * the caller passed no `orgId` or the reasons filter excludes every usage signal.
   */
  usage: UsageNote | null;
}

// A ranked "needs attention" list for a mentor's active mentees (EPIC: mentor
// attention queue). Reuses the same inactivity threshold as the weekly email
// digest (Setting.reminderDays, default 14) so the in-app view and the email
// agree on what "stale" means, and the same definition of *contact* as both
// (lib/lastContact.ts): in-app messaging counts, so a mentor mid-conversation
// with a mentee is never told they have not been in touch.
//
// `options` exists for the MARKETING sales surface (#2580) and changes nothing
// when omitted — the mentor dashboard calls this with one argument and gets the
// exact query and list it always got:
//   - `reasons` keeps only those reasons (a record left with none drops out),
//     because most reasons here are mentorship work a sales record never has;
//   - `relationWhere` is ANDed onto the owner filter, so a caller can add the
//     tenant filter (tenantWhere/withinTenant) this function does not know about.
export async function getAttentionItems(
  mentorId: string,
  options: {
    reasons?: readonly AttentionReason[];
    relationWhere?: Prisma.MentorshipRelationWhereInput;
    // Whose `reminderDays` decides "no recent contact" (#2628). The dashboards
    // calling this render outside any tenant scope, so without it the read is
    // the global row rather than the viewer's own org's setting.
    orgId?: string;
  } = {},
): Promise<AttentionQueue> {
  // Per relation's programme (#1621): one mentor can hold mentees of two
  // programmes with different cadences. Read once per programme.
  const reminderDaysFor = reminderDaysReader();
  const now = Date.now();
  // Not a paused pair (#1772): nothing on a pause is late, so nothing belongs in the queue.
  // Nor a mentee on the bench (#1778): their pairing stands, but it is not work for this list.
  const ownerWhere: Prisma.MentorshipRelationWhereInput = { mentorId, ...activeRelationWhere(), mentee: notBenched() };

  const relations = await prisma.mentorshipRelation.findMany({
    where: options.relationWhere ? { AND: [ownerWhere, options.relationWhere] } : ownerWhere,
    select: {
      id: true,
      orgId: true,
      cohortId: true,
      pipelineStatus: true,
      startDate: true,
      stageDeadline: true,
      nextActionAt: true,
      trialEndsAt: true,
      trialStartedAt: true,
      contractEndsAt: true,
      value: { select: { expectedCloseOn: true } },
      expectedMeetingIntervalWeeks: true,
      companyId: true,
      mentee: { select: { id: true, fullName: true } },
      questions: { where: { answer: null }, select: { id: true } },
      meetingRequests: { where: { status: 'PENDING' }, select: { id: true } },
      weeklyReports: { where: { status: { in: [...SUBMITTED_WEEKLY_REPORT_STATUSES] } }, select: { weekStart: true } },
      // An INTERIM/FINAL evaluation past its due date and not yet written (#1891).
      evaluationDues: { where: { completedAt: null, dueAt: { lte: new Date(now) } }, select: { id: true } },
    },
  });

  // "Nothing open" is one question over goals, their steps and the to-dos the
  // mentor can see (#1113, #1860) — lib/openWork.ts, shared with the nightly
  // health sweep (#1901).
  const openWork = await relationsWithOpenWork(relations.map((r) => ({ id: r.id, menteeId: r.mentee.id })));

  // Applicants who never came back after the first outreach are not work the
  // mentor can do anything about — they'd otherwise fill the queue permanently
  // with "no recent contact" + "no open goal" (#1499).
  const dormant = await findDormantFirstContacts(
    relations.map((r) => ({
      id: r.id,
      orgId: r.orgId,
      menteeId: r.mentee.id,
      pipelineStatus: r.pipelineStatus,
      stageDeadline: r.stageDeadline,
    })),
  );

  const lastContacts = await getLastContacts(
    relations.map((r) => ({ id: r.id, menteeId: r.mentee.id })),
  );

  // Product-usage signals (#2449): only show, never move a stage. Computed only
  // when the caller names the org and asked for at least one of them.
  const wantsUsage = !options.reasons || options.reasons.some((r) => r === 'usage_drop' || r === 'trial_inactive' || r === 'free_quota_exceeded');
  const usage = options.orgId && wantsUsage && relations.length > 0
    ? await usageSignalsFor(options.orgId, relations, new Date(now))
    : null;

  // The agreed meeting rhythm (#1786): the meetings of the pairs that agreed
  // one — read only for them, so a mentor whose pairs agreed none pays nothing.
  const wantsCadence = !options.reasons || options.reasons.includes('behind_cadence');
  const withRhythm = wantsCadence ? relations.filter((r) => r.expectedMeetingIntervalWeeks) : [];
  const pairMeetings = withRhythm.length > 0 ? await loadPairMeetings(withRhythm.map((r) => r.id), new Date(now)) : [];

  // The decision window is per organization (#2927): read once per org, and
  // only for a record that has a trial end at all.
  const decisionWindowRaw = settingByOrg('decisionWindowDays');

  // Open is read off the stage: a won customer's record stays ACTIVE. Asked only
  // for a record whose close date has passed, once per org.
  const wantsCloseDate = !options.reasons || options.reasons.includes('close_date_passed');
  const closedStages = new Map<string | null, Promise<Set<string>>>();
  const closedStagesOf = (orgId: string | null) => {
    let keys = closedStages.get(orgId);
    if (!keys) {
      keys = resolvePipelineStages(orgId).then((stages) => new Set(stages.filter((s) => s.isTerminal || s.isOffPath).map((s) => s.key)));
      closedStages.set(orgId, keys);
    }
    return keys;
  };

  const items: AttentionItem[] = [];
  let dormantCount = 0;
  for (const r of relations) {
    if (dormant.has(r.id)) {
      dormantCount += 1;
      continue;
    }
    const last = lastContacts.get(r.id)?.at ?? null;
    const daysSince = last ? Math.floor((now - last.getTime()) / (24 * 60 * 60 * 1000)) : null;

    // The mentorship reasons come from the relationship-health rules table
    // (#1898, src/lib/relationHealth.ts), so this queue and the admin health
    // monitor can never disagree about what is wrong with a pair. The table's
    // flags carry exactly this queue's semantics; its score is not used here.
    // Stage movement is the monitor's concern, not this queue's: it is not
    // loaded, and its flag is dropped by the filter below.
    const health = scoreRelation({
      now,
      reminderDays: await reminderDaysFor(options.orgId ?? null, r.cohortId),
      status: 'ACTIVE',
      dormant: false,
      startDate: r.startDate,
      lastContactAt: last,
      stageDeadline: r.stageDeadline,
      unansweredQuestions: r.questions.length,
      pendingMeetingRequests: r.meetingRequests.length,
      hasOpenWork: openWork.has(r.id),
      weeklyReports:
        r.pipelineStatus === 'INTERNSHIP_IN_PROGRESS_450'
          ? { submittedWeekStarts: r.weeklyReports.map((report) => report.weekStart.getTime()) }
          : null,
      lastStageMoveAt: null,
    });
    const reasons: AttentionReason[] = health.excluded
      ? []
      : health.reasons.filter((reason): reason is (typeof QUEUE_HEALTH_REASONS)[number] => (QUEUE_HEALTH_REASONS as readonly string[]).includes(reason));

    // A trial that has run out (#2418). The sweep in lib/jobs/trialReminders.ts
    // parks the record in TRIAL_EXPIRED and then stops: nothing else happens to
    // it until a human turns it into a win or a loss, so it belongs in the
    // queue its owner already reads rather than on a new board card. The key
    // comes from the preset that ships it (lib/programTemplates.ts), never
    // written as a literal here; a tenant that renamed the LABEL keeps the key,
    // and a tenant without the stage simply has no relation sitting in it.
    //
    // No "how long has it been waiting" is computed here on purpose:
    // lib/stageClock.ts owns time-in-stage and the board already shows it. This
    // branch answers only "is this one waiting for a decision?".
    //
    // An AUTOMATICALLY expired trial reads correctly on that clock too: the
    // sweep (expireTrials, src/lib/jobs/trialReminders.ts) writes the move and
    // its `StatusChange` row in one transaction (#2527), dated by
    // expiryRecordedAt() to when the trial ENDED rather than to the tick that
    // noticed it (#2970). So the board shows the age of the decision, and
    // nothing here should second-guess it with a calculation of its own.
    if (r.pipelineStatus === TRIAL_EXPIRED_STAGE_KEY) reasons.push('trial_expired');
    // A running trial with no end date (#2553) is invisible to the reminder
    // ladder and the expiry sweep alike — nothing would ever happen to it. It
    // sits here until the owner enters the date, and leaves on that write.
    if (isTrialMissingEndDate(r)) reasons.push('trial_no_end_date');
    // The follow-up date the owner wrote on the record has passed (#2563).
    // The day ITSELF is the reminder's (checkNextActionReminders); the record
    // lands here from the next day on, and leaves the moment the date is moved
    // or cleared. Independent of `overdue` above, which is the stage SLA.
    if (isNextActionOverdue(r.nextActionAt, now)) reasons.push('next_action_due');
    // An evaluation the programme's schedule says is due (#1891) — the same
    // EvaluationDue row the reminders read, so the in-app nudge and the mail
    // agree, and it leaves the queue the moment the evaluation is written.
    if (r.evaluationDues.length > 0) reasons.push('evaluation_due');
    for (const reason of usage?.reasons.get(r.id) ?? []) reasons.push(reason);
    // A won customer who gave notice (#2841): in the queue for the whole notice
    // period, so the owner has every day of it to win them back. Leaves when
    // the date is cleared (notice withdrawn) or the owner moves the record.
    if (isCancellationPending(r)) reasons.push('cancellation_pending');
    // An expired trial a week from the end of its decision window (#2843).
    const nowDate = new Date(now);
    const windowDays = r.trialEndsAt ? parseDecisionWindowDays(await decisionWindowRaw(r.orgId)) : DEFAULT_DECISION_WINDOW_DAYS;
    if (isDecisionWindowClosing(r, nowDate, windowDays)) reasons.push('decision_window_closing');
    // The day this deal was expected to close has gone by and it is still open
    // (#4273): the forecast already counts it as overdue, its owner should move
    // the date or close it. Leaves on either write.
    if (wantsCloseDate && isCloseDatePassed(r.value?.expectedCloseOn, nowDate) && !(await closedStagesOf(r.orgId)).has(r.pipelineStatus)) {
      reasons.push('close_date_passed');
    }
    // Meeting less often than the pair agreed (#1786, src/lib/relationEnding.ts):
    // derived, read-only, and silent for a pair that agreed no rhythm (`no_data`).
    let cadence: AttentionItem['cadence'] = null;
    if (wantsCadence && r.expectedMeetingIntervalWeeks) {
      const met = relationCadence(r.expectedMeetingIntervalWeeks, pairMeetings.filter((m) => m.relationId === r.id), nowDate);
      const reading = cadenceStatus(r, met.lastMetAt, nowDate);
      if (reading.status === 'behind') {
        reasons.push('behind_cadence');
        cadence = { intervalDays: reading.intervalDays!, daysSince: reading.daysSince! };
      }
    }
    const kept = options.reasons ? reasons.filter((reason) => options.reasons!.includes(reason)) : reasons;
    if (kept.length > 0) {
      items.push({
        relationId: r.id,
        menteeId: r.mentee.id,
        menteeName: r.mentee.fullName,
        reasons: kept,
        daysSinceLastInteraction: daysSince,
        contractEndsAt: r.contractEndsAt,
        decisionWindowEndsAt: decisionWindowEndsAt(r.trialEndsAt, windowDays),
        cadence,
        expectedCloseOn: r.value?.expectedCloseOn ?? null,
      });
    }
  }

  // Most reasons first, then longest-inactive first.
  items.sort((a, b) => {
    if (b.reasons.length !== a.reasons.length) return b.reasons.length - a.reasons.length;
    return (b.daysSinceLastInteraction ?? Infinity) - (a.daysSinceLastInteraction ?? Infinity);
  });

  return { items, dormantCount, usage: usage?.note ?? null };
}
