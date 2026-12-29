// The spam filter of the public forms: node --test --experimental-strip-types scripts/test/form-timing.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_FILL_MS, looksAutomated } from '../../src/lib/formTiming.ts';

const now = 1_000_000_000;

test('a filled honeypot or an instant submit is automated; a person is not', () => {
  assert.equal(looksAutomated({ honeypot: 'http://spam', elapsedMs: 60_000, now }), true);
  assert.equal(looksAutomated({ honeypot: '', elapsedMs: MIN_FILL_MS - 1, now }), true);
  assert.equal(looksAutomated({ honeypot: '', elapsedMs: MIN_FILL_MS, now }), false);
  assert.equal(looksAutomated({ now }), false);
});

test("the visitor's clock never decides when the browser measured the time itself", () => {
  assert.equal(looksAutomated({ elapsedMs: 20_000, renderedAt: now, now }), false);
  assert.equal(looksAutomated({ elapsedMs: 100, renderedAt: now - 60_000, now }), true);
});

test('a page from before a deploy: an instant submit is caught, a clock running ahead is not', () => {
  assert.equal(looksAutomated({ renderedAt: now - 60_000, now }), false);
  assert.equal(looksAutomated({ renderedAt: now - 10, now }), true);
  assert.equal(looksAutomated({ renderedAt: now + 5 * 60_000, now }), false);
});
