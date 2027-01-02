import { test, expect } from '@playwright/test';
import { openNewItem } from './helpers/newItem';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// The form builder (#1802). Its own org. An admin creates a form, builds a
// three-locale select field, sees it in the preview in each language with the
// shared validation, cannot make a free-text field matchable, is warned (not
// blocked) about a protected-characteristic proxy, cannot publish a field that
// lacks a locale, and publishes. A mentor gets 403 from every forms route.

const PW = 'FormBuilder123!';

test.describe('form builder', () => {
  const stamp = `${Date.now()}`;
  const admin = uniqueEmail('fb-admin');
  const mentor = uniqueEmail('fb-mentor');
  let orgId = '';

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `FB Org ${stamp}`, slug: `fb-${stamp}` } })).id;
    await seedUser(admin, PW, 'ADMIN', `FB Admin ${stamp}`, orgId);
    await seedUser(mentor, PW, 'MENTOR', `FB Mentor ${stamp}`, orgId);
  });

  test.afterAll(async () => {
    await prisma.formDefinition.deleteMany({ where: { orgId } });
    await prisma.orgAttribute.deleteMany({ where: { orgId } });
    for (const email of [admin, mentor]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  test('build a three-locale select, preview it, publish it', async ({ page }) => {
    test.slow();
    const key = `reg_${stamp}`;
    await signInAndSettle(page, admin, PW, '/admin');
    await gotoSettled(page, '/admin/forms');
    await openNewItem(page);
    await page.getByTestId('form-create-technical').click({ timeout: 60_000 });
    await page.getByTestId('form-create-key').fill(key);
    await page.getByTestId('form-create-submit').click();
    await page.waitForURL(/\/admin\/forms\/[a-z0-9]+$/, { timeout: 60_000 });
    const formId = page.url().split('/').pop()!;

    // A select field, written in all three languages.
    await page.getByTestId('builder-add-SELECT').click({ timeout: 60_000 });
    for (const [l, v] of [['en', 'Which track?'], ['tr', 'Hangi alan?'], ['de', 'Welcher Bereich?']] as const) await page.getByTestId(`builder-label-0-${l}`).fill(v);
    for (const [l, v] of [['en', 'Web'], ['tr', 'Web'], ['de', 'Web']] as const) await page.getByTestId(`builder-option-0-0-${l}`).fill(v);
    await page.getByTestId('builder-add-option-0').click();
    for (const [l, v] of [['en', 'Data'], ['tr', 'Veri']] as const) await page.getByTestId(`builder-option-0-1-${l}`).fill(v);
    // An option added by mistake goes again; the names behind question and options come from their texts.
    await page.getByTestId('builder-add-option-0').click();
    await page.getByTestId('builder-remove-option-0-2').click();
    await expect(page.getByTestId('builder-option-0-2-en')).toHaveCount(0);
    await expect(page.getByTestId('builder-key-0')).toHaveValue('which_track');
    await expect(page.getByTestId('builder-option-0-1-value')).toHaveValue('data');
    await page.getByTestId('builder-technical-0').click();
    await page.getByTestId('builder-key-0').fill('track');
    await page.getByTestId('builder-required-0').check();

    // The preview renders the participant's field, in the language being edited.
    const preview = page.getByTestId('builder-preview');
    await expect(preview.getByText('Which track?')).toBeVisible();
    await page.getByTestId('builder-preview-locale').selectOption('tr');
    await expect(preview.getByText('Hangi alan?')).toBeVisible();
    await expect(preview.getByTestId('preview-track').locator('option')).toHaveText([/./, 'Web', 'Veri']);
    // Validation is the shared validateResponse(): a required field left empty.
    await page.getByTestId('builder-preview-errors').check();
    await expect(preview.getByTestId('preview-track-error')).toBeVisible();
    await preview.getByTestId('preview-track').selectOption('data');
    await expect(preview.getByTestId('preview-track-error')).toHaveCount(0);

    // Free text can never feed matching — the toggle is disabled.
    await page.getByTestId('builder-add-LONG_TEXT').click();
    await expect(page.getByTestId('builder-matchable-1')).toBeDisabled();
    // A proxy for a protected characteristic warns, never blocks.
    await page.getByTestId('builder-technical-1').click();
    await page.getByTestId('builder-key-1').fill('birth_year');
    await expect(page.getByTestId('builder-proxy-warning-1')).toBeVisible();
    for (const l of ['en', 'tr', 'de'] as const) await page.getByTestId(`builder-label-1-${l}`).fill(`Year ${l}`);

    // The 'data' option lacks German: the screen names it and holds the
    // publish button — the same missingLocales() the server refuses with
    // (asserted at the API in e2e/form-definitions.spec.ts).
    await expect(page.getByTestId('builder-missing-locales')).toContainText('Which track? (DE)');
    await expect(page.getByTestId('builder-publish')).toBeDisabled();
    // Saving an incomplete draft is fine; only publishing needs every language.
    await page.getByTestId('builder-save').click();
    await expect(page.getByTestId('builder-message')).toHaveAttribute('role', 'status');
    expect((await prisma.formDefinition.findUniqueOrThrow({ where: { id: formId } })).publishedAt).toBeNull();

    await page.getByTestId('builder-option-0-1-de').fill('Daten');
    await expect(page.getByTestId('builder-missing-locales')).toHaveCount(0);
    await page.getByTestId('builder-publish').click();
    await page.getByRole('button', { name: /^Publish$/ }).last().click();
    await expect(page.getByTestId('form-version-badge')).toContainText('Live', { timeout: 30_000 });
    const saved = await prisma.formDefinition.findUniqueOrThrow({ where: { id: formId }, include: { fields: { orderBy: { sortOrder: 'asc' } } } });
    expect(saved.publishedAt).not.toBeNull();
    expect(saved.fields.map((f) => [f.key, f.type, f.required, f.matchable])).toEqual([['track', 'SELECT', true, false], ['birth_year', 'LONG_TEXT', false, false]]);
    expect(saved.fields[0].labels).toEqual({ en: 'Which track?', tr: 'Hangi alan?', de: 'Welcher Bereich?' });

    // The API refuses matchable free text too, not only the toggle.
    const refused = await page.request.put(`/api/admin/forms/${formId}`, { data: { fields: [{ key: 'bio', type: 'TEXT', labels: { en: 'x', tr: 'x', de: 'x' }, matchable: true }] } });
    expect([refused.status(), (await refused.json()).code]).toEqual([400, 'not_matchable']);
  });

  test('a question fills one of the organisation’s own fields', async ({ page, browser }) => {
    test.slow();
    const region = await prisma.orgAttribute.create({ data: { orgId, key: 'region', labelEn: 'Region', labelTr: '', labelDe: '', type: 'SELECT', options: ['North', 'South'] } });
    await signInAndSettle(page, admin, PW, '/admin');
    const made = await page.request.post('/api/admin/forms', { data: { key: `profile_${stamp}`, audience: 'MENTOR', surface: 'PROFILE', fields: [] } });
    const formId = (await made.json()).form.id as string;
    await gotoSettled(page, `/admin/forms/${formId}`);

    // Naming the field on a new choice brings its options along; a question of another kind is not offered it.
    await page.getByTestId('builder-add-NUMBER').click();
    await expect(page.getByTestId('builder-fills-0')).toHaveCount(0);
    await page.getByTestId('builder-field-0').getByRole('button', { name: 'Remove' }).click();
    await page.getByTestId('builder-add-SELECT').click();
    await page.getByTestId('builder-fills-0').selectOption('region');
    await expect(page.getByTestId('builder-option-0-1-value')).toHaveValue('South');
    await page.getByTestId('builder-technical-0').click();
    await page.getByTestId('builder-key-0').fill('where');
    for (const l of ['en', 'tr', 'de'] as const) await page.getByTestId(`builder-label-0-${l}`).fill(`Where ${l}`);
    await page.getByTestId('builder-option-0-1-value').fill('elsewhere');
    await expect(page.getByTestId('builder-fills-lost-0')).toHaveCount(0);
    await page.getByTestId('builder-add-option-0').click();
    await page.getByTestId('builder-option-0-2-value').fill('abroad');
    await expect(page.getByTestId('builder-fills-lost-0')).toContainText('abroad');
    for (const l of ['en', 'tr', 'de'] as const) await page.getByTestId(`builder-option-0-2-${l}`).fill('Abroad');
    await page.getByTestId('builder-publish').click();
    await page.getByRole('button', { name: /^Publish$/ }).last().click();
    await expect(page.getByTestId('form-version-badge')).toContainText('Live', { timeout: 30_000 });
    const refused = await page.request.put(`/api/admin/forms/${formId}`, { data: { fields: [{ key: 'years', type: 'NUMBER', labels: { en: 'x' }, attributeKey: 'region' }] } });
    expect([refused.status(), (await refused.json()).code]).toEqual([400, 'attribute_unfit']);

    const own = await browser.newPage();
    await signInAndSettle(own, mentor, PW, '/mentor');
    const { id: userId } = await prisma.user.findFirstOrThrow({ where: { email: mentor, orgId }, select: { id: true } });
    const stored = async () => (await prisma.userAttributeValue.findFirst({ where: { userId, attributeId: region.id } }))?.value ?? null;
    const answer = async (where: string | null) => expect((await own.request.put('/api/forms/responses', { data: { definitionId: formId, answers: { where } } })).status()).toBe(200);
    await answer('North');
    expect(await stored()).toBe('North');
    // The option goes by another value there, and is found by its name.
    await answer('elsewhere');
    expect(await stored()).toBe('South');
    // Corrected by hand: the same answer again does not undo it, and neither does one without a counterpart.
    await prisma.userAttributeValue.updateMany({ where: { userId, attributeId: region.id }, data: { value: 'North' } });
    await answer('elsewhere');
    await answer('abroad');
    expect(await stored()).toBe('North');
    await answer(null);
    expect(await stored()).toBeNull();
    await own.close();
  });

  test('a new form starts with the questions of an existing one', async ({ page }) => {
    test.slow();
    const key = `src_${stamp}`;
    const source = await prisma.formDefinition.create({
      data: {
        orgId, key, audience: 'MENTOR', surface: 'PROFILE', version: 1, title: { en: `Skills ${stamp}` },
        fields: { create: [
          { key: 'track', type: 'SELECT', labels: { en: 'Track?' }, options: [{ value: 'web', labels: { en: 'Web' } }], required: true, sortOrder: 0 },
          { key: 'gone', type: 'TEXT', labels: { en: 'Gone?' }, sortOrder: 1, archivedAt: new Date() },
          { key: 'city', type: 'TEXT', labels: { en: 'City?' }, sortOrder: 2, attributeKey: 'no_longer_there' },
        ] },
      },
    });
    await signInAndSettle(page, admin, PW, '/admin');
    await gotoSettled(page, '/admin/forms');
    await page.getByTestId(`form-copy-${key}`).click({ timeout: 60_000 });
    await expect(page.getByTestId('form-create-from')).toHaveValue(source.id);
    await expect(page.locator('#form-create-title-en')).toHaveValue(`Skills ${stamp} (copy)`);
    await page.getByTestId('form-create-submit').click();
    await page.waitForURL(/\/admin\/forms\/[a-z0-9]+$/, { timeout: 60_000 });
    const copy = await prisma.formDefinition.findUniqueOrThrow({ where: { id: page.url().split('/').pop()! }, include: { fields: { orderBy: { sortOrder: 'asc' } } } });
    expect(copy).toMatchObject({ orgId, audience: 'MENTOR', surface: 'PROFILE', version: 1, publishedAt: null });
    // What it no longer asks stays behind, and a field the organisation dropped is not filled.
    expect(copy.fields.map((f) => [f.key, f.required, f.attributeKey])).toEqual([['track', true, null], ['city', false, null]]);

    const other = await prisma.organization.create({ data: { name: `FB Other ${stamp}`, slug: `fb-other-${stamp}` } });
    try {
      const foreign = await prisma.formDefinition.create({ data: { orgId: other.id, key, audience: 'MENTEE', surface: 'PROFILE', version: 1 } });
      const res = await page.request.post('/api/admin/forms', { data: { key: `x_${stamp}`, audience: 'MENTEE', surface: 'PROFILE', fields: [], copyFrom: foreign.id } });
      expect(res.status()).toBe(404);
    } finally {
      await prisma.formDefinition.deleteMany({ where: { orgId: other.id } });
      await prisma.organization.delete({ where: { id: other.id } });
    }
  });

  test('a non-admin gets 403 from every forms route', async ({ page }) => {
    await signInAndSettle(page, mentor, PW, '/mentor');
    const any = await prisma.formDefinition.findFirst({ where: { orgId }, select: { id: true } });
    const id = any?.id ?? 'x';
    expect((await page.request.get('/api/admin/forms')).status()).toBe(403);
    expect((await page.request.post('/api/admin/forms', { data: {} })).status()).toBe(403);
    expect((await page.request.get(`/api/admin/forms/${id}`)).status()).toBe(403);
    expect((await page.request.put(`/api/admin/forms/${id}`, { data: { fields: [] } })).status()).toBe(403);
    expect((await page.request.delete(`/api/admin/forms/${id}`)).status()).toBe(403);
    expect((await page.request.post(`/api/admin/forms/${id}/publish`)).status()).toBe(403);
  });
});
