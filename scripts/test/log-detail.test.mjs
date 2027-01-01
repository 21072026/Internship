// The detail of a log row in words: what our own writers store is read back as
// facts, and what nobody recognises stays exactly the stored line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DENIAL_CODES, LOG_DETAIL_KEYS, codesInLog, nameIdsIn, readLogDetail, readableName } from '../../src/lib/logDetailRule.ts';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const text = (t) => ({ kind: 'text', text: t });

test('a refusal is read as permission, reason and tier', () => {
  assert.deepEqual(readLogDetail('user.read denied (unscoped_subject) for ADMIN/PROGRAM_ADMIN'), {
    kind: 'denied', permission: 'user.read', code: 'unscoped_subject', tier: 'PROGRAM_ADMIN',
  });
  assert.equal(readLogDetail('user.read denied (no_tier) for MENTOR/no tier').tier, null);
  // The line this parses is the one the guard writes, and it knows every reason the rule has.
  assert.match(read('src/lib/authz.ts'), /`\$\{permission\} denied \(\$\{reason\}\) for \$\{actor\.role\}\/\$\{actor\.adminLevel \?\? 'no tier'\}`/);
  const union = /export type DenialReason =([^;]+);/.exec(read('src/lib/authzRule.ts'))[1];
  assert.deepEqual([...union.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort(), [...DENIAL_CODES].sort());
});

test('a configuration change is a list of before and after, without record ids', () => {
  const d = readLogDetail(JSON.stringify({
    eventId: 'e1', key: 'messageRetentionDays', scope: 'org', programId: null,
    changes: [{ field: 'messageRetentionDays', from: null, to: '0' }, { field: 'url', from: '[redacted]', to: null, redacted: true, fromFingerprint: 'x' }, { field: 'events', from: null, to: '["a.b","c.d"]' }],
  }));
  assert.deepEqual(d.facts, [
    { key: null, field: 'messageRetentionDays', name: 'message retention days', from: { kind: 'none' }, value: text('0') },
    { key: null, field: 'url', name: 'url', from: { kind: 'hidden' }, value: { kind: 'none' } },
    { key: 'events', field: 'events', name: 'events', from: { kind: 'none' }, value: text('a.b, c.d') },
  ]);
});

test('facts: money, dates, a from/to pair, counts', () => {
  assert.deepEqual(readLogDetail('{"partnerId":"p","count":2,"amountMinor":4500,"currency":"EUR"}').facts, [
    { key: 'count', field: 'count', name: 'count', value: text('2') },
    { key: 'amount', field: 'amountMinor', name: 'amount minor', value: { kind: 'money', minor: 4500, currency: 'EUR' } },
  ]);
  assert.deepEqual(readLogDetail('{"from":"PRIVATE","to":"SHARED","taskId":"x"}').facts, [
    { key: null, field: '', name: '', from: text('PRIVATE'), value: text('SHARED') },
  ]);
  assert.deepEqual(readLogDetail('{"title":"Soon","scheduledAt":"2026-12-31T15:40:31.454Z"}').facts[1].value, { kind: 'date', iso: '2026-12-31T15:40:31.454Z' });
  assert.deepEqual(readLogDetail('{"counts":{"notes":2,"tags":1}}').facts[0].value, text('notes 2, tags 1'));
});

test('a switch is yes or no, and replaced stages are the stages themselves', () => {
  const [change] = readLogDetail('{"key":"blindReview","changes":[{"field":"blindReview","from":"false","to":"true"}]}').facts;
  assert.deepEqual([change.from, change.value], [{ kind: 'bool', value: false }, { kind: 'bool', value: true }]);
  assert.deepEqual(readLogDetail('2 stage(s): LEAD_NEW, DEAL_WON'), text('LEAD_NEW, DEAL_WON'));
});

test('anything else is the stored line, a cut JSON line too', () => {
  for (const line of ['reset email failed to send', '{"changes":[{"field":"na', '[broken', 'x denied (because) for ADMIN/x']) {
    assert.deepEqual(readLogDetail(line), text(line));
  }
  assert.equal(readLogDetail('  '), null);
  assert.equal(readLogDetail(null), null);
  assert.equal(readableName('brandTileColor'), 'brand tile color');
});

test('a move says from where, to where and why; its codes are swapped for words', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((x) => `c${x.repeat(24)}`);
  const handed = `mentee ${c} · ${a} → ${b} · reason no_fit · replaced relation ${c} · by hand · twice`;
  assert.deepEqual(readLogDetail(handed), { kind: 'move', from: a, to: b, reason: 'no_fit', note: 'by hand · twice' });
  assert.deepEqual(readLogDetail(`mentee ${c} · ${a} → ${b} · reason other · in place`), { kind: 'move', from: a, to: b, reason: 'other', note: null });
  // The line this parses is the one the transfer writes.
  assert.match(read('src/lib/mentorTransfer.ts'), /`mentee \$\{relation\.menteeId\} · \$\{relation\.mentorId\} → \$\{toMentorId\} · reason \$\{reasonCode\}`/);
  assert.deepEqual(readLogDetail('OFFER -> REJECTED; reason=SKILLS; via=interview_panel.outcome'), { kind: 'move', from: 'OFFER', to: 'REJECTED', reason: 'SKILLS', note: null });
  assert.deepEqual(readLogDetail('new -> SHORTLISTED; requisition=x; mentee=y; via=admin'), { kind: 'move', from: '', to: 'SHORTLISTED', reason: null, note: null });
  assert.deepEqual(codesInLog(handed), ['no_fit']);
  assert.deepEqual(codesInLog('HIRED_660 → EMPLOYED_700 (crm: sold)'), ['HIRED_660', 'EMPLOYED_700']);
  const names = { HIRED_660: { name: 'Hired', href: null }, [a]: { name: 'NEW HIRED_660', href: null } };
  assert.equal(nameIdsIn(`HIRED_660 → EMPLOYED_700 ${a}`, names), 'Hired → EMPLOYED_700 NEW HIRED_660');
});

test('every name and reason has a word in every language', () => {
  for (const locale of ['en', 'tr', 'de']) {
    const block = /\n {2}logDetail: \{([\s\S]*?)\n {2}\},/.exec(read(`src/i18n/messages/${locale}/outreach.ts`))[1];
    for (const key of [...LOG_DETAIL_KEYS, ...DENIAL_CODES]) assert.match(block, new RegExp(`\\n\\s+${key}: '`), `${locale} ${key}`);
  }
});

test('record ids in a stored line are read as names; an unknown one stays', async () => {
  const { idsInLog, nameIdsIn } = await import('../../src/lib/logDetailRule.ts');
  const a = `c${'a'.repeat(24)}`;
  const b = `c${'b'.repeat(24)}`;
  const line = `mentee ${a} · ${b} → x · reason CAPACITY`;
  assert.deepEqual(idsInLog(line), [a, b]);
  assert.deepEqual(idsInLog(null), []);
  assert.equal(nameIdsIn(line, { [a]: { name: 'Elif Kaya', href: null } }), `mentee Elif Kaya · ${b} → x · reason CAPACITY`);
});
