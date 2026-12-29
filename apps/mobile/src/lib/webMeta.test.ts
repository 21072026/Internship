import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssColorToHex, isDarkColor, pageTitle, parsePageMeta } from './webMeta.ts';
import { homeShortcuts, menuIcon, menuItems } from './menu.ts';
import { contrast, readableOn } from './contrast.ts';
import { isToday, upcoming, type Meeting } from './meetings.ts';

test('page title loses the product suffix the site template adds', () => {
  assert.equal(pageTitle('Calendar · Internship CRM', 'Internship CRM'), 'Calendar');
  assert.equal(pageTitle('Internship CRM', 'Internship CRM'), '');
  // The site's default title is not a page name: keep the menu label instead.
  assert.equal(pageTitle('Internship CRM — mentoring from first contact to first job', 'Internship CRM'), '');
  assert.equal(pageTitle('Board · Acme Sales', 'Acme Sales'), 'Board');
});

test('page colours: rgb → hex, transparent → none, dark detection', () => {
  assert.equal(cssColorToHex('rgb(3, 7, 18)'), '#030712');
  assert.equal(cssColorToHex('rgba(255, 255, 255, 1)'), '#ffffff');
  assert.equal(cssColorToHex('rgba(0, 0, 0, 0)'), null);
  assert.equal(cssColorToHex(undefined), null);
  assert.equal(isDarkColor('#030712'), true);
  assert.equal(isDarkColor('#f9fafb'), false);
});

test('only well-formed meta reports are accepted', () => {
  assert.deepEqual(parsePageMeta(JSON.stringify({ type: 'meta', title: 'X', dark: true, bg: 'rgb(17, 24, 39)' })), {
    title: 'X', dark: true, bg: '#111827',
  });
  assert.equal(parsePageMeta('not json'), null);
  assert.equal(parsePageMeta(JSON.stringify({ type: 'other', title: 'X' })), null);
});

test('the native menu skips what is already a tab and anything that is not a path', () => {
  const items = menuItems([
    { key: 'dashboard', href: '/portal', label: 'Dashboard' },
    { key: 'messages', href: '/messages', label: 'Messages' },
    { key: 'todos', href: '/todos', label: 'To-dos' },
    { key: 'x', href: 'https://evil.example', label: 'X' },
  ]);
  assert.deepEqual(items.map((i) => i.href), ['/portal']);
  assert.equal(menuIcon('dashboard'), 'grid');
  assert.equal(menuIcon('somethingNew'), 'ellipse-outline');
});

test('every web sidebar key has an icon in the app', async () => {
  const { readFileSync } = await import('node:fs');
  const web = ['navLinks', 'partnerNavLinks']
    .map((f) => readFileSync(new URL(`../../../../src/lib/${f}.ts`, import.meta.url), 'utf8'))
    .join('\n');
  const keys = [...web.matchAll(/key: '([a-zA-Z]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 20);
  const missing = keys.filter((k) => menuIcon(k) === 'ellipse-outline');
  assert.deepEqual(missing, [], `add an Ionicons glyph in src/lib/menu.ts for: ${missing.join(', ')}`);
});

test('home shortcuts lead with the dashboard and the calendar of the person\'s own product', () => {
  const item = (key: string) => ({ key, href: `/sales/${key}`, label: key });
  const keys = homeShortcuts(['board', 'dashboard', 'salesLeads', 'calendar', 'a', 'b', 'c'].map(item), { href: '/mentor', label: 'x' }).map((s) => s.key);
  assert.deepEqual(keys, ['dashboard', 'calendar', 'board', 'salesLeads', 'a', 'b']);
  assert.deepEqual(homeShortcuts([], { href: '/source', label: 'All' }), [{ key: 'dashboard', href: '/source', label: 'All' }]);
});

test('a brand colour is readable as text in light and dark', () => {
  for (const color of ['#1D4ED8', '#0F766E', '#FDE047', '#000000']) {
    for (const bg of ['#ffffff', '#111827']) assert.ok(contrast(readableOn(color, bg), bg) >= 4.5, `${color} on ${bg}`);
  }
  // One that already reads is left as the brand has it.
  assert.equal(readableOn('#1D4ED8', '#ffffff').toUpperCase(), '#1D4ED8');
});

test('upcoming meetings: soonest first, a running one counts, cancelled, past and undated ones do not', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const m = (id: string, scheduledAt: string | null, status: Meeting['status'] = 'SCHEDULED'): Meeting => ({
    id, title: id, scheduledAt, meetLink: null, rsvp: 'PENDING', status, relation: null,
  });
  const list = [
    m('later', '2026-12-30T09:00:00Z'), m('running', '2026-12-29T11:30:00Z'), m('past', '2026-12-29T10:30:00Z'),
    m('off', '2026-12-29T13:00:00Z', 'CANCELLED'), m('soon', '2026-12-29T13:00:00Z'), m('link', null),
  ];
  assert.deepEqual(upcoming(list, now).map((x) => x.id), ['running', 'soon', 'later']);
  assert.deepEqual(upcoming(list, now, 1).map((x) => x.id), ['running']);
  assert.equal(isToday('2026-12-29T12:00:00Z', new Date(now)), true);
  assert.equal(isToday('2026-12-31T12:00:00Z', new Date(now)), false);
});
