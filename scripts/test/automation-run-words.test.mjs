// Every code an automation step can store has its words on the run log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('no step detail or run error reaches the screen as a code', () => {
  const source = read('src/lib/automation/actions.ts') + read('src/lib/automation/engine.ts');
  const codes = [...source.matchAll(/(?:detail|error): '([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(codes.length >= 10, `found ${codes.length}`);
  for (const locale of ['en', 'tr', 'de']) {
    const words = read(`src/i18n/messages/${locale}/admin.ts`);
    const block = words.slice(words.indexOf('    stepDetail: {'), words.indexOf('    stepStatus: {'));
    for (const code of new Set(codes)) assert.match(block, new RegExp(`\\b${code}: `), `${locale}: ${code}`);
  }
});
