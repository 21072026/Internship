// The list an admin pastes or uploads on /admin/invite/bulk (#4579): src/lib/bulkInvite.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { parseBulkInvite, validateBulkInvite } = await import('../../src/lib/bulkInvite.ts');
const read = (text) => parseBulkInvite(text).rows.map((r) => [r.email, r.fullName, r.role, r.label]);
const ADA = ['ada@x.example', 'Ada Lovelace', 'MENTOR', 'Autumn'];
const LIN = ['lin@x.example', null, null, null];

test('comma, semicolon and tab read alike, and the first line may be a bare address', () => {
  for (const d of [',', ';', '\t']) {
    assert.deepEqual(read(`lin@x.example\r\n${['ada@x.example', 'Ada Lovelace', 'MENTOR', 'Autumn'].join(d)}\r\n\r\n`), [LIN, ADA], JSON.stringify(d));
  }
  assert.deepEqual(read('ada@x.example,"Lovelace, Ada"'), [['ada@x.example', 'Lovelace, Ada', null, null]]);
});

test('a header row names the columns, in any order and language', () => {
  assert.deepEqual(read('Name;Vorname;E-Mail\nLovelace;Ada;ada@x.example'), [['ada@x.example', 'Ada Lovelace', null, null]]);
  assert.deepEqual(read('\uFEFFVorname;Nachname;Rolle;E-Mail\nAda;Lovelace;MENTOR;ada@x.example'), [['ada@x.example', 'Ada Lovelace', 'MENTOR', null]]);
  assert.deepEqual(read('Ad Soyad\tE-posta\nAda Lovelace\tada@x.example'), [['ada@x.example', 'Ada Lovelace', null, null]]);
  assert.deepEqual(read('email\nlin@x.example'), [LIN]);
});

test('name before address, and recipients copied from a mail program', () => {
  assert.deepEqual(read('Ada Lovelace\tada@x.example'), [['ada@x.example', 'Ada Lovelace', null, null]]);
  assert.deepEqual(read('Ada Lovelace <ada@x.example>; lin@x.example'), [['ada@x.example', 'Ada Lovelace', null, null], LIN]);
  assert.deepEqual(read('"Lovelace, Ada" <ada@x.example>, lin@x.example'), [['ada@x.example', 'Lovelace, Ada', null, null], LIN]);
});

test('what is no address stays a row, so the report can name it', () => {
  assert.deepEqual(read('lin@x.example\nnot-an-email'), [LIN, ['not-an-email', null, null, null]]);
  assert.deepEqual(read(''), []);
});

test('the cap counts people, not lines', () => {
  const parsed = parseBulkInvite(Array.from({ length: 2501 }, (_, i) => `a${i}@x.example;b${i}@x.example`).join('\n'));
  assert.equal(parsed.rows.length, 5000);
  assert.equal(parsed.truncated, true);
});

test('a role counts in the language of the list; an administrator still never comes out of one', () => {
  const parsed = parseBulkInvite('Ad Soyad;E-posta;Rol\nA;a@x.example;MENTÖR\nB;b@x.example;Stajyer\nC;c@x.example;Praktikant/in\nD;d@x.example;admin\nE;e@x.example;Yönetici');
  const report = validateBulkInvite(parsed, { defaultRole: 'MENTEE', existingUserEmails: new Set(), pendingInviteEmails: new Set() });
  assert.deepEqual(report.map((r) => [r.role, r.reason ?? null]), [
    ['MENTOR', null], ['MENTEE', null], ['MENTEE', null], ['MENTEE', 'admin_not_allowed'], ['MENTEE', 'invalid_role'],
  ]);
});
