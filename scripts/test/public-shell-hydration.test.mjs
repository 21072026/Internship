// The shell of every public page puts what the server awaits into a
// <HydrationSlot>. Directly in a plain element, a late part makes React throw
// the server's HTML of the whole page away (error #418); see
// src/components/HydrationSlot.tsx. A browser shows it only now and then, so
// the source is what is checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shell = readFileSync(new URL('../../src/components/landing/PublicShell.tsx', import.meta.url), 'utf8');

test('the public shell wraps its content and its footer in a HydrationSlot', () => {
  for (const part of ['{children}', '<PublicFooter />']) {
    const all = shell.split(part).length - 1;
    const wrapped = shell.split(`<HydrationSlot>${part}</HydrationSlot>`).length - 1;
    assert.equal(all, 1, `${part} is rendered once`);
    assert.equal(wrapped, 1, `${part} stands in a HydrationSlot`);
  }
});
