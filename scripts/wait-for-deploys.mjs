#!/usr/bin/env node
// Hold a load measurement until no deploy is running (#4265).
//
// Prod, preview and the topic environments share one server. On 2026-12-28 the
// weekly stress run measured prod while that server was pulling the next prod
// image, and went red. A number taken during a deploy says little about the app,
// so stress.yml runs this step first. The thresholds are not touched.
//
//   * A deploy counts from the moment its run is queued: the image build comes
//     before the swap, so a measurement started now could meet the swap.
//   * The wait is bounded. A run can sit in the queue for hours when the
//     self-hosted runner is offline, and a net that never measures is worse
//     than one that measures with a warning. On timeout, or when the API cannot
//     be read, it warns and exits 0: the measurement still runs and still fails
//     on its own thresholds.
//   * After a wait it lets the fresh container settle before returning.
//
// Env: GH_TOKEN (needs `actions: read`), GITHUB_REPOSITORY, GITHUB_API_URL,
//      DEPLOY_WAIT_MAX_MS, DEPLOY_WAIT_POLL_MS, DEPLOY_WAIT_SETTLE_MS.
// Unit tests: scripts/test/wait-for-deploys.test.mjs

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Every workflow that swaps a container on the shared server. */
export const DEPLOY_WORKFLOWS = ['deploy-prod.yml', 'deploy-preview.yml', 'topic-preview.yml'];

/** Runs that have not finished: queued, waiting, pending, in_progress … */
export function activeRuns(runs) {
  return (runs || []).filter((run) => run.status !== 'completed');
}

/**
 * Poll `listActive` until it is empty or the budget is spent.
 * Returns { outcome: 'clear' | 'waited' | 'timeout' | 'unknown', waitedMs, active }.
 */
export async function waitForDeploys({ listActive, sleep, now, maxMs, pollMs, settleMs, log = () => {} }) {
  const start = now();
  let sawDeploy = false;
  let failures = 0;
  for (;;) {
    let active = null;
    try {
      active = await listActive();
      failures = 0;
    } catch (error) {
      failures += 1;
      log(`could not read the deploy runs (${failures}/3): ${error.message}`);
      if (failures >= 3) return { outcome: 'unknown', waitedMs: now() - start, active: [] };
    }
    if (active && active.length === 0) {
      if (sawDeploy) await sleep(settleMs);
      return { outcome: sawDeploy ? 'waited' : 'clear', waitedMs: now() - start, active };
    }
    if (active) {
      sawDeploy = true;
      log(`waiting for ${active.map((run) => `${run.name} (${run.status}) ${run.html_url}`).join(', ')}`);
    }
    if (now() - start + pollMs > maxMs) {
      return { outcome: 'timeout', waitedMs: now() - start, active: active || [] };
    }
    await sleep(pollMs);
  }
}

async function listActiveFromGitHub() {
  const api = process.env.GITHUB_API_URL || 'https://api.github.com';
  const lists = await Promise.all(
    DEPLOY_WORKFLOWS.map(async (file) => {
      const res = await fetch(
        `${api}/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/${file}/runs?per_page=50`,
        {
          headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GH_TOKEN}` },
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      return activeRuns((await res.json()).workflow_runs);
    }),
  );
  return lists.flat();
}

async function main() {
  const result = await waitForDeploys({
    listActive: listActiveFromGitHub,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    maxMs: Number(process.env.DEPLOY_WAIT_MAX_MS || 45 * 60_000),
    pollMs: Number(process.env.DEPLOY_WAIT_POLL_MS || 30_000),
    settleMs: Number(process.env.DEPLOY_WAIT_SETTLE_MS || 60_000),
    log: console.log,
  });
  const seconds = Math.round(result.waitedMs / 1000);
  const line = {
    clear: 'No deploy was running; measured straight away.',
    waited: `Waited ${seconds}s for a running deploy to finish.`,
    timeout: `A deploy was still running after ${seconds}s; this measurement may overlap it.`,
    unknown: 'The deploy runs could not be read; this measurement may overlap a deploy.',
  }[result.outcome];
  const warn = result.outcome === 'timeout' || result.outcome === 'unknown';
  console.log(warn ? `::warning::${line}` : line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
