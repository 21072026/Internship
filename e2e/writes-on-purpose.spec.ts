import { expect, test } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { acceptConfirmDialog } from './helpers/confirm';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// Fields that store by themselves must not store what was only passed on the way.

const PW = 'AdminPass123';
const emails: string[] = [];
test.afterEach(async () => {
  for (const e of emails.splice(0)) await cleanupByEmail(e);
  await prisma.$disconnect();
});
const person = async (tag: string, role: 'ADMIN' | 'MENTOR' | 'MENTEE', name: string) => {
  const email = uniqueEmail(tag);
  emails.push(email);
  return seedUser(email, PW, role, name);
};

test('a stage deadline typed by keyboard is stored once, whole', async ({ page }) => {
  const admin = await person('typed-admin', 'ADMIN', 'Typed Admin');
  const mentor = await person('typed-mentor', 'MENTOR', 'Typed Mentor');
  const mentee = await person('typed-mentee', 'MENTEE', 'Typed Mentee');
  const relation = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, orgId: mentee.orgId } });
  const sent: unknown[] = [];
  page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes(`/api/mentorship/${relation.id}`)) sent.push(r.postDataJSON()); });

  await signInAndSettle(page, admin.email!, PW, '/admin');
  await gotoSettled(page, `/admin/candidates/${mentee.id}`);
  const field = page.getByTestId('stage-deadline');
  await field.focus();
  await page.keyboard.type('03152027');
  await expect(field).toHaveValue('2027-03-15');
  expect(sent).toEqual([]);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await prisma.mentorshipRelation.findUnique({ where: { id: relation.id } }))?.stageDeadline?.toISOString().slice(0, 10)).toBe('2027-03-15');
  expect(sent).toEqual([{ stageDeadline: '2027-03-15' }]);
});

test('an admin level changes only after a yes', async ({ page }) => {
  const admin = await person('tier-admin', 'ADMIN', 'Tier Admin');
  const other = await person('tier-other', 'ADMIN', 'Tier Other');
  const level = async () => (await prisma.user.findUnique({ where: { id: other.id } }))?.adminLevel ?? 'ORG_ADMIN';
  await signInAndSettle(page, admin.email!, PW, '/admin');
  await gotoSettled(page, '/admin/users');
  const select = page.getByTestId(`admin-roles-tier-${other.id}`);
  await select.selectOption('OBSERVER');
  await expect(page.getByRole('alertdialog').or(page.getByRole('dialog'))).toContainText('Tier Other');
  await page.keyboard.press('Escape');
  await expect(select).toHaveValue('ORG_ADMIN');
  expect(await level()).toBe('ORG_ADMIN');
  await select.selectOption('OBSERVER');
  await acceptConfirmDialog(page);
  await expect.poll(level).toBe('OBSERVER');
});

test('scrolling over a number field does not change the number', async ({ page }) => {
  const admin = await person('wheel-admin', 'ADMIN', 'Wheel Admin');
  await signInAndSettle(page, admin.email!, PW, '/admin');
  await gotoSettled(page, '/admin/settings');
  await expect(page.getByTestId('settings-form')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  const field = page.getByTestId('ai-monthly-quota');
  await field.fill('1200');
  await field.hover();
  await page.mouse.wheel(0, 200);
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue('1200');
});
