// i18n-scopes: no-dictionary — step keys index the `tourCopy` block on the server, not namespaces (#3599).
// In-app tours (#2067) — the registry. Client-safe and dependency-free; unit-
// tested in scripts/test/tours.test.mjs.
//
// A tour is DATA: which role gets it, and an ordered list of steps, each
// anchored to an element by its `data-tour-id` attribute (never a CSS selector
// a refactor breaks) and worded by keys of the `tourCopy.tours` dictionary
// block. Adding a tour is an entry here plus its EN/TR/DE strings — no new
// component. The runtime is src/components/guidance/TourProvider.tsx.
//
// A step whose target is not on the screen (a capability the org lacks, the
// sidebar folded away on a phone) is skipped; a tour with no visible step is
// not offered at all and is NOT recorded as seen, so it is offered again where
// it can actually be shown.

export type TourPlacement = 'right' | 'bottom' | 'left' | 'top';

export interface TourStep {
  /** The `data-tour-id` of the element the step points at. */
  targetId: string;
  /** Key under `tourCopy.tours.<tourId>.steps` holding `{ title, body }`. */
  key: string;
  placement: TourPlacement;
}

export interface TourDef {
  id: string;
  /**
   * The shell that offers it automatically on a first visit. 'AFFILIATE' is the
   * partner portal's shell (#4245), whatever the account's own role: an admin
   * linked to a partner record sees the partner tour there, not the admin one.
   * 'SALES' is the /sales shell, where a MENTOR of a sales vertical works.
   */
  role: 'ADMIN' | 'MENTOR' | 'SALES' | 'AFFILIATE';
  steps: readonly TourStep[];
}

/** What GET /api/guidance/tour answers: one tour's words and the bubble's buttons. */
export interface TourCopy {
  labels: { next: string; back: string; skip: string; done: string; progress: string };
  steps: Record<string, { title: string; body: string }>;
}

export const TOURS = [
  {
    id: 'admin-first-run',
    role: 'ADMIN',
    steps: [
      { targetId: 'nav-board', key: 'board', placement: 'right' },
      { targetId: 'nav-candidates', key: 'candidates', placement: 'right' },
      { targetId: 'nav-users', key: 'invite', placement: 'right' },
      { targetId: 'nav-settings', key: 'settings', placement: 'right' },
      { targetId: 'account-menu', key: 'help', placement: 'right' },
    ],
  },
  {
    id: 'mentor-first-run',
    role: 'MENTOR',
    steps: [
      { targetId: 'nav-myMentees', key: 'mentees', placement: 'right' },
      { targetId: 'nav-board', key: 'board', placement: 'right' },
      { targetId: 'nav-interactionLogs', key: 'interactions', placement: 'right' },
      { targetId: 'account-menu', key: 'help', placement: 'right' },
    ],
  },
  {
    // A sales rep's first sign-in (#4287): /sales has no onboarding wizard.
    id: 'sales-first-run',
    role: 'SALES',
    steps: [
      { targetId: 'nav-dashboard', key: 'home', placement: 'right' },
      { targetId: 'nav-board', key: 'board', placement: 'right' },
      { targetId: 'nav-salesLeads', key: 'leads', placement: 'right' },
      { targetId: 'account-menu', key: 'help', placement: 'right' },
    ],
  },
  {
    // The partner portal (#4245): home (link and commission terms), then the
    // screens a partner comes back to, ending at the guide.
    id: 'affiliate-first-run',
    role: 'AFFILIATE',
    steps: [
      { targetId: 'nav-dashboard', key: 'home', placement: 'right' },
      { targetId: 'nav-affiliateCustomers', key: 'customers', placement: 'right' },
      { targetId: 'nav-affiliateCommissions', key: 'commissions', placement: 'right' },
      { targetId: 'nav-affiliatePayouts', key: 'payouts', placement: 'right' },
      { targetId: 'nav-affiliatePayoutDetails', key: 'payoutDetails', placement: 'right' },
      { targetId: 'nav-affiliateHelp', key: 'help', placement: 'right' },
    ],
  },
] as const satisfies readonly TourDef[];

export function tourById(id: string): TourDef | null {
  return (TOURS as readonly TourDef[]).find((t) => t.id === id) ?? null;
}

/** The tour a role's shell offers on a first visit, if any. */
export function firstRunTourFor(role: string | null | undefined): TourDef | null {
  return (TOURS as readonly TourDef[]).find((t) => t.role === role) ?? null;
}

/** The UserGuidanceState key a tour's seen/dismissed state lives under. */
export function tourGuidanceKey(id: string): string {
  return `tour:${id}`;
}

/** What a finished or abandoned tour records. */
export type TourOutcome = 'completed' | 'dismissed';

/**
 * A per-BROWSER switch that suppresses only the automatic offer — the e2e
 * suite seeds it (e2e/global-setup.ts, like the cookie-consent choice) so a
 * first-run tour does not open over every other spec's first page. The record
 * of what a person has seen stays on the server; this never writes it, and a
 * person can still start a tour themselves.
 */
export const GUIDANCE_AUTOSTART_KEY = 'guidance-autostart';
