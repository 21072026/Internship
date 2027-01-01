// Unit tests for the small markdown renderer behind the terms, agreements,
// certificates and templates: src/lib/renderTemplate.ts.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { templateToHtml } from '../../src/lib/renderTemplate.ts';

test('a bullet wrapped by hand stays one bullet, bold across the break included', () => {
  const html = templateToHtml('- **Right.** You grant an **exclusive, worldwide right to\n  use it** (see below).\n- Next');
  assert.equal(html, '<ul>\n<li><strong>Right.</strong> You grant an <strong>exclusive, worldwide right to use it</strong> (see below).</li>\n<li>Next</li>\n</ul>');
});

test('a full-length line that stops in the middle of a sentence goes on below', () => {
  const html = templateToHtml('Accepting these terms is how contributions to the app are licensed. The same\nwording is confirmed again.');
  assert.equal(html, '<p>Accepting these terms is how contributions to the app are licensed. The same wording is confirmed again.</p>');
});

test('short lines, finished sentences and nested bullets keep their own line', () => {
  assert.equal(templateToHtml('Name: A\nDate: B'), '<p>Name: A</p>\n<p>Date: B</p>');
  const sentence = 'This sentence is long enough to be a full line, and it ends right here.';
  assert.equal(templateToHtml(`${sentence}\nNext`), `<p>${sentence}</p>\n<p>Next</p>`);
  assert.equal(templateToHtml('- One\n  - Two'), '<ul>\n<li>One</li>\n<li>Two</li>\n</ul>');
});
