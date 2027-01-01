// Unit tests for the "5 dk. önce" family: relativeTime's compact style and the
// fillTemplate helper that lets a translated sentence hold a <RelativeTime>.
// The element itself is pinned in a browser (release-notes-relative-date.spec):
// Playwright compiles the JSX of an imported .tsx into its own component-test
// objects, which react-dom cannot render here.
//
// Moved from e2e/relative-time.unit.spec.ts to Node's own runner (#1598), so
// relativeTime.ts is measured by the coverage floor (scripts/check-unit-coverage.mjs).
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { relativeTime, relativeDay, isDayOnly, formatDay, formatMonth } = await import('../../src/lib/relativeTime.ts');
const { fillTemplate } = await import('../../src/components/ui/fillTemplate.ts');

const NOW = new Date('2026-10-06T12:00:00Z');
const ago = (ms) => new Date(NOW.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

test('the compact style reads like "5 dk", "1 sa", "8 gün" in every locale', () => {
  const short = (d, locale) => relativeTime(d, locale, { style: 'short', now: NOW });
  assert.equal(short(ago(5 * MIN), 'tr'), '5 dk. önce');
  assert.equal(short(ago(HOUR), 'tr'), '1 sa. önce');
  assert.equal(short(ago(8 * DAY), 'tr'), '8 gün önce');
  assert.equal(short(ago(5 * MIN), 'en'), '5 min. ago');
  assert.equal(short(ago(HOUR), 'en'), '1 hr. ago');
  assert.equal(short(ago(5 * MIN), 'de'), 'vor 5 Min.');
  assert.equal(short(ago(8 * DAY), 'de'), 'vor 8 Tagen');
  // The long form stays the default for the callers that never asked.
  assert.equal(relativeTime(ago(5 * MIN), 'tr', { now: NOW }), '5 dakika önce');
});

test('days run on to the month rung — no "last week" in between', () => {
  const tr = (d) => relativeTime(d, 'tr', { now: NOW });
  assert.equal(tr(ago(DAY)), 'dün');
  assert.equal(tr(ago(13 * DAY)), '13 gün önce');
  assert.equal(tr(ago(29 * DAY)), '29 gün önce');
  assert.equal(tr(ago(31 * DAY)), 'geçen ay');
  assert.equal(tr(ago(400 * DAY)), 'geçen yıl');
  // Future instants read forwards rather than as a negative distance.
  assert.equal(relativeTime(new Date(NOW.getTime() + 3 * DAY), 'en', { now: NOW }), 'in 3 days');
});

test('an unparseable date renders nothing instead of throwing', () => {
  assert.equal(relativeTime('not a date', 'tr', { now: NOW }), '');
  assert.equal(relativeTime(new Date(Number.NaN), 'en'), '');
});

test('fillTemplate puts an element into a translated sentence and keeps unknown slots', () => {
  const html = renderToStaticMarkup(
    createElement(
      'p',
      null,
      fillTemplate('Son kullanım {when} · {who} · {other}', { when: createElement('b', null, 'x'), who: 'Ayşe' })
    )
  );
  assert.equal(html, '<p>Son kullanım <b>x</b> · Ayşe · {other}</p>');
});

// relativeDay (#3803): calendar days, for the lead page's interactions, which
// mix date-only values (the form) with instants (the call prompt).
test('relativeDay counts calendar days, not hours', () => {
  const now = new Date('2026-11-16T09:00:00Z');
  const opts = { now, timeZone: 'Europe/Berlin' };
  // A date-only value logged "for today" is today, not "9 hours ago".
  assert.equal(relativeDay('2026-11-16T00:00:00.000Z', 'en', opts), 'today');
  assert.equal(relativeDay('2026-11-15T00:00:00.000Z', 'en', opts), 'yesterday');
  assert.equal(relativeDay('2026-11-13T00:00:00.000Z', 'en', opts), '3 days ago');
  assert.equal(relativeDay('2026-11-15T00:00:00.000Z', 'tr', opts), 'dün');
  assert.equal(relativeDay('2026-11-15T00:00:00.000Z', 'de', opts), 'gestern');
  // An instant counts by the viewer's own day: 23:30 UTC on the 15th is 00:30 on the 16th in Berlin.
  assert.equal(relativeDay('2026-11-15T23:30:00.000Z', 'en', opts), 'today');
  assert.equal(relativeDay('2026-11-15T23:30:00.000Z', 'en', { now, timeZone: 'UTC' }), 'yesterday');
  // Older entries move to months and years; a future day never reads "in …".
  assert.equal(relativeDay('2026-09-01T00:00:00.000Z', 'en', opts), '3 months ago');
  assert.equal(relativeDay('2024-11-01T00:00:00.000Z', 'en', opts), '2 years ago');
  assert.equal(relativeDay('2026-11-20T00:00:00.000Z', 'en', opts), 'today');
  assert.equal(relativeDay('not a date', 'en', opts), '');
});

test('isDayOnly: exactly UTC midnight is a calendar day', () => {
  assert.equal(isDayOnly('2026-11-15T00:00:00.000Z'), true);
  assert.equal(isDayOnly(new Date('2026-11-15')), true);
  assert.equal(isDayOnly('2026-11-15T14:02:11.000Z'), false);
  assert.equal(isDayOnly('nope'), false);
});

test('a day and a month the server names stay that day and month', () => {
  assert.equal(formatDay('2026-08-01', 'de'), '01.08.2026');
  assert.equal(formatMonth('2026-08', 'en'), 'Aug 2026');
  assert.equal(formatMonth('2026-08', 'tr', '2-digit'), 'Ağu 26');
  assert.equal(formatMonth('unknown', 'en'), 'unknown');
});
