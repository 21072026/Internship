import type { Dictionary } from '@/i18n/dictionaries';
import { SETTING_NUMBERS } from '@/lib/settingNumbers';
import type { SettingKey } from '@/lib/settings';

/**
 * What the screens call a setting, for a log line that only stored its key.
 * A key that is missing here keeps its own name in readable form.
 */
export function settingNames(t: Dictionary): Partial<Record<SettingKey, string>> {
  const s = t.settings;
  const password = (rule: string) => `${s.passwordPolicy} (${rule})`;
  return {
    reminderDays: s.reminderDays,
    supportEmail: s.supportEmail,
    weeklyDigest: s.weeklyDigest,
    retentionMonths: s.retentionMonths,
    require2fa: s.require2fa,
    passwordMinLength: password(s.passwordMinLength),
    passwordRequireUpper: password(s.passwordRequireUpper),
    passwordRequireLower: password(s.passwordRequireLower),
    passwordRequireDigit: password(s.passwordRequireDigit),
    passwordRequireSymbol: password(s.passwordRequireSymbol),
    breachedPasswordCheck: s.breachedPasswordCheck,
    earlyAccessWindowDays: s.earlyAccessWindow,
    selfRegistration: s.selfRegistration,
    joinLink: t.joinLink.title,
    mentorLink: t.joinLink.mentorTitle,
    aiMonthlyQuota: s.aiMonthlyQuota,
    aiEnabled: t.adminAi.switchesTitle,
    outcomeAutoSend: s.outcomeAutoSendLabel,
    blindReview: s.blindReviewLabel,
    autoAdvanceOnOfferAccept: s.autoAdvanceOnOfferAcceptLabel,
    notificationRetentionDays: s.notificationRetentionDays,
    messageRetentionDays: t.safeguarding.retentionLabel,
    safeguardingKeywords: t.safeguarding.keywordsLabel,
    boardWipLimit: s.boardWipLimit,
    broadcastMonthlyRecipients: s.broadcastQuota,
    trialLengthDays: s.trialLengthDays,
    decisionWindowDays: s.decisionWindowDays,
    defaultLeadOwnerId: s.defaultLeadOwner,
    inquiryCallBooking: s.inquiryCalls,
    salesMonthlyWonTarget: s.salesWonTarget,
    salesLeaderboardForReps: s.salesLeaderboardForReps,
    salesTeamBookForReps: s.salesTeamBookForReps,
    salesTeamContactsForReps: s.salesTeamContactsForReps,
    leadsPerAccount: s.leadsPerAccount,
    outboundApproval: s.outboundApproval,
    firstContactAutoAdvance: s.firstContactAdvance.toggle,
    firstContactTargetStage: s.firstContactAdvance.target,
    meetingReminderLeadsMinutes: s.meetingReminderLeads,
    evaluationInterimStage: s.evaluationSchedule.interimStage,
    evaluationInterimDays: s.evaluationSchedule.interimDays,
    evaluationFinalStage: s.evaluationSchedule.finalStage,
    slaDayMode: t.slaDays.title,
    crmBccEnabled: s.crmBccTitle,
    terminology: s.terminologyTitle,
    notificationBlackoutDates: s.notificationBlackoutDates,
    notificationBlackoutWeekends: s.notificationBlackoutWeekends,
    ...Object.fromEntries(SETTING_NUMBERS.map(({ key }) => [key, s.numbers[key].label])),
  };
}
