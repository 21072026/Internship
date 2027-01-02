import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, setOrgFeature, uniqueEmail } from './helpers/db';
import { acceptConfirmDialog } from './helpers/confirm';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// Everybody's answers to one form: counted per answer across versions, the
// people behind an answer, and the same list as a file. Its own organisations.

const PW = 'FormAnswers123!';
const L = (en: string) => ({ en, tr: en, de: en });

test('the answers to a form are counted, filtered and exported', async ({ page }) => {
  test.slow();
  const stamp = `${Date.now()}`;
  const emails = ['admin', 'other', 'program', 'ada', 'bo', 'cy', 'dormant', 'mentor'].map((n) => uniqueEmail(`fa-${n}`));
  const [admin, otherAdmin, programAdmin, ada, bo, cy, dormant, mentor] = emails;
  const org = await prisma.organization.create({ data: { name: `FA Org ${stamp}`, slug: `fa-${stamp}` } });
  const other = await prisma.organization.create({ data: { name: `FA Other ${stamp}`, slug: `fa-o-${stamp}` } });
  const options = [{ value: 'web', labels: L('Web') }, { value: 'data', labels: L('Data') }];
  const form = (version: number, fields: object[]) =>
    prisma.formDefinition.create({ data: { orgId: org.id, key: 'intake', audience: 'MENTEE', surface: 'PROFILE', version, title: L('Intake'), publishedAt: new Date(), fields: { create: fields as never } } });
  try {
    await setOrgFeature(org.id, 'REPORT_EXPORT', true);
    await seedUser(admin, PW, 'ADMIN', 'FA Admin', org.id);
    await seedUser(otherAdmin, PW, 'ADMIN', 'FA Other', other.id);
    await seedUser(programAdmin, PW, 'ADMIN', 'FA Program', org.id);
    await prisma.user.updateMany({ where: { email: programAdmin }, data: { adminLevel: 'PROGRAM_ADMIN' } });
    const adaId = (await seedUser(ada, PW, 'MENTEE', `Ada ${stamp}`, org.id)).id;
    const boId = (await seedUser(bo, PW, 'MENTEE', `Bo ${stamp}`, org.id)).id;
    await seedUser(cy, PW, 'MENTEE', `Cy ${stamp}`, org.id);
    const dormantId = (await seedUser(dormant, PW, 'MENTEE', `Dora ${stamp}`, org.id)).id;
    const mentorId = (await seedUser(mentor, PW, 'MENTOR', `Mo ${stamp}`, org.id)).id;
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId, menteeId: dormantId, dormantSince: new Date() } });
    const track = { key: 'track', type: 'SELECT', labels: L('Which track?'), options, sortOrder: 0 };
    const v1 = await form(1, [track, { key: 'hobby', type: 'TEXT', labels: L('Your hobby?'), sortOrder: 1 }]);
    const v2 = await form(2, [track]);
    const answer = (userId: string, definitionId: string, fieldKey: string, value: string) => prisma.formResponse.create({ data: { orgId: org.id, userId, definitionId, fieldKey, value } });
    // Bo changed their mind under v2: only the newer answer counts.
    await answer(boId, v1.id, 'track', 'web');
    await answer(boId, v2.id, 'track', 'data');
    await answer(adaId, v1.id, 'track', 'web');
    await answer(adaId, v1.id, 'hobby', 'Chess');

    await signInAndSettle(page, admin, PW, '/admin');
    await gotoSettled(page, '/admin/forms');
    await page.getByTestId('form-answers-intake').click();
    await expect(page.getByTestId('form-count-track-web')).toContainText('1');
    await expect(page.getByTestId('form-count-track-data')).toContainText('1');
    await expect(page.getByTestId('form-question-hobby')).toContainText('No longer asked');
    await expect(page.getByTestId(`form-answers-row-${adaId}`)).toContainText('Chess');

    await page.getByTestId('form-count-track-data').click();
    await expect(page.getByTestId(`form-answers-row-${adaId}`)).toHaveCount(0);
    await expect(page.getByTestId(`form-answers-row-${boId}`)).toBeVisible();
    await expect(page).toHaveURL(/answer=track%3Adata/);
    const file = await page.request.get((await page.getByTestId('form-answers-export').getAttribute('href'))!);
    expect(file.status()).toBe(200);
    const csv = await file.text();
    expect(csv).toContain('Which track?');
    expect(csv).toContain(`Bo ${stamp}`);
    expect(csv).not.toContain(`Ada ${stamp}`);

    // Cy answered nothing and a dormant first contact is left alone: one person to remind, once a day.
    await page.reload();
    await expect(page.getByTestId('form-owing')).toContainText('1 person');
    await page.getByTestId('form-remind').click();
    await acceptConfirmDialog(page);
    await expect.poll(() => prisma.notification.count({ where: { user: { email: cy } } })).toBe(1);
    expect(await (await page.request.post(`/api/admin/forms/${v2.id}/remind`)).json()).toEqual({ owing: 1, reminded: 0 });
    expect(await prisma.notification.count({ where: { user: { email: { in: [dormant, ada] } } } })).toBe(0);

    for (const [who, status] of [[otherAdmin, 404], [programAdmin, 403], [ada, 403]] as const) {
      await page.context().clearCookies();
      await signInAndSettle(page, who, PW, who === ada ? '/portal' : '/admin');
      expect((await page.request.get(`/api/admin/forms/${v2.id}/answers`)).status(), who).toBe(status);
    }
  } finally {
    await prisma.formDefinition.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } });
  }
});
