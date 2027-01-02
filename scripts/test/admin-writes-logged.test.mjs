import test from 'node:test';
import assert from 'node:assert/strict';
import { locales } from '../../src/i18n/config.ts';
import { existsSync, globSync, readFileSync } from 'node:fs';

// Every admin route that writes leaves a line in the activity log or the audit
// trail: in the route, in the module named here, or it says why it leaves none.

const ROOT = 'src/app/api/admin/';
const LOGS = /\b(logAdminChange|logActivity|recordOrgWrite)\(|(activityLog|auditLog)\s*\.create/;

/** The write is logged by this module, not by the route. */
const LOGGED_IN = {
  'attributes/import': 'lib/csvImportRoute',
  'mentors/limits/import': 'lib/csvImportRoute',
  'companies/[id]/contact-permission': 'lib/contactPermission',
  'company-inquiries/[id]/attach': 'lib/inquiryAttach',
  'company-inquiries/[id]/convert': 'lib/companyProvisioning',
  'email-suppressions/[id]/release': 'lib/emailSuppression',
  'import/marketing-accounts': 'lib/marketingImportStore',
  'marketing-accounts': 'lib/marketingImportStore',
  'integrations/chat/[id]': 'lib/chat/workspaces',
  'integrations/chat/deliveries/[id]/retry': 'lib/chat/workspaces',
  'integrations/klaviyo/sync': 'lib/klaviyoSync',
  'mail-queue/[id]/cancel': 'lib/mailQueueAdmin',
  'mail-queue/[id]/retry': 'lib/mailQueueAdmin',
  'mentorship/extend': 'lib/relationExtend',
  'mentorship/certificates': 'lib/certificateIssue',
  'mentorship-requests': 'lib/mentorshipDecision',
  'organizations/[id]': 'lib/orgDeletion',
  'organizations/[id]/archive': 'lib/orgLifecycle',
  'organizations/[id]/deletion': 'lib/orgDeletion',
  'organizations/[id]/rename': 'lib/orgLifecycle',
  'outbox/[id]/discard': 'lib/outboundDrafts',
  'outbox/[id]/schedule': 'lib/outboundDrafts',
  'outbox/[id]/send': 'lib/outboundDrafts',
  'outbox/bulk': 'lib/outboundDrafts',
  'post-campaigns/[id]/recipients': 'lib/postCampaign',
  'post-campaigns/[id]/send': 'lib/postCampaign',
  'placements/[id]': 'lib/placementInvoice',
  'placements/bulk-invoice': 'lib/placementInvoice',
  'retention/prospects/[id]/erase': 'lib/prospectRetention',
  roles: 'lib/adminTiers',
  'sla/[id]/snooze': 'lib/slaBreach',
  'sla/acknowledge': 'lib/slaBreach',
  'users/[id]/bench': 'lib/bench',
  'users/bench': 'lib/bench',
  'affiliate/applications/[id]/approve': 'lib/affiliateApplicationReview',
  'affiliate/applications/[id]/reject': 'lib/affiliateApplicationReview',
  'affiliate/commissions/transition': 'lib/affiliatePaymentWriter',
  'affiliate/customers/[id]': 'lib/affiliateCustomerRemoval',
  'affiliate/customers/[id]/manual-tier': 'lib/affiliatePaymentWriter',
  'affiliate/data-import': 'lib/affiliateDataImport',
  'affiliate/debts/[partnerId]': 'lib/affiliateRepaymentWriter',
  'affiliate/invoices/import': 'lib/affiliateInvoiceImport',
  'affiliate/partners': 'lib/affiliatePartners',
  'affiliate/partners/[id]': 'lib/affiliatePaymentWriter',
  'affiliate/partners/[id]/invite': 'lib/affiliateInvite',
  'affiliate/partners/[id]/terms': 'lib/affiliatePartnerTerms',
  'affiliate/partners/[id]/terms/[termsId]': 'lib/affiliatePartnerTerms',
  'affiliate/partners/invite': 'lib/affiliateInvite',
  'affiliate/payments': 'lib/affiliatePaymentWriter',
  'affiliate/payments/[id]/refunds': 'lib/affiliateRefundWriter',
  'affiliate/payouts': 'lib/affiliatePaymentWriter',
  'affiliate/settings/contract': 'lib/affiliateContract',
  'affiliate/settings/import': 'lib/affiliateSettingsTransfer',
  ...Object.fromEntries(
    ['auto-approve', 'customer-status', 'forward-campaign', 'landing', 'plan', 'price-list', 'referral-url', 'window-notice'].map((k) => [
      `affiliate/settings/${k}`,
      'lib/affiliateProgramSettings',
    ]),
  ),
};

/** Nothing of the organization changes, or another record already names who did it. */
const NOT_LOGGED = {
  'affiliate/settings/landing/assets': 'an uploaded picture is shown only once the page is saved, and that is logged',
  'ai/company-enrich': 'a suggestion; the usage is metered',
  'ai/draft': 'a suggestion; the usage is metered',
  'ai/translate': 'a suggestion; the usage is metered',
  'analytics/closure': 'a report over chosen people, sent as POST',
  'analytics/narrative': 'a written summary of numbers; the usage is metered',
  'announcements/estimate': 'counts recipients',
  'audit-drains/test': 'sends synthetic rows',
  'automations/[id]/simulate': 'a dry run',
  'eligibility/preview': 'a dry run',
  'insights/[kind]': 'a written summary; the usage is metered',
  'integrations/chat/[id]/propose': 'proposals wait for a confirmation, which is logged',
  'integrations/klaviyo/preview': 'a dry run',
  'integrations/klaviyo/test': 'a connection test',
  'match-rounds/[id]/proposals': 'MatchProposal.updatedById; the publish is logged',
  'matching/simulate': 'a dry run',
  'mentor-suggest': 'a suggestion',
  'mentor-suggest/feedback': 'the feedback row names its author',
  'newsletters/preview': 'renders a mail',
  'notification-templates/preview': 'renders a mail',
  'nudges/[id]/preview': 'a dry run',
  'operations/errors/[id]': 'the error group itself reopens on the next occurrence',
  'organizations/[id]/sso/metadata': 'reads a pasted file; the save is logged',
  'relations/group': 'MatchDecision names who paired them',
  'report-subscriptions/[id]/test': 'sends the report to the person who asked',
  'roster-feeds/[id]/runs/[runId]/acknowledge': 'hides a finished run from the to-do list',
  'saved-views': 'a personal view; createdById',
  'saved-views/[id]': 'a personal view; createdById',
  support: 'the ticket thread names the author of every reply',
  'support/reports/[id]/github': 'the report keeps the link',
  'surveys/[id]/summary': 'a written summary; the usage is metered',
  'users/bench/reinvite': 'sends reminders that are due anyway',
  'webhooks/test': 'sends a ping',
};

const writes = globSync(`${ROOT}**/route.ts`)
  .map((file) => ({ key: file.slice(ROOT.length, -'/route.ts'.length), source: readFileSync(file, 'utf8') }))
  .filter(({ source }) => /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(source));

test('every admin write is logged, or says why not', () => {
  assert.ok(writes.length > 100);
  const silent = writes.filter(({ key, source }) => !LOGS.test(source) && !(key in LOGGED_IN) && !(key in NOT_LOGGED)).map((r) => r.key);
  assert.deepEqual(silent, [], 'call logAdminChange() (src/lib/activity.ts) after the write');
});

test('the module a route relies on does log', () => {
  for (const [route, lib] of Object.entries(LOGGED_IN)) {
    const file = `src/${lib}.ts`;
    assert.ok(existsSync(file) && LOGS.test(readFileSync(file, 'utf8')), `${route}: ${file} logs nothing`);
  }
});

test('the lists name only routes that still need them', () => {
  const silent = new Set(writes.filter((r) => !LOGS.test(r.source)).map((r) => r.key));
  const stale = [...Object.keys(LOGGED_IN), ...Object.keys(NOT_LOGGED)].filter((k) => !silent.has(k));
  assert.deepEqual(stale, []);
});

/** Outside /api/admin, where a write is mostly somebody's own work: these change or remove the organization's records. */
const SHARED = ['companies', 'companies/[id]', 'cohorts', 'cohorts/[id]', 'interactions/[id]', 'invite/[id]', 'projects', 'projects/[id]', 'requisitions', 'requisitions/[id]', 'tags', 'tags/[id]'].map((key) => ({
  key,
  source: readFileSync(`src/app/api/${key}/route.ts`, 'utf8'),
}));

test('the shared records leave a line too', () => {
  assert.deepEqual(SHARED.filter((r) => !LOGS.test(r.source)).map((r) => r.key), []);
});

test('every code logged by an admin change has a name in each language', () => {
  const codes = new Set([...writes, ...SHARED].flatMap((r) => [...r.source.matchAll(/logAdminChange\([^']*'([\w.]+)'/g)].map((m) => m[1])));
  assert.ok(codes.size > 25);
  for (const locale of locales) {
    const names = readFileSync(`src/i18n/messages/${locale}/activityLog.ts`, 'utf8');
    for (const code of codes) assert.ok(names.includes(`'${code}':`), `${locale}: ${code}`);
  }
});
