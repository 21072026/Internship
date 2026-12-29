// The merge inventories against the schema (#4285, #4352). A candidate merge ends in
// `user.delete()`, so a column that references a person or a relation and is
// not in src/lib/mergeUserPlan.ts loses its rows without an error.
//
// If this fails because you added a table: decide what a merge does with it and
// write it into mergeUserPlan.ts or mergeCompanyPlan.ts — *_REPOINT when no unique key holds the
// column, *_REPOINT_UNIQUE when one does, *_LEFT only with a reason.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as plan from '../../src/lib/mergeUserPlan.ts';
import * as company from '../../src/lib/mergeCompanyPlan.ts';

const schema = readFileSync('prisma/schema.prisma', 'utf8').replace(/^\s*\/\/.*$/gm, '');
const mergeSource = readFileSync('src/lib/mergeUsers.ts', 'utf8');
// The permission rows have one writer of their own.
const companySource = ['mergeCompanies', 'contactPermission'].map((f) => readFileSync(`src/lib/${f}.ts`, 'utf8')).join('\n');
const seatSource = readFileSync('src/lib/groupEvents.ts', 'utf8');

// Columns that hold a user id by name only — no foreign key says so.
const PERSON_COLUMN = /^(user|mentee|mentor|author|actor|owner|sender|recipient|recipientUser|creditedMentor|subject|subjectUser|leadUser|linkUser|fromUser|toUser|externalUser|rater|respondent|host|uploader)Id$|ById$/;
// …and names that match but hold something else.
const NOT_A_USER = new Set(['LinkedInPost.authorId']);

const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name, body]) => ({ name, body }));

function referencing(target, bareName) {
  const found = new Set();
  for (const { name, body } of models) {
    const foreign = new Set();
    for (const line of body.split('\n')) {
      const rel = line.match(/^\s+\w+\s+(\w+)\??\s+@relation\(.*fields: \[(\w+)\]/);
      if (!rel) continue;
      foreign.add(rel[2]);
      if (rel[1] === target) found.add(`${name}.${rel[2]}`);
    }
    for (const line of body.split('\n')) {
      const col = line.match(/^\s+(\w+)\s+String\??(\s|$)/);
      if (col && bareName.test(col[1]) && !foreign.has(col[1]) && !NOT_A_USER.has(`${name}.${col[1]}`)) found.add(`${name}.${col[1]}`);
    }
  }
  return found;
}

const delegateOf = (model) => model[0].toLowerCase() + model.slice(1);
const modelOf = (delegate) => delegate[0].toUpperCase() + delegate.slice(1);
const keyOf = ([model, column]) => `${modelOf(model)}.${column}`;

function uniqueKeys(modelName) {
  const { body } = models.find((m) => m.name === modelName);
  const keys = [...body.matchAll(/@@unique\(\[([^\]]+)\]/g)].map(([, list]) => list.split(',').map((c) => c.trim()));
  for (const line of body.split('\n')) {
    const single = line.match(/^\s+(\w+)\s+.*(@unique|@id)\b/);
    if (single) keys.push([single[1]]);
  }
  return keys;
}

for (const side of [
  { target: 'User', bare: PERSON_COLUMN, repoint: plan.USER_REPOINT, unique: plan.USER_REPOINT_UNIQUE, special: plan.USER_SPECIAL, left: plan.USER_LEFT },
  { target: 'MentorshipRelation', bare: /^relationId$/, repoint: plan.RELATION_REPOINT, unique: plan.RELATION_REPOINT_UNIQUE, special: plan.RELATION_SPECIAL, left: {} },
  { target: 'Company', bare: /companyId$/i, source: companySource, repoint: company.COMPANY_REPOINT, unique: company.COMPANY_REPOINT_UNIQUE, special: company.COMPANY_SPECIAL, left: company.COMPANY_LEFT },
]) {
  const declared = [
    ...side.repoint.map(keyOf),
    ...side.unique.map((u) => keyOf([u.model, u.column])),
    ...Object.keys(side.special),
    ...Object.keys(side.left),
  ];
  const actual = referencing(side.target, side.bare);

  test(`${side.target}: every column that references one has a decision`, () => {
    const known = new Set(declared);
    assert.deepEqual([...actual].filter((c) => !known.has(c)).sort(), []);
  });

  test(`${side.target}: every decision is about a column that exists, once`, () => {
    assert.deepEqual(declared.filter((c) => !actual.has(c)).sort(), []);
    assert.deepEqual(declared.filter((c, i) => declared.indexOf(c) !== i), []);
  });

  test(`${side.target}: a plain re-point has no unique key in the way`, () => {
    for (const entry of side.repoint) {
      const [model, column] = entry;
      const held = uniqueKeys(modelOf(model)).filter((k) => k.includes(column));
      assert.deepEqual(held, [], `${keyOf(entry)} is part of a unique key — it belongs in the unique list`);
    }
  });

  test(`${side.target}: a unique re-point names every key that holds the column`, () => {
    for (const { model, column, keys } of side.unique) {
      const expected = uniqueKeys(modelOf(model)).filter((k) => k.includes(column)).map((k) => k.filter((c) => c !== column).sort().join());
      assert.deepEqual(keys.map((k) => [...k].sort().join()).sort(), expected.sort(), `${model}.${column}`);
    }
  });

  test(`${side.target}: a special case has code`, () => {
    for (const key of Object.keys(side.special)) {
      const delegate = delegateOf(key.split('.')[0]);
      const touched = new RegExp(`tx\\.${delegate}\\b|'${delegate}'`).test(side.source ?? mergeSource) || (delegate === 'eventRegistration' && /mergeRegistrations/.test(mergeSource) && seatSource.includes('mergeRegistrations')) || (delegate === 'userSkill' && /moveUserSkills\(tx/.test(mergeSource));
      assert.ok(touched, `${key} is declared special but the merge never touches it`);
    }
  });
}

test('two applications for one role: open or won beats closed, then the further one', () => {
  const keeps = (a, b) => plan.keepsFirstApplication({ stage: a }, { stage: b });
  assert.equal(keeps('APPLIED', 'INTERVIEW'), false);
  assert.equal(keeps('APPLIED', 'REJECTED'), true);
  assert.equal(keeps('OFFER', 'HIRED'), false);
  assert.equal(keeps('SCREENING', 'SCREENING'), true);
});

test('two contact requests of one company: a refusal beats an approval', () => {
  const keeps = (a, b) => plan.keepsFirstOutreach({ status: a }, { status: b });
  assert.equal(keeps('APPROVED', 'REVOKED'), false);
  assert.equal(keeps('DECLINED', 'APPROVED'), true);
  assert.equal(keeps('PENDING', 'APPROVED'), false);
});

test('the survivor takes what it lacks, in whole groups', () => {
  const at = new Date();
  assert.deepEqual(
    plan.relationFieldsToCopy({ companyId: 'c1', nextActionAt: null, nextActionNote: 'old' }, { companyId: 'c2', nextActionAt: at, nextActionNote: null, nextActionType: 'CALL' }),
    { nextActionAt: at, nextActionNote: null, nextActionType: 'CALL', nextActionTime: null },
  );
});

const contact = (name, email, phone = null, position = null) => ({ contactName: name, contactEmail: email, contactPhone: phone, contactPosition: position });

test('two companies, two contact people: one stays the primary contact, the other is kept as a further one', () => {
  const [eva, jan] = [contact('Eva Weber', 'eva@acme.test'), contact('Jan Kaya', 'jan@acme.test', '030 1')];
  assert.deepEqual(company.mergeContacts(eva, jan, false), { primary: eva, extra: jan });
  assert.deepEqual(company.mergeContacts(eva, jan, true), { primary: jan, extra: eva });
  assert.deepEqual(company.mergeContacts(contact(null, null), jan, false), { primary: jan, extra: null });
  assert.deepEqual(company.mergeContacts(eva, contact(null, ''), true), { primary: eva, extra: null });
});

test('the same address on both is one person, whose gaps are filled', () => {
  const merged = company.mergeContacts(contact('Eva Weber', 'Eva@acme.test'), contact(null, 'eva@acme.test', '030 1', 'CEO'), false);
  assert.deepEqual(merged, { primary: contact('Eva Weber', 'Eva@acme.test', '030 1', 'CEO'), extra: null });
});

test('the company the source system knows is suggested, then the one with logins, then the fuller, then the older', () => {
  const facts = (id, over = {}) => ({ id, externalId: null, logins: 0, linked: 0, createdAt: new Date('2026-01-01'), ...over });
  assert.equal(company.suggestedCompany(facts('a', { linked: 9 }), facts('b', { externalId: 'x' })), 'b');
  assert.equal(company.suggestedCompany(facts('a', { linked: 9 }), facts('b', { logins: 1 })), 'b');
  assert.equal(company.suggestedCompany(facts('a'), facts('b', { linked: 1 })), 'b');
  assert.equal(company.suggestedCompany(facts('a', { createdAt: new Date('2026-02-01') }), facts('b')), 'b');
});
