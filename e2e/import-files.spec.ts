import { test, expect } from '@playwright/test';
import * as XLSX from 'xlsx';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog, confirmDialog } from './helpers/confirm';

// #4371: a list arrives the way Excel or another system wrote it — a workbook,
// a Windows-encoded CSV, headers in the admin's language — and is importable
// without editing the file first.
const PW = 'AdminPass123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a workbook with Turkish headers is read, mapped and imported in parts', async ({ page }) => {
  test.setTimeout(120_000);
  const adminEmail = uniqueEmail('if-admin');
  await seedUser(adminEmail, PW, 'ADMIN', 'IF Admin');
  const tag = `if-${Date.now()}`;
  const total = 503;
  try {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Adı', 'Soyadı', 'İletişim', 'Cep Telefonu', 'Mezuniyet'],
      ['Şengül', 'Güğercin', `${tag}-1@example.com`, 491701112222, new Date(Date.UTC(2026, 0, 31))],
      ...Array.from({ length: total - 1 }, (_, i) => [`Kişi${i}`, `Örnek${i}`, `${tag}-${i + 2}@example.com`]),
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Liste');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['x']]), 'Notlar');
    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;

    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    await page.getByTestId('import-file').setInputFiles({ name: 'liste.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
    await expect(page.getByTestId('import-file-status')).toContainText('Liste');
    await expect(page.getByTestId('import-csv')).toHaveValue(/Şengül,Güğercin/);

    // "İletişim" could be anything, so the admin says what it is.
    await expect(page.getByTestId('column-mapping-missing')).toContainText('Email');
    await expect(page.getByTestId('column-mapping-unused')).toContainText('Mezuniyet');
    await expect(page.getByTestId('import-dry-run')).toBeDisabled();
    await page.getByTestId('column-mapping-email').selectOption({ label: 'İletişim' });

    await page.getByTestId('import-dry-run').click();
    const created = page.getByTestId('import-preview-counts').locator('[data-status="CREATE"]');
    await expect(created).toHaveAttribute('data-count', String(total), { timeout: 30_000 });
    expect(await prisma.user.count({ where: { email: { startsWith: tag } } })).toBe(0);

    await page.getByTestId('import-run').click();
    await expect(page.getByTestId('import-preview')).toHaveAttribute('data-dry-run', 'false', { timeout: 60_000 });
    await expect(created).toHaveAttribute('data-count', String(total));
    // The second part's rows keep their place in the file.
    await expect(page.getByTestId(`import-preview-row-${total}`)).toContainText(`${tag}-${total}@example.com`);
    expect(await prisma.user.count({ where: { email: { startsWith: tag } } })).toBe(total);
    expect(await prisma.user.findFirst({ where: { email: `${tag}-1@example.com` }, select: { fullName: true, phone: true } })).toEqual({
      fullName: 'Şengül Güğercin',
      phone: '491701112222',
    });
  } finally {
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    await cleanupByEmail(adminEmail);
  }
});

test('a Windows CSV keeps its umlauts, and an old .xls says what to do', async ({ page }) => {
  const adminEmail = uniqueEmail('if-admin2');
  await seedUser(adminEmail, PW, 'ADMIN', 'IF Admin Two');
  try {
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    const input = page.getByTestId('import-file');
    await input.setInputFiles({ name: 'liste.csv', mimeType: 'text/csv', buffer: Buffer.from('Vorname;Nachname;E-Mail\r\nJürgen;Groß;juergen@example.com', 'latin1') });
    await expect(page.getByTestId('import-csv')).toHaveValue(/Jürgen;Groß/);
    await expect(page.getByTestId('column-mapping-firstName')).toHaveValue('0');
    await expect(page.getByTestId('column-mapping-missing')).toHaveCount(0);

    await input.setInputFiles({ name: 'alt.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]) });
    await expect(page.getByTestId('import-file-status')).toContainText('.xlsx');
    // The list that was there stays.
    await expect(page.getByTestId('import-csv')).toHaveValue(/Jürgen;Groß/);
  } finally {
    await cleanupByEmail(adminEmail);
  }
});

test('whoever was imported gets a sign-in link with one button, once they have none yet', async ({ page }) => {
  const adminEmail = uniqueEmail('if-access-admin');
  await seedUser(adminEmail, PW, 'ADMIN', 'IF Access Admin');
  const tag = `ifa-${Date.now()}`;
  const people = () => prisma.user.findMany({ where: { email: { startsWith: tag } }, select: { id: true, password: true }, orderBy: { email: 'asc' } });
  try {
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('import-template').click()]);
    expect(file.suggestedFilename()).toBe('people.xlsx');

    await page.getByTestId('import-csv').fill(`Full name,Email\nAda One,${tag}-1@example.com\nBen Two,${tag}-2@example.com`);
    await page.getByTestId('import-run').click();
    const next = page.getByTestId('import-next');
    await expect(next.getByTestId('import-send-access')).toContainText('(2)');
    await expect(next.getByTestId('import-next-pair')).toHaveAttribute('href', '/admin/matching/rounds');
    // One tag for everyone on the list, and the way to exactly them.
    await next.getByTestId('import-tag-name').fill(`Fair ${tag}`);
    await next.getByTestId('import-tag-add').click();
    await expect(next.getByTestId('import-tag')).toContainText(`Tagged “Fair ${tag}”: 2`);
    const tagged = await prisma.tag.findFirstOrThrow({ where: { name: `Fair ${tag}` }, select: { id: true, _count: { select: { users: true } } } });
    expect(tagged._count.users).toBe(2);
    await expect(next.getByTestId('import-tag-list')).toHaveAttribute('href', `/admin/candidates?tags=${tagged.id}`);
    // A record nobody can sign in to, so the link for a first password may be sent.
    const [first, second] = await people();
    expect(first.password).toBe('!imported-no-login');

    // Inviting somebody who is on the list already leads to the link instead.
    const invite = await page.request.post('/api/invite', { data: { email: `${tag}-1@example.com`, role: 'MENTEE' } });
    expect(invite.status()).toBe(409);
    expect((await invite.json()).code).toBe('needs_access');
    const roster = await page.request.post('/api/admin/invite/bulk', { data: { rows: `${tag}-1@example.com`, defaultRole: 'MENTEE', dryRun: true } });
    expect((await roster.json()).rows[0]).toMatchObject({ status: 'skip', reason: 'needs_access' });

    // Somebody with a password is not sent one.
    await prisma.user.update({ where: { id: second.id }, data: { password: '$2a$10$notarealhashnotarealhashno' } });
    await next.getByTestId('import-send-access').click();
    await expect(next.getByRole('status').first()).toContainText('no usable address: 1');
    await expect(next.getByTestId('import-send-access')).toHaveCount(0);
    expect(await prisma.passwordResetToken.count({ where: { userId: first.id, purpose: 'SET_INITIAL', used: false } })).toBe(1);
    expect(await prisma.passwordResetToken.count({ where: { userId: second.id } })).toBe(0);

    // The candidates list finds who cannot sign in yet, and only them.
    await gotoSettled(page, `/admin/candidates?search=${tag}`);
    const list = page.getByTestId('candidates-desktop-list');
    await expect(list.getByText('Ben Two')).toBeVisible();
    await page.getByTestId('candidates-no-access-filter').click();
    await expect(list.getByText('Ben Two')).toHaveCount(0);
    await expect(list.getByText('Ada One')).toBeVisible();
  } finally {
    await prisma.tag.deleteMany({ where: { name: `Fair ${tag}` } });
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    await cleanupByEmail(adminEmail);
  }
});

// The other side of the same record: the person signs up on their own, is told
// the address is taken, and gets to a password from there.
test('an imported person who signs up is led to choosing a password', async ({ page }) => {
  const email = uniqueEmail('if-selfsignup');
  const person = await prisma.user.create({ data: { email, password: '!imported-no-login', fullName: 'Imported Self', role: 'MENTEE' } });
  try {
    await gotoSettled(page, '/auth/register');
    await page.fill('input[name="fullName"]', 'Imported Self');
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', 'Quiet-Harbour-4821!');
    await page.fill('input[name="confirmPassword"]', 'Quiet-Harbour-4821!');
    await page.locator('input[type="checkbox"][name="consent"]').check();
    await page.getByRole('button', { name: /Create Account/i }).click();

    await page.getByTestId('register-email-taken-password').click();
    await expect(page).toHaveURL(/\/auth\/forgot$/);
    await expect(page.locator('input[type="email"]')).toHaveValue(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect.poll(() => prisma.passwordResetToken.count({ where: { userId: person.id, used: false } })).toBe(1);
  } finally {
    await cleanupByEmail(email);
  }
});

test('a list that names mentors points to the move of a whole programme', async ({ page }) => {
  const email = uniqueEmail('if-mentor-col');
  await seedUser(email, PW, 'ADMIN', 'IF Mentor Column');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    const box = page.getByTestId('import-csv');
    await box.fill('Name;E-Mail\nAda Weber;ada@demo.example.com');
    await expect(page.getByTestId('import-dry-run')).toBeEnabled();
    await expect(page.getByTestId('import-names-mentors')).toHaveCount(0);
    await box.fill('Name;E-Mail;Betreuung\nAda Weber;ada@demo.example.com;Eva Klein');
    const hint = page.getByTestId('import-names-mentors');
    await expect(hint).toContainText('Betreuung');
    await hint.getByRole('link').click();
    await expect(page).toHaveURL(/\/admin\/migrate$/);
  } finally {
    await cleanupByEmail(email);
  }
});

test('an import is taken back: the new people go, one that was worked with stays', async ({ page }) => {
  const adminEmail = uniqueEmail('if-undo-admin');
  const olderEmail = uniqueEmail('if-undo-older');
  await seedUser(adminEmail, PW, 'ADMIN', 'IF Undo Admin');
  const older = await seedUser(olderEmail, PW, 'MENTEE', 'IF Undo Older');
  const tag = `ifu-${Date.now()}`;
  try {
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    await page.getByTestId('import-csv').fill(`Full name,Email\nAda One,${tag}-1@example.com\nBen Two,${tag}-2@example.com\nCem Three,${tag}-3@example.com`);
    await page.getByTestId('import-run').click();
    await expect(page.getByTestId('import-undo')).toBeVisible();
    // Somebody corrected this one in the meantime.
    const edited = await prisma.user.findFirstOrThrow({ where: { email: `${tag}-2@example.com` }, select: { id: true } });
    await prisma.user.update({ where: { id: edited.id }, data: { phone: '+49 30 1', updatedAt: new Date(Date.now() + 60_000) } });

    await page.getByTestId('import-undo').click();
    await expect(confirmDialog(page)).toContainText('(3)');
    await acceptConfirmDialog(page);
    await expect(page.getByText('Import undone. Removed: 2. Kept because they were already being worked with: 1.')).toBeVisible();
    await expect(page.getByTestId('import-next')).toHaveCount(0);
    expect((await prisma.user.findMany({ where: { email: { startsWith: tag } }, select: { id: true } })).map((u) => u.id)).toEqual([edited.id]);

    // The route takes no account that is not a fresh import.
    const res = await page.request.post('/api/admin/import/undo', { data: { ids: [older.id] } });
    expect(await res.json()).toEqual({ removed: 0, kept: 1 });
    expect(await prisma.user.count({ where: { email: olderEmail } })).toBe(1);
  } finally {
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    await cleanupByEmail(olderEmail);
    await cleanupByEmail(adminEmail);
  }
});
