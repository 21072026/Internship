import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { INTEGRATION_GROUPS, INTEGRATION_LABELS, PUBLIC_INTEGRATIONS, integrationsFor } = await import('../../src/lib/integrationsPage.ts');
const { PUBLIC_ROUTES } = await import('../../src/lib/publicRoutes.ts');
const { locales } = await import('../../src/i18n/config.ts');

test('every connection is written in every language, once', () => {
  assert.equal(new Set(PUBLIC_INTEGRATIONS.map((i) => i.key)).size, PUBLIC_INTEGRATIONS.length);
  for (const i of PUBLIC_INTEGRATIONS) for (const l of locales) assert.ok(i.copy[l]?.t && i.copy[l]?.d, `${i.key} ${l}`);
  for (const l of locales) assert.equal(INTEGRATION_LABELS[l].missing.length, INTEGRATION_LABELS.en.missing.length, l);
});

test('neither product shows an empty group, and a detail link is a public page', () => {
  const paths = new Set(PUBLIC_ROUTES.map((r) => r.path));
  for (const product of ['internship', 'marketing']) {
    for (const g of INTEGRATION_GROUPS) assert.ok(integrationsFor(product).some((i) => i.group === g), `${product} ${g}`);
  }
  for (const i of PUBLIC_INTEGRATIONS) if (i.href) assert.ok(paths.has(i.href), i.href);
  assert.ok(paths.has('/integrations'));
});

test('the marketing product never reads about interns or a campus', () => {
  for (const i of integrationsFor('marketing')) {
    for (const l of locales) assert.doesNotMatch(`${i.copy[l].t} ${i.copy[l].d}`, /intern(ship|s)?\b|praktik|stajyer|mentor|mentee|campus|kampüs/i, `${i.key} ${l}`);
  }
});

// "What is not there yet" has to be taken off the page the day it ships.
test('what the page says is missing is still missing', () => {
  for (const path of ['src/app/api/scim', 'src/app/scim', 'src/app/api/v1/scim']) assert.ok(!existsSync(new URL(`../../${path}`, import.meta.url)), path);
});
