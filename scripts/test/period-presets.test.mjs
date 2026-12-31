// The periods a date range can be set to (src/lib/periodPresets.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERIOD_PRESETS, periodOf, presetOf } from '../../src/lib/periodPresets.ts';

const at = (s) => new Date(`${s}T12:00:00Z`);
const range = (p, day) => Object.values(periodOf(p, at(day))).join(' ');

test('rolling periods include today', () => {
  assert.equal(range('last7', '2026-03-03'), '2026-02-25 2026-03-03');
  assert.equal(range('last30', '2026-12-31'), '2026-12-02 2026-12-31');
  assert.equal(range('last365', '2026-12-31'), '2026-01-01 2026-12-31');
});

test('calendar periods cross the year and know the length of a month', () => {
  assert.equal(range('lastMonth', '2028-03-31'), '2028-02-01 2028-02-29');
  assert.equal(range('lastMonth', '2027-01-15'), '2026-12-01 2026-12-31');
  assert.equal(range('thisQuarter', '2026-05-20'), '2026-04-01 2026-05-20');
  assert.equal(range('lastQuarter', '2027-02-10'), '2026-10-01 2026-12-31');
  assert.equal(range('lastYear', '2027-02-10'), '2026-01-01 2026-12-31');
});

test('a range is recognised as its preset, anything else is custom', () => {
  const now = at('2026-08-18');
  for (const p of PERIOD_PRESETS) {
    const { from, to } = periodOf(p, now);
    assert.equal(presetOf(from, to, now), p);
  }
  assert.equal(presetOf('', '', now), '');
  assert.equal(presetOf('2026-01-02', '', now), 'custom');
  assert.equal(presetOf('2026-01-02', '2026-01-09', now), 'custom');
});
