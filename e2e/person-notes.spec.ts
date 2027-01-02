import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, signInAsFreshUser } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';

// The administration's notes about a person (PersonNote), next to the notes a
// mentor of the pair reads too (RelationNote): who reads which, who changes one.

const PW = 'PersonNotes123!';
const admin = uniqueEmail('pn-admin');
const colleague = uniqueEmail('pn-colleague');
const observer = uniqueEmail('pn-observer');
const outsider = uniqueEmail('pn-outsider');
const mentor = uniqueEmail('pn-mentor');
const paired = uniqueEmail('pn-paired');
const alone = uniqueEmail('pn-alone');
let orgId = '';
let otherOrgId = '';
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const stamp = Date.now();
  orgId = (await prisma.organization.create({ data: { name: `PN Org ${stamp}`, slug: `pn-${stamp}` } })).id;
  otherOrgId = (await prisma.organization.create({ data: { name: `PN Other ${stamp}`, slug: `pn-other-${stamp}` } })).id;
  ids.admin = (await seedUser(admin, PW, 'ADMIN', 'PN Admin', orgId)).id;
  ids.colleague = (await seedUser(colleague, PW, 'ADMIN', 'PN Colleague', orgId)).id;
  const seen = await seedUser(observer, PW, 'ADMIN', 'PN Observer', orgId);
  await prisma.user.update({ where: { id: seen.id }, data: { adminLevel: 'OBSERVER' } });
  await seedUser(outsider, PW, 'ADMIN', 'PN Outsider', otherOrgId);
  ids.mentor = (await seedUser(mentor, PW, 'MENTOR', 'PN Mentor', orgId)).id;
  ids.paired = (await seedUser(paired, PW, 'MENTEE', 'PN Paired', orgId)).id;
  ids.alone = (await seedUser(alone, PW, 'MENTEE', 'PN Alone', orgId)).id;
  ids.relation = (await prisma.mentorshipRelation.create({ data: { orgId, mentorId: ids.mentor, menteeId: ids.paired, status: 'ACTIVE' } })).id;
});

test.afterAll(async () => {
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
  for (const email of [paired, alone, mentor, observer, colleague, admin, outsider]) await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await prisma.$disconnect();
});

test('an admin keeps notes on a person nobody mentors yet, and only its writer rewords one', async ({ page }) => {
  await signInAndSettle(page, admin, PW, '/admin');
  await page.goto(`/admin/candidates/${ids.alone}`);
  const panel = page.getByTestId('person-notes');
  await expect(panel.getByTestId('person-note-share')).toHaveCount(0);
  await panel.getByRole('textbox').fill('Prefers evening calls');
  await panel.getByRole('button', { name: 'Add note' }).click();
  await expect(panel.getByText('Prefers evening calls')).toBeVisible();
  await expect(panel.getByRole('textbox')).toHaveValue('');
  await panel.getByRole('button', { name: 'Edit', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Edit' }).fill('Prefers morning calls');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByRole('textbox', { name: 'Edit' })).toHaveCount(0);
  await expect(panel.getByText('Prefers morning calls')).toBeVisible();
  const note = await prisma.personNote.findFirstOrThrow({ where: { userId: ids.alone } });
  expect(note).toMatchObject({ orgId, authorId: ids.admin, body: 'Prefers morning calls' });
  const url = `/api/admin/people/${ids.alone}/notes`;

  // Another tenant, a mentor and the person: nothing to read, nothing to change.
  for (const [email, home, status] of [[outsider, '/admin', 404], [mentor, '/mentor', 403], [alone, '/portal', 403]] as const) {
    await signInAsFreshUser(page, email, PW, home);
    expect((await page.request.get(url)).status(), email).toBe(status);
    expect((await page.request.post(url, { data: { body: 'planted' } })).status(), email).toBe(status);
    expect((await page.request.delete(`${url}/${note.id}`)).status(), email).toBe(status);
  }
  // An observer reads it and has no controls.
  await signInAsFreshUser(page, observer, PW, '/admin');
  await page.goto(`/admin/candidates/${ids.alone}`);
  await expect(panel.getByText('Prefers morning calls')).toBeVisible();
  await expect(panel.getByRole('textbox')).toHaveCount(0);
  await expect(panel.getByRole('button')).toHaveCount(0);
  // A colleague cannot put words into the writer's mouth, but can clear it away.
  await signInAsFreshUser(page, colleague, PW, '/admin');
  expect((await page.request.patch(`${url}/${note.id}`, { data: { body: 'x' } })).status()).toBe(404);
  await page.goto(`/admin/candidates/${ids.alone}`);
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await acceptConfirmDialog(page);
  await expect(panel.getByText('No notes yet.')).toBeVisible();
  expect(await prisma.personNote.count({ where: { userId: ids.alone } })).toBe(0);
});

test('on a pair the admin chooses whether the mentor reads the note, and sees the mentor\'s own', async ({ page }) => {
  await prisma.relationNote.create({ data: { relationId: ids.relation, authorId: ids.mentor, body: 'Shy in meetings' } });
  await signInAndSettle(page, admin, PW, '/admin');
  await page.goto(`/admin/candidates/${ids.paired}`);
  const panel = page.getByTestId('person-notes');
  await expect(panel.getByText('Shy in meetings')).toBeVisible();
  await panel.getByRole('textbox').fill('For the office only');
  await panel.getByRole('button', { name: 'Add note' }).click();
  await expect(panel.getByRole('textbox')).toHaveValue('');
  await expect(panel.getByText('For the office only')).toBeVisible();
  await panel.getByRole('textbox').fill('For the mentor too');
  await panel.getByTestId('person-note-share').check();
  await panel.getByRole('button', { name: 'Add note' }).click();
  await expect(panel.getByRole('textbox')).toHaveValue('');
  await expect(panel.getByText('For the mentor too')).toBeVisible();

  await signInAsFreshUser(page, mentor, PW, '/mentor');
  await page.goto(`/mentor/mentees/${ids.relation}`);
  const mentors = page.getByTestId('relation-notes-panel');
  await expect(mentors.getByText('For the mentor too')).toBeVisible();
  await expect(mentors.getByText('For the office only')).toHaveCount(0);
  // Only the mentor's own note can be changed here.
  await expect(mentors.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1);
});
