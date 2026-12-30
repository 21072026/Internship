#!/usr/bin/env node
// Decides whether a firing of the full e2e suite (.github/workflows/e2e-full.yml)
// runs the tests or steps aside (#4617, #2374).
//
// GitHub starts scheduled workflows on a best-effort basis: of the four firings a
// day about two arrived, hours late, so the suite is also offered a run whenever
// CI finishes on main. That is ~100 offers a day; this keeps it to one run every
// MIN_GAP_HOURS, and to commits the suite has not already passed.
//
// A firing that steps aside ends green, on the same commit as a run that passed.
// So "green" alone proves nothing here: a run counts only when a shard of it ran.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MIN_GAP_HOURS = 5;
const SHARD = 'Playwright full (shard';

/**
 * @param {{ event: string, sha: string, now: number,
 *   tested: { headSha: string, conclusion: string | null, createdAt: string, url: string }[] | null }} input
 *   `tested`: the runs whose shards ran, newest first; null when GitHub did not answer.
 * @returns {{ run: boolean, reason: string }}
 */
export function decide({ event, sha, now, tested }) {
  const short = sha.slice(0, 7);
  if (event === 'workflow_dispatch') return { run: true, reason: 'started by hand' };
  if (tested === null) {
    // The next CI run offers again within minutes; a schedule firing may be the
    // only one for hours, so that one runs.
    return event === 'workflow_run'
      ? { run: false, reason: 'the run history could not be read; the next offer decides' }
      : { run: true, reason: 'the run history could not be read' };
  }
  const passed = tested.find((r) => r.headSha === sha && r.conclusion === 'success');
  if (passed) return { run: false, reason: `\`${short}\` already passed: ${passed.url}` };
  const last = tested[0];
  if (last) {
    const hours = (now - Date.parse(last.createdAt)) / 3_600_000;
    if (hours < MIN_GAP_HOURS) return { run: false, reason: `the last full run started ${hours.toFixed(1)} hours ago (one every ${MIN_GAP_HOURS}): ${last.url}` };
  }
  return { run: true, reason: `\`${short}\` has no green full run, and the last full run is more than ${MIN_GAP_HOURS} hours old` };
}

/** True when a job list belongs to a run that executed tests. */
export function ranTests(jobs) {
  return jobs.some((j) => j.name.startsWith(SHARD) && j.conclusion !== 'skipped' && j.conclusion !== 'cancelled');
}

function api(path) {
  return JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
}

function testedRuns({ repo, branch, sha, selfId, now }) {
  const base = `repos/${repo}/actions/workflows/e2e-full.yml/runs?branch=${encodeURIComponent(branch)}&per_page=100`;
  const since = new Date(now - MIN_GAP_HOURS * 3_600_000).toISOString().slice(0, 19) + 'Z';
  const byId = new Map();
  for (const query of [`&head_sha=${sha}&status=success`, `&created=${encodeURIComponent('>=' + since)}`]) {
    for (const r of api(base + query).workflow_runs) byId.set(r.id, r);
  }
  return [...byId.values()]
    .filter((r) => String(r.id) !== selfId && r.conclusion !== 'cancelled')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .filter((r) => ranTests(api(`repos/${repo}/actions/runs/${r.id}/jobs?per_page=100`).jobs))
    .map((r) => ({ headSha: r.head_sha, conclusion: r.conclusion, createdAt: r.created_at, url: r.html_url }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { EVENT = '', SHA = '', REPO = '', BRANCH = 'main', GITHUB_RUN_ID = '', GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const now = Date.now();
  let tested = null;
  if (EVENT !== 'workflow_dispatch') {
    try {
      tested = testedRuns({ repo: REPO, branch: BRANCH, sha: SHA, selfId: GITHUB_RUN_ID, now });
    } catch (error) {
      console.error(`run history: ${error instanceof Error ? error.message : error}`);
    }
  }
  const { run, reason } = decide({ event: EVENT, sha: SHA, now, tested });
  console.log(`run=${run} (${reason})`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `run=${run}\n`);
  if (GITHUB_STEP_SUMMARY) {
    appendFileSync(
      GITHUB_STEP_SUMMARY,
      run
        ? `### Running the full suite on \`${SHA.slice(0, 7)}\`\n\n${reason}\n`
        : `### Skipped\n\n${reason}\n\n**No tests ran in this run.** The green check on it means *deferred*, not *passed*.\n`,
    );
  }
}
