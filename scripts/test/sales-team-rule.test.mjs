// Unit tests for the sales team page's counts — src/lib/salesTeamRule.ts (#3779).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamBookCounts, canSeeRepOverdue } from '../../src/lib/salesTeamRule.ts';

const book = {
  rows: [
    { ownerId: 'a', pipelineStatus: 'NEW' },
    { ownerId: 'a', pipelineStatus: 'NEW' },
    { ownerId: 'a', pipelineStatus: 'WON' },
    { ownerId: 'b', pipelineStatus: 'NEW' },
  ],
  byStage: [{ stage: 'NEW', count: 3 }, { stage: 'WON', count: 1 }],
  byOwner: [{ ownerId: 'a', ownerName: 'Alpha', count: 3 }, { ownerId: 'b', ownerName: 'Bravo', count: 1 }],
  truncated: false,
};

test('stage strip from byStage, per-seller split from the rows, sellers without records at 0', () => {
  const c = teamBookCounts(book, [{ id: 'a', fullName: 'Alpha' }, { id: 'z', fullName: 'Zulu' }], new Map([['a', 2]]));
  assert.deepEqual(Object.fromEntries(c.byStage), { NEW: 3, WON: 1 });
  assert.equal(c.splitKnown, true);
  assert.deepEqual(c.people.map((p) => p.id), ['a', 'b', 'z']);
  assert.deepEqual(Object.fromEntries(c.people[0].byStage), { NEW: 2, WON: 1 });
  assert.equal(c.people[0].overdue, 2);
  assert.deepEqual(Object.fromEntries(c.people[1].byStage), { NEW: 1 });
  assert.equal(c.people[2].byStage.size, 0);
  assert.equal(c.people[2].overdue, 0);
  assert.equal(c.overdueTotal, 2);
});

test('overdue total counts every owner, even one not listed as a seller', () => {
  const c = teamBookCounts(book, [{ id: 'a', fullName: 'Alpha' }], new Map([['a', 2], ['gone', 3]]));
  assert.equal(c.overdueTotal, 5);
});

test('per-person overdue counts: whoever reads the team book — a rep only while the team read is on (#4023)', () => {
  assert.equal(canSeeRepOverdue({ role: 'ADMIN', dispatcher: false, teamRead: false }), true);
  assert.equal(canSeeRepOverdue({ role: 'MENTOR', dispatcher: true, teamRead: false }), true);
  assert.equal(canSeeRepOverdue({ role: 'MENTOR', dispatcher: false, teamRead: true }), true);
  assert.equal(canSeeRepOverdue({ role: 'MENTOR', dispatcher: false, teamRead: false }), false);
  assert.equal(canSeeRepOverdue({ role: 'MENTEE', dispatcher: false, teamRead: true }), false);
  assert.equal(canSeeRepOverdue({ role: null, dispatcher: false, teamRead: true }), false);
});

test('a truncated book never guesses a split: the owner total only', () => {
  const c = teamBookCounts({ ...book, rows: book.rows.slice(0, 1), truncated: true }, [], new Map());
  assert.equal(c.splitKnown, false);
  assert.deepEqual(Object.fromEntries(c.people[0].byStage), { '': 3 });
  assert.deepEqual(Object.fromEntries(c.people[1].byStage), { '': 1 });
});

const { followUpChannel, channelCounts, FOLLOW_UP_CHANNELS } = await import('../../src/lib/salesTeamRule.ts');

test('a follow-up waits on a call, an e-mail or something else (#3905)', () => {
  assert.deepEqual([...FOLLOW_UP_CHANNELS], ['call', 'email', 'other']);
  assert.equal(followUpChannel('call'), 'call');
  assert.equal(followUpChannel('email'), 'email');
  for (const t of ['meeting', 'demo', 'other', null, undefined, 'unknown']) assert.equal(followUpChannel(t), 'other');
});

test('channel counts fold the grouped rows, every channel present', () => {
  assert.deepEqual(channelCounts([]), { call: 0, email: 0, other: 0 });
  assert.deepEqual(
    channelCounts([{ type: 'call', count: 2 }, { type: 'email', count: 1 }, { type: 'meeting', count: 1 }, { type: null, count: 3 }]),
    { call: 2, email: 1, other: 4 },
  );
});
