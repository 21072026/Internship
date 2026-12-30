import { test, expect } from '@playwright/test';
import * as XLSX from 'xlsx';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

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
