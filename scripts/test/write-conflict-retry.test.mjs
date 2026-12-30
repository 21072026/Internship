// The retry around the two merges: a lost deadlock is run again from the start,
// anything else is not (src/lib/writeConflictRetry.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { withWriteConflictRetry } from '../../src/lib/writeConflictRetry.ts';

const failing = (code, times) => {
  let calls = 0;
  const run = async () => {
    calls += 1;
    if (calls <= times) throw Object.assign(new Error(code), { code });
    return calls;
  };
  return { run, calls: () => calls };
};

test('a write conflict is retried until it passes', async () => {
  assert.equal(await withWriteConflictRetry(failing('P2034', 2).run), 3);
});

test('a conflict that never ends is reported after the last attempt', async () => {
  const f = failing('P2034', 99);
  await assert.rejects(withWriteConflictRetry(f.run, 3), { code: 'P2034' });
  assert.equal(f.calls(), 3);
});

test('a refusal or any other database error is not run again', async () => {
  for (const code of ['P2002', 'org_mismatch']) {
    const f = failing(code, 99);
    await assert.rejects(withWriteConflictRetry(f.run), { code });
    assert.equal(f.calls(), 1);
  }
});
