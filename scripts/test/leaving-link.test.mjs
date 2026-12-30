import test from 'node:test';
import assert from 'node:assert/strict';
import { inAppNavigation } from '../../src/lib/leavingLink.ts';

const HERE = 'https://app.example.com/admin/settings?tab=general';
const link = (href, extra = {}) => ({
  href: new URL(href, HERE).href, target: '', hasAttribute: () => false, ...extra,
});
const click = (a, extra = {}) => ({
  defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
  target: { closest: () => a }, ...extra,
});

test('a link to another page of the app is a leave', () => {
  assert.equal(inAppNavigation(click(link('/admin/candidates?search=a#top')), HERE), '/admin/candidates?search=a#top');
});

test('the page stays for its own tabs, new tabs, downloads, files and other sites', () => {
  for (const a of [
    link('?tab=sales'), link('#x'), link('/admin/candidates', { target: '_blank' }),
    link('/x.csv', { hasAttribute: (n) => n === 'download' }), link('/api/admin/export'), link('https://other.example/'), link('mailto:a@b.example'), null,
  ]) assert.equal(inAppNavigation(click(a), HERE), null);
});

test('a modified or already handled click is left alone', () => {
  const a = link('/admin/candidates');
  for (const extra of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    assert.equal(inAppNavigation(click(a, extra), HERE), null);
  }
});
