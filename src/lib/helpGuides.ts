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
  /** Further pages the section is the help for: the other tabs of the same menu row, mostly. */
  also?: readonly string[];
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
      { id: 'sales-report', screen: '/sales/reports' },
    ],
    faq: ['attempt', 'already-exists', 'colleague-lead', 'lost-too-early', 'came-back', 'who-sees-notes', 'wrong-stage'],
  },
  mentor: {
    sections: [
      { id: 'day', screen: '/mentor' },
      { id: 'new-mentee', screen: '/mentor/applications', also: ['/mentor/invite', '/mentor/offers'] },
      { id: 'capacity', screen: '/mentor/profile' },
      { id: 'mentee-page', screen: '/mentor/mentees' },
      { id: 'log', screen: '/mentor/interactions' },
      { id: 'follow-up', screen: null },
      { id: 'meetings', screen: '/mentor/meetings', also: ['/mentor/calendar', '/mentor/availability'] },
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
      { id: 'invite', screen: '/admin/invite', also: ['/admin/invitations', '/admin/sources'] },
      { id: 'assign', screen: '/admin/candidates', also: ['/admin/mentorship', '/admin/matching', '/admin/mentors'] },
      { id: 'board', screen: '/admin/board' },
      { id: 'attention', screen: '/admin/health', also: ['/admin/sla', '/admin/re-engagement'] },
      { id: 'lists', screen: '/admin/candidates' },
      { id: 'programme-end', screen: '/admin/mentorship', also: ['/admin/cohorts'] },
      { id: 'requests', screen: '/admin/mentor-applications', also: ['/admin/company-inquiries'] },
      { id: 'companies', screen: '/admin/companies' },
      { id: 'hiring', screen: '/admin/hiring', also: ['/admin/requisitions', '/admin/interview-requests', '/admin/offers', '/admin/placements'] },
      { id: 'communication', screen: '/admin/announcements', also: ['/admin/newsletters', '/admin/email', '/admin/surveys'] },
      { id: 'automation', screen: '/admin/automations', also: ['/admin/nudges'] },
      { id: 'reports', screen: '/admin/analytics', also: ['/admin/reports', '/admin/insights'] },
      { id: 'access', screen: '/admin/users' },
      { id: 'clean-up', screen: '/admin/duplicates', also: ['/admin/retention'] },
      { id: 'settings', screen: '/admin/settings', also: ['/admin/import', '/admin/documents', '/admin/message-templates', '/admin/notification-templates'] },
    ],
    faq: ['mentor-leaves', 'mark-complete', 'admin-sees-nothing', 'no-nudge', 'see-as-user'],
  },
  salesAdmin: {
    sections: [
      { id: 'day', screen: '/admin' },
      { id: 'requests', screen: '/admin/company-inquiries' },
      { id: 'assign', screen: '/admin/candidates' },
      { id: 'board', screen: '/admin/board' },
      { id: 'team', screen: '/admin/users', also: ['/admin/invite', '/admin/invitations'] },
      { id: 'accounts', screen: '/admin/companies' },
      { id: 'outbox', screen: '/admin/outbox', also: ['/admin/mail-log'] },
      { id: 'deadlines', screen: '/admin/sla' },
      { id: 'automation', screen: '/admin/automations' },
      { id: 'affiliates', screen: '/admin/affiliates' },
      { id: 'reports', screen: '/admin/analytics', also: ['/admin/reports'] },
      { id: 'access', screen: '/admin/users' },
      { id: 'clean-up', screen: '/admin/duplicates', also: ['/admin/retention'] },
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

const under = (path: string, page: string) => path === page || path.startsWith(`${page}/`);

/**
 * The section that explains the page a reader came from (`/help?from=…`), or
 * null. The longest matching page wins, so `/sales/leads/42` finds the lead
 * list; a shell's home (`/sales`) matches only itself, or every page of the
 * shell without a section of its own would claim to be the dashboard. Pure.
 */
export function sectionForPage(sections: readonly GuideSectionDef[], from: string | null | undefined): string | null {
  if (!from?.startsWith('/')) return null;
  const path = from.split(/[?#]/)[0].replace(/\/+$/, '');
  let best: { id: string; length: number } | null = null;
  for (const { id, screen, also = [] } of sections) {
    for (const page of screen ? [screen, ...also] : also) {
      const isHome = page.lastIndexOf('/') === 0 && page !== '/messages' && page !== '/notifications' && page !== '/account';
      const hit = isHome ? path === page : under(path, page);
      if (hit && page.length > (best?.length ?? 0)) best = { id, length: page.length };
    }
  }
  return best?.id ?? null;
}
