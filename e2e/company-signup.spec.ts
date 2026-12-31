import { test, expect } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';
import { PRIVACY_POLICY_VERSION } from '../src/lib/privacy';
import { isSelfSignupRecord } from '../src/lib/inquiryPlan';

// Employer self-signup (#1865, docs/company-verification.md): a company signs
// itself up, is PENDING and invisible to candidates, registers through the
// mailed link (never in the response), sees its onboarding card with the DNS
// fast path, cannot publish — and once an admin verifies it, its role is on
// the board.

const PW = 'CompanySignup123!';
const stamp = `${Date.now()}-${Math.round(Math.random() * 10000)}`;
// A synthetic work domain: unique per run so the companies never collide.
const domain = `acme-${stamp}.example`;
const contactEmail = `hr@${domain}`;
const companyName = `Acme Signup ${stamp}`;
const emails = { admin: uniqueEmail('cs-admin'), mentee: uniqueEmail('cs-mentee') };

// The org an unmapped internship host's public form lands in (src/lib/defaultOrg.ts).
async function defaultOrgId(): Promise<string> {
  const org = await prisma.organization.upsert({ where: { slug: 'default' }, update: {}, create: { slug: 'default', name: 'Default Organization' }, select: { id: true } });
  return org.id;
}

test.describe.configure({ mode: 'serial' });

let orgId: string;

test.beforeAll(async () => {
  orgId = await defaultOrgId();
  const hash = await bcrypt.hash(PW, 10);
  await prisma.user.create({ data: { email: emails.admin, password: hash, role: 'ADMIN', orgId, fullName: 'CS Admin', skills: [] } });
  await prisma.user.create({ data: { email: emails.mentee, password: hash, role: 'MENTEE', orgId, fullName: 'CS Mentee', skills: [] } });
});

test.afterAll(async () => {
  const company = await prisma.company.findFirst({ where: { name: companyName }, select: { id: true } });
  const users = await prisma.user.findMany({ where: { email: { in: [...Object.values(emails), contactEmail] } }, select: { id: true } });
  await prisma.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } }).catch(() => {});
  if (company) {
    await prisma.auditLog.deleteMany({ where: { targetId: company.id } }).catch(() => {});
    await prisma.activityLog.deleteMany({ where: { targetId: company.id } }).catch(() => {});
    await prisma.requisition.deleteMany({ where: { companyId: company.id } }).catch(() => {});
  }
  await prisma.invitationToken.deleteMany({ where: { email: contactEmail } }).catch(() => {});
  await prisma.companyInquiry.deleteMany({ where: { email: contactEmail } }).catch(() => {});
  await prisma.emailLog.deleteMany({ where: { to: contactEmail } }).catch(() => {});
  await prisma.user.deleteMany({ where: { email: { in: [...Object.values(emails), contactEmail] } } }).catch(() => {});
  if (company) await prisma.company.deleteMany({ where: { id: company.id } }).catch(() => {});
  await prisma.$disconnect();
});

const body = (extra: Record<string, unknown> = {}) => ({
  companyName,
  contactName: 'Ada Lovelace',
  email: contactEmail,
  industry: 'Robotics',
  consent: true,
  renderedAt: Date.now() - 10_000,
  ...extra,
});

test('sign-up → PENDING and invisible → registered → verified and visible', { tag: '@smoke' }, async ({ playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const freeMail = await anon.post('/api/public/signup/company', { headers: freshIp('company-signup free mail'), data: body({ email: `someone-${stamp}@gmail.com` }) });
    expect(freeMail.status()).toBe(400);
    expect((await freeMail.json()).code).toBe('free_mail_domain');

    const res = await anon.post('/api/public/signup/company', { headers: freshIp('company-signup'),
      data: body({ locale: 'de', utm: { source: 'newsletter', medium: 'email', campaign: 'spring' }, referrer: 'https://jobs.example/list?q=secret' }) });
    expect(res.status()).toBe(202);
    const text = await res.text();
    const company = await prisma.company.findFirstOrThrow({ where: { name: companyName } });
    expect(company).toMatchObject({ orgId, verificationStatus: 'PENDING', signupDomain: domain, contactName: 'Ada Lovelace' });
    const invitation = await prisma.invitationToken.findFirstOrThrow({ where: { email: contactEmail } });
    expect(invitation).toMatchObject({ role: 'COMPANY', companyId: company.id, invitedById: null });
    // Where it came from and what was accepted, on a record nobody has to answer.
    const origin = await prisma.companyInquiry.findFirstOrThrow({ where: { convertedCompanyId: company.id } });
    expect(origin).toMatchObject({
      orgId, status: 'CLOSED', email: contactEmail, locale: 'de', consentTextVersion: PRIVACY_POLICY_VERSION,
      utmSource: 'newsletter', utmMedium: 'email', utmCampaign: 'spring', referrer: 'https://jobs.example/list',
    });
    expect(isSelfSignupRecord(origin)).toBe(true);
    // The set-password link is mailed, never answered.
    expect(text).not.toContain(invitation.token);

    // The same address again answers the same, and creates nothing.
    const again = await anon.post('/api/public/signup/company', { headers: freshIp('company-signup again'), data: body() });
    expect(again.status()).toBe(202);
    expect(await prisma.company.count({ where: { name: companyName } })).toBe(1);
    expect(await prisma.companyInquiry.count({ where: { email: contactEmail } })).toBe(1);

    // What it does is repeat the lost mail: the SAME link, not a second invitation
    // (SMTP is blank under e2e, so each attempt is one EmailLog row).
    await expect.poll(() => prisma.emailLog.count({ where: { to: contactEmail } })).toBe(2);
    // It registered itself, so the mail does not say that somebody invited it.
    const { subject } = await prisma.emailLog.findFirstOrThrow({ where: { to: contactEmail } });
    expect(subject).toMatch(/^Ihr Arbeitgeberkonto bei /);
    expect(await prisma.invitationToken.findMany({ where: { email: contactEmail }, select: { token: true } })).toEqual([{ token: invitation.token }]);

    // The admins were told.
    const admin = await prisma.user.findFirstOrThrow({ where: { email: emails.admin } });
    const told = await prisma.notification.findMany({ where: { userId: admin.id, type: 'signup.companySelf' } });
    expect(told.map((n) => n.link)).toEqual(['/admin/companies?verification=PENDING']);

    // The employer registers through the link, which says so and knows the name.
    const landing = await (await anon.get(`/auth/register?token=${invitation.token}`)).text();
    expect(landing).toContain(`Employer account for ${companyName}`);
    expect(landing).toContain('Ada Lovelace');
    const registered = await anon.post('/api/register', {
      headers: freshIp('company-signup register'),
      data: { token: invitation.token, email: contactEmail, password: PW, fullName: 'Ada Lovelace', consent: true },
    });
    expect(registered.status()).toBeLessThan(300);
    const user = await prisma.user.findFirstOrThrow({ where: { email: contactEmail, orgId } });
    expect(user).toMatchObject({ role: 'COMPANY', companyId: company.id });

    // Its own onboarding: pending, with the DNS record that would verify it.
    const companyCtx = await playwright.request.newContext({ baseURL });
    try {
      expect((await signInViaApi(companyCtx, contactEmail, PW)).ok).toBe(true);
      const onboarding = await (await companyCtx.get('/api/company/onboarding')).json();
      expect(onboarding.verificationStatus).toBe('PENDING');
      expect(onboarding.domainProofRecord).toMatch(/^interncrm-verification=[0-9a-f]{32}$/);
      expect(onboarding.checklist).toMatchObject({ verified: false, requisition: false });

      // A draft is fine, publishing is not.
      const draft = await companyCtx.post('/api/requisitions', { data: { title: `Signup role ${stamp}`, status: 'DRAFT', openings: 1, filled: 0, requiredSkills: [] } });
      expect(draft.status()).toBe(201);
      const reqId = (await draft.json()).requisition.id as string;
      const publish = await companyCtx.patch(`/api/requisitions/${reqId}`, { data: { status: 'OPEN' } });
      expect(publish.status()).toBe(403);
      expect((await publish.json()).code).toBe('company_not_verified');
      // The domain check finds no record on a synthetic domain, and changes nothing.
      const proof = await companyCtx.post('/api/company/onboarding/domain-proof');
      expect((await proof.json()).code).toBe('record_not_found');

      // An admin verifies it; now it may publish, and the mentee sees the role.
      const adminCtx = await playwright.request.newContext({ baseURL });
      try {
        expect((await signInViaApi(adminCtx, emails.admin, PW)).ok).toBe(true);
        expect((await adminCtx.post(`/api/admin/companies/${company.id}/verification`, { data: { action: 'approve' } })).status()).toBe(200);
      } finally {
        await adminCtx.dispose();
      }
      expect((await companyCtx.patch(`/api/requisitions/${reqId}`, { data: { status: 'OPEN' } })).status()).toBe(200);
      const after = await (await companyCtx.get('/api/company/onboarding')).json();
      expect(after).toMatchObject({ verificationStatus: 'VERIFIED', domainProofRecord: null });

      const menteeCtx = await playwright.request.newContext({ baseURL });
      try {
        expect((await signInViaApi(menteeCtx, emails.mentee, PW)).ok).toBe(true);
        const board = await (await menteeCtx.get(`/api/portal/requisitions?q=${encodeURIComponent(`Signup role ${stamp}`)}`)).json();
        expect(board.jobs.map((j: { id: string }) => j.id)).toEqual([reqId]);
      } finally {
        await menteeCtx.dispose();
      }
    } finally {
      await companyCtx.dispose();
    }
  } finally {
    await anon.dispose();
  }
});

test('the public page renders the form and the for-companies page links to it', async ({ page }) => {
  await page.goto('/for-companies');
  await expect(page.getByTestId('for-companies-signup-link')).toBeVisible();
  await page.goto('/for-companies/signup');
  await expect(page.getByTestId('company-signup-form')).toBeVisible();
});

test('an employer finds both ways in without scrolling, in the language of the link', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/de/for-companies');
  await expect(page.getByTestId('for-companies-hero-talk')).toBeInViewport();
  const signup = page.getByTestId('for-companies-hero-signup');
  await expect(signup).toBeInViewport();
  await signup.click();
  await expect(page).toHaveURL(/\/de\/for-companies\/signup$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/de\/for-companies\/signup$/);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/de\/for-companies\/opengraph-image$/);
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/for-companies/signup');
});

test('a free mailbox is refused with the way that takes any address, and a limit says so', async ({ page }) => {
  await page.setExtraHTTPHeaders(freshIp('company-signup-free'));
  await page.goto('/for-companies/signup');
  await page.getByLabel('Company name').fill('Acme Free Mail');
  await page.getByLabel('Your name').fill('Ada Lovelace');
  await page.getByLabel(/^Work e-mail/).fill('ada@gmail.com');
  await page.getByTestId('company-signup-consent').check();
  await page.waitForTimeout(3200);
  await page.getByTestId('company-signup-submit').click();
  await expect(page.getByTestId('company-signup-error')).toContainText('not a free mail provider');
  await expect(page.getByTestId('company-signup-ask')).toHaveAttribute('href', '/for-companies#talk');

  await page.route('**/api/public/signup/company', (route) => route.fulfill({ status: 429, json: { error: 'Too many requests' } }));
  await page.getByTestId('company-signup-submit').click();
  await expect(page.getByTestId('company-signup-error')).toContainText(/too many/i);
});

test('after signing up the address is shown and can be corrected', async ({ page }) => {
  const other = `other-${stamp}.example`;
  const wrong = `hr@wrong-${other}`;
  const right = `hr@${other}`;
  const name = `Acme Typo ${stamp}`;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    // The campaign is on the page they arrive on, not on the form's own address.
    await page.goto('/for-companies?utm_source=fair&utm_campaign=berlin');
    await page.getByTestId('for-companies-hero-signup').click();
    await expect(page.getByTestId('company-signup-signin')).toHaveAttribute('href', /\/auth\/signin/);
    await page.getByLabel('Company name').fill(name);
    await page.getByLabel('Your name').fill('Ada Lovelace');
    await page.getByLabel(/^Work e-mail/).fill(wrong);
    await page.getByTestId('company-signup-consent').check();
    // Faster than a person could fill it is dropped as a bot (@/lib/formTiming).
    await page.waitForTimeout(3200);
    await page.getByTestId('company-signup-submit').click();
    // The form is gone and the page shorter: the answer must still be on screen.
    await expect(page.getByTestId('company-signup-done')).toBeInViewport();
    await expect(page.getByTestId('mail-sent-note')).toContainText(wrong);

    await page.getByTestId('mail-sent-resend').click();
    await expect(page.getByTestId('mail-sent-again')).toBeVisible();
    await expect.poll(() => prisma.emailLog.count({ where: { to: wrong } })).toBe(2);

    // Back to the form with everything still filled in.
    await page.getByTestId('mail-sent-correct').click();
    await expect(page.getByLabel('Company name')).toHaveValue(name);
    await page.getByLabel(/^Work e-mail/).fill(right);
    await page.getByTestId('company-signup-submit').click();
    await expect(page.getByTestId('mail-sent-note')).toContainText(right);
    expect(await prisma.invitationToken.count({ where: { email: right } })).toBe(1);

    const origin = await prisma.companyInquiry.findFirstOrThrow({ where: { email: right } });
    expect(origin).toMatchObject({ utmSource: 'fair', utmCampaign: 'berlin' });
    await page.setViewportSize({ width: 1280, height: 900 });
    expect((await signInViaApi(page.request, emails.admin, PW)).ok).toBe(true);
    await page.goto(`/admin/companies/${origin.convertedCompanyId}`);
    await expect(page.getByTestId('sales-lead-enquiry')).toContainText('registered the company');
    await expect(page.getByTestId('sales-lead-enquiry-source')).toHaveText('fair / berlin');
    await page.goto('/admin/company-inquiries?status=CLOSED');
    await expect(page.getByTestId(`inquiry-converted-${origin.id}`)).toContainText(`Signed up on its own: ${name}`);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email: { in: [wrong, right] } } });
    await prisma.emailLog.deleteMany({ where: { to: { in: [wrong, right] } } });
    await prisma.companyInquiry.deleteMany({ where: { email: { in: [wrong, right] } } });
    await prisma.company.deleteMany({ where: { name } });
  }
});

test('an invitation an admin sent is not repeated by the public form', async ({ request }) => {
  const email = `hr@invited-${stamp}.example`;
  const company = await prisma.company.create({ data: { orgId, name: `Acme Invited ${stamp}` } });
  const admin = await prisma.user.findFirstOrThrow({ where: { email: emails.admin } });
  try {
    await prisma.invitationToken.create({ data: { token: `inv-${stamp}`, email, role: 'COMPANY', orgId, companyId: company.id, invitedById: admin.id, expiresAt: new Date(Date.now() + 86_400_000) } });
    const res = await request.post('/api/public/signup/company', { headers: freshIp('company-signup invited'), data: body({ email }) });
    expect(res.status()).toBe(202);
    // Nothing to wait for: the absence is what is asked, after a fair moment.
    await new Promise((r) => setTimeout(r, 1500));
    expect(await prisma.emailLog.count({ where: { to: email } })).toBe(0);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email } });
    await prisma.company.deleteMany({ where: { id: company.id } });
  }
});
