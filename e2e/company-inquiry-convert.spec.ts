import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { confirmDialog, acceptConfirmDialog, cancelConfirmDialog } from './helpers/confirm';
import { freshIp } from './helpers/rateLimit';

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PASSWORD = 'AdminPass123';

/** A public enquiry, exactly as /for-companies leaves it: NEW and org-less. */
async function seedInquiry(email: string, companyName: string) {
  return prisma.companyInquiry.create({
    data: {
      companyName,
      contactName: 'Ada Lovelace',
      email,
      openRoles: 'Two junior developers',
      status: 'NEW',
      consentAt: new Date(),
    },
    select: { id: true },
  });
}

async function dropInquiry(inquiryId: string) {
  const inquiry = await prisma.companyInquiry
    .findUnique({ where: { id: inquiryId }, select: { convertedCompanyId: true } })
    .catch(() => null);
  await prisma.companyInquiry.delete({ where: { id: inquiryId } }).catch(() => {});
  if (inquiry?.convertedCompanyId) {
    await prisma.company.delete({ where: { id: inquiry.convertedCompanyId } }).catch(() => {});
  }
}

// #1863: an inbound enquiry used to be re-keyed by hand into a Company and a
// login across three screens. One action now does it — and the properties that
// make it safe to click are the ones worth pinning: the login is an INVITATION
// (nobody sets a password for somebody else, and no credential is ever in the
// response), both new rows carry a tenant, and a second conversion is refused.
test('an admin converts an enquiry into a company plus an invited login', async ({ page }) => {
  const adminEmail = uniqueEmail('convert-admin');
  const admin = await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Convert Admin');
  const contactEmail = uniqueEmail('convert-contact');
  const companyName = `Convert Talent ${Date.now()}`;
  const inquiry = await seedInquiry(contactEmail, companyName);

  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await page.goto('/admin/company-inquiries');

    // Scoped to the row's own testid: AdminNav renders its own search box and
    // several buttons on every admin page, so nothing here is looked up by role
    // name alone.
    await page.getByTestId(`convert-inquiry-${inquiry.id}`).click();
    const dialog = page.getByTestId('convert-inquiry-dialog');
    await expect(dialog).toBeVisible();

    // Prefilled from the enquiry, and editable before submit.
    await expect(dialog.getByTestId('convert-company-name')).toHaveValue(companyName);
    await expect(dialog.getByTestId('convert-email')).toHaveValue(contactEmail);
    await dialog.getByTestId('convert-industry').fill('Software');

    await dialog.getByTestId('convert-inquiry-submit').click();
    await expect(page.getByTestId('convert-inquiry-success')).toBeVisible({ timeout: 20_000 });

    // The Company exists, with the acting admin's tenant on it — a row with a
    // NULL orgId would simply vanish once isolation is enforced (#1557).
    const company = await prisma.company.findFirst({ where: { name: companyName } });
    expect(company).not.toBeNull();
    expect(company!.orgId).not.toBeNull();
    expect(company!.contactEmail).toBe(contactEmail);
    // …and the name that goes with it.
    expect(company!.contactName).toBe((await prisma.companyInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).contactName);
    expect(company!.industry).toBe('Software');
    if (admin.orgId) expect(company!.orgId).toBe(admin.orgId);
    // The success link opens the account it created, not the list (#2560).
    await expect(page.getByTestId('convert-inquiry-open-company')).toHaveAttribute(
      'href',
      `/admin/companies/${company!.id}`,
    );

    // The login is an INVITATION, not an account: no User row yet, and the
    // invitee will register themselves and choose their own password.
    expect(await prisma.user.count({ where: { email: contactEmail } })).toBe(0);
    const invitation = await prisma.invitationToken.findFirst({ where: { email: contactEmail } });
    expect(invitation).not.toBeNull();
    expect(invitation!.role).toBe('COMPANY');
    // Without companyId the COMPANY account would sign in to nothing.
    expect(invitation!.companyId).toBe(company!.id);
    expect(invitation!.orgId).toBe(company!.orgId);
    expect(invitation!.used).toBe(false);

    // The enquiry is stamped, not deleted — it is the record of where the
    // relationship came from.
    const stamped = await prisma.companyInquiry.findUnique({ where: { id: inquiry.id } });
    expect(stamped!.convertedCompanyId).toBe(company!.id);
    expect(stamped!.convertedAt).not.toBeNull();
    expect(stamped!.status).toBe('CLOSED');
    expect(stamped!.handledById).toBe(admin.id);

    // And the row now links to what it became instead of offering the action
    // a second time.
    await page.getByTestId('convert-inquiry-done').click();
    await page.goto('/admin/company-inquiries');
    await page.getByRole('button', { name: 'All' }).click();
    await expect(page.getByTestId(`inquiry-converted-${inquiry.id}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`convert-inquiry-${inquiry.id}`)).toHaveCount(0);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email: contactEmail } });
    await dropInquiry(inquiry.id);
    await prisma.company.deleteMany({ where: { name: companyName } });
    await cleanupByEmail(adminEmail);
  }
});

test('an enquiry is found by what was written, and shows that the sender wrote before', async ({ page }) => {
  const adminEmail = uniqueEmail('inquiry-search-admin');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Search Admin');
  const email = uniqueEmail('inquiry-search');
  const stamp = Date.now();
  const first = await seedInquiry(email, `Müller Find ${stamp}`);
  await prisma.companyInquiry.update({ where: { id: first.id }, data: { status: 'CLOSED', message: `Zwei Plätze ${stamp}`, createdAt: new Date(Date.now() - 864e5) } });
  const second = await seedInquiry(email, `Find Again ${stamp}`);
  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await page.goto('/admin/company-inquiries');
    const search = page.getByTestId('company-inquiries-search');
    const list = page.getByTestId('company-inquiries-list');
    await search.fill(`mueller ${stamp}`);
    await expect(page.getByTestId('empty-no-matches')).toBeVisible();
    await search.fill(`again ${stamp}`);
    await expect(list).toContainText(`Find Again ${stamp}`);
    await expect(page).toHaveURL(/search=again/);

    await page.getByTestId(`inquiry-earlier-${second.id}`).click();
    await expect(list).toContainText(`Müller Find ${stamp}`);
    await expect(list).toContainText(`Find Again ${stamp}`);
    await expect(page.getByTestId(`inquiry-earlier-${first.id}`)).toHaveCount(0);
    await search.fill(`mueller plaetze ${stamp}`);
    await expect(list).not.toContainText(`Find Again ${stamp}`);
    await expect(list).toContainText(`Müller Find ${stamp}`);
  } finally {
    await dropInquiry(first.id);
    await dropInquiry(second.id);
    await cleanupByEmail(adminEmail);
  }
});

test('a second conversion of the same enquiry is refused, and the set-password link is never returned', async ({ page }) => {
  const adminEmail = uniqueEmail('convert-twice-admin');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Convert Twice Admin');
  const contactEmail = uniqueEmail('convert-twice-contact');
  const companyName = `Convert Twice ${Date.now()}`;
  const inquiry = await seedInquiry(contactEmail, companyName);

  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');

    const first = await page.request.post(`/api/admin/company-inquiries/${inquiry.id}/convert`, {
      data: { companyName, contactFullName: 'Ada Lovelace', email: contactEmail },
    });
    expect(first.status()).toBe(201);
    const created = await first.json();
    expect(created.companyId).toBeTruthy();
    expect(typeof created.emailSent).toBe('boolean');
    // A live credential must never be in an HTTP response body (#987): it would
    // be in reverse-proxy logs, devtools and every screen share.
    expect(created.token).toBeUndefined();
    expect(created.registerUrl).toBeUndefined();
    expect(JSON.stringify(created)).not.toMatch(/[0-9a-f]{40}/);

    // Second click on the same row: refused, and it names what the enquiry
    // already became so the admin can go and look at it.
    const second = await page.request.post(`/api/admin/company-inquiries/${inquiry.id}/convert`, {
      data: { companyName, contactFullName: 'Ada Lovelace', email: contactEmail },
    });
    expect(second.status()).toBe(409);
    const refusal = await second.json();
    expect(refusal.error).toBe('already_converted');
    expect(refusal.companyId).toBe(created.companyId);
    expect(refusal.companyName).toBe(companyName);

    // Exactly one of each, which is the whole point.
    expect(await prisma.company.count({ where: { name: companyName } })).toBe(1);
    expect(await prisma.invitationToken.count({ where: { email: contactEmail } })).toBe(1);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email: contactEmail } });
    await dropInquiry(inquiry.id);
    await prisma.company.deleteMany({ where: { name: companyName } });
    await cleanupByEmail(adminEmail);
  }
});

test('converting an enquiry whose address already has an account is refused and names that company', async ({ page }) => {
  const adminEmail = uniqueEmail('convert-taken-admin');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Convert Taken Admin');
  const takenEmail = uniqueEmail('convert-taken-contact');
  const existingCompanyName = `Existing Holder ${Date.now()}`;
  const existing = await prisma.company.create({ data: { name: existingCompanyName } });
  const holder = await seedUser(takenEmail, PASSWORD, 'COMPANY', 'Existing Holder Login');
  await prisma.user.update({ where: { id: holder.id }, data: { companyId: existing.id } });
  const inquiry = await seedInquiry(takenEmail, `Duplicate Enquiry ${Date.now()}`);

  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');

    const res = await page.request.post(`/api/admin/company-inquiries/${inquiry.id}/convert`, {
      data: { companyName: 'Duplicate Enquiry', contactFullName: 'Ada Lovelace', email: takenEmail },
    });
    expect(res.status()).toBe(409);
    const refusal = await res.json();
    expect(refusal.error).toBe('email_taken');
    // Naming the company is the point: the admin should link the enquiry to the
    // account that exists, not invent a second one.
    expect(refusal.companyName).toBe(existingCompanyName);

    expect(refusal.companyId).toBe(existing.id);

    // Nothing was created, and the enquiry was left alone.
    expect(await prisma.company.count({ where: { name: 'Duplicate Enquiry' } })).toBe(0);
    expect(await prisma.invitationToken.count({ where: { email: takenEmail } })).toBe(0);
    const untouched = await prisma.companyInquiry.findUnique({ where: { id: inquiry.id } });
    expect(untouched!.convertedCompanyId).toBeNull();
    expect(untouched!.status).toBe('NEW');

    // …and the screen does what the refusal says: the enquiry goes to that company.
    await page.goto('/admin/company-inquiries');
    await page.getByTestId(`convert-inquiry-${inquiry.id}`).click();
    await page.getByTestId('convert-inquiry-submit').click();
    await expect(page.getByTestId('convert-inquiry-error')).toContainText(existingCompanyName);
    await page.getByTestId(`convert-attach-${existing.id}`).click();
    await expect(page.getByTestId('convert-inquiry-success')).toContainText(existingCompanyName);
    await expect(page.getByTestId('convert-inquiry-open-company')).toHaveAttribute('href', `/admin/companies/${existing.id}`);
    const linked = await prisma.companyInquiry.findUniqueOrThrow({ where: { id: inquiry.id } });
    expect(linked.convertedCompanyId).toBe(existing.id);
    // Nobody looks after the company, so the request still waits for an answer.
    expect(linked.status).toBe('NEW');
    const twice = await page.request.post(`/api/admin/company-inquiries/${inquiry.id}/attach`, { data: { companyId: existing.id } });
    expect(twice.status()).toBe(409);
    const unknown = await page.request.post(`/api/admin/company-inquiries/${inquiry.id}/attach`, { data: { companyId: 'nobody' } });
    expect(unknown.status()).toBe(404);
  } finally {
    await dropInquiry(inquiry.id);
    await cleanupByEmail(takenEmail);
    await prisma.company.delete({ where: { id: existing.id } }).catch(() => {});
    await cleanupByEmail(adminEmail);
  }
});

test('a second enquiry from an address that already has a live invitation is refused', async ({ page }) => {
  // The gap the user lookup cannot see: nobody has REGISTERED yet, so there is
  // no User row — and without this refusal the second conversion would mint a
  // second Company with a second invitation to it, after which whichever token
  // is redeemed first silently decides which duplicate the account belongs to.
  const adminEmail = uniqueEmail('convert-pending-admin');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Convert Pending Admin');
  const contactEmail = uniqueEmail('convert-pending-contact');
  const firstName = `Pending First ${Date.now()}`;
  const secondName = `Pending Second ${Date.now()}`;
  const first = await seedInquiry(contactEmail, firstName);
  const second = await seedInquiry(contactEmail, secondName);

  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');

    const ok = await page.request.post(`/api/admin/company-inquiries/${first.id}/convert`, {
      data: { companyName: firstName, contactFullName: 'Ada Lovelace', email: contactEmail },
    });
    expect(ok.status()).toBe(201);

    const refused = await page.request.post(`/api/admin/company-inquiries/${second.id}/convert`, {
      data: { companyName: secondName, contactFullName: 'Ada Lovelace', email: contactEmail },
    });
    expect(refused.status()).toBe(409);
    const body = await refused.json();
    expect(body.error).toBe('invitation_pending');
    // It names the company the live invitation is already for, so the admin can
    // see this is the same relationship rather than a new one.
    expect(body.companyName).toBe(firstName);

    // One company, one invitation, and the second enquiry untouched.
    expect(await prisma.company.count({ where: { name: secondName } })).toBe(0);
    expect(await prisma.invitationToken.count({ where: { email: contactEmail } })).toBe(1);
    const untouched = await prisma.companyInquiry.findUnique({ where: { id: second.id } });
    expect(untouched!.convertedCompanyId).toBeNull();
    expect(untouched!.status).toBe('NEW');

    // Revoking the invitation makes the address convertible again — the same
    // rule /api/invite applies (#2071), and the reason this is a refusal rather
    // than a hard block.
    await prisma.invitationToken.updateMany({ where: { email: contactEmail }, data: { revokedAt: new Date() } });
    // The first company still holds the address, so the admin is asked first (#4550).
    const again = { companyName: secondName, contactFullName: 'Ada Lovelace', email: contactEmail };
    const asked = await page.request.post(`/api/admin/company-inquiries/${second.id}/convert`, { data: again });
    expect(asked.status()).toBe(409);
    expect((await asked.json()).possibleDuplicates.map((c: { name: string }) => c.name)).toContain(firstName);
    const afterRevoke = await page.request.post(`/api/admin/company-inquiries/${second.id}/convert`, {
      data: { ...again, confirmDuplicate: true },
    });
    expect(afterRevoke.status()).toBe(201);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email: contactEmail } });
    await dropInquiry(first.id);
    await dropInquiry(second.id);
    await prisma.company.deleteMany({ where: { name: { in: [firstName, secondName] } } });
    await cleanupByEmail(adminEmail);
  }
});

test('a COMPANY invitation whose company was deleted is refused at registration, not 500', async ({ page }) => {
  // `User.companyId` has a foreign key, so a live invitation pointing at a
  // company an admin has since deleted from /admin/companies would fail the
  // insert with a constraint error the invitee can do nothing about — and the
  // account it was trying to make would sign in to nothing anyway.
  const adminEmail = uniqueEmail('convert-orphan-admin');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Convert Orphan Admin');
  const contactEmail = uniqueEmail('convert-orphan-contact');
  const companyName = `Orphaned Company ${Date.now()}`;
  const inquiry = await seedInquiry(contactEmail, companyName);

  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    const res = await page.request.post(`/api/admin/company-inquiries/${inquiry.id}/convert`, {
      data: { companyName, contactFullName: 'Ada Lovelace', email: contactEmail },
    });
    expect(res.status()).toBe(201);
    const invitation = await prisma.invitationToken.findFirst({ where: { email: contactEmail } });
    expect(invitation!.companyId).toBeTruthy();

    // The admin deletes the company while the invitation is still live.
    await prisma.companyInquiry.updateMany({ where: { id: inquiry.id }, data: { convertedCompanyId: null } });
    await prisma.company.delete({ where: { id: invitation!.companyId! } });

    const registered = await page.request.post('/api/register', {
      headers: freshIp('register company-inquiry-convert'),
      data: { token: invitation!.token, email: contactEmail, password: 'OrphanPass123', fullName: 'Ada Lovelace', consent: true },
    });
    expect(registered.status()).toBe(400);
    expect(await prisma.user.count({ where: { email: contactEmail } })).toBe(0);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email: contactEmail } });
    await dropInquiry(inquiry.id);
    await prisma.company.deleteMany({ where: { name: companyName } });
    await cleanupByEmail(contactEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('converting an enquiry from a company on file asks before anything is created or mailed', async ({ page }) => {
  const adminEmail = uniqueEmail('convert-similar-admin');
  const admin = await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Convert Similar Admin');
  const contactEmail = uniqueEmail('convert-similar-contact');
  const stem = `Convert Similar ${Date.now()}`;
  const existing = await prisma.company.create({ data: { orgId: admin.orgId, name: `${stem} GmbH` } });
  const inquiry = await seedInquiry(contactEmail, stem);
  const companies = () => prisma.company.count({ where: { name: { startsWith: stem } } });
  const invitations = () => prisma.invitationToken.count({ where: { email: contactEmail } });

  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await page.goto('/admin/company-inquiries');
    await page.getByTestId(`convert-inquiry-${inquiry.id}`).click();
    await page.getByTestId('convert-industry').fill('Software');
    await page.getByTestId('convert-inquiry-submit').click();
    await expect(confirmDialog(page)).toContainText(existing.name);
    await cancelConfirmDialog(page);

    // Nothing happened, and the form still holds what was typed.
    await expect(page.getByTestId('convert-industry')).toHaveValue('Software');
    await expect(page.getByTestId('convert-inquiry-error')).toHaveCount(0);
    expect(await companies()).toBe(1);
    expect(await invitations()).toBe(0);
    // It offers to link the enquiry to the one on file instead.
    await expect(page.getByTestId(`convert-attach-${existing.id}`)).toHaveText(existing.name);

    await page.getByTestId('convert-inquiry-submit').click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('convert-inquiry-success')).toBeVisible({ timeout: 20_000 });
    expect(await companies()).toBe(2);
    expect(await invitations()).toBe(1);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { email: contactEmail } });
    await dropInquiry(inquiry.id);
    await prisma.company.deleteMany({ where: { name: { startsWith: stem } } });
    await cleanupByEmail(adminEmail);
  }
});
