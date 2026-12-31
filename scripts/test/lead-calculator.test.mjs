import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { LEAD_EXAMPLE, leadFieldsFrom, leadPlan } = await import('../../src/lib/leadCalculator.ts');
const { LEAD_CALCULATOR } = await import('../../src/lib/leadCalculatorCopy.ts');
const { parseTypedNumber } = await import('../../src/lib/money.ts');

test('the target is worked back step by step, in whole people', () => {
  // 20,000 / 2,000 = 10 customers; 10 / 30 % = 34 offers; 34 / 50 % = 68 meetings; 68 / 25 % = 272 leads.
  const plan = leadPlan(LEAD_EXAMPLE);
  assert.deepEqual([plan.customers, plan.offers, plan.meetings, plan.leads], [10, 34, 68, 272]);
  // The weakest rate gains the most from the same five points.
  assert.deepEqual(plan.levers.map((l) => [l.rate, l.to, l.leads]), [['meeting', 30, 227], ['won', 35, 232], ['offer', 55, 248]]);
});

test('floating point never adds a person', () => {
  const plan = leadPlan({ target: 300, value: 100, meeting: 10, offer: 30, won: 10 });
  assert.deepEqual([plan.customers, plan.offers, plan.meetings, plan.leads], [3, 30, 100, 1000]);
});

test('no plan from a missing, zero or impossible figure; a rate of 100 has nothing to gain', () => {
  for (const bad of [{ value: null }, { value: 0 }, { won: 101 }, { meeting: 0 }]) assert.equal(leadPlan({ ...LEAD_EXAMPLE, ...bad }), null);
  assert.deepEqual(leadPlan({ ...LEAD_EXAMPLE, won: 100 }).levers.map((l) => l.rate).sort(), ['meeting', 'offer']);
  assert.equal(leadPlan({ ...LEAD_EXAMPLE, won: 98 }).levers.find((l) => l.rate === 'won').to, 100);
});

test('a shared link fills the fields; anything else in the address is dropped', () => {
  assert.equal(leadFieldsFrom({}).target, '20000');
  assert.deepEqual(leadFieldsFrom({ target: '50000', won: '12.5', value: '<b>', offer: ['1', '2'] }), { target: '50000', value: '', meeting: '', offer: '', won: '12.5' });
});

test('a typed number is read with either thousands separator', () => {
  for (const [raw, n] of [['20.000', 20000], ['20,000', 20000], ['1.234,50', 1234.5], ['12,5', 12.5], ['0,5', 0.5], ['30 %', 30], ['', null], ['-5', null], ['abc', null], ['12k', null]]) {
    assert.equal(parseTypedNumber(raw), n, raw);
  }
});

test('title and description fit a search result, in every language with the same shape', () => {
  for (const [l, c] of Object.entries(LEAD_CALCULATOR)) {
    assert.ok(`${c.nav}: ${c.title}`.length <= 72, `${l} ${`${c.nav}: ${c.title}`.length}`);
    assert.ok(c.description.length <= 160, `${l} ${c.description.length}`);
    assert.equal(c.tips.length, 3);
    for (const [k, v] of Object.entries({ ...c.levers })) assert.ok(v.includes('{to}'), `${l} ${k}`);
    assert.ok(c.perDay.includes('{n}') && c.perDay.includes('{days}') && c.leversTitle.includes('{points}'), l);
  }
});
