import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRoi } from '../../src/lib/roi.ts';
import { workingText } from '../../src/lib/roiWorking.ts';
import { getDictionary } from '../../src/i18n/dictionaries.ts';

const result = computeRoi({
  currency: 'EUR',
  costs: [{ amountMinor: 1_000_000, currency: 'EUR' }, { amountMinor: 200_000, currency: 'EUR' }],
  placements: [{ valueMinor: 2_000_000, currency: 'EUR' }, { valueMinor: null, currency: 'EUR' }],
  timeSaved: { hours: 10, hourValueMinor: 4_000 },
});

const text = (key, locale) =>
  workingText(result.steps.find((s) => s.key === key), { currency: 'EUR', locale, phrases: getDictionary(locale).roi.working }).replace(/\u00a0/g, ' ');

test('the working is written in real amounts, in the reader\'s language', () => {
  assert.equal(result.ok, true);
  assert.equal(text('totalCost', 'en'), '€12,000.00 + €0.00');
  assert.equal(text('programCost', 'tr'), 'Toplanan maliyet kalemi: 2');
  assert.equal(text('timeSavedValue', 'de'), '10 Std. × 40,00 €');
  assert.equal(text('costPerPlacement', 'de'), '12.000,00 € ÷ 2');
});

test('no step leaves a placeholder or an amount in cents', () => {
  for (const locale of ['en', 'tr', 'de']) {
    for (const step of result.steps) {
      const line = text(step.key, locale);
      assert.ok(line.length > 0, step.key);
      assert.doesNotMatch(line, /[{}]|\d{5,}/, `${locale} ${step.key}: ${line}`);
    }
  }
});
