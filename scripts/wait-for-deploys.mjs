#!/usr/bin/env node
// Hold a load measurement until no container is being swapped (#4265, #4991).
//
// Prod, preview, the demo and the topic environments share one server. A load test
// that meets an image pull or a container swap measures the swap: on 2026-12-28
// the weekly stress run, on 2026-12-31 and 2027-01-01 the nightly k6 runs. So
// every load test runs this step first. The thresholds are not touched.
//
//   * Only a swap that has really started counts. Each deploy job runs
//     infra/server/wait-for-load-test.sh before it touches a container, and holds
//     there while a load test is waiting or measuring. A deploy that is still
//     building, queued or held does not disturb the measurement, and counting a
//     held one would make the two sides wait for each other.
//   * The first read comes after a short grace: a deploy that passed its own
//     check just before this step became visible is then seen here.
//   * The wait is bounded. A net that never measures is worse than one that
//     measures with a warning. On timeout, or when the API cannot be read, it
//     warns and exits 0: the measurement still runs and still fails on its own
//     thresholds.
//   * After a wait it lets the fresh container settle before returning.
//
// Env: GH_TOKEN (needs `actions: read`), GITHUB_REPOSITORY, GITHUB_API_URL,
//      DEPLOY_WAIT_MAX_MS, DEPLOY_WAIT_POLL_MS, DEPLOY_WAIT_SETTLE_MS,
//      DEPLOY_WAIT_GRACE_MS.
// Unit tests: scripts/test/wait-for-deploys.test.mjs

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Every workflow that swaps a container on the shared server. */
export const DEPLOY_WORKFLOWS = ['deploy-prod.yml', 'deploy-preview.yml', 'topic-preview.yml'];

/** The step that holds a deploy job while a load test runs; the three workflows use this name. */
export const HOLD_STEP = 'Wait for a running load test';

/** Jobs that are swapping a container now: past their hold step, or from a version without one. */
export function activeSwaps(jobs) {
  return (jobs || []).filter((job) => {
    if (job.status !== 'in_progress' || !/^(Swap|Deploy) /.test(job.name)) return false;
    const hold = (job.steps || []).find((step) => step.name === HOLD_STEP);
    return !hold || hold.status === 'completed';
  });
}

/** Runs that have not finished: queued, waiting, pending, in_progress … */
export function activeRuns(runs) {
  return (runs || []).filter((run) => run.status !== 'completed');
}

/**
 * Poll `listActive` until it is empty or the budget is spent.
 * Returns { outcome: 'clear' | 'waited' | 'timeout' | 'unknown', waitedMs, active }.
 */
export async function waitForDeploys({ listActive, sleep, now, maxMs, pollMs, settleMs, graceMs = 0, log = () => {} }) {
  const start = now();
  let sawDeploy = false;
  let failures = 0;
  if (graceMs) await sleep(graceMs);
  for (;;) {
    let active = null;
    try {
      active = await listActive();
      failures = 0;
    } catch (error) {
      failures += 1;
      log(`could not read the deploy jobs (${failures}/3): ${error.message}`);
      if (failures >= 3) return { outcome: 'unknown', waitedMs: now() - start, active: [] };
    }
    if (active && active.length === 0) {
      if (sawDeploy) await sleep(settleMs);
      return { outcome: sawDeploy ? 'waited' : 'clear', waitedMs: now() - start, active };
    }
    if (active) {
      sawDeploy = true;
      log(`waiting for ${active.map((job) => `${job.name} ${job.html_url}`).join(', ')}`);
    }
    if (now() - start + pollMs > maxMs) {
      return { outcome: 'timeout', waitedMs: now() - start, active: active || [] };
    }
    await sleep(pollMs);
  }
}

async function getJson(path) {
  const api = process.env.GITHUB_API_URL || 'https://api.github.com';
  const res = await fetch(`${api}/repos/${process.env.GITHUB_REPOSITORY}/actions/${path}`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GH_TOKEN}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

async function listActiveFromGitHub() {
  const runs = await Promise.all(
    DEPLOY_WORKFLOWS.map(async (file) =>
      activeRuns((await getJson(`workflows/${file}/runs?per_page=50`)).workflow_runs),
    ),
  );
  const jobs = await Promise.all(
    runs.flat().map(async (run) => (await getJson(`runs/${run.id}/jobs?per_page=50`)).jobs),
  );
  return activeSwaps(jobs.flat());
}

async function main() {
  const result = await waitForDeploys({
    listActive: listActiveFromGitHub,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    maxMs: Number(process.env.DEPLOY_WAIT_MAX_MS || 15 * 60_000),
    pollMs: Number(process.env.DEPLOY_WAIT_POLL_MS || 15_000),
    settleMs: Number(process.env.DEPLOY_WAIT_SETTLE_MS || 60_000),
    graceMs: Number(process.env.DEPLOY_WAIT_GRACE_MS || 15_000),
    log: console.log,
  });
  const seconds = Math.round(result.waitedMs / 1000);
  const line = {
    clear: 'No deploy was swapping a container; measured straight away.',
    waited: `Waited ${seconds}s for a running deploy to finish.`,
    timeout: `A deploy was still running after ${seconds}s; this measurement may overlap it.`,
    unknown: 'The deploy jobs could not be read; this measurement may overlap a deploy.',
  }[result.outcome];
  const warn = result.outcome === 'timeout' || result.outcome === 'unknown';
  console.log(warn ? `::warning::${line}` : line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
