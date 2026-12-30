// Unit tests for the sales lead list's URL rule (#4153).
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
//
// Worth pinning: a colleague's follow-up and value must not leak through a
// filter or a sort order, and an unknown parameter must never widen the list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { leadListHasSortValue, leadListHref, leadListOrderBy, leadListWhere, parseLeadListState, splitPage } = await import('../../src/lib/salesLeadListRule.ts');

const STAGES = ['NEW', 'OFFER', 'WON'];
const own = { team: false, teamDetail: false };
const teamNames = { team: true, teamDetail: false };
const teamAll = { team: true, teamDetail: true };
const PARTS = { quietSince: new Date('2026-12-08T00:00:00Z'), contactSince: { spoken: true }, contactReadable: { mentorId: 'me' } };
const parse = (params, access = own) => parseLeadListState(params, STAGES, access);

test('unknown values fall back to the open list, newest first', () => {
  assert.deepEqual(parse({ view: 'x', stage: 'NOPE', sort: 'email', page: '-3', dir: 'up' }), {
    view: 'open', stage: '', q: '', sort: 'newest', desc: false, team: false, owner: '', page: 1,
  });
});

test('the team list needs the team read', () => {
  assert.equal(parse({ scope: 'team' }).team, false);
  assert.equal(parse({ scope: 'team' }, teamNames).team, true);
});

test("a colleague's follow-up and value cannot be filtered or sorted by", () => {
  for (const view of ['overdue', 'noNextStep']) {
    assert.equal(parse({ scope: 'team', view }, teamNames).view, 'open');
    assert.equal(parse({ scope: 'team', view }, teamAll).view, view);
    assert.equal(parse({ view }, teamNames).view, view);
  }
  for (const sort of ['next', 'value']) {
    assert.equal(parse({ scope: 'team', sort }, teamNames).sort, 'newest');
    assert.equal(parse({ scope: 'team', sort }, teamAll).sort, sort);
  }
});

test('open leaves out final stages, closed is its exact complement', () => {
  const today = new Date('2026-12-22T00:00:00Z');
  const where = (view) => leadListWhere(parse({ view }), ['WON'], today, PARTS).AND[0];
  assert.deepEqual(where('open'), { status: 'ACTIVE', pipelineStatus: { notIn: ['WON'] } });
  assert.deepEqual(where('closed'), { OR: [{ status: { not: 'ACTIVE' } }, { pipelineStatus: { in: ['WON'] } }] });
  assert.deepEqual(where('overdue').nextActionAt, { lt: today });
  assert.equal(where('noNextStep').nextActionAt, null);
});

test('quiet is open, old enough and without a recent contact', () => {
  const { AND } = leadListWhere(parse({ view: 'quiet' }), ['WON'], new Date(), PARTS);
  assert.deepEqual(AND, [{ status: 'ACTIVE', pipelineStatus: { notIn: ['WON'] }, startDate: { lt: PARTS.quietSince }, NOT: { spoken: true } }]);
});

test('e-mail and phone are searched only where the contact may be read', () => {
  const [, { AND: [{ OR }] }] = leadListWhere(parse({ q: '030' }), [], new Date(), PARTS).AND;
  const contact = OR.filter((o) => JSON.stringify(o).match(/email|phone/i));
  assert.equal(contact.length, 1);
  assert.deepEqual(contact[0].AND[0], { mentorId: 'me' });
});

test('every word is searched on its own; an empty search adds nothing', () => {
  assert.equal(leadListWhere(parse({ q: 'orbit beta' }), [], new Date(), PARTS).AND[1].AND.length, 2);
  assert.equal(leadListWhere(parse({ q: '  ' }), [], new Date(), PARTS).AND.length, 1);
});

test('an owner is asked for only in the team list', () => {
  assert.equal(parse({ owner: 'u1' }).owner, '');
  const s = parse({ scope: 'team', owner: 'u1' }, teamNames);
  assert.deepEqual(leadListWhere(s, [], new Date(), PARTS).AND[1], { mentorId: 'u1' });
  assert.equal(leadListHref(s), '/sales/leads?scope=team&owner=u1');
  assert.equal(leadListHref(s, { team: false }), '/sales/leads');
});

test('links keep the state, drop defaults and restart the paging', () => {
  const s = parse({ view: 'closed', q: 'a & b', page: '4', sort: 'name' });
  assert.equal(leadListHref(s), '/sales/leads?view=closed&q=a+%26+b&sort=name');
  assert.equal(leadListHref(s, { page: 5 }), '/sales/leads?view=closed&q=a+%26+b&sort=name&page=5');
  assert.equal(leadListHref(parse({})), '/sales/leads');
});

test('every order is total', () => {
  for (const sort of ['name', 'company', 'next', 'value', 'newest']) {
    assert.deepEqual(leadListOrderBy(parse({ sort })).at(-1), { id: 'asc' });
  }
});

test('rows without the sorted value come last, with no gap at the page break', () => {
  assert.equal(leadListHasSortValue('name'), null);
  assert.deepEqual(leadListHasSortValue('next').missing, { nextActionAt: null });
  // 7 dated rows, pages of 5: the second page takes the last 2, then the first 3 undated ones.
  assert.deepEqual(splitPage(1, 7, 5), { present: { skip: 0, take: 5 }, missing: { skip: 0, take: 0 } });
  assert.deepEqual(splitPage(2, 7, 5), { present: { skip: 5, take: 2 }, missing: { skip: 0, take: 3 } });
  assert.deepEqual(splitPage(3, 7, 5), { present: { skip: 10, take: 0 }, missing: { skip: 3, take: 5 } });
});
