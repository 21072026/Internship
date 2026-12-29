// Unit tests for the deploy wait in front of the stress run (#4265).
// Run: node --test scripts/test/wait-for-deploys.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DEPLOY_WORKFLOWS, activeRuns, waitForDeploys } from '../wait-for-deploys.mjs';

const RUN = { name: 'Deploy prod', status: 'in_progress', html_url: 'https://example.test/1' };

/** Drives the loop on a fake clock; each answer is a list, or an Error to throw. */
async function drive(answers, options = {}) {
  let clock = 0;
  let calls = 0;
  const sleeps = [];
  const result = await waitForDeploys({
    listActive: async () => {
      const answer = answers[Math.min(calls++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    maxMs: 100,
    pollMs: 10,
    settleMs: 7,
    ...options,
  });
  return { ...result, calls, sleeps };
}

test('every unfinished status counts as a running deploy', () => {
  const statuses = ['queued', 'waiting', 'pending', 'requested', 'in_progress', 'completed'];
  const active = activeRuns(statuses.map((status) => ({ status })));
  assert.deepEqual(active.map((run) => run.status), statuses.slice(0, 5));
  assert.deepEqual(activeRuns(undefined), []);
});

test('no deploy: returns at once, without the settle pause', async () => {
  const result = await drive([[]]);
  assert.equal(result.outcome, 'clear');
  assert.deepEqual(result.sleeps, []);
});

test('a running deploy is waited out, then the container settles', async () => {
  const result = await drive([[RUN], [RUN], []]);
  assert.equal(result.outcome, 'waited');
  assert.deepEqual(result.sleeps, [10, 10, 7]);
});

test('the wait is bounded when a run never finishes', async () => {
  const result = await drive([[RUN]]);
  assert.equal(result.outcome, 'timeout');
  assert.ok(result.waitedMs <= 100);
  assert.deepEqual(result.active, [RUN]);
});

test('one failed read is retried, three in a row give up', async () => {
  const error = new Error('HTTP 502');
  assert.equal((await drive([error, [RUN], error, []])).outcome, 'waited');
  const gaveUp = await drive([error]);
  assert.equal(gaveUp.outcome, 'unknown');
  assert.equal(gaveUp.calls, 3);
});

test('the watched workflows exist and stress.yml waits before it measures', () => {
  const workflows = new URL('../../.github/workflows/', import.meta.url);
  for (const file of DEPLOY_WORKFLOWS) assert.ok(existsSync(new URL(file, workflows)), file);
  const stress = readFileSync(new URL('stress.yml', workflows), 'utf8');
  const wait = stress.indexOf('node scripts/wait-for-deploys.mjs');
  assert.ok(wait > 0 && wait < stress.indexOf('node scripts/stress-test.mjs'));
  assert.match(stress, /actions: read/);
});
