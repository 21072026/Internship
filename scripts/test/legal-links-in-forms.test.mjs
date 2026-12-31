// A form that links the privacy policy in the same tab loses what was typed: Back
// remounts it empty. Inside a form these links go through <LegalLink> (a new tab).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../../src');
const sources = readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.tsx'));

test('no form links the privacy policy or the terms in its own tab', () => {
  const offenders = sources.filter((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    if (!text.includes('<form')) return false;
    return [...text.matchAll(/<(?:a|\w*Link)\s[^>]*href="\/(?:privacy|terms)"[^>]*>/g)].some(([tag]) => !tag.includes('target="_blank"'));
  });
  assert.deepEqual(offenders, [], 'use <LegalLink> (src/components/LegalLink.tsx)');
});
