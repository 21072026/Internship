import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, ranTests, MIN_GAP_HOURS } from '../e2e-full-gate.mjs';

const NOW = Date.parse('2026-12-30T12:00:00Z');
const ago = (hours) => new Date(NOW - hours * 3_600_000).toISOString();
const run = (headSha, conclusion, hours) => ({ headSha, conclusion, createdAt: ago(hours), url: 'https://example.test/run' });
const ask = (tested, event = 'workflow_run') => decide({ event, sha: 'aaaaaaaaaa', now: NOW, tested }).run;

test('a new commit runs once the gap is over, and not before', () => {
  assert.equal(ask([run('b', 'success', MIN_GAP_HOURS + 0.1)]), true);
  assert.equal(ask([run('b', 'success', MIN_GAP_HOURS - 0.1)]), false);
  assert.equal(ask([]), true);
});

test('a commit that passed is not tested again; a red one is, after the gap', () => {
  assert.equal(ask([run('aaaaaaaaaa', 'success', 40)]), false);
  assert.equal(ask([run('aaaaaaaaaa', 'failure', 40)]), true);
  assert.equal(ask([run('aaaaaaaaaa', 'failure', 1)]), false);
  // Still running: the gap covers it.
  assert.equal(ask([run('aaaaaaaaaa', null, 0.2)]), false);
});

test('by hand it always runs; an unreadable history stops only the frequent offers', () => {
  assert.equal(ask([run('aaaaaaaaaa', 'success', 0.1)], 'workflow_dispatch'), true);
  assert.equal(ask(null, 'schedule'), true);
  assert.equal(ask(null, 'workflow_run'), false);
});

test('a firing that stepped aside is not a run', () => {
  assert.equal(ranTests([{ name: 'Skip if this commit already passed', conclusion: 'success' }, { name: 'Playwright full (shard 1/4)', conclusion: 'skipped' }]), false);
  assert.equal(ranTests([{ name: 'Playwright full (shard ${{ matrix.shard }}/4)', conclusion: 'skipped' }]), false);
  assert.equal(ranTests([{ name: 'Playwright full (shard 2/4)', conclusion: 'failure' }]), true);
  assert.equal(ranTests([{ name: 'Playwright full (shard 2/4)', conclusion: null }]), true);
});
