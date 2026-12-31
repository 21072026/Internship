// Which address of a person a screen may show or offer to write to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realEmail, shownEmail } from '../../src/lib/leadEmail.ts';

test('a stand-in address is replaced by the real one, or by nothing', () => {
  assert.equal(realEmail('lead-x1@import.local', 'ada@shop.example'), 'ada@shop.example');
  assert.equal(realEmail('lead-x1@import.local', null), null);
  assert.equal(realEmail('Lead-X1@Import.Local'), null);
  // An address of their own always wins.
  assert.equal(realEmail('bob@shop.example', 'ada@shop.example'), 'bob@shop.example');
  assert.equal(shownEmail('lead-x1@import.local', null), 'lead-x1@import.local');
});
