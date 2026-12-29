// The shared escapes (src/lib/escapeHtml.ts) and the shared `{placeholder}`
// substitution (src/lib/interpolate.ts). Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, escapeHtmlStrict, escapeXml } from '../../src/lib/escapeHtml.ts';
import { interpolate } from '../../src/lib/interpolate.ts';

const RAW = `<a href="x">'&amp;'</a>`;

test('each escape covers exactly its own characters, and escapes an entity again', () => {
  assert.equal(escapeHtml(RAW), `&lt;a href=&quot;x&quot;&gt;'&amp;amp;'&lt;/a&gt;`);
  assert.equal(escapeHtmlStrict(RAW), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;amp;&#39;&lt;/a&gt;');
  assert.equal(escapeXml(RAW), '&lt;a href=&quot;x&quot;&gt;&apos;&amp;amp;&apos;&lt;/a&gt;');
});

test('interpolate takes numbers, keeps an unknown slot and inserts "$&" as written', () => {
  assert.equal(interpolate('{n} of {total} {unknown}', { n: 0, total: 3 }), '0 of 3 {unknown}');
  assert.equal(interpolate('Reason: {reason}', { reason: 'Refund $& x' }), 'Reason: Refund $& x');
});
