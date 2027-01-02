import type { VerticalCapability } from '@/lib/verticals';
import { salesRecordLink } from '@/lib/salesSurface';
import { inquiryHref } from '@/lib/adminNoticeLinks';
import { PORTAL_LINKS } from '@/lib/portalLinks';
import { ADMIN_SUPPORT_PATH, adminTicketHref } from '@/lib/supportPushRule';

export type NotificationRole = 'ADMIN' | 'MENTOR' | 'MENTEE' | 'COMPANY' | 'SOURCE' | 'AFFILIATE';

export type LinkKind =
  | 'relation'
  | 'thread'
  | 'mentee'
  | 'support'
  // The admins' support queue (#4525); `support` is the requester's own thread.
  | 'supportQueue'
  // Employers that registered themselves and wait for a check (#1865).
  | 'employerQueue'
  | 'inquiryQueue'
  // One enquiry, answered already or not.
  | 'inquiry'
  | 'mentorApplicationQueue'
  | 'signupQueue'
  // Mentorship requests waiting for a decision: the named mentor's, or the admins'.
  | 'mentorshipRequests'
  // The owner's own documents: only a mentee has a page for them.
  | 'ownDocuments'
  | 'ownQuestions'
  // Invitations that ran out, where whoever sent them resends one.
  | 'expiredInvitations'
  | 'planQueue'
  | 'messages'
  | 'billing'
  | 'project'
  // The person's own to-do list, the same page for every role that has one.
  | 'todos'
  | 'dashboard'
  // The weekly reports of a pair (#4198): the mentee's panel, or the mentor's tab.
  | 'weeklyReports'
  // The questions of a pair: the mentee's panel, the mentor's page of the mentee, the thread for anybody else.
  | 'questions'
  // The mentee's certificate card, and the page where an author approves a quote.
  | 'certificate'
  | 'testimonialApproval'
  // A hiring role (#1944): the applicant board for the company that owns it,
  // the requisition record for an admin, the role's root for everybody else.
  | 'requisition'
  // A report the person sent with the feedback button (#3878): their own list,
  // scrolled to the report — the same page for every role.
  | 'feedbackReport'
  // A group session (#4222): its card on the reader's own sessions page.
  | 'groupSession'
  // One interview panel: the same page for every interviewer.
  | 'interviewPanel'
  // An interview a company asked for: the role for the company, the calendar for the mentor.
  | 'interviewRequest';

type LinkIds = {
  relationId?: string;
  menteeId?: string;
  projectId?: string;
  conversationId?: string;
  requisitionId?: string;
  reportId?: string;
  eventId?: string;
  panelId?: string;
  /** The company that asked: an enquiry has no page of its own, the list finds it by name. */
  inquiryOf?: string;
  ticketId?: string;
};

const ROOTS: Record<NotificationRole, string> = {
  ADMIN: '/admin',
  MENTOR: '/mentor',
  MENTEE: '/portal',
  COMPANY: '/company',
  SOURCE: '/source',
  // The partner portal (docs/affiliate-module.md).
  AFFILIATE: '/affiliate',
};

function validId(value?: string): string | null {
  return value && /^[A-Za-z0-9_-]+$/.test(value) ? value : null;
}

/**
 * `capabilities` is the RECIPIENT's vertical (optional; omitted = the full
 * product, i.e. today's links). A MENTOR whose vertical has the sales surface
 * (#2580) is a sales rep: their record is `/sales/leads/<id>`, not a mentor
 * page they cannot open — the mentor shell would bounce them to the dashboard
 * and lose which record the reminder was about.
 */
export function notificationLink(
  role: NotificationRole,
  kind: LinkKind,
  ids: LinkIds,
  opts?: { capabilities?: readonly VerticalCapability[] },
): string {
  const root = ROOTS[role] ?? '/';
  const relationId = validId(ids.relationId);
  const menteeId = validId(ids.menteeId);
  const projectId = validId(ids.projectId);

  if (opts?.capabilities && (kind === 'relation' || kind === 'mentee' || kind === 'dashboard')) {
    const sales = salesRecordLink(role, opts.capabilities, kind === 'dashboard' ? null : relationId);
    if (sales) return sales;
  }

  if (kind === 'dashboard') return root;
  if (kind === 'todos') return '/todos';
  if (kind === 'feedbackReport') {
    const reportId = validId(ids.reportId);
    return reportId ? `/account/feedback#report-${reportId}` : '/account/feedback';
  }
  if (kind === 'groupSession') {
    const eventId = validId(ids.eventId);
    return eventId && (role === 'MENTEE' || role === 'MENTOR' || role === 'ADMIN') ? `${root}/events?event=${eventId}` : root;
  }
  if (kind === 'interviewRequest') {
    if (role === 'ADMIN') return '/admin/interview-requests';
    if (role === 'MENTOR') return '/mentor/meetings';
    const requisitionId = validId(ids.requisitionId);
    return role === 'COMPANY' && requisitionId ? `/company/requisitions/${requisitionId}` : root;
  }
  if (kind === 'interviewPanel') {
    const panelId = validId(ids.panelId);
    return panelId ? `/interviews/${panelId}` : '/interviews';
  }
  if (kind === 'weeklyReports') {
    if (role === 'MENTEE') return PORTAL_LINKS.weeklyReports;
    if (role === 'MENTOR' && relationId) return `/mentor/mentees/${relationId}?tab=reports`;
    return root;
  }
  if (kind === 'questions') {
    if (role === 'MENTEE') return PORTAL_LINKS.questions;
    if (!relationId) return root;
    return role === 'MENTOR' ? `/mentor/mentees/${relationId}` : `/messages/${relationId}`;
  }
  if (kind === 'certificate') return role === 'MENTEE' ? PORTAL_LINKS.certificate : root;
  if (kind === 'testimonialApproval') return '/testimonials/approve';
  if (kind === 'support') return '/messages/support';
  if (kind === 'supportQueue') {
    const ticketId = validId(ids.ticketId);
    return role !== 'ADMIN' ? '/messages/support' : ticketId ? adminTicketHref(ticketId) : ADMIN_SUPPORT_PATH;
  }
  if (kind === 'inquiryQueue') return role === 'ADMIN' ? '/admin/company-inquiries' : root;
  if (kind === 'inquiry') return role !== 'ADMIN' ? root : ids.inquiryOf ? inquiryHref(ids.inquiryOf) : '/admin/company-inquiries';
  if (kind === 'messages') return '/messages';
  if (kind === 'planQueue') return role === 'ADMIN' ? '/admin/plan-requests' : root;
  if (kind === 'billing') return role === 'ADMIN' ? '/admin/billing' : root;
  if (kind === 'signupQueue') return role === 'ADMIN' ? '/admin/users?view=WAITING' : root;
  if (kind === 'expiredInvitations') return role === 'ADMIN' ? '/admin/invitations?status=expired' : role === 'MENTOR' ? '/mentor/invite' : root;
  if (kind === 'ownDocuments') return role === 'MENTEE' ? '/portal/profile#documents' : root;
  if (kind === 'ownQuestions') return role === 'MENTEE' ? '/portal/profile' : role === 'MENTOR' ? '/mentor/profile' : root;
  if (kind === 'mentorshipRequests') return role === 'ADMIN' ? '/admin/mentorship' : role === 'MENTOR' ? '/mentor/applications' : root;
  if (kind === 'mentorApplicationQueue') return role === 'ADMIN' ? '/admin/mentor-applications' : root;
  if (kind === 'employerQueue') return role === 'ADMIN' ? '/admin/companies?verification=PENDING' : root;
  if (kind === 'project') return projectId ? `/projects/${projectId}` : root;
  if (kind === 'requisition') {
    const requisitionId = validId(ids.requisitionId);
    if (requisitionId && role === 'COMPANY') return `/company/requisitions/${requisitionId}`;
    if (requisitionId && role === 'ADMIN') return `/admin/requisitions/${requisitionId}`;
    return root;
  }
  if (kind === 'thread') {
    const conversationId = validId(ids.conversationId);
    if (conversationId) return `/messages/c/${conversationId}`;
    return relationId ? `/messages/${relationId}` : root;
  }

  if (kind === 'relation' || kind === 'mentee') {
    if (role === 'MENTOR') return relationId ? `/mentor/mentees/${relationId}` : root;
    if (role === 'ADMIN') return menteeId ? `/admin/candidates/${menteeId}` : root;
    if (role === 'MENTEE') return '/portal';
  }

  return root;
}
