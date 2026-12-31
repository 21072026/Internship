// Which event mails an organization's own template really changes. Pure.
//
// Most event mails are built by the code that raises the event and carry what a
// template has no tag for: a message's text, an appointment's time, a digest's
// rows, a file. A template can never replace those, so the editor does not offer
// them. Offering an event that is not listed here is a promise the send breaks.

/** Rendered from the catalogue line, or by an account sender, through renderNotificationEmail(). */
export const CATALOGUE_MAIL_EVENTS = [
  'signup.companySelf',
  'inquiry.waiting',
  'signup.companyWaiting',
  'mentor_application.waiting',
  'signup.pendingApproval',
  'plan_change.requested',
  'support.new',
  'support.newGeneric',
  'support.replied',
  'plan_change.applied',
  'plan_change.rejected',
  'signup.approved',
  'signup.approvalWaiting',
  'invitation.renewalAsked',
  'company.verification.approved',
  'company.verification.rejected',
  'company.verification.suspended',
  'security.recoveryCodeUsed',
  'account.invitation',
  'account.passwordReset',
  'account.verification',
] as const;

/**
 * Pre-rendered mails that are only a greeting, a sentence and a button: the
 * event's params hold every value they name, so a stored template can stand in
 * for the whole mail. With no template the mail is the one the site built.
 * Never add a mail that carries more than its params (a note somebody typed, a
 * date, a list): the template would silently drop it.
 */
export const PLAIN_MAIL_EVENTS = [
  'mentorship_request.approved',
  'mentorship_request.rejected',
  'mentorship_request.mentorAssigned',
  'mentorship_request.menteeAssigned',
  'mentorship_request.rematch',
  'mentorship_request.rematchMentorNotice',
  'role_changed.toMentor',
  'role_changed.toMentee',
  'offer_accepted.admin',
  'offer_declined.admin',
  'offer_expired.admin',
  'weekly_report_reminder.due',
  'trial.endingSoon',
] as const;

export function isPlainMailEvent(key: string): boolean {
  return (PLAIN_MAIL_EVENTS as readonly string[]).includes(key);
}

export function usesTemplate(key: string): boolean {
  return isPlainMailEvent(key) || (CATALOGUE_MAIL_EVENTS as readonly string[]).includes(key);
}
