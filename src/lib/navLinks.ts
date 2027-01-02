// i18n-scopes: no-dictionary — `key` indexes t.nav in the component; these names are not namespaces (#3599).
import {
  Scale,
  BookOpenCheck,
  Activity, AlarmClock, BarChart3, BookOpen, Braces, BriefcaseBusiness, Building2, CalendarClock, CalendarDays,
  CalendarRange, ClipboardCheck, ClipboardList, Columns3, FileSignature, FileText, FolderGit2,
  FolderKanban, GitMerge, GraduationCap, HeartHandshake, Inbox, Layers, LayoutDashboard, LifeBuoy, List, ListChecks, Lock,
  BellRing, Handshake, HeartPulse, Mail, MailCheck, MailOpen, Megaphone, MessageSquare, MessageSquareQuote, MessageSquareText, Network, Quote, Radio,
  ScrollText, Settings, ShieldCheck, Smile, Tag as TagIcon, User, UserCheck, Upload, UserCog, UserPlus, Users, Video,
  Webhook,
  Receipt,
  Wallet,
  Send,
  Lightbulb,
  Sparkles,
  ArrowRightLeft,
  SlidersHorizontal,
  Table2,
  RefreshCw,
  Zap,
  HelpCircle,
  type LucideIcon,
  ShieldAlert,
  FileSearch,
  ServerCog,
  Presentation,
  Trophy,
} from 'lucide-react';
import { TIER_PERMISSIONS, type AdminTier, type Permission } from './authzRule.ts';
import type { VerticalCapability } from '@/lib/verticals';

/**
 * The single source of truth for the role sidebars — and, because of that, for
 * the command palette's "Go to" group (#2079). The palette used to be specified
 * as "copy the routes out of the nav components"; a copy drifts the first time a
 * page is added, and a drifted copy is exactly the bug the issue calls out (an
 * entry that leads somewhere the role is refused). One list, three readers.
 *
 * `key` indexes `t.nav`; `exact` marks a role's root so it isn't permanently
 * active. These are *presentation* only — every destination stays guarded by its
 * own layout/handler, and the palette is never the access control.
 */
export interface NavLink {
  href: string;
  icon: LucideIcon;
  /** Key into the `nav` i18n namespace. */
  key: string;
  exact?: boolean;
  /**
   * The vertical capability this destination belongs to (#2351). A link with a
   * capability is shown only to an org whose vertical carries it; an untagged
   * link is shown to every vertical. INTERNSHIP carries every capability, so no
   * tag ever hides a link there — the filter is a no-op for today's product.
   * Only the unambiguous cases are tagged; fuzzier ones stay untagged (shown)
   * until a later refinement decides them deliberately.
   */
  capability?: VerticalCapability;
  /**
   * The inverse tag: shown only to an org whose vertical does NOT carry this
   * capability. For a surface that exists only where a module is absent — the
   * sales vertical's outbox (#2960) lives where `mentorship` does not, exactly
   * like the sales surface itself (src/lib/salesSurface.ts). Presentation only:
   * the page and its API close themselves on the same rule.
   */
  withoutCapability?: VerticalCapability;
  /**
   * The page answers for the whole organization, so its API refuses a
   * PROGRAM_ADMIN (`unscoped_subject`, src/lib/authzRule.ts). Hidden from them:
   * the link would only lead to a refusal.
   */
  orgWide?: boolean;
  /**
   * Shown only to a super admin of the caller's world (#1575) — a surface about
   * the whole deployment rather than one tenant (the internal API explorer).
   * Presentation only: the page and its API refuse a tenant admin themselves.
   */
  superAdminOnly?: boolean;
  /**
   * Shown to the deployment's operators (#1607): a super admin, or the ADMIN of
   * the default organization — the mail queue's operator rule
   * (`queueScopeFor()` in src/lib/mailOpsRule.ts). Presentation only, like
   * `superAdminOnly`: the page and its API apply the rule themselves.
   */
  operatorOnly?: boolean;
  /**
   * The permission the destination's page needs (#1579), for the few admin
   * pages a narrower tier cannot open (an OBSERVER holds reads only). An
   * untagged link needs a read every tier holds. Presentation only — the
   * page's API answers 403 itself, and that is the control.
   */
  permission?: Permission;
  /**
   * The admin sidebar group this link sits in (#3752, iOS-Settings style). An
   * admin link without one is a daily item, shown flat at the top. The sidebar
   * renders the groups in `NAV_GROUPS` order and hides a group the filters
   * above left empty. Presentation only.
   */
  group?: NavGroup;
  /**
   * The mentor sidebar's section (#4144). A mentor link without one is a daily
   * item, listed first and without a header. Sections are plain headings, never
   * collapsed: every destination stays one tap away. Presentation only.
   */
  section?: MentorNavSection;
}

/** The mentor sidebar's sections, in display order (#4144). */
export const MENTOR_NAV_SECTIONS = ['newMentees', 'meetings', 'communication', 'reports'] as const;
export type MentorNavSection = (typeof MENTOR_NAV_SECTIONS)[number];

/** Split a filtered link list into headed runs; a section left empty is dropped. Pure. */
export function sectionNavLinks(links: readonly NavLink[]): { section: MentorNavSection | null; links: NavLink[] }[] {
  return [null, ...MENTOR_NAV_SECTIONS]
    .map((section) => ({ section, links: links.filter((l) => (l.section ?? null) === section) }))
    .filter((s) => s.links.length > 0);
}

/** The admin sidebar's groups, in display order (#3752). */
export const NAV_GROUPS = ['pipeline', 'mentoring', 'communication', 'reports', 'team', 'settings'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export function isNavGroup(value: unknown): value is NavGroup {
  return typeof value === 'string' && (NAV_GROUPS as readonly string[]).includes(value);
}

/**
 * Admin pages that belong to one piece of work (#4138). A family is ONE
 * sidebar row; its pages are the tabs on top of each of them
 * (src/components/AdminSectionTabs.tsx). Every page keeps its own URL, gate and
 * API — a family only decides where the link is drawn.
 *
 * Values are `key`s of ADMIN_NAV_LINKS in tab order; the first one the viewer
 * may see is where the row leads. A family of one visible page is a plain link
 * under that page's own name. With two or more, the row is named by
 * `t.navFamilies[<family>]`. All members sit in the same NavGroup (or in none).
 */
export const NAV_FAMILIES = {
  // The same records as a list and as a calendar.
  meetings: ['meetings', 'calendar'],
  people: ['candidates', 'duplicates', 'reEngagement'],
  automation: ['automations', 'nudges', 'slaQueue'],
  hiring: ['hiring', 'requisitions', 'interviewRequests', 'interviewPanels', 'offers', 'placements'],
  leads: ['companyInquiries', 'acquisition', 'subscribers'],
  mentors: ['mentors', 'mentorApplications', 'availability'],
  pairs: ['mentorships', 'health', 'matching'],
  broadcasts: ['announcements', 'newsletters', 'email'],
  voices: ['surveys', 'testimonials'],
  analytics: ['analytics', 'reportsExplorer', 'reportSubscriptions', 'insights'],
  engagement: ['menteeActivity', 'weeklyReportsAdmin'],
  logs: ['activity', 'audit', 'mailLog'],
  access: ['users', 'invite', 'invitations', 'sources'],
  templates: ['documents', 'messageTemplates', 'notificationTemplates', 'goalTemplates', 'agendaTemplates'],
  fields: ['tags', 'orgAttributes', 'skills', 'forms'],
  compliance: ['retention', 'safeguarding', 'agreements', 'contributorTerms'],
  usage: ['billing', 'aiConsole'],
  imports: ['importPeople', 'migrate', 'rosterFeeds'],
  integrations: ['integrations', 'apiExplorer'],
} as const satisfies Record<string, readonly string[]>;
export type NavFamily = keyof typeof NAV_FAMILIES;

const FAMILY_BY_KEY = new Map<string, NavFamily>(
  (Object.keys(NAV_FAMILIES) as NavFamily[]).flatMap((f) => NAV_FAMILIES[f].map((key) => [key, f] as const)),
);

export function navFamilyOf(link: Pick<NavLink, 'key'>): NavFamily | undefined {
  return FAMILY_BY_KEY.get(link.key);
}

/** One sidebar row: a page on its own, or a family with its visible pages in tab order. */
export interface NavRow {
  /** Where the row leads: the family's first visible page. */
  link: NavLink;
  /** Set only when two or more of the family's pages are visible. */
  family?: NavFamily;
  members: NavLink[];
}

export interface NavSection {
  group: NavGroup;
  rows: NavRow[];
}

/** Fold an already-filtered link list into rows; a row sits where its first page was. Pure. */
export function navRows(links: readonly NavLink[]): NavRow[] {
  const rows: NavRow[] = [];
  const done = new Set<NavFamily>();
  for (const link of links) {
    const family = navFamilyOf(link);
    if (!family) {
      rows.push({ link, members: [link] });
      continue;
    }
    if (done.has(family)) continue;
    done.add(family);
    const members = NAV_FAMILIES[family]
      .map((key) => links.find((l) => l.key === key))
      .filter((l): l is NavLink => l !== undefined);
    rows.push({ link: members[0], members, ...(members.length > 1 ? { family } : {}) });
  }
  return rows;
}

/**
 * Split an already-filtered link list into the sidebar's shape (#3752): the
 * daily rows (no group) in list order, then one section per group in
 * NAV_GROUPS order. A group with no row left is dropped, so a vertical or a
 * tier that filters a whole group away never sees an empty header. Pure.
 */
export function groupNavLinks(links: readonly NavLink[]): { top: NavRow[]; sections: NavSection[] } {
  const rows = navRows(links);
  const sections = NAV_GROUPS.map((group) => ({ group, rows: rows.filter((r) => r.link.group === group) })).filter(
    (s) => s.rows.length > 0,
  );
  return { top: rows.filter((r) => !r.link.group), sections };
}

/**
 * The tabs of a page: its family's visible pages, or none when the page has no
 * family, is alone in it, or is a detail page below a member (`/admin/surveys/<id>`
 * has its own way back). Pure.
 */
export function navTabsFor(links: readonly NavLink[], pathname: string): NavRow | null {
  return navRows(links).find((r) => r.family && r.members.some((l) => l.href === pathname)) ?? null;
}

/** Who is looking — the facts the audience tags above are judged against. */
export interface NavAudience {
  superAdmin?: boolean;
  /** A super admin or the default organization's ADMIN (see `operatorOnly`). */
  operator?: boolean;
  /**
   * The permissions the viewer's admin tier holds (#1579) — TIER_PERMISSIONS of
   * their tier, computed by the caller; undefined = not judged by permission.
   */
  permissions?: ReadonlySet<Permission>;
  /** A PROGRAM_ADMIN, whose reach is a few cohorts or companies: loses the `orgWide` links. */
  scoped?: boolean;
}

/** The audience facts of an admin tier; `undefined` = not judged by tier, `null` = an ADMIN without a known tier. */
export function tierAudience(tier: AdminTier | null | undefined): Pick<NavAudience, 'permissions' | 'scoped'> {
  if (tier === undefined) return {};
  return { permissions: tier ? TIER_PERMISSIONS[tier] : new Set<Permission>(), scoped: tier !== 'ORG_ADMIN' && tier !== 'OBSERVER' };
}

/** Pages without a menu row of their own, and the row whose rule they follow. */
const SUB_PAGE_OF: Record<string, string> = {
  '/admin/cohorts/eligibility': '/admin/settings',
  '/admin/invite/bulk': '/admin/invite',
  '/admin/matching/rounds': '/admin/matching',
  '/admin/organizations/new': '/admin/organizations',
  '/admin/plan-requests': '/admin/billing',
  '/admin/support/reports': '/admin/support',
};

/** The menu row a page belongs to, where its own address does not say so: the queue is opened from Organizations. */
export function menuPathOf(pathname: string): string {
  return pathname === '/admin/plan-requests' ? '/admin/organizations' : pathname;
}

/** Lists whose records belong to no cohort or company: a closed list closes them too. */
const ORG_WIDE_RECORDS = [
  '/admin/acquisition',
  '/admin/affiliates',
  '/admin/forms',
  '/admin/matching/rounds',
  '/admin/mentor-applications',
  '/admin/nudges',
  '/admin/organizations',
  '/admin/support/reports',
  '/admin/surveys',
];

/**
 * Is this admin page one the tier cannot open at all? Any other record page
 * (`/admin/requisitions/<id>`) may lie inside a PROGRAM_ADMIN's scope, so its
 * own API answers. Presentation only, like every tag above.
 */
export function pageClosedForTier(pathname: string, tier: AdminTier | null | undefined): boolean {
  const list = ORG_WIDE_RECORDS.find((l) => pathname.startsWith(`${l}/`)) ?? pathname;
  const href = SUB_PAGE_OF[list] ?? list;
  const link = ADMIN_NAV_LINKS.find((l) => l.href === href);
  return !!link && !navAudienceAllows({ ...link, superAdminOnly: false, operatorOnly: false }, tierAudience(tier));
}

/** Does the audience pass this link's `superAdminOnly` / `operatorOnly` tag? */
export function navAudienceAllows(l: NavLink, opts: NavAudience = {}): boolean {
  if (l.superAdminOnly && opts.superAdmin !== true) return false;
  if (l.operatorOnly && opts.superAdmin !== true && opts.operator !== true) return false;
  if (l.permission && opts.permissions && !opts.permissions.has(l.permission)) return false;
  if (l.orgWide && opts.scoped === true) return false;
  return true;
}

export const ADMIN_NAV_LINKS: NavLink[] = [
  { href: '/admin', icon: LayoutDashboard, key: 'dashboard', exact: true },
  { href: '/admin/board', icon: Columns3, key: 'board' },
  { href: '/admin/companies', icon: Building2, key: 'companies' },
  // The partner programme (docs/affiliate-module.md), marketing CRM only.
  { href: '/admin/affiliates', icon: Wallet, key: 'affiliates', capability: 'affiliate', orgWide: true, group: 'pipeline' },
  // The hiring desk (#1874): the queues waiting on the programme owner.
  { href: '/admin/hiring', icon: Inbox, key: 'hiring', capability: 'placements', orgWide: true, group: 'pipeline' },
  { href: '/admin/requisitions', icon: BriefcaseBusiness, key: 'requisitions' , capability: 'placements', orgWide: true, group: 'pipeline' },
  { href: '/admin/offers', icon: Handshake, key: 'offers' , capability: 'placements', orgWide: true, group: 'pipeline' },
  // The placement ledger (#1765): one row per hire, its attribution and invoice state.
  { href: '/admin/placements', icon: Receipt, key: 'placements', capability: 'placements', orgWide: true, group: 'pipeline' },
  { href: '/admin/interview-requests', icon: CalendarDays, key: 'interviewRequests' , capability: 'placements', orgWide: true, group: 'pipeline' },
  { href: '/interviews', icon: ClipboardCheck, key: 'interviewPanels' , capability: 'placements', group: 'pipeline' },
  { href: '/admin/candidates', icon: Users, key: 'candidates' },
  // The inbox (#3752): every role already had /messages through RoleShell; the
  // admin sidebar now lists it among the daily items.
  { href: '/messages', icon: MessageSquare, key: 'messages' },
  { href: '/admin/duplicates', icon: GitMerge, key: 'duplicates', orgWide: true },
  { href: '/admin/mentors', icon: UserCheck, key: 'mentors' , capability: 'mentorship', group: 'mentoring' },
  { href: '/admin/mentorship', icon: Users, key: 'mentorships' , capability: 'mentorship', group: 'mentoring' },
  // Matching rule sets and their dry run (#1783).
  { href: '/admin/matching', icon: Scale, key: 'matching', capability: 'mentorship', orgWide: true, group: 'mentoring' },
  // The org-wide at-risk queue (#1902): every pair, worst first, one next action.
  { href: '/admin/health', icon: HeartPulse, key: 'health', capability: 'mentorship', orgWide: true, group: 'mentoring' },
  { href: '/admin/mentor-applications', icon: GraduationCap, key: 'mentorApplications' , capability: 'mentorship', orgWide: true, group: 'mentoring' },
  // The enquiry inbox is shared since #2569: on an internship tenant it holds the
  // /for-companies enquiries, on a MARKETING tenant the landing's demo requests
  // (and is the "unowned leads" list, #2580) — both are the `companies` module.
  { href: '/admin/company-inquiries', icon: Building2, key: 'companyInquiries', capability: 'companies', orgWide: true, group: 'pipeline' },
  // People who asked for product news on the public site; the page is an ORG_ADMIN's.
  { href: '/admin/subscribers', icon: MailOpen, key: 'subscribers', permission: 'org.settings.write', group: 'pipeline' },
  // Outbound acquisition by letter (#2697) — the companies module, so both
  // products have it: a marketing org writes to online sellers, InternCRM to institutions.
  { href: '/admin/acquisition', icon: Send, key: 'acquisition', capability: 'companies', orgWide: true, group: 'pipeline' },
  // Automated mail to leads and customers waiting for approval (#2960) — the
  // sales vertical only (pipeline without mentorship, outboundApprovalRule.ts).
  { href: '/admin/outbox', icon: MailCheck, key: 'outbox', capability: 'pipeline', withoutCapability: 'mentorship', orgWide: true, group: 'pipeline' },
  // Stage automation rules (#1703/#1704): what runs when a relation enters or
  // leaves a stage. Every vertical with a pipeline has it.
  { href: '/admin/automations', icon: Zap, key: 'automations', capability: 'pipeline', permission: 'org.settings.write', group: 'pipeline' },
  // Intern team/task projects and their contributor-IP terms, mentee goal
  // templates, programme cohorts and mentor/mentee success stories are
  // internship modules (#2499). A MARKETING
  // tenant carries none of these capabilities, so the links drop out of its
  // sidebar — and the projects write APIs are gated on the same capability.
  { href: '/admin/projects', icon: FolderGit2, key: 'projects', capability: 'projects', group: 'mentoring' },
  { href: '/admin/settings', icon: Settings, key: 'settings', group: 'settings', orgWide: true },
  { href: '/admin/goal-templates', icon: ListChecks, key: 'goalTemplates', capability: 'mentorship', orgWide: true, group: 'settings' },
  // The guided-conversation library a pair's session agenda is picked from (#1843).
  { href: '/admin/agenda-templates', icon: BookOpenCheck, key: 'agendaTemplates', capability: 'mentorship', orgWide: true, group: 'settings' },
  // The canned-response pool the composer offers (#1871), next to the other
  // reusable-text screen rather than buried under settings.
  { href: '/admin/message-templates', icon: MessageSquareQuote, key: 'messageTemplates', group: 'settings', orgWide: true },
  // The wording of the platform's own notification e-mails (#1719).
  { href: '/admin/notification-templates', icon: Mail, key: 'notificationTemplates', permission: 'org.settings.write', group: 'settings' },
  { href: '/todos', icon: ClipboardList, key: 'todos' },
  { href: '/admin/cohorts', icon: Layers, key: 'cohorts', capability: 'mentorship', group: 'mentoring' },
  { href: '/admin/tags', icon: TagIcon, key: 'tags', group: 'settings', orgWide: true },
  // The canonical skill vocabulary and its review queue (#1817).
  // Its consumers are mentor suggestion and candidate ↔ requisition matching, so
  // it is an internship module: a MARKETING tenant has neither.
  { href: '/admin/skills', icon: Sparkles, key: 'skills', capability: 'mentorship', orgWide: true, group: 'settings' },
  { href: '/admin/sources', icon: Radio, key: 'sources' , capability: 'sourcing', orgWide: true, group: 'team' },
  { href: '/admin/users', icon: UserCog, key: 'users', group: 'team' },
  { href: '/admin/meetings', icon: Video, key: 'meetings' },
  { href: '/admin/calendar', icon: CalendarDays, key: 'calendar' },
  // Every mentor's hours, run by the admin without impersonation (#2005).
  { href: '/admin/availability', icon: CalendarRange, key: 'availability', capability: 'mentorship', group: 'mentoring' },
  // Group sessions and office hours (#1856) — programme events, an internship module.
  { href: '/admin/events', icon: Presentation, key: 'groupEvents', capability: 'mentorship', group: 'mentoring' },
  { href: '/admin/announcements', icon: Megaphone, key: 'announcements', group: 'communication', orgWide: true },
  // The newsletter is career content for MENTEE/MENTOR audiences (#1469): an
  // internship module. Tagged `mentorship` rather than a new `newsletter`
  // capability — its audiences only exist where mentorship does, and a second
  // key that always travels with the first is a key that can only drift.
  // Tagging also closes the URL (pageCapabilityGate) and the APIs gate on it.
  { href: '/admin/newsletters', icon: MailOpen, key: 'newsletters', capability: 'mentorship', orgWide: true, group: 'communication' },
  // Admin-authored nudges (#1686): reminders to mentors and mentees, so `mentorship`.
  // Stage-change rules are the automations screen (#1704), not this one.
  { href: '/admin/nudges', icon: BellRing, key: 'nudges', capability: 'mentorship', permission: 'org.settings.write', group: 'pipeline' },
  { href: '/admin/testimonials', icon: Quote, key: 'testimonials', capability: 'mentorship', orgWide: true, group: 'communication' },
  // Survey results (#1910). Untagged: a survey's audience may be companies, and
  // the engine (#1879) is not a mentorship module.
  { href: '/admin/surveys', icon: Smile, key: 'surveys', group: 'communication', orgWide: true },
  // "E-mail your mentees" — addressed through mentorship relations.
  { href: '/admin/email', icon: Mail, key: 'email', capability: 'mentorship', permission: 'mail.write', group: 'communication' },
  { href: '/admin/documents', icon: FileText, key: 'documents', group: 'settings' },
  { href: '/admin/support', icon: LifeBuoy, key: 'support', group: 'communication', orgWide: true },
  // Safeguarding review queue (#2056). Untagged: every vertical has messaging.
  { href: '/admin/safeguarding', icon: ShieldAlert, key: 'safeguarding', group: 'settings', orgWide: true },
  { href: '/admin/analytics', icon: BarChart3, key: 'analytics', group: 'reports' },
  { href: '/admin/activity', icon: ScrollText, key: 'activity', group: 'reports', orgWide: true },
  // The privileged-action trail (#1583) — gated on the `audit.read` permission
  // server-side; untagged, every vertical has admins and impersonation.
  { href: '/admin/audit', icon: FileSearch, key: 'audit', group: 'reports' },
  // The org's own mail log (#3955): did a mail to one of our people go out. Every vertical.
  { href: '/admin/mail-log', icon: MailCheck, key: 'mailLog', permission: 'mail.read', orgWide: true, group: 'reports' },
  { href: '/admin/mentee-activity', icon: Activity, key: 'menteeActivity' , capability: 'mentorship', group: 'reports' },
  // Term compliance of the weekly diaries (#1918) — an internship-only screen.
  { href: '/admin/weekly-reports', icon: ClipboardList, key: 'weeklyReportsAdmin', capability: 'mentorship', orgWide: true, group: 'reports' },
  // Open-text insights (#2046): themes over evaluation comments and weekly-
  // report blockers — both internship records, hence `mentorship`.
  { href: '/admin/insights', icon: Lightbulb, key: 'insights', capability: 'mentorship', orgWide: true, group: 'reports' },
  // One entry for bringing lists in: people and accounts here, a whole programme
  // and the scheduled feed as its tabs.
  { href: '/admin/import', icon: Upload, key: 'importPeople', permission: 'user.write', group: 'settings' },
  // Mid-programme migration (#2073): people, pairs, stage history and notes
  // from another platform — internship records, hence `mentorship`.
  { href: '/admin/migrate', icon: ArrowRightLeft, key: 'migrate', capability: 'mentorship', permission: 'user.write', orgWide: true, group: 'settings' },
  // Stage-SLA breach queue and compliance rate (#1723). Untagged: every
  // vertical has a pipeline and may set service levels on it.
  { href: '/admin/sla', icon: AlarmClock, key: 'slaQueue', group: 'pipeline', orgWide: true },
  // AI spend, failures, quota and provider status (#2030). Untagged: every
  // vertical has AI tasks and a quota.
  { href: '/admin/ai', icon: Sparkles, key: 'aiConsole', group: 'settings', orgWide: true },
  // Scheduled report delivery (#1905). Premium (ADVANCED_ANALYTICS) at its API.
  { href: '/admin/reports/subscriptions', icon: CalendarClock, key: 'reportSubscriptions', group: 'reports', orgWide: true },
  // The registry's reports, read, downloaded and sliced (#1920). Premium (ADVANCED_ANALYTICS) at its API.
  { href: '/admin/reports', icon: Table2, key: 'reportsExplorer', group: 'reports', orgWide: true },
  // Segmentation attributes the reports slice by (#1920). Untagged: every vertical reports.
  { href: '/admin/attributes', icon: SlidersHorizontal, key: 'orgAttributes', group: 'settings', orgWide: true },
  { href: '/admin/integrations', icon: Webhook, key: 'integrations', group: 'settings', orgWide: true },
  // Scheduled HR roster sync (#1967): config, runs, row-level outcomes. It brings in
  // mentors and mentees, so a vertical without mentorship has no use for it (#4554).
  { href: '/admin/roster-feeds', icon: RefreshCw, key: 'rosterFeeds', capability: 'mentorship', orgWide: true, group: 'settings' },
  // The whole deployment's API map — the operator's (#1575).
  { href: '/admin/api-explorer', icon: Braces, key: 'apiExplorer', superAdminOnly: true, group: 'settings' },
  // The operations console (#1607): for the deployment's operators.
  { href: '/admin/operations', icon: ServerCog, key: 'operations', operatorOnly: true, orgWide: true, group: 'settings' },
  { href: '/admin/retention', icon: ShieldCheck, key: 'retention', group: 'settings', orgWide: true },
  // Re-engaging dormant applicants/mentees is the internship funnel's tail.
  { href: '/admin/re-engagement', icon: UserPlus, key: 'reEngagement', capability: 'mentorship' },
  // Admin-defined registration / onboarding / profile questions (#1802).
  { href: '/admin/forms', icon: ClipboardList, key: 'forms', capability: 'mentorship', orgWide: true, group: 'settings' },
  // The mentoring agreement both sides accept at kickoff (#1790).
  { href: '/admin/agreements', icon: FileSignature, key: 'agreements', capability: 'mentorship', orgWide: true, group: 'settings' },
  { href: '/admin/contributor-terms', icon: FileSignature, key: 'contributorTerms', capability: 'projects', orgWide: true, group: 'settings' },
  // The tenant's own bill (#1739): plan, active-pair meter, history. The meter
  // and the price list are the internship product's (src/lib/plans.ts); a
  // MARKETING org has no plan gate and no checkout, hence `mentorship`.
  { href: '/admin/billing', icon: Receipt, key: 'billing', capability: 'mentorship', orgWide: true, group: 'settings' },
  { href: '/admin/organizations', icon: Network, key: 'organizations', group: 'team', orgWide: true },
  { href: '/admin/invite', icon: Mail, key: 'invite', permission: 'org.invite', group: 'team', orgWide: true },
  // The board that answers "who actually joined?" (#2071), next to the page
  // that sends the invitations in the first place.
  { href: '/admin/invitations', icon: MailCheck, key: 'invitations', group: 'team', orgWide: true },
];

export const MENTOR_NAV_LINKS: NavLink[] = [
  { href: '/mentor', icon: LayoutDashboard, key: 'dashboard', exact: true },
  { href: '/mentor/board', icon: Columns3, key: 'board' },
  { href: '/mentor/mentees', icon: Users, key: 'myMentees' },
  { href: '/todos', icon: ClipboardList, key: 'todos' },
  { href: '/mentor/projects', icon: FolderGit2, key: 'projects', capability: 'projects' },
  { href: '/mentor/profile', icon: User, key: 'myProfile' },
  { href: '/mentor/applications', icon: Inbox, key: 'applications', section: 'newMentees' },
  { href: '/mentor/offers', icon: HeartHandshake, key: 'mentorOffers', section: 'newMentees' },
  { href: '/mentor/invite', icon: UserPlus, key: 'inviteMentee', section: 'newMentees' },
  { href: '/mentor/meetings', icon: CalendarClock, key: 'meetings', section: 'meetings' },
  { href: '/mentor/calendar', icon: CalendarDays, key: 'calendar', section: 'meetings' },
  { href: '/mentor/availability', icon: CalendarRange, key: 'availability', section: 'meetings' },
  { href: '/mentor/interview-requests', icon: CalendarDays, key: 'interviewRequests', section: 'meetings' },
  { href: '/interviews', icon: ClipboardCheck, key: 'interviewPanels', capability: 'placements', section: 'meetings' },
  { href: '/mentor/events', icon: Presentation, key: 'groupEvents', capability: 'mentorship', section: 'meetings' },
  { href: '/mentor/interactions', icon: BookOpen, key: 'interactionLogs', section: 'communication' },
  { href: '/mentor/email', icon: Mail, key: 'email', section: 'communication' },
  // Mentors read the same archive; a shared issue shows them its coaching
  // block, exactly as the e-mail does (#1469).
  { href: '/newsletters', icon: MailOpen, key: 'newsletters', capability: 'mentorship', section: 'communication' },
  { href: '/mentor/mentee-activity', icon: Activity, key: 'menteeActivity', section: 'reports' },
  { href: '/mentor/analytics', icon: BarChart3, key: 'analytics', section: 'reports' },
  { href: '/mentor/feedback', icon: MessageSquareText, key: 'feedback', section: 'reports' },
];

export const PORTAL_NAV_LINKS: NavLink[] = [
  { href: '/portal', icon: LayoutDashboard, key: 'dashboard', exact: true },
  { href: '/portal/profile', icon: User, key: 'myProfile' },
  // Their own projects, not the public showcase at /projects (#1114).
  { href: '/portal/projects', icon: FolderKanban, key: 'projects', capability: 'projects' },
  // The open roles of the programme's employers (#1830).
  { href: '/portal/jobs', icon: BriefcaseBusiness, key: 'jobs', capability: 'placements' },
  // Opted-in mentors only (#938) — consent-gated, see /api/mentors.
  { href: '/mentors', icon: Users, key: 'mentorDirectory', capability: 'mentorship' },
  { href: '/todos', icon: ListChecks, key: 'todos' },
  // The shared inbox, not a portal-only copy of it (#1156).
  { href: '/messages', icon: MessageSquare, key: 'messages' },
  { href: '/portal/interactions', icon: BookOpen, key: 'interactionLogs' },
  { href: '/portal/notes', icon: Lock, key: 'myNotes' },
  // Group sessions open to them (#1856).
  { href: '/portal/events', icon: Presentation, key: 'groupEvents', capability: 'mentorship' },
  // Their own copy of the activity report their mentor and admin already
  // read about them (#1915) — transparency, not a scoreboard.
  { href: '/portal/insights', icon: Activity, key: 'myInsights' },
  // The career-tips archive (#1469). Linked from the sidebar and not only
  // from the e-mail footer: the issues stay useful long after the mail is
  // gone, and someone who unsubscribed can still read them here.
  { href: '/newsletters', icon: MailOpen, key: 'newsletters', capability: 'mentorship' },
];

/**
 * The sales surface (#2580): a MENTOR of a vertical without `mentorship` works
 * on /sales — see src/lib/salesSurface.ts for who gets it and why. Every link is
 * tagged with the module it shows, so a vertical that lacked one would lose the
 * link; MARKETING carries both. Not a `NavRole`: the palette's "Go to" group
 * belongs to the three role shells, and this shell mounts no palette.
 */
export const SALES_NAV_LINKS: NavLink[] = [
  { href: '/sales', icon: LayoutDashboard, key: 'dashboard', exact: true, capability: 'pipeline' },
  { href: '/sales/board', icon: Columns3, key: 'board', capability: 'pipeline' },
  // The same records as a filterable table (#4153).
  { href: '/sales/leads', icon: List, key: 'salesLeads', capability: 'pipeline' },
  // The rep's own meetings, follow-ups and trial ends (#3778).
  { href: '/sales/calendar', icon: CalendarDays, key: 'calendar', capability: 'pipeline' },
  // The team page (#3779): team totals, per-rep counts and the leaderboard — MARKETING only.
  { href: '/sales/team', icon: Trophy, key: 'salesTeam', capability: 'pipeline', withoutCapability: 'mentorship' },
  { href: '/sales/accounts', icon: Building2, key: 'myCompanies', capability: 'companies' },
  // The rep's share of the outbox (#2960): drafts for their own leads only.
  { href: '/sales/outbox', icon: MailCheck, key: 'outbox', capability: 'pipeline', withoutCapability: 'mentorship' },
  // The shared inbox — colleagues and the team room (src/lib/salesTeamMessagingRule.ts)
  // — and the personal to-do list, both worn in this menu by RoleShell.
  { href: '/messages', icon: MessageSquare, key: 'messages' },
  { href: '/todos', icon: ListChecks, key: 'todos' },
  { href: '/notifications', icon: BellRing, key: 'notifications' },
];

/**
 * The affiliate partner's menu (docs/affiliate-module.md). The partner shell
 * (src/app/affiliate/layout.tsx) and the native app read it; a partner never
 * gets the portal's links (#3115).
 */
export const AFFILIATE_NAV_LINKS: NavLink[] = [
  { href: '/affiliate', icon: LayoutDashboard, key: 'dashboard', exact: true, capability: 'affiliate' },
  { href: '/affiliate/customers', icon: Users, key: 'affiliateCustomers', capability: 'affiliate' },
  { href: '/affiliate/commissions', icon: Receipt, key: 'affiliateCommissions', capability: 'affiliate' },
  { href: '/affiliate/payouts', icon: Wallet, key: 'affiliatePayouts', capability: 'affiliate' },
  { href: '/affiliate/payout-details', icon: Lock, key: 'affiliatePayoutDetails', capability: 'affiliate' },
  // Questions about a row (#3353) go to the ordinary support channel, kept inside the portal.
  { href: '/affiliate/support', icon: LifeBuoy, key: 'affiliateSupport', capability: 'affiliate' },
  { href: '/affiliate/contract', icon: FileSignature, key: 'affiliateContract', capability: 'affiliate' },
  // The partner guide (#4242).
  { href: '/affiliate/help', icon: HelpCircle, key: 'affiliateHelp', capability: 'affiliate' },
];

/** Roles that get a sidebar (and therefore a "Go to" group in the palette). */
export type NavRole = 'ADMIN' | 'MENTOR' | 'MENTEE';

export function navLinksForRole(role: NavRole): NavLink[] {
  if (role === 'ADMIN') return ADMIN_NAV_LINKS;
  if (role === 'MENTOR') return MENTOR_NAV_LINKS;
  return PORTAL_NAV_LINKS;
}

/**
 * Drop the links a vertical does not carry (#2351). A link with no `capability`
 * is always kept; a tagged one survives only when `caps` includes it. Passing
 * the full capability set — which INTERNSHIP always has — keeps every link, so
 * this is a no-op for today's product and only thins the sidebar for a vertical
 * that switches a module off (e.g. MARKETING has no `mentorship`, so the mentor
 * and mentorship links fall away). A `superAdminOnly` / `operatorOnly` link
 * survives only when the caller says it is one (`navAudienceAllows()`). Pure: same inputs, same array,
 * no I/O.
 */
export function visibleNavLinks(
  links: NavLink[],
  caps: readonly VerticalCapability[],
  opts: NavAudience = {},
): NavLink[] {
  return links.filter(
    (l) =>
      (!l.capability || caps.includes(l.capability)) &&
      (!l.withoutCapability || !caps.includes(l.withoutCapability)) &&
      navAudienceAllows(l, opts),
  );
}
