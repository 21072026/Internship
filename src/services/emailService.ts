// The app's mail service. Every caller imports from here; the code lives by
// subject in src/services/email/: transport → links/layout → unsubscribe → send
// → the mails → the scheduled sweeps. Those files never import this one.
import { htmlToText } from '@/lib/mailHtml';
import { optOutParts, UNSUB_FOOTER_MARKER, unsubscribable, unsubscribeFooterHtml, withUnsubscribeFooter, unsubscribeHeaders } from './email/unsubscribe';
import { BULK_CATEGORIES, LEGACY_BULK_CHANNEL, fromIdentity } from './email/transport';
import { recipientSenderName } from './email/send';
import { resolveLocale, timeZoneNote, inMinutesText, organizerTimeLine, participantClocks, worldHeading, worldAccent } from './email/layout';
import { activityDigestTable } from './email/digestSweeps';
import { invitationBody } from './email/accountMails';
import { assignedEmailParts } from './email/relationMails';

// The security notices (#1717) build their body from the same escape and button.
export { escapeHtml as esc } from '@/lib/escapeHtml';

export {
  type MailTransport,
  transportFor,
  type DeliveryMode,
  resetMailTransportsForTests,
  mailRoute,
  type PreparedEmail,
  failoverEnvelope,
  verifyBulkSmtpConnection,
  mailChannelInfo,
  verifySmtpConnection,
} from './email/transport';
export {
  appUrlFor,
} from './email/links';
export {
  emailBrand,
  brandHeader,
  dateLocale,
  resolveLocale,
  ctaBlock,
} from './email/layout';
export {
  recordOptOuts,
  recordOptOut,
  bulkListHeaders,
} from './email/unsubscribe';
export {
  mailMeterIdleForTests,
  runEmailHealthCheck,
  type EmailDeliveryResult,
  type SendEmailArgs,
  type PrepareResult,
  prepareEmail,
  deliverPrepared,
  sendPrepared,
  type SendEmailResult,
  sendEmail,
  transmit,
  recordEmailOutcome,
  observeMeterSpend,
  noteFinalMailFailure,
  mailDrainDeps,
} from './email/send';
export {
  invitationBody,
  sendInvitationEmail,
  renderInvitation,
  invitationSender,
  mailableName,
  sendPasswordResetEmail,
  sendMagicLinkEmail,
  sendVerificationEmail,
  renderVerification,
  sendRoleChangeEmail,
  sendWebhookDisabledEmail,
  sendSsoCertificateExpiryEmail,
  sendTwoFactorResetEmail,
} from './email/accountMails';
export {
  sendMeetingInviteEmail,
  sendMeetingGuestInviteEmail,
  sendMeetingRescheduledEmail,
  sendMeetingCancelledEmail,
  sendGroupEventEmail,
  groupEventReminderMail,
  sendMeetingGuestRescheduledEmail,
  sendMeetingGuestCancelledEmail,
  sendMeetingRequestEmail,
  sendMeetingRequestDecisionEmail,
} from './email/meetingMails';
export {
  sendDocumentReviewInviteEmail,
  sendAutomationEmail,
  sendMentorshipDecisionEmail,
  sendMenteeAssignedEmail,
  sendMenteesBulkAssignedEmail,
  sendLeadNoteEmail,
  sendLeadHandedOffEmail,
  sendMentorOfferEmail,
  sendRelationEndingEmail,
  sendMentorAssignedEmail,
  sendMentorshipRequestEmail,
  sendRematchRequestedEmail,
  sendRematchMentorNoticeEmail,
  sendNudgeEmail,
  sendProjectJoinRequestEmail,
} from './email/relationMails';
export {
  sendMentorApplicationReceivedEmail,
  sendMentorApplicationUnderReviewEmail,
  sendMentorApplicationApprovedEmail,
  sendMentorApplicationRejectedEmail,
  renderOfferSentEmail,
  sendTrialReminderEmail,
  renderOfferDecisionEmail,
} from './email/applicationMails';
export {
  sendPublicContactEmail,
  sendSupportReportEmail,
  sendSupportReportUpdateEmail,
  sendCompanyInquiryEmail,
  sendContactPermissionConfirmationEmail,
} from './email/contactMails';
export {
  checkMentorInteractionReminders,
  checkStageDeadlineReminders,
  checkNextActionReminders,
  sendWeeklyReportReminders,
  DORMANT_SECOND_NUDGE_GAP_DAYS,
  DORMANT_MAX_NUDGES,
  DORMANT_NUDGE_MAX_PER_RUN,
  sendDormantCheckIns,
} from './email/relationSweeps';
export {
  sendMeetingReminders,
  sendProjectMeetingSeriesReminders,
} from './email/meetingSweeps';
export {
  sendWeeklyMentorDigests,
  sendDailyActivityDigests,
  sendUnreadMessageDigests,
} from './email/digestSweeps';
export {
  checkRetentionReminders,
  checkReEngagementReminders,
  checkRequisitionMatches,
  sendWeeklyMissingDocumentReminders,
  EMAIL_LOG_RETENTION_DAYS,
  pruneEmailLog,
} from './email/adminSweeps';

/** Test seam for e2e/email-groups-footer.unit.spec.ts — not part of the mail API. */
export const __testable = {
  optOutParts,
  UNSUB_FOOTER_MARKER,
  BULK_CATEGORIES,
  LEGACY_BULK_CHANNEL,
  unsubscribable,
  unsubscribeFooterHtml,
  withUnsubscribeFooter,
  unsubscribeHeaders,
  fromIdentity,
  recipientSenderName,
  htmlToText,
  // #1720 — the localisable fragments shared by the system mails. Exported for
  // the same reason as the footer builders above: SMTP never runs in a test
  // env, so the only way to assert "does this render in Turkish" is against the
  // string builders themselves. See e2e/system-mail-i18n.unit.spec.ts.
  resolveLocale,
  timeZoneNote,
  inMinutesText,
  organizerTimeLine,
  participantClocks,
  activityDigestTable,
  // Worlds (docs/worlds.md) — e2e/world-cron-builders.spec.ts.
  worldHeading,
  worldAccent,
  // #2558 — the invitation's role sentence, so a test can render it from a
  // MARKETING dictionary without an SMTP server.
  invitationBody,
  assignedEmailParts,
};
