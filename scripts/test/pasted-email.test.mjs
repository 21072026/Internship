import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastedEmail } from '../../src/lib/pastedEmail.ts';

test('only the address is left of what was copied with it', () => {
  for (const typed of ['\u200bjane@acme.example', 'jane@acme.example\u00a0', 'Jane Doe <jane@acme.example>', '"Doe, Jane" <jane@acme.example>', 'mailto:jane@acme.example?subject=Hi', 'jane@acme.example;', 'jane@acme.example.', "'jane@acme.example'", 'E-Mail: jane@acme.example', '„jane@acme.example“', 'jane@acme.example <mailto:jane@acme.example>', ' jane@acme.example\n']) {
    assert.equal(pastedEmail(typed), 'jane@acme.example', JSON.stringify(typed));
  }
});

test('a clean address, two addresses and a text without one are pasted as they are', () => {
  for (const typed of ['jane@acme.example', "o'neil+crm@acme.example", 'a@acme.example, b@acme.example', 'jane', '@acme', '']) assert.equal(pastedEmail(typed), null, typed);
});
