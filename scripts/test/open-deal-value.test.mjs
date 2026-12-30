// Unit tests for an account's open value (#4273, src/lib/openDealValue.ts).
//
// Run: npm run test:unit
//
// Worth pinning: a won deal stays ACTIVE, so its estimate must not count as
// open, and two currencies are never added into one figure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { isOpenDeal, openValueText } = await import('../../src/lib/openDealValue.ts');

const STAGES = [{ key: 'NEW' }, { key: 'WON', isTerminal: true }, { key: 'LOST', isOffPath: true }];
const deal = (pipelineStatus, valueMinor, currency = 'EUR', status = 'ACTIVE') => ({
  status,
  pipelineStatus,
  value: valueMinor === null ? null : { valueMinor, currency },
});

test('open is an active record on an open stage', () => {
  assert.equal(isOpenDeal(deal('NEW', 1), STAGES), true);
  assert.equal(isOpenDeal(deal('WON', 1), STAGES), false);
  assert.equal(isOpenDeal(deal('LOST', 1), STAGES), false);
  assert.equal(isOpenDeal(deal('NEW', 1, 'EUR', 'COMPLETED'), STAGES), false);
});

test('open deals are added per currency; the rest is left out', () => {
  const deals = [deal('NEW', 10_000), deal('NEW', 2_300), deal('NEW', 5_000, 'CHF'), deal('WON', 99_900), deal('NEW', null)];
  const text = openValueText(deals, STAGES, 'en');
  assert.match(text, /123/);
  assert.match(text, / · /);
  assert.doesNotMatch(text, /999|173/);
  assert.equal(openValueText([deal('WON', 99_900)], STAGES, 'en'), '');
});
