// Unit tests for the ONE reader of "one mentee, at most one ACTIVE mentor"
// (#419) — src/lib/activeMentorship.ts.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
//
// These assert the WHERE the helper builds, not the database. The bug they pin
// down is the one this module exists to make impossible: the invitation
// auto-link asked the same question with NO `status` filter, so a CLOSED pair
// looked live and an existing mentee's live mentor looked absent. The `orderBy`
// matters just as much — violating rows exist in the wild today, and an
// unordered findFirst would name a different offender between two calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  findActiveMentorship,
  hasOtherActiveMentorship,
  lockMentees,
  ALREADY_MENTORED_ERROR,
} from '../../src/lib/activeMentorship.ts';

/** Records the args of the single findFirst the helper is allowed to issue. */
function fakeDb(result = null) {
  const calls = [];
  return {
    calls,
    mentorshipRelation: {
      findFirst: (args) => {
        calls.push(args);
        return Promise.resolve(result);
      },
    },
  };
}

test('the query always filters on ACTIVE and the given mentee', async () => {
  const db = fakeDb();
  await findActiveMentorship(db, 'mentee-1');

  assert.equal(db.calls.length, 1);
  // #1804: a mentee is mentored as the primary mentee OR from an open group seat.
  assert.deepEqual(db.calls[0].where, { OR: [{ menteeId: 'mentee-1' }, { participants: { some: { userId: 'mentee-1', role: 'MENTEE', leftAt: null, isPrimaryPair: false } } }], status: 'ACTIVE' });
});

test('no exceptRelationId means no id filter at all', async () => {
  const db = fakeDb();
  await findActiveMentorship(db, 'mentee-1');

  assert.ok(!('id' in db.calls[0].where));
});

test('exceptRelationId becomes id: { not }, for the reopen path', async () => {
  const db = fakeDb();
  await findActiveMentorship(db, 'mentee-1', { exceptRelationId: 'rel-9' });

  assert.deepEqual(db.calls[0].where, {
    OR: [{ menteeId: 'mentee-1' }, { participants: { some: { userId: 'mentee-1', role: 'MENTEE', leftAt: null, isPrimaryPair: false } } }],
    status: 'ACTIVE',
    id: { not: 'rel-9' },
  });
});

test('the result is ordered, so two violating rows answer identically twice', async () => {
  const db = fakeDb();
  await findActiveMentorship(db, 'mentee-1');

  assert.deepEqual(db.calls[0].orderBy, { startDate: 'asc' });
});

test('no orgId is added — the tenant middleware owns that scoping', async () => {
  const db = fakeDb();
  await findActiveMentorship(db, 'mentee-1');

  assert.ok(!('orgId' in db.calls[0].where));
});

test('hasOtherActiveMentorship is false when nothing matches, true when a row does', async () => {
  assert.equal(await hasOtherActiveMentorship(fakeDb(null), 'mentee-1'), false);
  assert.equal(
    await hasOtherActiveMentorship(fakeDb({ id: 'r1', mentorId: 'm1', startDate: new Date() }), 'mentee-1'),
    true,
  );
});

test('the refusal body keeps the exact sentence the smoke test matches on', () => {
  // e2e/dup-guard-transliteration.spec.ts asserts /active mentorship/i on the
  // 409 from POST /api/mentorship. Tidying this string reds the PR gate.
  assert.match(ALREADY_MENTORED_ERROR.error, /active mentorship/i);
  assert.equal(ALREADY_MENTORED_ERROR.code, 'already_mentored');
});

test('lockMentees locks each person once, in one order, and does nothing for nobody (#2286)', async () => {
  const calls = [];
  const tx = { $queryRaw: (strings, ids) => (calls.push([strings.join('?'), ids.values]), Promise.resolve([])) };
  await lockMentees(tx, []);
  assert.equal(calls.length, 0);
  await lockMentees(tx, ['b', 'a', 'b']);
  assert.deepEqual(calls[0][1], ['a', 'b']);
  assert.match(calls[0][0], /ORDER BY id FOR UPDATE/);
});

test('whoever asks the guard inside a transaction locks the mentee first (#2286)', () => {
  // The two modules asked INSIDE somebody else's transaction, and who locks for them.
  const LOCKED_BY_CALLER = {
    'src/lib/groupRelations.ts': /assertNotMentored\(tx/,
    'src/lib/stageMove.ts': /commitStageMove\(tx/,
  };
  // The person was created in the same transaction: nobody else knows them yet.
  const NEW_PERSON = ['src/app/api/mentor/mentees/route.ts'];
  const LOCK = /\b(lockMentees|lockRelationAndMentee|lockForStageMove)\(tx/;
  const files = readdirSync('src', { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name))
    .map((f) => `${f.parentPath ?? f.path}/${f.name}`.replaceAll('\\', '/'));
  const asks = [/findActiveMentorship\(tx/, ...Object.values(LOCKED_BY_CALLER)];
  let checked = 0;
  for (const file of files) {
    if (file === 'src/lib/groupRelations.ts' || NEW_PERSON.includes(file)) continue;
    const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    if (!asks.some((a) => a.test(code))) continue;
    checked += 1;
    assert.match(code, LOCK, `${file}: asks for the active mentorship inside a transaction without lockMentees() first (docs/one-active-mentor.md)`);
  }
  assert.ok(checked >= 10, `only ${checked} files matched: the pattern went stale`);
});
