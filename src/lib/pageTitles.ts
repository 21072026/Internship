import type { Dictionary } from '@/i18n/dictionaries';
import {
  ADMIN_NAV_LINKS,
  AFFILIATE_NAV_LINKS,
  MENTOR_NAV_LINKS,
  PORTAL_NAV_LINKS,
  SALES_NAV_LINKS,
} from './navLinks';

/**
 * The tab title of a page that does not declare its own (WCAG 2.4.2, #4356).
 * Most signed-in pages are client components and cannot export metadata, so all
 * of them showed the product's home title. The root layout asks here instead:
 * a page in a menu is called what the menu calls it, a detail page below it gets
 * the same name, and the pages no menu lists are named below from the heading
 * they already show.
 *
 * A record's name never goes into the title: it would stay in the browser
 * history of a shared computer.
 */
type Pick = (t: Dictionary) => string;

/** `[x]` matches one segment; the first match wins, and it beats the menu. */
const EXTRA: readonly (readonly [string, Pick])[] = [
  ['/account', (t) => t.account.title],
  ['/account/feedback', (t) => t.myFeedback.title],
  ['/admin/affiliates/customers', (t) => t.affiliateAdmin.groupCustomers],
  ['/admin/affiliates/payments', (t) => t.affiliateAdmin.subtabPayments],
  ['/admin/affiliates/invoices', (t) => t.affiliateInvoices.tab],
  ['/admin/affiliates/partners', (t) => t.affiliateAdmin.partnersTitle],
  ['/admin/affiliates/applications', (t) => t.affiliateApplications.title],
  ['/admin/affiliates/funnel', (t) => t.affiliateFunnel.tab],
  ['/admin/affiliates/commissions', (t) => t.affiliateAdmin.commissionsTitle],
  ['/admin/affiliates/payouts', (t) => t.affiliateAdmin.payoutsTitle],
  ['/admin/affiliates/import', (t) => t.affiliateAdmin.groupImport],
  ['/admin/affiliates/settings', (t) => t.affiliateSettings.title],
  ['/admin/affiliates/help', (t) => t.affiliateAdmin.guideTab],
  ['/admin/analytics/closure', (t) => t.closure.title],
  ['/admin/analytics/executive', (t) => t.executive.title],
  ['/admin/analytics/outcomes', (t) => t.outcomes.title],
  ['/admin/analytics/report', (t) => t.analytics.fullReportTitle],
  ['/admin/analytics/roi', (t) => t.roi.title],
  ['/admin/cohorts/eligibility', (t) => t.eligibility.title],
  ['/admin/invite/bulk', (t) => t.bulkInvite.title],
  ['/admin/matching/rounds', (t) => t.matchRounds.title],
  ['/admin/matching/rounds/[id]', (t) => t.matchRounds.title],
  ['/admin/organizations/new', (t) => t.orgWizard.title],
  ['/admin/organizations/[id]/pipeline', (t) => t.pipelineStages.title],
  ['/admin/plan-requests', (t) => t.planRequests.title],
  ['/admin/programs/[id]/journey', (t) => t.programJourney.title],
  ['/admin/support/reports', (t) => t.adminReports.title],
  ['/admin/support/reports/[id]', (t) => t.adminReports.title],
  ['/announcements', (t) => t.announcementFeed.pageTitle],
  ['/apply/[id]', (t) => t.apply.title],
  ['/auth/forgot', (t) => t.auth.forgotTitle],
  ['/auth/magic', (t) => t.auth.magicTitle],
  ['/auth/magic/complete', (t) => t.auth.magicTitle],
  ['/auth/magic/sent', (t) => t.auth.magicSentTitle],
  ['/auth/partner-accept', (t) => t.affiliateAdmin.title],
  ['/auth/register', (t) => t.auth.createAccount],
  ['/auth/reset', (t) => t.auth.resetTitle],
  ['/auth/social/consent', (t) => t.auth.socialConsentTitle],
  ['/auth/sso', (t) => t.auth.ssoTitle],
  ['/auth/sso/complete', (t) => t.auth.ssoTitle],
  ['/auth/verify', (t) => t.account.emailSection],
  ['/company', (t) => t.company.title],
  ['/company/analytics', (t) => t.companyAnalytics.title],
  ['/company/calendar', (t) => t.calendar.title],
  ['/company/candidates/[id]', (t) => t.nav.candidates],
  ['/company/integrations', (t) => t.companyIntegrations.title],
  ['/company/profile', (t) => t.companyProfile.title],
  ['/company/requisitions', (t) => t.nav.requisitions],
  ['/company/requisitions/[id]', (t) => t.nav.requisitions],
  ['/company/talent-pool', (t) => t.talentPool.title],
  ['/company/team', (t) => t.companyTeam.title],
  ['/consent/renew', (t) => t.consentRenew.title],
  ['/contact-permission/confirm', (t) => t.contactPermissionPage.confirmTitle],
  ['/contact-permission/opt-out', (t) => t.contactPermissionPage.optOutTitle],
  ['/document-review/[token]', (t) => t.documentReview.tokenTitle],
  ['/help', (t) => t.helpCenter.title],
  ['/interest/confirm', (t) => t.interest.title],
  ['/interest/unsubscribe', (t) => t.interest.unsubscribe],
  ['/meeting-feedback/[token]', (t) => t.meetingFeedback.pageTitle],
  ['/join/[slug]/mentor', (t) => t.applyMentor.title],
  ['/join/[slug]', (t) => t.auth.createAccount],
  ['/mentor/mentees/new', (t) => t.mentor.newMentee],
  ['/newsletter/unsubscribe', (t) => t.newsletter.unsubTitle],
  ['/offline', (t) => t.offline.title],
  ['/onboarding', (t) => t.onboarding.mentor.title],
  ['/onboarding/contributor-terms', (t) => t.contributorTerms.stepTitle],
  ['/portal/applications', (t) => t.portalApplications.title],
  ['/portal/calendar', (t) => t.portal.calendarTitle],
  ['/portal/goals', (t) => t.portal.tabs.goals],
  ['/portal/journey', (t) => t.portal.tabs.journey],
  ['/portal/requests', (t) => t.portal.tabs.requests],
  ['/print/post-campaign/[id]', (t) => t.nav.acquisition],
  ['/re-engage', (t) => t.reEngagement.leaveTitle],
  ['/reports/unsubscribe', (t) => t.reportSubscriptions.unsubTitle],
  ['/rsvp/[token]', (t) => t.nav.meetings],
  ['/s/[token]', (t) => t.nav.surveys],
  ['/sales/reports', (t) => t.sales.reports.title],
  ['/security-setup', (t) => t.securitySetup.title],
  ['/share', (t) => t.share.title],
  ['/source', (t) => t.sourcePortal.title],
  ['/source/integrations', (t) => t.companyIntegrations.title],
  ['/source/outcomes', (t) => t.sourceOutcomes.title],
  ['/testimonials/approve', (t) => t.testimonials.approveTitle],
  ['/u/[token]', (t) => t.unsubscribe.centerTitle],
  ['/weekly-reports/booklet/[id]', (t) => t.adminWeeklyReports.bookletTitle],
  ['/weekly-reports/print', (t) => t.weeklyReports.printDiary],
];

const MENU = [
  ...ADMIN_NAV_LINKS,
  ...MENTOR_NAV_LINKS,
  ...PORTAL_NAV_LINKS,
  ...SALES_NAV_LINKS,
  ...AFFILIATE_NAV_LINKS,
];

function matches(pattern: string, path: string): boolean {
  const a = pattern.split('/');
  const b = path.split('/');
  return a.length === b.length && a.every((part, i) => part === b[i] || (part.startsWith('[') && b[i] !== ''));
}

/** The page's own name, or null for one that keeps the product's title. */
export function pageTitleFor(path: string | null, t: Dictionary): string | null {
  if (!path) return null;
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const extra = EXTRA.find(([pattern]) => matches(pattern, clean));
  if (extra) return extra[1](t);
  const link = MENU.filter((l) => clean === l.href || (!l.exact && clean.startsWith(`${l.href}/`))).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
  return link ? (t.nav[link.key as keyof Dictionary['nav']] ?? null) : null;
}
