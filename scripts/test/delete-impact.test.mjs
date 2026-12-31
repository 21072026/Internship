import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DELETE_IMPACT, UNNAMED_RELATIONS, impactOf, impactSelect } from '../../src/lib/deleteImpact.ts';
import { locales } from '../../src/i18n/config.ts';

// The delete dialogs of a company, a programme and a project say what goes with
// the record. The answer is the schema's, so the lists are compared with it.

const schema = readFileSync('prisma/schema.prisma', 'utf8');
const models = new Map([...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map((m) => [m[1], m[2].split('\n')]));
const relationName = (line) => /@relation\((?:name: )?"(\w+)"/.exec(line)?.[1] ?? null;

/** field → 'cascade' | 'detach', for every relation that points at `parent`. */
function relationsTo(parent) {
  const out = new Map();
  for (const line of models.get(parent)) {
    const field = /^\s*(\w+)\s+(\w+)(?:\[\]|\?)/.exec(line);
    if (!field || !models.has(field[2]) || line.includes('fields:')) continue;
    const back = models.get(field[2]).find(
      (l) => new RegExp(`^\\s*\\w+\\s+${parent}\\??\\s+@relation\\(`).test(l) && l.includes('fields:') && relationName(l) === relationName(line),
    );
    assert.ok(back, `${parent}.${field[1]}: no owning side found in ${field[2]}`);
    out.set(field[1], /onDelete: Cascade/.test(back) ? 'cascade' : 'detach');
  }
  return out;
}

for (const [model, lists] of Object.entries(DELETE_IMPACT)) {
  test(`${model}: every relation is named on the side the schema puts it`, () => {
    const actual = relationsTo(model);
    assert.ok(actual.size > 2, 'the schema was read');
    for (const [field, side] of actual) {
      if (UNNAMED_RELATIONS[`${model}.${field}`]) continue;
      // The delete route switches a project's recurring meetings off itself.
      const expected = `${model}.${field}` === 'Project.meetingSeries' ? 'cascade' : side;
      assert.ok(lists[expected].includes(field), `${model}.${field} belongs in "${expected}" (src/lib/deleteImpact.ts)`);
    }
    for (const field of [...lists.cascade, ...lists.detach]) assert.ok(actual.has(field), `${model}.${field} is not a relation`);
  });
}

test('every counted relation has a label in every language', async () => {
  for (const locale of locales) {
    const { default: messages } = await import(`../../src/i18n/messages/${locale}/admin.ts`);
    for (const { cascade, detach } of Object.values(DELETE_IMPACT)) {
      for (const key of [...cascade, ...detach, 'nudgeRules', 'automationRules', 'scheduledAnnouncements']) assert.ok(messages.deleteImpact.labels[key], `${locale}: ${key}`);
    }
  }
});

test('a zero is not listed, and a called-off recurring meeting is not counted', () => {
  assert.deepEqual(impactOf(DELETE_IMPACT.Project, { tasks: 2, members: 0, relations: 1 }), { cascade: { tasks: 2 }, detach: { relations: 1 } });
  assert.deepEqual(impactSelect(DELETE_IMPACT.Project).meetingSeries, { where: { active: true } });
});
