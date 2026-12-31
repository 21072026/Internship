// Every reason our own code writes on a mail's log row is read back as a known
// cause, so no screen shows the stored English line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAIL_REASON_CODES, mailReason } from '../../src/lib/mailReasonRule.ts';
import { suppressedLogReason } from '../../src/lib/emailSuppressionRule.ts';
import { CUSTOMER_MAIL_LOCK_REASON } from '../../src/lib/customerMailLockRule.ts';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the writers\' own lines are all known', () => {
  const lines = [];
  for (const path of ['src/services/email/send.ts', 'src/lib/mailOutbox.ts']) {
    const calls = read(path).matchAll(/(?:recordEmail|recordEmailOutcome|deps\.record)\([^;\n]*?'(?:SKIPPED|HELD|DEFERRED|FAILED)',[^;\n]*?(['`])([A-Z][^'`]*)\1/g);
    for (const [, , line] of calls) lines.push(line);
  }
  assert.ok(lines.length >= 12, `the scan reads the writers (found ${lines.length})`);
  for (const line of lines) {
    // The generated address reasons are asserted below, one by one.
    if (line.startsWith('Unmailable address')) continue;
    assert.notEqual(mailReason(line)?.code, 'server', `"${line}" needs a rule in mailReasonRule.ts`);
  }
});

test('reasons built from a code', () => {
  for (const key of ['HARD_BOUNCE', 'SOFT_BOUNCE_REPEATED', 'COMPLAINT', 'MANUAL', 'UNSUBSCRIBE_ALL']) {
    assert.notEqual(mailReason(suppressedLogReason(key))?.code, 'server', key);
  }
  for (const key of ['placeholder_address', 'erased_address', 'sample_address']) {
    assert.notEqual(mailReason(`Unmailable address: ${key}`)?.code, 'server', key);
  }
  assert.equal(mailReason(CUSTOMER_MAIL_LOCK_REASON)?.code, 'customerMailLocked');
  assert.deepEqual(mailReason('Unsubscribed: digests'), { code: 'unsubscribed', detail: 'digests' });
});

test('the mail server\'s own answer is kept, and nothing is nothing', () => {
  assert.deepEqual(mailReason('550 5.1.1 user unknown'), { code: 'server', detail: '550 5.1.1 user unknown' });
  assert.equal(mailReason(null), null);
  assert.equal(mailReason('  '), null);
});

test('every cause has a sentence in the three languages', () => {
  for (const locale of ['en', 'tr', 'de']) {
    const source = read(`src/i18n/messages/${locale}/outreach.ts`);
    const block = source.slice(source.indexOf('  mailReasons: {'), source.indexOf('\n  },', source.indexOf('  mailReasons: {')));
    for (const code of MAIL_REASON_CODES) assert.match(block, new RegExp(`\\b${code}: `), `${locale}: ${code}`);
  }
});
