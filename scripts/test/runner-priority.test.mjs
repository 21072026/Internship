// The server has one self-hosted runner. Every job on it that is not the production
// deploy waits in one concurrency group, so a finished prod image waits for one
// job at most (infra/README.md § The self-hosted runner). A job added without the
// group would queue ahead of production again, and one that joins it without
// `queue: max` would cancel the job already waiting there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../../.github/workflows/', import.meta.url);
const GROUP = 'server-runner-secondary';

/** Jobs that may queue for the runner directly: production, and the two gates that take seconds. */
const DIRECT = ['deploy-prod.yml/gate', 'deploy-prod.yml/deploy', 'deploy-preview.yml/gate'];

/** Every self-hosted job as { id, text }, read from the job blocks (two-space indent under `jobs:`). */
function selfHostedJobs() {
  const jobs = [];
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.yml'))) {
    const body = readFileSync(new URL(file, DIR), 'utf8').split(/^jobs:\s*$/m)[1] ?? '';
    const parts = body.split(/^ {2}([\w-]+):\s*$/m);
    for (let i = 1; i < parts.length; i += 2) {
      if (/^ {4}runs-on:.*(self-hosted|DEPLOY_RUNNER)/m.test(parts[i + 1])) {
        jobs.push({ id: `${file}/${parts[i]}`, text: parts[i + 1] });
      }
    }
  }
  return jobs;
}

const jobs = selfHostedJobs();

test('the direct list names jobs that exist', () => {
  const ids = jobs.map((j) => j.id);
  for (const id of DIRECT) assert.ok(ids.includes(id), `${id} is not a self-hosted job any more`);
});

test('every other self-hosted job waits in the shared group, and cancels nobody there', () => {
  const expected = new RegExp(`^ {4}concurrency:\\n {6}group: ${GROUP}\\n {6}queue: max$`, 'm');
  for (const { id, text } of jobs) {
    if (DIRECT.includes(id)) {
      assert.ok(!text.includes(GROUP), `${id} must not wait behind the other jobs`);
    } else {
      assert.match(text, expected, `${id} needs the ${GROUP} concurrency group with queue: max`);
    }
  }
});
