import test from 'node:test';
import assert from 'node:assert/strict';
import { isCurrentLink } from '../../src/lib/dealChainWhere.ts';

const pair = (lifecycleState, successor = false) => ({ lifecycleState, nextRelations: successor ? [{ id: 'next' }] : [] });

test('one link of a chain stands for the deal today', () => {
  assert.equal(isCurrentLink(pair(null)), true);
  assert.equal(isCurrentLink(pair('ACTIVE')), true);
  assert.equal(isCurrentLink(pair('COMPLETED')), true);
  assert.equal(isCurrentLink(pair('ENDED_REASSIGNED', true)), false);
});

test('a win-back is a new journey, so the lost one still counts', () => {
  assert.equal(isCurrentLink(pair('ENDED_CHURNED', true)), true);
});

test('a re-match writes no link, its closed pair is known by the state', () => {
  assert.equal(isCurrentLink(pair('ENDED_REMATCHED')), false);
});
