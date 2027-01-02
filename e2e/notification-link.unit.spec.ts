import { test, expect } from '@playwright/test';
import { accountHref, documentOwnerHref, inquiryHref } from '@/lib/adminNoticeLinks';
import {
  notificationLink,
  type LinkKind,
  type NotificationRole,
} from '@/lib/notificationLink';

const roles = ['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY', 'SOURCE', 'AFFILIATE'] as const satisfies readonly NotificationRole[];
const kinds = ['relation', 'thread', 'mentee', 'support', 'project', 'dashboard', 'requisition', 'feedbackReport', 'questions', 'certificate', 'testimonialApproval'] as const satisfies readonly LinkKind[];
const ids = { relationId: 'rel_1', menteeId: 'mentee_1', projectId: 'project_1' };

const expected = {
  ADMIN: {
    relation: '/admin/candidates/mentee_1', thread: '/messages/rel_1', mentee: '/admin/candidates/mentee_1',
    support: '/messages/support', supportQueue: '/admin/support', employerQueue: '/admin/companies?verification=PENDING', inquiryQueue: '/admin/company-inquiries', inquiry: '/admin/company-inquiries', mentorApplicationQueue: '/admin/mentor-applications', signupQueue: '/admin/users?view=WAITING', mentorshipRequests: '/admin/mentorship', ownDocuments: '/admin', ownQuestions: '/admin', expiredInvitations: '/admin/invitations?status=expired', planQueue: '/admin/plan-requests', billing: '/admin/billing', messages: '/messages', todos: '/todos', project: '/projects/project_1', dashboard: '/admin', requisition: '/admin', feedbackReport: '/account/feedback', weeklyReports: '/admin', questions: '/messages/rel_1', certificate: '/admin', testimonialApproval: '/testimonials/approve', groupSession: '/admin', interviewPanel: '/interviews', interviewRequest: '/admin/interview-requests',
  },
  MENTOR: {
    relation: '/mentor/mentees/rel_1', thread: '/messages/rel_1', mentee: '/mentor/mentees/rel_1',
    support: '/messages/support', supportQueue: '/messages/support', employerQueue: '/mentor', inquiryQueue: '/mentor', inquiry: '/mentor', mentorApplicationQueue: '/mentor', signupQueue: '/mentor', mentorshipRequests: '/mentor/applications', ownDocuments: '/mentor', ownQuestions: '/mentor/profile', expiredInvitations: '/mentor/invite', planQueue: '/mentor', billing: '/mentor', messages: '/messages', todos: '/todos', project: '/projects/project_1', dashboard: '/mentor', requisition: '/mentor', feedbackReport: '/account/feedback', weeklyReports: '/mentor/mentees/rel_1?tab=reports', questions: '/mentor/mentees/rel_1', certificate: '/mentor', testimonialApproval: '/testimonials/approve', groupSession: '/mentor', interviewPanel: '/interviews', interviewRequest: '/mentor/meetings',
  },
  MENTEE: {
    relation: '/portal', thread: '/messages/rel_1', mentee: '/portal',
    support: '/messages/support', supportQueue: '/messages/support', employerQueue: '/portal', inquiryQueue: '/portal', inquiry: '/portal', mentorApplicationQueue: '/portal', signupQueue: '/portal', mentorshipRequests: '/portal', ownDocuments: '/portal/profile#documents', ownQuestions: '/portal/profile', expiredInvitations: '/portal', planQueue: '/portal', billing: '/portal', messages: '/messages', todos: '/todos', project: '/projects/project_1', dashboard: '/portal', requisition: '/portal', feedbackReport: '/account/feedback', weeklyReports: '/portal/goals#weekly-reports', questions: '/portal/requests#questions', certificate: '/portal/journey', testimonialApproval: '/testimonials/approve', groupSession: '/portal', interviewPanel: '/interviews', interviewRequest: '/portal',
  },
  COMPANY: {
    relation: '/company', thread: '/messages/rel_1', mentee: '/company',
    support: '/messages/support', supportQueue: '/messages/support', employerQueue: '/company', inquiryQueue: '/company', inquiry: '/company', mentorApplicationQueue: '/company', signupQueue: '/company', mentorshipRequests: '/company', ownDocuments: '/company', ownQuestions: '/company', expiredInvitations: '/company', planQueue: '/company', billing: '/company', messages: '/messages', todos: '/todos', project: '/projects/project_1', dashboard: '/company', requisition: '/company', feedbackReport: '/account/feedback', weeklyReports: '/company', questions: '/messages/rel_1', certificate: '/company', testimonialApproval: '/testimonials/approve', groupSession: '/company', interviewPanel: '/interviews', interviewRequest: '/company',
  },
  SOURCE: {
    relation: '/source', thread: '/messages/rel_1', mentee: '/source',
    support: '/messages/support', supportQueue: '/messages/support', employerQueue: '/source', inquiryQueue: '/source', inquiry: '/source', mentorApplicationQueue: '/source', signupQueue: '/source', mentorshipRequests: '/source', ownDocuments: '/source', ownQuestions: '/source', expiredInvitations: '/source', planQueue: '/source', billing: '/source', messages: '/messages', todos: '/todos', project: '/projects/project_1', dashboard: '/source', requisition: '/source', feedbackReport: '/account/feedback', weeklyReports: '/source', questions: '/messages/rel_1', certificate: '/source', testimonialApproval: '/testimonials/approve', groupSession: '/source', interviewPanel: '/interviews', interviewRequest: '/source',
  },
  AFFILIATE: {
    relation: '/affiliate', thread: '/messages/rel_1', mentee: '/affiliate',
    support: '/messages/support', supportQueue: '/messages/support', employerQueue: '/affiliate', inquiryQueue: '/affiliate', inquiry: '/affiliate', mentorApplicationQueue: '/affiliate', signupQueue: '/affiliate', mentorshipRequests: '/affiliate', ownDocuments: '/affiliate', ownQuestions: '/affiliate', expiredInvitations: '/affiliate', planQueue: '/affiliate', billing: '/affiliate', messages: '/messages', todos: '/todos', project: '/projects/project_1', dashboard: '/affiliate', requisition: '/affiliate', feedbackReport: '/account/feedback', weeklyReports: '/affiliate', questions: '/messages/rel_1', certificate: '/affiliate', testimonialApproval: '/testimonials/approve', groupSession: '/affiliate', interviewPanel: '/interviews', interviewRequest: '/affiliate',
  },
} as const satisfies Record<NotificationRole, Record<LinkKind, string>>;

test.describe('notificationLink', () => {
  test('maps every role × kind combination', { tag: '@smoke' }, () => {
    for (const role of roles) {
      for (const kind of kinds) expect(notificationLink(role, kind, ids), `${role} × ${kind}`).toBe(expected[role][kind]);
    }
  });

  test('falls back to the role root when a required ID is missing or malformed', () => {
    expect(notificationLink('MENTOR', 'relation', {})).toBe('/mentor');
    expect(notificationLink('ADMIN', 'mentee', { menteeId: '../other' })).toBe('/admin');
    expect(notificationLink('MENTEE', 'thread', { relationId: '' })).toBe('/portal');
    expect(notificationLink('COMPANY', 'project', { projectId: 'bad/id' })).toBe('/company');
  });

  test('never swaps relationId and menteeId', () => {
    expect(notificationLink('MENTOR', 'relation', { relationId: 'relation', menteeId: 'mentee' })).toBe('/mentor/mentees/relation');
    expect(notificationLink('ADMIN', 'relation', { relationId: 'relation', menteeId: 'mentee' })).toBe('/admin/candidates/mentee');
  });

  test('a thread link prefers the conversation over the relation (#1715)', () => {
    expect(notificationLink('MENTEE', 'thread', { conversationId: 'conv_1', relationId: 'rel_1' })).toBe('/messages/c/conv_1');
    expect(notificationLink('MENTOR', 'thread', { relationId: 'rel_1' })).toBe('/messages/rel_1');
    expect(notificationLink('MENTEE', 'thread', { conversationId: '../admin' })).toBe('/portal');
  });

  test('a requisition link opens the role for its company and its admin, the root for everyone else (#1944)', () => {
    expect(notificationLink('COMPANY', 'requisition', { requisitionId: 'req_1' })).toBe('/company/requisitions/req_1');
    expect(notificationLink('ADMIN', 'requisition', { requisitionId: 'req_1' })).toBe('/admin/requisitions/req_1');
    expect(notificationLink('MENTEE', 'requisition', { requisitionId: 'req_1' })).toBe('/portal');
    expect(notificationLink('MENTOR', 'requisition', { requisitionId: 'req_1' })).toBe('/mentor');
    expect(notificationLink('COMPANY', 'requisition', { requisitionId: '../admin' })).toBe('/company');
    expect(notificationLink('COMPANY', 'requisition', {})).toBe('/company');
  });

  test('a feedback report link opens the reporter\'s own list at that report, for every role (#3878)', () => {
    expect(notificationLink('MENTEE', 'feedbackReport', { reportId: 'rep_1' })).toBe('/account/feedback#report-rep_1');
    expect(notificationLink('ADMIN', 'feedbackReport', { reportId: 'rep_1' })).toBe('/account/feedback#report-rep_1');
    expect(notificationLink('COMPANY', 'feedbackReport', { reportId: '../x' })).toBe('/account/feedback');
  });

  test('a group session link opens its card for the roles that have the page (#4222)', () => {
    expect(notificationLink('COMPANY', 'interviewRequest', { requisitionId: 'rq_1' })).toBe('/company/requisitions/rq_1');
    expect(notificationLink('MENTOR', 'interviewPanel', { panelId: 'p_1' })).toBe('/interviews/p_1');
    expect(notificationLink('MENTEE', 'groupSession', { eventId: 'ev_1' })).toBe('/portal/events?event=ev_1');
    expect(notificationLink('MENTOR', 'groupSession', { eventId: 'ev_1' })).toBe('/mentor/events?event=ev_1');
    expect(notificationLink('ADMIN', 'groupSession', { eventId: 'ev_1' })).toBe('/admin/events?event=ev_1');
    expect(notificationLink('COMPANY', 'groupSession', { eventId: 'ev_1' })).toBe('/company');
    expect(notificationLink('MENTEE', 'groupSession', { eventId: '../admin' })).toBe('/portal');
  });

  test('an enquiry link finds the one enquiry whatever its status, and always fits the column', () => {
    expect(notificationLink('ADMIN', 'inquiry', { inquiryOf: 'Öz & Co' })).toBe('/admin/company-inquiries?status=ALL&search=%C3%96z%20%26%20Co');
    expect(notificationLink('MENTOR', 'inquiry', { inquiryOf: 'Acme' })).toBe('/mentor');
    for (const name of ['🏢'.repeat(190), `Acme \ud83d`, '\udfe2'.repeat(40)]) expect(inquiryHref(name).length).toBeLessThanOrEqual(500);
  });

  test('a notice about a person opens their page, or their row where they have none', () => {
    const person = (role: string) => ({ id: 'u1', role, fullName: 'Mira Markt' });
    expect(accountHref(person('MENTEE'), { mentorship: false })).toBe('/admin/candidates/u1');
    expect(accountHref(person('MENTOR'), { mentorship: true })).toBe('/admin/mentors/u1');
    expect(accountHref(person('MENTOR'), { mentorship: false })).toBe('/admin/users?search=Mira%20Markt');
    expect(documentOwnerHref(person('MENTEE'))).toBe('/admin/candidates/u1#documents');
    expect(documentOwnerHref(person('MENTOR'))).toBe('/admin/mentors/u1');
    expect(documentOwnerHref(null)).toBe('/admin/documents');
  });

  test('unknown runtime inputs fall back safely', () => {
    expect(notificationLink('UNKNOWN' as NotificationRole, 'dashboard', {})).toBe('/');
    expect(notificationLink('ADMIN', 'unknown' as LinkKind, {})).toBe('/admin');
  });
});
