// i18n-scopes: no-dictionary — ids here index the help blocks, which only the server reads.
// The in-app help (#4287): which guides /help has, who sees which, and in which
// order their sections come. The words are dictionary blocks read on the server
// (`helpCenter`, one block per internship guide; src/app/help/page.tsx), so the browser never downloads a guide.
//
// A section id is also its anchor (`/help#follow-up`), so a help tip can link to
// it. Renaming an id breaks those links — add a new one instead. `screen` is the
// page the section explains; scripts/test/help-guides.test.mjs fails when that
// page no longer exists, which is how a guide is kept from outliving its screen.
// The affiliate module has its own two guides (affiliateGuide.ts, affiliatePartnerGuide.ts).
import type { VerticalCapability } from '@/lib/verticals';

export interface GuideSectionDef {
  id: string;
  /** The page this section explains, or null when it is about no single page. */
  screen: string | null;
}

export interface HelpGuideDef {
  sections: readonly GuideSectionDef[];
  /** Question ids, in display order; each is also the anchor `#faq-<id>`. */
  faq: readonly string[];
}

export const HELP_GUIDES = {
  // A sales rep: a MENTOR of a vertical without `mentorship` (src/lib/salesSurface.ts).
  sales: {
    sections: [
      { id: 'day', screen: '/sales' },
      { id: 'new-lead', screen: '/sales' },
      { id: 'board', screen: '/sales/board' },
      { id: 'lead-list', screen: '/sales/leads' },
      { id: 'follow-up', screen: null },
      { id: 'interactions', screen: null },
      { id: 'hand-over', screen: '/sales/board' },
      { id: 'calendar', screen: '/sales/calendar' },
      { id: 'trial', screen: null },
      { id: 'value', screen: null },
      { id: 'accounts', screen: '/sales/accounts' },
      { id: 'outbox', screen: '/sales/outbox' },
      { id: 'team', screen: '/sales/team' },
    ],
    faq: ['attempt', 'already-exists', 'colleague-lead', 'lost-too-early', 'came-back', 'who-sees-notes', 'wrong-stage'],
  },
  mentor: {
    sections: [
      { id: 'day', screen: '/mentor' },
      { id: 'new-mentee', screen: '/mentor/applications' },
      { id: 'capacity', screen: '/mentor/profile' },
      { id: 'mentee-page', screen: '/mentor/mentees' },
      { id: 'log', screen: '/mentor/interactions' },
      { id: 'follow-up', screen: null },
      { id: 'meetings', screen: '/mentor/meetings' },
      { id: 'agenda', screen: null },
      { id: 'goals', screen: null },
      { id: 'reports', screen: null },
      { id: 'evaluation', screen: '/mentor/feedback' },
      { id: 'questions', screen: '/messages' },
      { id: 'events', screen: '/mentor/events' },
      { id: 'interviews', screen: '/mentor/interview-requests' },
      { id: 'ending', screen: null },
    ],
    faq: ['who-sees-log', 'never-replied', 'no-recent-contact', 'cannot-offer', 'change-mentor', 'link-not-arrived'],
  },
  mentee: {
    sections: [
      { id: 'start', screen: '/portal/profile' },
      { id: 'find-mentor', screen: '/mentors' },
      { id: 'journey', screen: '/portal/journey' },
      { id: 'messages', screen: '/portal/requests' },
      { id: 'goals', screen: '/portal/goals' },
      { id: 'weekly-report', screen: '/portal/goals' },
      { id: 'feedback', screen: '/portal/goals' },
      { id: 'notes', screen: '/portal/notes' },
      { id: 'jobs', screen: '/portal/jobs' },
      { id: 'offer', screen: '/portal' },
      { id: 'projects', screen: '/portal/projects' },
      { id: 'visibility', screen: '/portal/insights' },
      { id: 'end', screen: '/portal/journey' },
    ],
    faq: ['no-answer', 'other-mentor', 'who-reads-reports', 'cannot-request', 'found-elsewhere', 'delete-account'],
  },
  company: {
    sections: [
      { id: 'start', screen: '/company/profile' },
      { id: 'roles', screen: '/company/requisitions' },
      { id: 'applicants', screen: '/company/requisitions' },
      { id: 'interest', screen: '/company' },
      { id: 'interviews', screen: '/company/calendar' },
      { id: 'talent-pool', screen: '/company/talent-pool' },
      { id: 'team', screen: '/company/team' },
      { id: 'analytics', screen: '/company/analytics' },
      { id: 'api', screen: '/company/integrations' },
    ],
    faq: ['cannot-open', 'no-contact-data', 'offer', 'not-allowed'],
  },
  source: {
    sections: [
      { id: 'refer', screen: '/source' },
      { id: 'status', screen: '/source' },
      { id: 'outcomes', screen: '/source/outcomes' },
      { id: 'api', screen: '/source/integrations' },
    ],
    faq: ['which-company', 'nobody-picked', 'correct'],
  },
  // The programme administrator, and the administrator of the sales product.
  admin: {
    sections: [
      { id: 'day', screen: '/admin' },
      { id: 'invite', screen: '/admin/invite' },
      { id: 'assign', screen: '/admin/candidates' },
      { id: 'board', screen: '/admin/board' },
      { id: 'attention', screen: '/admin/health' },
      { id: 'requests', screen: '/admin/mentor-applications' },
      { id: 'companies', screen: '/admin/companies' },
      { id: 'hiring', screen: '/admin/hiring' },
      { id: 'communication', screen: '/admin/announcements' },
      { id: 'automation', screen: '/admin/automations' },
      { id: 'reports', screen: '/admin/analytics' },
      { id: 'access', screen: '/admin/users' },
      { id: 'clean-up', screen: '/admin/duplicates' },
      { id: 'settings', screen: '/admin/settings' },
    ],
    faq: ['mentor-leaves', 'mark-complete', 'admin-sees-nothing', 'no-nudge', 'see-as-user'],
  },
  salesAdmin: {
    sections: [
      { id: 'day', screen: '/admin' },
      { id: 'requests', screen: '/admin/company-inquiries' },
      { id: 'assign', screen: '/admin/candidates' },
      { id: 'board', screen: '/admin/board' },
      { id: 'team', screen: '/admin/users' },
      { id: 'accounts', screen: '/admin/companies' },
      { id: 'outbox', screen: '/admin/outbox' },
      { id: 'deadlines', screen: '/admin/sla' },
      { id: 'automation', screen: '/admin/automations' },
      { id: 'affiliates', screen: '/admin/affiliates' },
      { id: 'reports', screen: '/admin/analytics' },
      { id: 'access', screen: '/admin/users' },
      { id: 'clean-up', screen: '/admin/duplicates' },
    ],
    faq: ['rep-leaves', 'mail-not-sent', 'invitation-missing', 'what-reps-see'],
  },
} as const satisfies Record<string, HelpGuideDef>;

export type HelpGuideId = keyof typeof HELP_GUIDES;

/** The sections every guide ends with: the parts of the product all roles share. */
export const HELP_COMMON_SECTIONS = [
  { id: 'notifications', screen: '/notifications' },
  { id: 'account', screen: '/account' },
  { id: 'display', screen: null },
  { id: 'problem', screen: '/account/feedback' },
] as const satisfies readonly GuideSectionDef[];

/**
 * The guides a person may read, their own first. An admin also gets the guides of
 * the roles they look after. Empty for an account without a working surface (a
 * lead or a customer of the sales product): /help then shows the common part only.
 * Pure.
 */
export function guidesFor(role: string | null | undefined, capabilities: readonly VerticalCapability[]): HelpGuideId[] {
  const sells = capabilities.includes('pipeline') && !capabilities.includes('mentorship');
  if (sells) return role === 'ADMIN' ? ['salesAdmin', 'sales'] : role === 'MENTOR' ? ['sales'] : [];
  // The internship guides are worded for a mentorship programme and nothing else.
  if (!capabilities.includes('mentorship')) return [];
  switch (role) {
    case 'ADMIN':
      return ['admin', 'mentor', 'mentee', 'company', 'source'];
    case 'MENTOR':
      // What their mentees see is a question mentors ask every week.
      return ['mentor', 'mentee'];
    case 'MENTEE':
      return ['mentee'];
    case 'COMPANY':
      return ['company'];
    case 'SOURCE':
      return ['source'];
    default:
      return [];
  }
}
