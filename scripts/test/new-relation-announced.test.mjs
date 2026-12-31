// Every path on which a person opens a pairing or a deal raises
// `relation.created` (#4840), and every event an admin can pick for a nudge rule
// has a producer. The rules saved while two of them had none start switched off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BACKFILLS } from '../../prisma/backfills/registry.mjs';
import { neverFired } from '../../prisma/backfill-nudge-silent-triggers.mjs';

const files = readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/${f}`);
const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));

const QUIET = {
  'src/lib/mentorTransfer.ts': 'raises mentorship.transferred',
  'src/lib/groupContinuation.ts': 'the same pairs carry on in the group',
  'src/lib/marketingImportStore.ts': 'an import: data arriving',
  'src/lib/migration/runMigration.ts': 'an import: data arriving',
  'src/lib/orgSampleProgram.ts': 'sample data',
};

test('a file that creates a relation announces it or says why not', () => {
  const creators = files.filter((f) => /mentorshipRelation\.create\(|createGuardedRelation\(/.test(text.get(f)));
  assert.ok(creators.length > 8, 'the scan found the creators');
  const silent = creators.filter((f) => !/raiseRelationCreated\(|announceNewRelation\(/.test(text.get(f)));
  assert.deepEqual(silent.sort(), Object.keys(QUIET).sort());
});

test('every nudge trigger is raised somewhere', () => {
  const rule = text.get('src/lib/nudges/rule.ts');
  const triggers = [...rule.match(/NUDGE_EVENT_TRIGGERS = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(triggers.length >= 6);
  for (const name of triggers) {
    const raised = files.some((f) => new RegExp(`emit\\(\\s*'${name.replaceAll('.', '\\.')}'`).test(text.get(f)));
    assert.ok(raised, `${name} can be picked for a rule but nothing raises it`);
  }
});

test('rules on the two silent triggers are switched off before the release swaps, once', () => {
  const entry = BACKFILLS.find((b) => b.script.endsWith('backfill-nudge-silent-triggers.mjs'));
  assert.equal(entry.once, true);
  assert.equal(entry.optional, false);
  assert.equal(neverFired({ kind: 'event', event: 'meeting.completed' }), true);
  assert.equal(neverFired({ kind: 'event', event: 'relation.created' }), true);
  assert.equal(neverFired({ kind: 'event', event: 'mentorship.created' }), false);
  assert.equal(neverFired({ kind: 'scan' }), false);
});
