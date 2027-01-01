// Unit tests for how load tests and deploys wait for each other (#4265, #4991).
// Run: node --test scripts/test/wait-for-deploys.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { DEPLOY_WORKFLOWS, HOLD_STEP, activeRuns, activeSwaps, waitForDeploys } from '../wait-for-deploys.mjs';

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

test('the grace pause comes before the first read', async () => {
  assert.deepEqual((await drive([[]], { graceMs: 3 })).sleeps, [3]);
});

test('only a swap past its hold step counts; a held, queued or building deploy does not', () => {
  const job = (name, status, hold) => ({
    name,
    status,
    steps: hold ? [{ name: HOLD_STEP, status: hold }] : [],
  });
  const counted = [
    job('Swap production container', 'in_progress', 'completed'),
    job('Deploy topic environment', 'in_progress'), // a branch from before the hold step
  ];
  const ignored = [
    job('Swap preview container', 'in_progress', 'in_progress'),
    job('Deploy topic environment', 'in_progress', 'queued'),
    job('Swap production container', 'queued'),
    job('Swap production container', 'completed', 'completed'),
    job('Build image / Build prod (arm64)', 'in_progress'),
    job('Check for drift', 'in_progress'),
  ];
  assert.deepEqual(activeSwaps([...ignored, ...counted]), counted);
  assert.deepEqual(activeSwaps(undefined), []);
});

const workflow = (file) => readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');
const jobsOf = (text) => text.split(/^jobs:\s*$/m)[1].split(/^ {2}(?=[\w-]+:\s*$)/m);

test('every load test waits in the job that measures, before it measures', () => {
  for (const [file, measure] of [
    ['stress.yml', '- name: Run stress test'],
    ['k6-load.yml', '- name: Run k6 load test'],
    ['k6-auth-load.yml', '- name: Run k6/authenticated-load.js'],
  ]) {
    const job = jobsOf(workflow(file)).find((text) => text.includes(measure));
    const wait = job.indexOf('- name: Wait for running deploys');
    assert.ok(wait > 0 && wait < job.indexOf(measure), file);
    assert.match(job, /node scripts\/wait-for-deploys\.mjs/);
    assert.match(job, /actions: read/);
  }
});

test('every deploy job holds right before it swaps', () => {
  for (const file of DEPLOY_WORKFLOWS) {
    const job = jobsOf(workflow(file)).find((text) => text.startsWith('deploy:'));
    assert.match(job, /^ {4}name: (Swap|Deploy) /m, file);
    const hold = job.indexOf(`- name: ${HOLD_STEP}`);
    assert.ok(hold > 0 && hold < job.search(/- name: Deploy( topic environment)?\n/), file);
    assert.match(job, /actions: (read|write)/, file);
  }
});

/** Runs the deploy side against a stub API; `reads` holds the job steps of each poll, or null for a 500. */
async function hold(reads, env = {}) {
  let poll = -1;
  const server = createServer((req, res) => {
    const json = (body) => res.end(JSON.stringify(body));
    if (req.url.includes('/workflows/k6-load.yml/')) {
      poll += 1;
      if (reads[Math.min(poll, reads.length - 1)] === null) return res.writeHead(500).end();
      return json({ workflow_runs: [{ id: 7, status: 'in_progress' }, { id: 8, status: 'completed' }] });
    }
    if (req.url.includes('/workflows/')) return json({ workflow_runs: [] });
    const steps = reads[Math.min(poll, reads.length - 1)];
    return json({ jobs: [{ status: 'in_progress', html_url: 'https://example.test/job', steps }] });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const script = fileURLToPath(new URL('../../infra/server/wait-for-load-test.sh', import.meta.url));
  try {
    return await new Promise((resolve) => {
      execFile('bash', [script], {
        env: {
          ...process.env,
          NO_PROXY: '127.0.0.1',
          no_proxy: '127.0.0.1',
          GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
          GITHUB_REPOSITORY: 'acme/app',
          LOAD_TEST_WAIT_POLL_S: '1',
          ...env,
        },
      }, (error, stdout) => resolve({ code: error ? error.code : 0, out: stdout, polls: poll + 1 }));
    });
  } finally {
    server.close();
  }
}

const steps = (wait, run) => [
  { name: 'Wait for running deploys', status: wait },
  { name: 'Run k6 load test', status: run },
];

test('a deploy holds while the load test waits and measures, then goes on', async () => {
  const result = await hold([steps('in_progress', 'queued'), steps('completed', 'in_progress'), steps('completed', 'completed')]);
  assert.equal(result.code, 0);
  assert.equal(result.polls, 3);
  assert.match(result.out, /No load test is running/);
});

test('a load test that has not reached its wait step holds nobody', async () => {
  assert.equal((await hold([steps('queued', 'queued')])).polls, 1);
});

test('the hold is bounded and fails open', async () => {
  const stuck = await hold([steps('completed', 'in_progress')], { LOAD_TEST_WAIT_MAX_S: '1' });
  assert.equal(stuck.code, 0);
  assert.match(stuck.out, /::warning::A load test was still running/);
  const broken = await hold([null]);
  assert.equal(broken.code, 0);
  assert.match(broken.out, /::warning::The load-test runs could not be read/);
});
