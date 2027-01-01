// A button inside a link is two stops for the keyboard and invalid HTML.
// src/components/ui/ButtonLink.tsx is the link that looks like a button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const NESTED = /<(Link|a)\b(?:[^<>]|=>)*>\s*(?:<May\b[^<>]*>\s*)?<(Button|button)\b/g;

test('the rule sees a button in a link, also behind <May>', () => {
  assert.match('<Link href="/x">\n  <Button size="sm">Go</Button>', new RegExp(NESTED.source));
  assert.match('<Link href="/x"><May permission="org.invite"><Button>Go</Button>', new RegExp(NESTED.source));
  assert.doesNotMatch('<May permission="org.invite"><ButtonLink href="/x">Go</ButtonLink>', new RegExp(NESTED.source));
});

test('no link holds a button', () => {
  const found = [];
  for (const file of readdirSync('src', { recursive: true })) {
    if (!String(file).endsWith('.tsx')) continue;
    const source = readFileSync(`src/${file}`, 'utf8');
    for (const m of source.matchAll(NESTED)) found.push(`src/${file}:${source.slice(0, m.index).split('\n').length}`);
  }
  assert.deepEqual(found, [], 'use <ButtonLink> instead');
});
