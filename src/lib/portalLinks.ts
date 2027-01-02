/**
 * Where a mentee's notification opens (#4198).
 *
 * The portal was split into pages (#916) and the links stayed on `/portal`,
 * which shows none of these panels: "your weekly report was approved" opened a
 * page without weekly reports. Each target names the page AND the panel, whose
 * `id` sits on the wrapper in that page.
 */
export const PORTAL_LINKS = {
  evaluations: '/portal/goals#evaluations',
  weeklyReports: '/portal/goals#weekly-reports',
  kudos: '/portal/goals#kudos',
  questions: '/portal/requests#questions',
  certificate: '/portal/journey',
  meetingRequests: '/portal/requests#meeting-requests',
} as const;
