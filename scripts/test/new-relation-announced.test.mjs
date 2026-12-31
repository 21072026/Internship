// Every path on which a person opens a pairing or a deal raises
// `mentorship.created` (#4779): webhooks and nudge rules listen to it, and an
// approved request, a claimed lead and a mentor's own new mentee once raised
// nothing. And every event an admin can pick for a nudge rule has a producer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const files = readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/${f}`);
const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));

const QUIET = {
  'src/lib/mentorTransfer.ts': 'raises mentorship.transferred',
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
  const triggers = [...rule.match(/NUDGE_EVENT_TRIGGERS = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((e) => e !== 'relation.created');
  assert.ok(triggers.length >= 5);
  for (const name of triggers) {
    const raised = files.some((f) => new RegExp(`emit\\(\\s*'${name.replaceAll('.', '\\.')}'`).test(text.get(f)));
    assert.ok(raised, `${name} can be picked for a rule but nothing raises it`);
  }
});
