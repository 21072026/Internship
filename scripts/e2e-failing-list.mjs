#!/usr/bin/env node
// Name the failing e2e tests from Playwright's JSON reports, as Markdown.
//
// A `ci-alert` issue that only says "a shard is red" sends every reader through
// the shard artifacts for the one line that matters. Used by e2e-full.yml (the
// scheduled suite) and e2e.yml (the push to main).
//
//   node scripts/e2e-failing-list.mjs <dir>
//
// Prints the list, and with GITHUB_OUTPUT set also writes it there as `list`.
// Unit-tested in scripts/test/e2e-failing-list.test.mjs.

import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_LISTED = 30;

/** Every spec that stayed red after its retries, one Markdown bullet each. */
export function failingSpecs(report) {
  const out = [];
  const walk = (suites, chain) => {
    for (const s of suites ?? []) {
      const next = s.title ? [...chain, s.title] : chain;
      for (const spec of s.specs ?? []) {
        if (spec.ok !== false) continue;
        const line = spec.line ? `:${spec.line}` : '';
        const title = [...next.slice(1), spec.title].join(' › ').replace(/[\r\n`]/g, ' ').slice(0, 200);
        out.push(`- \`${spec.file || s.file || '?'}${line}\` — ${title}`);
      }
      walk(s.suites, next);
    }
  };
  walk(report?.suites, []);
  return out;
}

export function renderFailingList(failing, reportCount) {
  if (!failing.length) {
    return `No failing test in the ${reportCount} report(s) found — a job may have failed before writing one; see the run log.`;
  }
  const more = failing.length > MAX_LISTED ? `\n- … and ${failing.length - MAX_LISTED} more` : '';
  return `Failing (${failing.length}, after retries):\n${failing.slice(0, MAX_LISTED).join('\n')}${more}`;
}

export function readFailing(dir) {
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch {
    /* no report was uploaded: the zero-report sentence says so */
  }
  const failing = [];
  for (const f of files) {
    try {
      failing.push(...failingSpecs(JSON.parse(readFileSync(path.join(dir, f), 'utf8'))));
    } catch {
      failing.push(`- \`${f}\` — this report could not be read`);
    }
  }
  return { failing, reports: files.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { failing, reports } = readFailing(process.argv[2] || 'e2e-json-reports');
  const list = renderFailingList(failing, reports);
  console.log(list);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `list<<FAILING_EOF\n${list}\nFAILING_EOF\n`);
  }
}
