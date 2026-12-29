// The app's native menu (#2775): the person's web sidebar, as
// GET /api/app/navigation returns it (src/lib/appNavigation.ts on the server —
// the same list, filter and labels as the web). Only the icon is chosen here,
// by the link's key. Dependency-free so `npm test` pins it.

export interface MenuItem {
  key: string;
  href: string;
  label: string;
}

/** Ionicons glyph per nav key (`t.nav` keys in navLinks.ts); unknown keys get a neutral one. */
const ICONS: Record<string, string> = {
  dashboard: 'grid',
  board: 'albums',
  automations: 'flash',
  companies: 'business',
  myCompanies: 'business',
  salesLeads: 'list',
  salesTeam: 'podium',
  hiring: 'file-tray-full',
  requisitions: 'briefcase',
  offers: 'ribbon',
  placements: 'receipt',
  interviewRequests: 'calendar',
  interviewPanels: 'clipboard',
  candidates: 'people',
  duplicates: 'git-merge',
  mentors: 'person-add',
  mentorships: 'people-circle',
  matching: 'git-compare',
  health: 'pulse',
  mentorApplications: 'school',
  companyInquiries: 'mail-unread',
  myProfile: 'person-circle',
  profile: 'person-circle',
  projects: 'folder-open',
  jobs: 'briefcase-outline',
  mentorDirectory: 'people',
  todos: 'checkbox',
  messages: 'chatbubbles',
  notifications: 'notifications',
  interactionLogs: 'book',
  interactions: 'book',
  myNotes: 'lock-closed',
  insights: 'bulb',
  myInsights: 'analytics',
  newsletters: 'newspaper',
  nudges: 'notifications',
  mentees: 'people',
  availability: 'time',
  calendar: 'calendar',
  groupEvents: 'easel',
  menteeActivity: 'pulse',
  analytics: 'bar-chart',
  feedback: 'chatbox-ellipses',
  settings: 'settings',
  acquisition: 'mail',
  affiliates: 'wallet',
  affiliateCustomers: 'people',
  affiliateCommissions: 'receipt',
  affiliatePayouts: 'cash',
  affiliatePayoutDetails: 'card',
  affiliateSupport: 'help-buoy',
  affiliateContract: 'document-text',
  affiliateHelp: 'help-circle',
  activity: 'pulse',
  audit: 'finger-print',
  agreements: 'document-lock',
  announcements: 'megaphone',
  apiExplorer: 'code-slash',
  operations: 'server',
  applications: 'document-text',
  mentorOffers: 'hand-left',
  cohorts: 'layers',
  contributorTerms: 'document-lock',
  documents: 'document',
  forms: 'clipboard',
  email: 'mail',
  goalTemplates: 'list',
  integrations: 'git-network',
  rosterFeeds: 'sync',
  invitations: 'mail-open',
  invite: 'person-add',
  inviteMentee: 'person-add',
  meetings: 'videocam',
  messageTemplates: 'chatbox',
  migrate: 'cloud-upload',
  importPeople: 'push',
  agendaTemplates: 'list-circle',
  safeguarding: 'shield-checkmark',
  aiConsole: 'sparkles',
  slaQueue: 'alarm',
  myMentees: 'people',
  billing: 'receipt',
  organizations: 'business',
  orgAttributes: 'options',
  outbox: 'paper-plane',
  mailLog: 'mail-unread',
  reEngagement: 'refresh',
  reportSubscriptions: 'mail-unread',
  reportsExplorer: 'stats-chart',
  retention: 'shield-checkmark',
  skills: 'sparkles',
  subscribers: 'mail-open',
  notificationTemplates: 'mail',
  sources: 'radio',
  support: 'help-buoy',
  surveys: 'clipboard',
  tags: 'pricetag',
  testimonials: 'chatbox-ellipses',
  users: 'person',
  weeklyReportsAdmin: 'calendar',
  // The company and referral-partner portals (src/lib/partnerNavLinks.ts).
  talentPool: 'sparkles',
  companyTeam: 'people',
  companyProfile: 'business',
  apiKeys: 'key',
  outcomes: 'bar-chart',
};

export function menuIcon(key: string): string {
  return ICONS[key] ?? 'ellipse-outline';
}

/** Destinations the app already has as a native tab, so the menu does not list them twice. */
export const NATIVE_TABS = new Set(['/messages', '/todos', '/notifications']);

export function menuItems(items: MenuItem[]): MenuItem[] {
  return items.filter((i) => i.href.startsWith('/') && !i.href.startsWith('//') && !NATIVE_TABS.has(i.href));
}

const SHORTCUTS = 6;

/**
 * The home screen's tiles: the dashboard and the calendar first, then the
 * sidebar in its own order. They come from the server's menu rather than from
 * the role, because the same role has different pages in different products (a
 * MENTOR's calendar is /mentor/calendar in one and /sales/calendar in the other).
 */
export function homeShortcuts(menu: readonly MenuItem[], fallback: { href: string; label: string }): MenuItem[] {
  if (menu.length === 0) return [{ key: 'dashboard', ...fallback }];
  const rank = (m: MenuItem) => ({ dashboard: 0, calendar: 1 })[m.key] ?? 2;
  return [...menu].sort((a, b) => rank(a) - rank(b)).slice(0, SHORTCUTS);
}
