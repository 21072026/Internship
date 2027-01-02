// The notification event catalogue (#1710).
//
// WHY THIS FILE EXISTS
//   Notifications fanned out per feature: each send site picked its own event
//   string, decided on its own whether an e-mail went with the in-app row, and
//   reached for whichever preference helper the author remembered. The event
//   vocabulary itself was only ever written down in one place — the
//   `notifications.events` block of src/i18n/dictionaries.ts — and nothing
//   connected a key there to the category it belongs to, the e-mail group it
//   unsubscribes from, or the channels it should travel on.
//
//   This is that missing half. One entry per event, and the entry is DATA with
//   a type: `notifyEvent()` (src/lib/notifications/router.ts) accepts only a
//   key that appears below, and only a payload carrying every placeholder the
//   dictionary template interpolates. An unknown event, or a payload missing a
//   field, is a compile error rather than a literal `{menteeName}` rendered
//   into somebody's bell.
//
// CLIENT-SAFE, AND DELIBERATELY DEPENDENCY-FREE
//   Every import here is `import type`, so this module has no runtime imports
//   at all. That is not tidiness: it is what lets
//   scripts/test/notification-catalog.test.mjs load the catalogue and the
//   dictionary side by side under plain `node --test` and assert that neither
//   has an entry the other lacks.
//
// WHY NOT A ZOD SCHEMA PER EVENT
//   An event's payload is exactly the set of `{placeholders}` its dictionary
//   template interpolates — and three copies of that already exist (en, tr,
//   de). A hand-written `z.object({ … })` per event would be a FOURTH copy,
//   free to drift from the templates in a way no reader notices until a bell
//   row renders "Stage deadline passed for {menteeName}." The `params` tuple
//   below is the one declaration: the mapped type derives the compile-time
//   payload from it, `validateEventPayload()` is the runtime check, and the
//   unit test pins it against all three locales. A zod schema can still be
//   derived from `params` in one line the day a caller needs one.
//
// NOT A SECOND EVENT VOCABULARY
//   The versioned domain-event catalogue (src/lib/events/catalog.ts, #1691),
//   whose public entries ARE `WEBHOOK_EVENTS`, describes what HAPPENED, for consumers
//   outside this app. These keys describe what a PERSON IS TOLD, and they are
//   the keys the dictionary and every existing `Notification.type` row already
//   use. The two map onto each other (a `pipeline.stage_change` domain event is
//   what makes a `stage.changed` notification); neither is derived from the
//   other here, and this file does not fork either.

import type { NotificationCategory } from '@/lib/notificationPrefs';
import type { EmailGroupId } from '@/lib/emailGroups';
import type { LinkKind, NotificationRole } from '@/lib/notificationLink';

/**
 * The channels a notification can travel on. One adapter each, in router.ts.
 * `chat` (#1939, Slack/Teams) is never in an event's `defaultChannels`: the
 * router adds it per recipient, only for a person who confirmed a chat
 * identity — installing an app must not start messaging anybody.
 */
export const NOTIFICATION_CHANNELS = ['inApp', 'email', 'chat', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/**
 * `immediate` — somebody is waiting for this; send it as it happens.
 * `batched` — automated, non-urgent volume a digest may legitimately roll up.
 * Nothing rolls anything up yet; the field is what a batching worker will read,
 * and declaring it now keeps the decision with the event instead of with
 * whichever cron happens to send it.
 */
export type NotificationDeliveryMode = 'immediate' | 'batched';

/**
 * Id fields `notificationLink()` may consume. Optional on every payload: a
 * missing id degrades to the recipient's role root, which is what that helper
 * already does.
 */
export interface NotificationLinkIds {
  relationId: string;
  menteeId: string;
  projectId: string;
  /** A `thread` link to a conversation (`/messages/c/<id>`) rather than a relation's thread. */
  conversationId: string;
  /** A `requisition` link: the role's applicant board for the company, its record for an admin (#1944). */
  requisitionId: string;
  /** A `feedbackReport` link: the reporter's own list at that report (#3878). */
  reportId: string;
  /** A `groupSession` link: the session's card (#4222). */
  eventId: string;
  /** An `inquiry` link: the company that asked, which the enquiry list is searched for. */
  inquiryOf: string;
  ticketId: string;
  /** An `interviewPanel` link: the panel's own page. */
  panelId: string;
}

export const LINK_ID_KEYS = ['relationId', 'menteeId', 'projectId', 'conversationId', 'requisitionId', 'reportId', 'eventId', 'inquiryOf', 'ticketId', 'panelId'] as const;

export interface NotificationEventDef {
  /** Matches a key of `notifications.events` in src/i18n/dictionaries.ts. */
  readonly key: string;
  /** The in-app category switch on /account that silences this event. */
  readonly category: NotificationCategory;
  /**
   * The e-mail group its mail unsubscribes from. An `essential` group makes the
   * event mandatory on EVERY channel — see the MANDATORY note in router.ts.
   */
  readonly emailGroup: EmailGroupId;
  /** Channels used when the caller does not name any. */
  readonly defaultChannels: readonly NotificationChannel[];
  readonly delivery: NotificationDeliveryMode;
  /** Which deep link `notificationLink()` builds for the recipient's role. */
  readonly link: LinkKind;
  /** Placeholder names the dictionary template interpolates, exactly. */
  readonly params: readonly string[];
  /**
   * WHO MAY RECEIVE IT (#1944). The roles this event is written for, declared
   * here once instead of at each call site. The router SKIPS (`audience`) a
   * recipient whose role is not listed, whatever the caller passed — so a
   * hiring card that carries a candidate's name, or an internal approval, can
   * never land in front of the wrong kind of account by a call-site slip.
   * Absent = no role restriction (every event that predates the field).
   */
  readonly audience?: readonly NotificationRole[];
}

/** May a recipient of `role` be told this event? (The router's audience check, pure.) */
export function audienceAllows(def: Pick<NotificationEventDef, 'audience'>, role: NotificationRole): boolean {
  return !def.audience || def.audience.includes(role);
}

// ── Which events buzz a phone (#1715) ────────────────────────────────────────
// `push` in `defaultChannels` is a deliberate, per-event decision, not a default:
// a push interrupts somebody who closed the app. It goes only to events where
// waiting until the next visit costs the reader something —
//   • a meeting that starts, moved or was called off (they are about to travel
//     or sit in an empty room);
//   • an offer sent or answered, and a stage change of their own record (the
//     moments the whole programme exists for);
//   • the support team's reply (they asked and are waiting);
//   • an interview scheduled or cancelled;
//   • the security notices a person must act on now (a new device, a reused
//     sign-in token, a changed password, every session revoked).
// NEVER pushed: digests, weekly reports, analytics, newsletter issues, nudges,
// announcements' bulk copy and every `batched` event (the deadline and SLA
// reminders among them) — volume a digest may roll up, read when the reader
// chooses; scripts/test/notification-catalog.test.mjs pins that no event
// in a digest, report or newsletter group lists `push`. New messages push too
// (#1464, the channel people expect to interrupt them): their sends pin
// `channels: ['push']` from the message routes and pass the preview; a `thread`
// event collapses per thread in the tray (adapters/push.ts).

// ── The catalogue ────────────────────────────────────────────────────────────
// One entry per `notifications.events` key. Both directions are asserted by
// scripts/test/notification-catalog.test.mjs: a dictionary key with no entry
// here fails, an entry here with no dictionary key fails, and so does a
// placeholder mismatch — in all three locales.
export const NOTIFICATION_EVENTS = [
  // Mentor nudges and deadlines — cron-driven, batchable, task_reminders mail.
  { key: 'stale_mentee.noContact', category: 'interactions', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'mentee', params: ['menteeName'] },
  { key: 'deadline.stagePassed', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'relation', params: ['menteeName'] },
  // The escalation ladder's second rung (#1722): the org's administrators, once
  // a breach has stood `escalateAfterDays` without the stage moving. And the
  // all-clear they get when it does move — in-app only, it asks nothing of them.
  { key: 'deadline.slaEscalated', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'relation', params: ['menteeName', 'mentorName', 'days'] },
  { key: 'deadline.slaResolved', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['menteeName'] },
  // The owner's own follow-up date (#2563) — same category, group and job as
  // the stage deadline; a person-written date, not the SLA.
  { key: 'deadline.nextActionDue', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'relation', params: ['name'] },
  // The trial ladder (#2415, story #2392). Same category and group as the stage
  // deadline above, deliberately: both say "this record needs you before a
  // date", and somebody who muted one meant to mute both — which is why no new
  // category and no new preference key were added for trials.
  { key: 'trial.endingSoon', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'relation', params: ['company', 'days'] },
  // A won customer's contract ends today (#2841): one bell to the owner, in-app only — the
  // attention queue already carries the notice period every day before it.
  { key: 'contract.endsToday', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['company'] },
  // An expired trial's decision window closes in a week (#2843): one bell, in-app.
  { key: 'trial.decisionWindowClosing', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['company', 'date'] },
  { key: 'weekly_report_reminder.due', category: 'weeklyReports', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'weeklyReports', params: [] },
  // The document review chain (#1859): the owner hears the verdict and the expiry, the programme hears the expiry.
  { key: 'document.approved', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'ownDocuments', params: ['requirement'] },
  { key: 'document.rejected', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'ownDocuments', params: ['requirement', 'reason'] },
  { key: 'document.expired', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'ownDocuments', params: ['requirement'] },
  { key: 'document.expired.admin', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['owner', 'requirement'] },
  { key: 'missing_document.self', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'dashboard', params: ['requirement'] },
  { key: 'missing_document.mentor', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'relation', params: ['mentee', 'requirement'] },

  // Meetings. An invitation and its answer are meeting_invites; the recurring
  // nudge before a meeting is meeting_reminders — the split a reader actually
  // wants ("stop reminding me", not "stop inviting me").
  // The one neutral note to someone marked absent (#2014) — in-app only, no
  // score, sent once per record (MeetingAttendance.noShowNotifiedAt).
  { key: 'meeting.noShow', category: 'meetingReminders', emailGroup: 'meeting_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: [] },
  // Group sessions (#1856): the publish notice to the audience, a waitlist
  // promotion, a call-off and a move. In-app only — a seat change is a bell line.
  { key: 'event.published', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'event.promoted', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'event.cancelled', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'event.updated', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'event.placeChanged', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'event.hosting', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'event.reminder', category: 'meetingReminders', emailGroup: 'meeting_reminders', defaultChannels: ['inApp', 'push'], delivery: 'immediate', link: 'groupSession', params: ['title', 'when'] },
  // Meeting invite, reminder, move and call-off reach chat too (#1942): the
  // card carries the join link as a button and a move/cancel REWRITES the
  // earlier card (ChatCard.supersede). The mail for all of them is sent inline
  // by its own sender, so `email` is deliberately not a default channel here —
  // the router would otherwise send a second, generic mail.
  { key: 'meeting_reminder.startingSoon', category: 'meetingReminders', emailGroup: 'meeting_reminders', defaultChannels: ['inApp', 'chat', 'push'], delivery: 'immediate', link: 'dashboard', params: ['title', 'minutes', 'when'] },
  { key: 'meeting_reminder.seriesSoon', category: 'meetingReminders', emailGroup: 'meeting_reminders', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['title', 'project', 'when'] },
  { key: 'meeting_reminder.seriesTomorrow', category: 'meetingReminders', emailGroup: 'meeting_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'project', params: ['title', 'project', 'when'] },
  { key: 'meeting_request.new', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['from'] },
  { key: 'meeting_request.newGeneric', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'meeting_request.declined', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'meeting_request.accepted', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['topic'] },
  { key: 'meeting.started', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['organizer', 'title'] },
  { key: 'meeting.startedGeneric', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['title'] },
  { key: 'meeting.scheduled', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'chat'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'meeting.scheduledNoTime', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'chat'], delivery: 'immediate', link: 'dashboard', params: ['title'] },
  // A meeting that moved or was called off (#1982) — the mail is sent inline by
  // src/lib/meetingChangeNotices.ts, so the router is asked for in-app only.
  { key: 'meeting.rescheduled', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'chat', 'push'], delivery: 'immediate', link: 'dashboard', params: ['title', 'from', 'to'] },
  { key: 'meeting.cancelled', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'chat', 'push'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'meeting.cancelledReason', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp', 'chat', 'push'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when', 'reason'] },
  // An RSVP is the organizer's own bookkeeping: in-app only, no mail per answer.
  { key: 'rsvp.accepted', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title'] },
  { key: 'rsvp.declined', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title'] },
  // A decline that suggested another time (#1982); the counter sits in the organiser's requests list.
  { key: 'rsvp.counterProposed', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['title', 'when'] },
  { key: 'guestRsvp.accepted', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['guest', 'title'] },
  { key: 'guestRsvp.declined', category: 'meetingReminders', emailGroup: 'meeting_invites', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['guest', 'title'] },

  // Conversations: everything one human typed at another.
  { key: 'message.new', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'thread', params: ['from'] },
  { key: 'message.newGeneric', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'thread', params: [] },
  // Already delivered by mail by definition — an e-mail about an e-mail is noise.
  { key: 'message.newByEmail', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'push'], delivery: 'immediate', link: 'thread', params: [] },
  { key: 'question.asked', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'questions', params: ['from'] },
  { key: 'question.askedGeneric', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'questions', params: [] },
  { key: 'question.answered', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'questions', params: [] },
  // An admin changed the status of a report the person sent with the feedback
  // button, or wrote them a note (#3878). In-app only: the update mail is the
  // admin's explicit choice and needs the reporter's consent to contact; the
  // bell tells them in the app either way, and opens their own list
  // (/account/feedback), where the status and the note are.
  { key: 'support_report.updated', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'feedbackReport', params: [] },
  { key: 'support.new', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'supportQueue', params: ['from'] },
  { key: 'support.newGeneric', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'supportQueue', params: [] },
  { key: 'support.newMessage', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'supportQueue', params: ['from'] },
  { key: 'support.newMessageGeneric', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'supportQueue', params: [] },
  { key: 'support.replied', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'support', params: [] },
  { key: 'support.closed', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'support', params: [] },
  // Safeguarding (#2056): to the org's admins only, in-app only, no params — the
  // bell never says who wrote what; the queue behind its own route check does.
  { key: 'safeguarding.flagged', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'public_contact.message', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['name', 'email', 'preview'] },
  { key: 'signup.companyInquiry', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'inquiry', params: ['companyName', 'contactName'] },
  // Nobody answered for two days (src/lib/jobs/inquiryWaiting.ts): to the org's admins, once per enquiry.
  { key: 'inquiry.waiting', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'inquiryQueue', params: ['companyName', 'count'] },
  // The same for a company that signed itself up and nobody verified (same job).
  { key: 'signup.companyWaiting', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'employerQueue', params: ['companyName', 'count'] },
  // A company already on file wrote again: to whoever looks after it (src/lib/inquiryAttach.ts).
  { key: 'company.inquiryAgain', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['companyName'] },
  // The sender of a website request picked a call (src/lib/inquiryCall.ts): booked on the
  // owner's lead, or asked for where an admin still has to arrange it.
  { key: 'company.callBooked', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['companyName', 'when'] },
  { key: 'company.callAsked', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['companyName', 'when'] },
  // An employer signed itself up and waits, PENDING, for an admin (#1865).
  { key: 'signup.companySelf', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'employerQueue', params: ['companyName', 'domain'] },
  // New leads a pull connector imported in one run (docs/integrations/klaviyo.md):
  // to the lead owner, in-app only, a count — never a name.
  { key: 'integration.newLeads', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['count', 'provider'] },

  // Pipeline: where a candidate stands, and what came of it.
  // Stage automation (#1703): an admin's rule told the relation's own people.
  // In-app only — the rule's mail action is a separate, catalogued template.
  { key: 'automation.stageReached', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['name', 'stage'] },
  { key: 'automation.stageReachedSelf', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['stage'] },
  { key: 'automation.documentRequired', category: 'documents', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['document'] },
  // An admin-authored nudge (#1684). In-app copy of the rule's own text; the
  // mail is the evaluator's, sent through the one mail door under 'nudge'.
  { key: 'nudge.message', category: 'interactions', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['text'] },
  { key: 'stage.changed', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['from', 'to'] },
  { key: 'outcome.noMatch', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'outcome.placedElsewhere', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // A prompt to the mentor to write the message themselves — no mail; the point
  // is the draft waiting in the app.
  { key: 'outcome.needsMessage', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['name'] },
  { key: 'offer_sent.new', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['position'], audience: ['MENTEE'] },
  { key: 'offer_sent.reminder', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['position', 'date'], audience: ['MENTEE'] },
  { key: 'offer_accepted.admin', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'mentee', params: ['menteeName', 'position'], audience: ['ADMIN'] },
  { key: 'offer_declined.admin', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'mentee', params: ['menteeName', 'position'], audience: ['ADMIN'] },
  // The hiring loop's offer events for the other two parties (#1944): the
  // mentee's mentor hears that an offer went out, and the offering company's
  // seats that may see the candidate hear the answer. In-app — chat rides
  // along for anyone with a confirmed identity; their mail stays the admin's.
  { key: 'offer_sent.mentor', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['menteeName', 'position'], audience: ['MENTOR'] },
  { key: 'offer_accepted.company', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['menteeName', 'position'], audience: ['COMPANY'] },
  { key: 'offer_declined.company', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['menteeName', 'position'], audience: ['COMPANY'] },
  { key: 'offer_expired.company', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['menteeName', 'position'], audience: ['COMPANY'] },
  // A mentee applied through the job board (#1832): the company's users and the mentee's mentor hear it.
  { key: 'job_application.received', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['candidate', 'role'], audience: ['COMPANY', 'MENTOR', 'ADMIN'] },
  { key: 'job_application.mentee_applied', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'mentee', params: ['candidate', 'role'], audience: ['MENTOR', 'ADMIN'] },
  { key: 'offer_expired.admin', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'mentee', params: ['menteeName', 'position'], audience: ['ADMIN'] },
  // The candidate could decide until last night, and their mentor helps with what comes next.
  { key: 'offer_expired.mentee', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['position'], audience: ['MENTEE'] },
  { key: 'offer_expired.mentor', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['menteeName', 'position'], audience: ['MENTOR'] },
  // An offer taken back before it was answered: everybody but the one who did it.
  { key: 'offer_withdrawn.mentee', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['position'], audience: ['MENTEE'] },
  { key: 'offer_withdrawn.mentor', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['menteeName', 'position'], audience: ['MENTOR'] },
  { key: 'offer_withdrawn.admin', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'mentee', params: ['menteeName', 'position'], audience: ['ADMIN'] },
  { key: 'offer_withdrawn.company', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['menteeName', 'position'], audience: ['COMPANY'] },
  { key: 'company_interest.mentee', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'company_interest.interested', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'mentee', params: ['company', 'mentee'] },
  { key: 'company_interest.shortlisted', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'mentee', params: ['company', 'mentee'] },
  { key: 'company_interest.passed', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'mentee', params: ['company', 'mentee'] },
  { key: 'company_interest.generic', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'mentee', params: ['mentee'] },
  // Company → candidate message requests (#1840): in-app only — a mentor's
  // queue, the candidate's new channel, and the company's answer (never why).
  { key: 'outreach.requested', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'messages', params: ['company', 'name'] },
  { key: 'outreach.approvedCandidate', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'thread', params: ['company'] },
  { key: 'outreach.approvedCompany', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'thread', params: ['name'] },
  { key: 'outreach.declinedCompany', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  { key: 'outreach.revokedCompany', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['name'] },

  // Employer verification (#1865): the admin's decision, told to the company's
  // users in-app and by mail — with the reason on a refusal, because
  // "rejected" without one is not actionable.
  { key: 'company.verification.approved', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['company'] },
  { key: 'company.verification.rejected', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['company', 'reason'] },
  { key: 'company.verification.suspended', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['company', 'reason'] },

  // The mentorship relationship itself.
  { key: 'mentorship_request.new', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['from'] },
  { key: 'mentorship_request.newGeneric', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.approved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.rejected', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // Request expiry (#1775, src/lib/requestExpiry.ts): ONE nudge to whoever holds
  // the request on day 7, the mentee told on expiry, and an admin's cancellation
  // with its reason. In-app, like every other step of the request lifecycle.
  { key: 'mentorship_request.nudge', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'mentorshipRequests', params: ['from'] },
  { key: 'mentorship_request.expired', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.cancelled', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['reason'] },
  // The pairing DM (#1946): chat only, beside the unchanged bell and mail of
  // the two `…Assigned` events below, to whoever linked a chat identity. Each
  // side reads only what the app already shows them about the other person.
  { key: 'mentorship.matched.mentee', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['chat'], delivery: 'immediate', link: 'thread', params: ['name'] },
  { key: 'mentorship.matched.mentor', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['chat'], delivery: 'immediate', link: 'thread', params: ['name', 'skills'] },
  // The "still interested?" check-in on chat (#1946): the SAME nudge as the
  // mail (sendDormantCheckIns), one of the person's two, sent on chat INSTEAD
  // of the mail when they linked one — never in addition. `announcements` is
  // the group whose switch silences the mail, so it silences this too.
  { key: 'dormant.checkIn.first', category: 'announcements', emailGroup: 'announcements', defaultChannels: ['chat'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'dormant.checkIn.final', category: 'announcements', emailGroup: 'announcements', defaultChannels: ['chat'], delivery: 'immediate', link: 'dashboard', params: [] },
  // The three digest mails (#1711): pre-rendered by their senders and sent on
  // the e-mail channel only. 'immediate' because a digest IS the roll-up.
  { key: 'digest.mentorWeekly', category: 'digest', emailGroup: 'digests', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'digest.activity', category: 'digest', emailGroup: 'digests', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'digest.overdueTodos', category: 'digest', emailGroup: 'digests', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.mentorAssigned', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['mentorName'] },
  { key: 'mentorship_request.menteeAssigned', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'mentee', params: ['menteeName'] },
  // Mentor Offers (#1809). The mentee's two (the offer, the one reminder) are
  // sent by src/lib/mentorOffers.ts only to someone who opted in; their mail
  // goes inline under the 'mentor-offer' category, so these entries are in-app.
  { key: 'mentor_offer.new', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['mentorName'] },
  { key: 'mentor_offer.reminder', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['mentorName'] },
  { key: 'mentor_offer.accepted', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['menteeName'] },
  { key: 'mentor_offer.declined', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['menteeName'] },
  // The agreed end of a pairing (#1786, src/lib/relationEndingSweep.ts): ONE
  // ending-soon notice per end date to both sides, and the extension. The
  // ending-soon mail goes inline under the 'relation-ending' category.
  { key: 'mentorship.ending_soon', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name', 'date'] },
  { key: 'mentorship.extended', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name', 'date'] },
  { key: 'mentorship.connected', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: ['name'] },
  { key: 'application.received', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // The post-meeting card (#1953): a meeting that took place was logged with
  // the placeholder note; its mentor is offered "Add notes" in chat, which edits
  // that row through the app's own edit path. Chat only — the app already shows
  // the row with its "add what was discussed" placeholder.
  { key: 'meeting.logPrompt', category: 'interactions', emailGroup: 'task_reminders', defaultChannels: ['chat'], delivery: 'immediate', link: 'relation', params: ['title'] },
  { key: 'interaction.logged', category: 'interactions', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: [] },
  { key: 'interview.assigned', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'interviewPanel', params: ['name'] },
  { key: 'interview.assignedBlind', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'interviewPanel', params: [] },
  // Asked for by whoever runs the panel, once a day at most; names nobody, because blind review is still on for the reader.
  { key: 'interview.moved', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'interviewPanel', params: ['when'] },
  { key: 'interview.calledOff', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'interviewPanel', params: ['when'] },
  // Taken off the roster: the panel is closed to them, so the line leads home.
  { key: 'interview.unassigned', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'interview.scoreMissing', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'interviewPanel', params: [] },
  { key: 'interview.panelComplete', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: [], audience: ['ADMIN', 'MENTOR', 'COMPANY'] },
  // The outcome of a closed panel, told to the company — the decision only, never a score (#1846).
  // In-app (and chat, #1944) — the channels these sends have always used; no mail.
  { key: 'interview_panel.outcome.advance', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['title'], audience: ['COMPANY'] },
  { key: 'interview_panel.outcome.offer', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['title'], audience: ['COMPANY'] },
  { key: 'interview_panel.outcome.reject', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['title'], audience: ['COMPANY'] },
  // A survey campaign's invitation, on chat (#1953). The invitation MAIL is
  // sent by the campaign itself (src/lib/surveyCampaigns.ts); this is the same
  // invitation offered where the person already is — chat only, to people with
  // a confirmed chat identity who have not switched survey mail off.
  { key: 'survey.invited', category: 'mentorship', emailGroup: 'surveys', defaultChannels: ['chat'], delivery: 'immediate', link: 'dashboard', params: [] },
  // A company asked to interview one of the mentor's mentees (#1949). In-app and
  // chat only — the chat card carries Approve/Decline; there is no mail for it.
  { key: 'interview_request.received', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email', 'chat'], delivery: 'immediate', link: 'dashboard', params: ['menteeName'], audience: ['MENTOR', 'ADMIN'] },
  { key: 'interview_request.approved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: [], audience: ['MENTEE', 'COMPANY'] },
  { key: 'interview_request.declined', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'requisition', params: ['reasonCode'], audience: ['COMPANY'] },
  // The confirmed interview time, on the recipient's own clock (#1844); the cancellation of it.
  { key: 'interview_request.scheduled', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'interviewRequest', params: ['title', 'when'], audience: ['MENTEE', 'MENTOR', 'COMPANY', 'ADMIN'] },
  { key: 'interview_request.moved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'interviewRequest', params: ['title', 'when'], audience: ['COMPANY'] },
  { key: 'interview_request.cancelled', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'interviewRequest', params: ['title'], audience: ['MENTEE', 'MENTOR', 'COMPANY', 'ADMIN'] },
  { key: 'affiliate_application.new', category: 'messages', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // A partner's customers whose commission window ends soon (#3556): one mail per
  // partner and run, sent with the copy src/lib/affiliateWindowNoticeMail.ts builds.
  { key: 'affiliate.windowEnding', category: 'deadlines', emailGroup: 'task_reminders', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'dashboard', params: ['count'] },
  // A recorded payout, told to the partner it paid (src/lib/affiliatePayoutNotice.ts).
  { key: 'affiliate.payoutRecorded', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['amount'] },
  // An admin asks a partner to transfer refunded commission back (src/lib/affiliateRepaymentNotice.ts).
  { key: 'affiliate.repaymentRequested', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['amount', 'due'] },
  { key: 'mentor_application.new', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // Nobody opened it for two days (src/lib/jobs/inquiryWaiting.ts): to the org's admins.
  { key: 'mentor_application.waiting', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'mentorApplicationQueue', params: ['name', 'count'] },
  { key: 'mentor_application.approved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // Plan-change requests (#1743): to the operators of the org's world, and the
  // answer back to the requesting admin. In-app only — the operator queue and
  // the billing screen are where the request lives.
  { key: 'plan_change.requested', category: 'announcements', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'planQueue', params: ['org', 'plan'] },
  { key: 'plan_change.applied', category: 'announcements', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'billing', params: ['plan'] },
  { key: 'plan_change.rejected', category: 'announcements', emailGroup: 'direct_messages', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'billing', params: ['plan'] },
  // A public application held at the plan's active-pair cap (#1745): the
  // applicant is told only that the programme is full, the org's admins are
  // told why, at most once a day each (src/lib/planGateNotify.ts).
  { key: 'plan_limit.application_held', category: 'announcements', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'billing', params: ['limit'] },
  // The same for a project a mentee could not create at the project cap (#3270).
  { key: 'plan_limit.project_held', category: 'announcements', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'billing', params: ['limit'] },
  // Whoever opened an expired invitation asked for a new link (/api/invite/renewal).
  { key: 'invitation.renewalAsked', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'expiredInvitations', params: ['name'] },
  { key: 'signup.pendingApproval', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'signupQueue', params: ['name'] },
  // An admin let the person in: the mail the sign-in page promised (src/lib/accountOpened.ts).
  { key: 'signup.approved', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // Nobody let them in for two days (src/lib/jobs/inquiryWaiting.ts): to the org's admins.
  { key: 'signup.approvalWaiting', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'signupQueue', params: ['name', 'count'] },
  { key: 'signup.new', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // A referral partner submitted a candidate on /source. Nobody else learns of
  // it: the candidate has no account to sign in with and no mentor yet.
  { key: 'source.menteeSubmitted', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name', 'source'] },
  // An operational anomaly rather than news: somebody registered through an
  // invitation that pre-linked a candidate who already has an active mentor,
  // so no mentorship was created and an admin has to decide what should have
  // happened. In-app only, matching what the send site does today (#419) —
  // mailing every admin about a link that did not happen is not the fix.
  // The same anomaly with another cause: whoever the invitation names has left
  // or paused since, so the newcomer has nobody until an admin assigns them.
  { key: 'mentorship.autoLinkUnavailable', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  { key: 'mentorship.autoLinkSkipped', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },

  // Re-match (#1801) and the one-step mentor transfer (#2289). Both end one
  // pairing and open another, so every message here is read by somebody whose
  // relation has just changed under them — which is why each one links to the
  // role root rather than to a relation or mentee page: the row the recipient
  // used to have access to is exactly the row that is now closed or reassigned.
  //
  // NEVER THE REASON. `rematchReason`/`rematchNote` and the admin's transfer
  // note carry a candid account of why a pairing did not work, and the outgoing
  // mentor is the person it is about. The templates say the mentorship ended and
  // nothing more; no entry below declares a reason placeholder, and adding one
  // would fail the parity test rather than quietly leak it.
  { key: 'mentorship_request.rematch', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['from'] },
  { key: 'mentorship_request.rematchGeneric', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.rematchApproved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.rematchRejected', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'mentorship_request.rematchMentorNotice', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['menteeName'] },
  { key: 'mentorship.mentorChanged', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['mentorName'] },
  // A sales rep (or an admin) handed a lead to a colleague from the board's rep
  // strip (src/lib/leadHandoff.ts). The bell is the send site's notify() (its
  // exact /sales/leads link); the mail (#3871) is this event with channels
  // ['email'] and the mail the site rendered, so the default stays in-app.
  { key: 'lead.handedOff', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['menteeName', 'from', 'action'] },
  // A colleague's note on a lead the recipient owns (#3978): the bell is the
  // note's notify() with the exact /sales/leads link; the mail is this event
  // with channels ['email'] and the mail the site rendered (sendLeadNoteEmail).
  { key: 'lead.noteAdded', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['menteeName', 'from'] },
  { key: 'mentorship.reassignedAway', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['menteeName'] },
  // A pairing paused, resumed, ended or reopened through the lifecycle endpoint
  // (#1770). In-app only: the send site notifies the pair with `notify()` and
  // mails nobody. `name` is the OTHER participant; the reason is never a param.
  { key: 'relation.lifecycle_paused', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  { key: 'relation.lifecycle_resumed', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  { key: 'relation.lifecycle_ended', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  { key: 'relation.lifecycle_reopened', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // In-app ONLY, and that is the send site's deliberate choice rather than an
  // omission: a corrected mis-assignment never was a mentorship, so there is no
  // ending to mail anybody about (src/lib/mentorTransfer.ts). Its sibling
  // `reassignedAway` — a real transfer — does mail, reusing the re-match notice.
  { key: 'mentorship.assignmentCorrected', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['menteeName'] },
  // The batch shape of the two rows above (#2439, POST /api/admin/candidates/bulk).
  // A portfolio hand-over names ONE incoming mentor on up to 200 rows and
  // usually drains one outgoing mentor, so the per-row notices would reach the
  // same person 200 times — the storm the sibling advanceStage branch keeps a
  // `notifiedMentees` set to prevent. The bulk caller suppresses them and sends
  // exactly one of these per mentor, carrying the count instead of a name.
  // In-app ONLY, and deliberately: the whole point is that the mailbox does not
  // receive the batch (the per-row e-mail is suppressed with the notice).
  { key: 'mentorship.bulkAssigned', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'dashboard', params: ['count'] },
  { key: 'mentorship.bulkReassignedAway', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'dashboard', params: ['count'] },

  // Goals, evaluations, and the projects they hang off.
  { key: 'certificate.issued', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'certificate', params: [] },
  { key: 'kudo.received', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: ['from'] },
  { key: 'goal.assigned', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: ['title'] },
  { key: 'goal.stepAssigned', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['title', 'goal'] },
  { key: 'goal.completed', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: ['title'] },
  { key: 'evaluation.added', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: [] },
  // Evaluation due reminders to the mentor (#1891): at most two per evaluation;
  // the mail goes in the existing `goals-evaluation` category (src/lib/evaluationDue.ts).
  { key: 'evaluation.dueInterim', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: ['menteeName'] },
  { key: 'evaluation.dueFinal', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: ['menteeName'] },
  // The kickoff prompt to read the mentoring agreement (#1792) — in-app, a prompt not a gate.
  { key: 'agreement.review', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'relation', params: [] },
  // An admin asks those who have not accepted the version in force, once a day at most (src/lib/agreementReminder.ts).
  { key: 'agreement.remind', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'relation', params: ['count'] },
  // An admin asks those who left the programme's own profile questions open, once a day at most (src/lib/forms/answerReminder.ts).
  { key: 'form.remind', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'ownQuestions', params: [] },
  // Program journey steps (#1852): in-app only — the daily sweep delivers each
  // step to the pair once, under the recipient's `mentorship` preference
  // (src/lib/programJourney.ts). No mail: #1703's automation engine owns that.
  { key: 'programStep.nudge', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'relation', params: ['title'] },
  { key: 'programStep.todo', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'relation', params: ['title'] },
  { key: 'programStep.content', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'relation', params: ['title'] },
  { key: 'programStep.agenda', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'relation', params: ['title'] },
  { key: 'programStep.groupSession', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'relation', params: ['title'] },
  { key: 'testimonial.approvalRequested', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'testimonialApproval', params: [] },
  { key: 'testimonial.declined', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'project.goalAssigned', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['title'] },
  { key: 'project.newGoal', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'project', params: ['project', 'title'] },
  { key: 'project.newGoals', category: 'goalsEvaluations', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'batched', link: 'project', params: ['count', 'project'] },
  { key: 'project.newTodo', category: 'goalsEvaluations', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'project', params: ['title'] },
  { key: 'project.newTodos', category: 'goalsEvaluations', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'batched', link: 'project', params: ['count'] },
  { key: 'project.todoDue', category: 'goalsEvaluations', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'todos', params: ['title'] },
  { key: 'project.todosDue', category: 'goalsEvaluations', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'todos', params: ['count'] },
  { key: 'project.joinRequested', category: 'mentorship', emailGroup: 'inbound_requests', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['from', 'project'] },
  { key: 'project.joinApproved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['project'] },
  { key: 'project.joinRejected', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['project'] },
  { key: 'project.memberAdded', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['project'] },
  { key: 'project.memberRemoved', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['project'] },
  { key: 'project.ownerAssigned', category: 'mentorship', emailGroup: 'mentorship_lifecycle', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'project', params: ['project'] },
  { key: 'requisition.ownerAssigned', category: 'stageUpdates', emailGroup: 'pipeline_updates', defaultChannels: ['inApp'], delivery: 'immediate', link: 'requisition', params: ['title'], audience: ['COMPANY'] },
  { key: 'weekly_report_review.approved', category: 'weeklyReports', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'weeklyReports', params: [] },
  // The mentor's half (#4198): a handed-in report waits for them.
  { key: 'weekly_report_review.submitted', category: 'weeklyReports', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'weeklyReports', params: ['menteeName'] },
  { key: 'weekly_report_review.changes', category: 'weeklyReports', emailGroup: 'task_reminders', defaultChannels: ['inApp'], delivery: 'immediate', link: 'weeklyReports', params: [] },

  // Round-ups and admin-facing counters: in-app only, batchable by nature.
  { key: 'retention.adminSummary', category: 'digest', emailGroup: 'reports_analytics', defaultChannels: ['inApp'], delivery: 'batched', link: 'dashboard', params: ['count'] },
  { key: 're_engagement.adminSummary', category: 'digest', emailGroup: 'reports_analytics', defaultChannels: ['inApp'], delivery: 'batched', link: 'dashboard', params: ['count'] },
  { key: 'duplicate.suspected', category: 'digest', emailGroup: 'digests', defaultChannels: ['inApp'], delivery: 'batched', link: 'dashboard', params: ['name'] },
  { key: 'need_match.newCandidate', category: 'digest', emailGroup: 'opportunities', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'dashboard', params: ['candidateName'] },
  { key: 're_engagement.due', category: 'announcements', emailGroup: 'announcements', defaultChannels: ['inApp', 'email'], delivery: 'batched', link: 'dashboard', params: [] },

  // Account and security. Every entry below sits in an `essential` e-mail
  // group, which is what makes it MANDATORY on every channel (see router.ts): a
  // person is told that an administrator entered their account whatever their
  // preferences say, because that is a disclosure, not a notification.
  { key: 'retention.confirm', category: 'deadlines', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'impersonation.accessed', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'impersonation.accessedWithReason', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['reason'] },
  { key: 'security.passwordResetStarted', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.adminSignedOutAll', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.accountUnlocked', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // An admin cleared somebody's second factor (#1543). It carries `admin`
  // because the owner's question is not "did this happen" but "who did it" —
  // an insider reset the owner cannot name is one they cannot dispute.
  { key: 'security.twoFactorReset', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['admin'] },
  // Enforced SSO's break-glass exemption (#1950). A disclosure like the rest of
  // this block: the holder is the tenant's password back door, and an exemption
  // its holder never heard about is the kind that is still there a year later.
  { key: 'security.ssoExemptGranted', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.ssoExemptRevoked', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // Somebody got past the second factor without the authenticator (#1542).
  // `immediate` and in an essential group for the same reason as the
  // impersonation rows above: it is a disclosure, not a notification. If the
  // person reading it did not do it, the printed codes are in someone else's
  // hands and every minute counts.
  { key: 'security.recoveryCodeUsed', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['remaining'] },
  // Security notices (#1717) — src/lib/securityNotices.ts is their one sender.
  // Each is a disclosure like the rows above: the reader may be the victim, so
  // the mail goes through the essential group whatever the preferences say.
  // `newDevice` is a sign-in from a browser the account has not used before
  // (rule in signInDeviceRule.ts); `deviceTokenReuse` a replayed remember-me
  // cookie (trustedDevice.ts). `sessionsRevoked` is the owner's own "sign out
  // of all devices"; the admin-pressed one is `adminSignedOutAll` above.
  { key: 'security.newDevice', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: ['device'] },
  { key: 'security.deviceTokenReuse', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.passwordChanged', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.emailChanged', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: ['email'] },
  { key: 'security.twoFactorEnabled', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.twoFactorDisabled', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.recoveryCodesRegenerated', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.payoutDetailsChanged', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'security.sessionsRevoked', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email', 'push'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'role_changed.toMentor', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'role_changed.toMentee', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp', 'email'], delivery: 'immediate', link: 'dashboard', params: [] },
  // An admin tier change (#1579) signs the person out everywhere; this tells
  // them why when they are back. No params: the new tier is on their screen.
  { key: 'admin_tier.changed', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: [] },
  { key: 'admin_scope.granted', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['inApp'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // Account mails (#3399): invitation, password reset and e-mail verification.
  // They are NEVER published through notifyEvent() — each has its own sender in
  // emailService.ts, because the mail carries a one-time token. They are here
  // so the template editor can change their wording; the token link itself is
  // drawn by renderNotificationEmail() and is not a merge tag.
  { key: 'account.invitation', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: ['role'] },
  { key: 'account.passwordReset', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  { key: 'account.verification', category: 'announcements', emailGroup: 'account_security', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: ['name'] },
  // Mails whose body the call site still renders itself (#1711, batch 2): the
  // router decides and records them, the site's copy is sent as-is. E-mail only
  // by default — none of them ever raised a bell row.
  { key: 'meeting.feedbackAsk', category: 'interactions', emailGroup: 'task_reminders', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: ['title'] },
  { key: 'relation_health.digest', category: 'digest', emailGroup: 'reports_analytics', defaultChannels: ['email'], delivery: 'immediate', link: 'dashboard', params: ['count'] },
  { key: 'mentor.directEmail', category: 'messages', emailGroup: 'direct_messages', defaultChannels: ['email'], delivery: 'immediate', link: 'relation', params: ['from'] },
] as const satisfies readonly NotificationEventDef[];

export type NotificationEventKey = (typeof NOTIFICATION_EVENTS)[number]['key'];

export const NOTIFICATION_EVENT_KEYS: readonly NotificationEventKey[] =
  NOTIFICATION_EVENTS.map((e) => e.key);

type EventFor<K extends NotificationEventKey> = Extract<
  (typeof NOTIFICATION_EVENTS)[number],
  { key: K }
>;

/** The placeholder names this event's dictionary template interpolates. */
export type EventParamName<K extends NotificationEventKey> = EventFor<K>['params'][number];

/**
 * What a caller must hand `notifyEvent()`: every placeholder the template
 * interpolates, plus optionally the ids the deep link is built from. A missing
 * placeholder is a compile error — which is the whole point of the catalogue.
 */
export type EventPayload<K extends NotificationEventKey> = {
  [P in EventParamName<K>]: string | number;
} & Partial<NotificationLinkIds>;

const BY_KEY = new Map<string, NotificationEventDef>(NOTIFICATION_EVENTS.map((e) => [e.key, e]));

// A duplicate key would make "which entry governs this event?" unanswerable and
// would silently shadow one of the two. Fail at import, like emailGroups.ts.
if (BY_KEY.size !== NOTIFICATION_EVENTS.length) {
  const seen = new Set<string>();
  const dupes = NOTIFICATION_EVENTS.map((e) => e.key).filter((k) => {
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
  throw new Error(
    `notifications/catalog: duplicate event key(s): ${[...new Set(dupes)].join(', ')}`
  );
}

export function isNotificationEventKey(v: unknown): v is NotificationEventKey {
  return typeof v === 'string' && BY_KEY.has(v);
}

/** `null` rather than a throw: the router degrades, it never breaks a caller. */
export function eventDef(key: string): NotificationEventDef | null {
  return BY_KEY.get(key) ?? null;
}

/**
 * The runtime half of the payload contract, for values the types cannot see —
 * a payload rebuilt from a JSON job row, or handed in by a JavaScript call
 * site. Returns the placeholder names that are missing or not renderable
 * (`interpolate()` only substitutes strings and numbers).
 */
export function validateEventPayload(
  key: string,
  payload: unknown
): { ok: boolean; missing: string[] } {
  const def = BY_KEY.get(key);
  if (!def) return { ok: false, missing: [] };
  const values =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const missing = def.params.filter((p) => {
    const v = values[p];
    return typeof v !== 'string' && typeof v !== 'number';
  });
  return { ok: missing.length === 0, missing };
}
