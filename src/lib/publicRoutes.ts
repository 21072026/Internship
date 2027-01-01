// i18n-scopes: no-dictionary — identifiers here (capability, route, event, consent-category names) are not namespaces (#4069).
import { isLocale } from '@/i18n/config';
import { DEFAULT_VERTICAL, verticalHasCapability, type VerticalCapability, type VerticalKey } from '@/lib/verticals';

// The public, signed-out pages of the site, one list for every machine-readable
// index of them: /sitemap.xml (app/sitemap.ts) and /llms.txt
// (app/llms.txt/route.ts). Two lists would drift — /trust, /ai and
// /accessibility were footer links on both hosts and in neither index.

/**
 * Every route that renders for a signed-out visitor, with the two deliberate
 * omissions:
 *
 *  - `/p/<userId>` — a public profile is a share link the person chose to turn
 *    on; putting it in a search index is a separate consent question and is
 *    left to its own issue.
 *  - `/apply/<mentorId>` — the per-mentor application form is a link a mentor
 *    hands out, not a landing page, and it duplicates /apply-as-mentor's
 *    funnel.
 *  - `/mentors` — the mentor directory is part of the signed-in mentee↔mentor
 *    matching flow (#938); its layout redirects an anonymous visitor to
 *    `/auth/signin`, so it belongs with the other authenticated areas below,
 *    not here (e2e/robots-sitemap.spec.ts caught it answering 307).
 *  - `/partner` — the partner-programme page (#3360) exists only where an
 *    organisation mapped the host and configured a programme; everywhere else
 *    it is a 404, and a sitemap must not list a 404.
 *  - `/announcements` — same defect, same fix: its layout redirects an
 *    anonymous visitor to `/auth/signin` (available to any signed-in role,
 *    not a public page), and the same e2e spec caught it once `/mentors` no
 *    longer masked it (the spec's resolve loop stops at its first failure).
 *
 * Authenticated areas are absent by construction, and robots.ts disallows them.
 */
/**
 * Which host lists a route (#2495). One container serves both products, and a
 * host must only advertise what it serves in ITS product: `needs` mirrors the
 * page's own guard (`requireVerticalCapability` / `requireDefaultVertical` in
 * src/lib/verticalPage.ts, or the capability check in the page itself), so the
 * marketing host's sitemap never lists a page that 404s there — or one that
 * renders but tells the other product's story (the mentorship code of conduct,
 * the mentee success stories). Absent = every vertical.
 */
export type RouteNeeds = VerticalCapability | 'default-vertical' | 'marketing-vertical';

export const PUBLIC_ROUTES: readonly {
  path: string;
  /** One line for /llms.txt (English, product-neutral — the vertical filter decides who lists it). */
  llms: string;
  priority: number;
  changeFrequency: 'daily' | 'weekly' | 'monthly';
  needs?: RouteNeeds;
}[] = [
  { path: '/', llms: 'The home page: what the product is and who it is for', priority: 1.0, changeFrequency: 'weekly' },
  { path: '/features', llms: 'The full feature catalogue', priority: 0.8, changeFrequency: 'weekly' },
  { path: '/developers', llms: 'Developers: the public API and webhooks, their contract, error types and deprecation policy', priority: 0.6, changeFrequency: 'weekly' },
  { path: '/for-companies', llms: 'For companies that host interns: what they get and how to ask for a look', priority: 0.8, changeFrequency: 'monthly', needs: 'placements' },
  { path: '/for-companies/signup', llms: 'Employer sign-up: a company creates its own account and is verified before candidates see it', priority: 0.7, changeFrequency: 'monthly', needs: 'placements' },
  { path: '/signup', llms: 'For organisations that run a mentoring programme: what the free Community plan holds and how to start', priority: 0.8, changeFrequency: 'monthly', needs: 'mentorship' },
  // The price is one of the two things a stranger searches for by name
  // (#1730), so it sits with /features rather than down among the legal
  // pages. `monthly` is honest: a published price list that changed weekly
  // would not be a published price list.
  { path: '/pricing', llms: 'Pricing: plans, how paying works, and free self-hosting under AGPL-3.0', priority: 0.8, changeFrequency: 'monthly' },
  // The solution pages (src/lib/solutions.ts holds their copy): one per job a
  // buyer searches for. Listed by hand because the edge middleware reads this
  // file; scripts/test/solutions.test.mjs fails when the two lists differ.
  { path: '/solutions', llms: 'The solution pages: one per job the product is used for', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/solutions/internship-management', llms: 'Internship management: applications, stages with deadlines, weekly reports and offers', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/solutions/internship-reports', llms: 'Internship reports: weekly reports with approval, who is missing, and a booklet to print, and what it does not replace', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/solutions/mentoring-software', llms: 'Mentoring software: matching by rule, goals, meetings and which pairs need attention', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/solutions/universities', llms: 'For universities: student internships, weekly reports and partner companies, and what is not integrated', priority: 0.7, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/solutions/job-placement', llms: 'From course to job: graduates, employer roles, interviews, offers and a record of every hire', priority: 0.7, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/solutions/move-your-programme', llms: 'Moving a running programme from Excel or another tool: four lists, original dates, preview, and what does not move', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/integrations', llms: 'What it connects to: calendars, Excel and CSV, single sign-on, API and webhooks, and what is not available', priority: 0.8, changeFrequency: 'monthly' },
  // The free templates (src/lib/publicTemplates.ts); scripts/test/public-templates.test.mjs compares the lists.
  { path: '/templates', llms: 'Free printable templates for internships and mentoring, no account needed', priority: 0.7, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/weekly-internship-report', llms: 'Weekly internship report: a one-page form to print or copy', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/internship-evaluation', llms: 'Internship evaluation form: a one-page form to print or copy', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/mentoring-agreement', llms: 'Mentoring agreement: a short text for mentor and mentee to sign', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/mentoring-session-guide', llms: 'Mentoring session guide: five questions, notes and next steps on one page', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/internship-agreement-checklist', llms: 'Internship agreement checklist: what company and intern settle before the first day', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/internship-onboarding-plan', llms: 'Onboarding plan for interns: the first weeks on one page, with a name and a date per step', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/internship-confirmation', llms: 'Internship confirmation: one-page proof of dates, hours and tasks', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/internship-reference-letter', llms: 'Reference letter for an intern (Praktikumszeugnis): a complete sample to copy and adapt', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/intern-tracker', llms: 'Intern tracker for Excel: twelve columns, a free download whose people import as they are', priority: 0.8, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/templates/first-sales-call-guide', llms: 'First sales call guide: six questions, the answers and a dated next step on one page', priority: 0.8, changeFrequency: 'monthly', needs: 'marketing-vertical' },
  { path: '/templates/sales-lead-list', llms: 'Lead list for Excel: twelve columns, a free download that imports as it is', priority: 0.8, changeFrequency: 'monthly', needs: 'marketing-vertical' },
  // The career issues of the newsletter library (src/lib/careerTips.ts); scripts/test/career-tips.test.mjs compares the lists.
  { path: '/career-tips', llms: 'Career tips for internships and first jobs, no account needed', priority: 0.7, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/cv-first-six-seconds', llms: 'What the first third of a CV has to show', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/cv-impact-bullets', llms: 'CV bullet points that state a result', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/interview-star', llms: 'The STAR method in a 90-second interview answer', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/interview-tell-me-about-yourself', llms: 'Answering "tell me about yourself" in 45 seconds', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/interview-your-questions', llms: 'Questions a candidate asks in an interview', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/linkedin-tune-up', llms: 'A LinkedIn profile for students in 20 minutes', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/portfolio-three-projects', llms: 'A developer portfolio of three projects', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/follow-up-24-hours', llms: 'The message after an interview', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/first-week-internship', llms: 'The first week of an internship', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/career-tips/cold-outreach', llms: 'A cold message for an internship that gets answered', priority: 0.6, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/lead-calculator', llms: 'Lead calculator: from a revenue target and conversion rates to the leads needed a month', priority: 0.8, changeFrequency: 'monthly', needs: 'marketing-vertical' },
  { path: '/solutions/sales-pipeline', llms: 'Sales pipeline: one board, next steps with a date, deadlines per stage', priority: 0.8, changeFrequency: 'monthly', needs: 'marketing-vertical' },
  { path: '/solutions/partner-programme', llms: 'Partner programme: commission plan, partner portal, refunds and payouts, and what stays manual', priority: 0.7, changeFrequency: 'monthly', needs: 'marketing-vertical' },
  { path: '/solutions/spreadsheet-to-crm', llms: 'Moving a lead list from a spreadsheet: import with a preview, duplicates, export', priority: 0.8, changeFrequency: 'monthly', needs: 'marketing-vertical' },
  // The public ROI calculator (#1755): the business case beside the price.
  { path: '/roi-calculator', llms: 'ROI calculator: build a business case with your own numbers and the published price', priority: 0.7, changeFrequency: 'monthly', needs: 'mentorship' },
  { path: '/apply-as-mentor', llms: 'Apply to mentor a student or graduate', priority: 0.8, changeFrequency: 'monthly', needs: 'mentorship' },
  { path: '/projects', llms: 'Public showcase of the projects interns work on', priority: 0.7, changeFrequency: 'weekly', needs: 'projects' },
  { path: '/release-notes', llms: 'What\'s new: every shipped release, dated', priority: 0.5, changeFrequency: 'daily', needs: 'default-vertical' },
  { path: '/code-of-conduct', llms: 'How everyone in the programme is expected to behave', priority: 0.3, changeFrequency: 'monthly', needs: 'mentorship' },
  { path: '/contributor-terms', llms: 'Terms for work contributed to projects on the platform', priority: 0.3, changeFrequency: 'monthly', needs: 'default-vertical' },
  { path: '/privacy', llms: 'Privacy policy (GDPR): what data is processed, why, for how long', priority: 0.3, changeFrequency: 'monthly' },
  { path: '/terms', llms: 'Terms of use', priority: 0.3, changeFrequency: 'monthly' },
  // Footer-linked on both hosts but missing here until the site audit: the
  // trust page, the accessibility statement and the AI transparency page.
  { path: '/trust', llms: 'Trust centre: security controls, subprocessors and known limitations', priority: 0.3, changeFrequency: 'monthly' },
  { path: '/ai', llms: 'How the product uses AI: what is sent to a model, what never is, how to switch it off', priority: 0.3, changeFrequency: 'monthly' },
  { path: '/accessibility', llms: 'Accessibility statement: what is known not to work yet and how to report a barrier', priority: 0.3, changeFrequency: 'monthly' },
  { path: '/accessibility/vpat', llms: 'Accessibility conformance report (VPAT 2.5): WCAG 2.2, EN 301 549 and Section 508, row by row with evidence', priority: 0.3, changeFrequency: 'monthly' },
  // Required by Google Play for apps with accounts (docs/mobile-strategy.md),
  // and the answer to an erasure question either way.
  { path: '/delete-account', llms: 'How to delete an account yourself, what is deleted and what stays', priority: 0.3, changeFrequency: 'monthly' },
  { path: '/imprint', llms: 'Imprint (legal notice, § 5 DDG)', priority: 0.3, changeFrequency: 'monthly' },
];

/**
 * The public pages that show a tenant's own work when they are read on its own
 * domain: its projects, stories and employers, and the way to become its mentor.
 * Everything else a tenant's domain can serve is our page, whose one address is ours.
 */
export function isTenantPagePath(path: string): boolean {
  return /^\/(projects|stories|employers|apply-as-mentor)(\/|$)/.test(path);
}

export function routeListedFor(vertical: VerticalKey, needs: RouteNeeds | undefined): boolean {
  if (!needs) return true;
  if (needs === 'default-vertical') return vertical === DEFAULT_VERTICAL;
  if (needs === 'marketing-vertical') return vertical === 'MARKETING';
  return verticalHasCapability(vertical, needs);
}

// Plus the sections whose pages belong to an organization and are listed one by one.
const LISTED = new Set([...PUBLIC_ROUTES.map((r) => r.path), '/employers', '/join']);

/**
 * The page a visit started on, as an enquiry stores it: a page of
 * PUBLIC_ROUTES without its language prefix, or the section it is in. Anything
 * else is null. The value comes from an anonymous browser, and an unlisted
 * address can name a person (`/p/<id>`) or carry a token.
 */
export function publicEntryPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  const parts = value.split(/[?#]/)[0].split('/').filter(Boolean);
  if (isLocale(parts[0])) parts.shift();
  const path = `/${parts.join('/')}`;
  if (LISTED.has(path)) return path;
  const section = `/${parts[0]}`;
  return LISTED.has(section) ? section : null;
}
