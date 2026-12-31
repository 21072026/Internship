import { test, expect } from '@playwright/test';
import { signInViaApi } from './helpers/auth';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('public application form creates a mentee linked to the mentor', async ({ page }) => {
  const mentorEmail = uniqueEmail('applymentor');
  const applicantEmail = uniqueEmail('applicant');
  const mentor = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Apply Mentor');

  try {
    // No auth — this is a public page.
    await page.goto(`/apply/${mentor.id}`);
    await expect(page.getByRole('heading', { name: 'Apply for mentorship' })).toBeVisible({ timeout: 10_000 });

    await page.getByLabel('Full name').fill('Walk In Applicant');
    await page.getByLabel(/^Email/).fill(applicantEmail);
    // Faster than a person could fill it is dropped as a bot (@/lib/formTiming).
    await page.waitForTimeout(3200);
    const submitted = page.waitForResponse(
      (r) => r.url().endsWith('/api/apply') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Submit application' }).click();
    await submitted;
    await expect(page.getByText('Application received')).toBeVisible({ timeout: 10_000 });
    // Where the set-password link went, and another one when it never arrives.
    await expect(page.getByTestId('mail-sent-note')).toContainText(applicantEmail);
    await page.getByTestId('mail-sent-resend').click();
    await expect(page.getByTestId('mail-sent-again')).toBeVisible();

    // A mentee account was created and a PENDING application awaits the
    // mentor's accept/decline (#1188) — no instant relation any more.
    const mentee = await prisma.user.findFirst({ where: { email: applicantEmail } });
    expect(mentee?.role).toBe('MENTEE');
    // The account speaks the language the form was read in.
    expect(mentee?.preferredLanguage).toBe('en');
    const request = await prisma.mentorshipRequest.findFirst({
      where: { preferredMentorId: mentor.id, menteeId: mentee!.id },
    });
    expect(request?.status).toBe('PENDING');
    const rel = await prisma.mentorshipRelation.findFirst({
      where: { mentorId: mentor.id, menteeId: mentee!.id },
    });
    expect(rel).toBeNull();
  } finally {
    await cleanupByEmail(applicantEmail);
    await cleanupByEmail(mentorEmail);
  }
});

test('the application links the privacy notice, and a wrong link leads home', async ({ page }) => {
  const mentorEmail = uniqueEmail('applyprivacy');
  const mentor = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Privacy Mentor');
  try {
    await page.goto(`/apply/${mentor.id}`);
    await expect(page.getByTestId('apply-privacy')).toHaveAttribute('href', '/privacy');

    await page.goto('/apply/not-a-mentor');
    await expect(page.getByText('This application link is invalid.')).toBeVisible();
    await expect(page.getByTestId('apply-elsewhere').getByRole('link').first()).toHaveAttribute('href', /callbackUrl=%2Fmentors/);
    await page.getByTestId('apply-home').click();
    await page.waitForURL((u) => u.pathname === '/');
  } finally {
    await cleanupByEmail(mentorEmail);
  }
});

test('the link wears the site header and its own share text, and stays out of the index', async ({ page }) => {
  const mentorEmail = uniqueEmail('applyshare');
  const mentor = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Share Mentor');
  try {
    await page.goto(`/apply/${mentor.id}`);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    const shared = await page.locator('meta[property="og:description"]').getAttribute('content');
    const image = await page.locator('meta[property="og:image"]').first().getAttribute('content');
    expect(new URL(image!).pathname).toBe('/apply/opengraph-image');
    expect((await page.request.get('/apply/opengraph-image')).headers()['content-type']).toContain('image/png');
    expect(shared).toContain('the mentor who shared this link');
    // Whose link it is stays on the page: a chat preview is fetched by anyone.
    expect(shared).not.toContain('Share Mentor');
  } finally {
    await cleanupByEmail(mentorEmail);
  }
});

test('an address with an account is told to sign in, and a bot opens no account', async ({ page, request }) => {
  const mentorEmail = uniqueEmail('applytaken');
  const knownEmail = uniqueEmail('applyknown');
  const botEmail = uniqueEmail('applybot');
  const mentor = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Taken Mentor');
  await seedUser(knownEmail, 'MenteePass123!', 'MENTEE', 'Known Mentee');
  try {
    for (const trap of [{ website: 'https://spam.example' }, { elapsedMs: 200 }]) {
      const res = await request.post('/api/apply', { data: { mentorId: mentor.id, fullName: 'Bot', email: botEmail, ...trap } });
      expect(res.status()).toBe(200);
    }
    expect(await prisma.user.count({ where: { email: botEmail } })).toBe(0);

    await page.goto(`/apply/${mentor.id}`);
    await page.getByLabel('Full name').fill('Known Mentee');
    await page.getByLabel(/^Email/).fill(knownEmail);
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: 'Submit application' }).click();
    const taken = page.getByTestId('apply-email-taken');
    await expect(taken).toBeVisible();
    await expect(taken.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth/signin?callbackUrl=%2Fportal');
    await expect(page.getByTestId('apply-email-taken-password')).toHaveAttribute('href', '/auth/forgot');
  } finally {
    for (const email of [botEmail, knownEmail, mentorEmail]) await cleanupByEmail(email);
  }
});

test('a mentee who is signed in is led to the request, not to a form that opens a second account', async ({ page }) => {
  const mentorEmail = uniqueEmail('applylisted');
  const hiddenEmail = uniqueEmail('applyhidden');
  const menteeEmail = uniqueEmail('applymember');
  const listed = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Listed Mentor');
  const hidden = await seedUser(hiddenEmail, 'MentorPass123!', 'MENTOR', 'Hidden Mentor');
  await seedUser(menteeEmail, 'MenteePass123!', 'MENTEE', 'Apply Member');
  try {
    await prisma.user.update({ where: { id: listed.id }, data: { publicProfile: true, consents: { create: { type: 'MENTOR_DIRECTORY_VISIBILITY', grantedAt: new Date() } } } });
    expect((await signInViaApi(page.request, menteeEmail, 'MenteePass123!')).ok).toBe(true);

    await page.goto(`/apply/${listed.id}`);
    await expect(page.getByTestId('apply-member')).toContainText(menteeEmail);
    await expect(page.getByRole('button', { name: 'Submit application' })).toHaveCount(0);
    await page.getByTestId('apply-member').getByRole('link').click();
    await page.waitForURL((u) => u.pathname === '/portal' && u.searchParams.get('mentor') === listed.id);

    // A mentor who is not in the directory cannot be asked by name.
    await page.goto(`/apply/${hidden.id}`);
    await expect(page.getByTestId('apply-member').getByRole('link')).toHaveAttribute('href', '/portal');
  } finally {
    for (const email of [menteeEmail, hiddenEmail, mentorEmail]) await cleanupByEmail(email);
  }
});
