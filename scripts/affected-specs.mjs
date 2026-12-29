#!/usr/bin/env node
// Which e2e specs does this change touch?
//
// WHY THIS EXISTS
//   On a PR the E2E gate runs only the core `@smoke` files (E2E_SCOPE in
//   e2e.yml). A change to one screen therefore merged green, and the spec that
//   describes that screen went red afterwards on main: #4251 added a button to
//   a card whose spec says "no button here", #4264 added a select to a form two
//   specs addressed by role. Running every spec on every PR takes 80+ minutes;
//   running the few that name what changed takes about three.
//
// HOW A SPEC IS PICKED
//   A changed spec is always picked. Otherwise the change is reduced to things
//   a spec can name, and a spec is picked when it names one of them:
//     - the `data-testid`s in a changed file, before and after the change
//     - the URL of a changed page, layout or API route
//     - an import of a changed `src/` module or e2e helper
//     - a string the change removed (copy a spec may still assert)
//   A changed module also contributes, at a lower weight, the ids and URLs of
//   the files that import it. A token named by many specs says little, so each
//   counts 1/(number of specs naming it), and the best MAX_SPECS are run.
//
//   This is a heuristic, on top of the gate and not instead of it: the push to
//   main still runs all of @smoke, and the scheduled suite runs everything.
//
// USAGE
//   node scripts/affected-specs.mjs --base <ref>     # one spec path per line
//   (the working tree is the "after"; the reasons go to stderr)
//
// The pure half is unit-tested in scripts/test/affected-specs.test.mjs.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_SPECS = 80;
/** A token this many specs name (a shared shell id, `/admin`) points nowhere. */
export const TOO_COMMON = 40;
/** A module this many files import (the dictionary, a UI primitive) neither. */
export const TOO_SHARED = 15;
const IMPORTER_WEIGHT = 0.3;

const SOURCE = /^src\/.*\.(?:ts|tsx)$/;
const HELPER = /^e2e\/helpers\/(.+)\.ts$/;
const SPEC = /^e2e\/.*\.spec\.ts$/;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Test ids a source file writes. `row-${id}` gives the prefix `row-${`. */
export function testIdsIn(source) {
  const ids = new Set();
  for (const m of source.matchAll(/(?:data-testid|test-?id)\s*[=:]\s*\{?\s*(["'`])([^"'`\n]*)\1/gi)) {
    const [id, ...rest] = m[2].split('${');
    if (id.length >= 4) ids.add(rest.length ? id + '${' : id);
  }
  return [...ids];
}

/** The URL pattern a file under src/app serves, or null. `[id]` matches one segment. */
export function routePatternOf(file) {
  const m = /^src\/app\/(.*?)\/?(page|layout|route|loading|error|[A-Z]\w*)\.tsx?$/.exec(file);
  if (!m) return null;
  const segments = m[1].split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@'));
  if (segments.length === 0) return null;
  const body = segments
    .map((s) => (/^\[\[?\.\.\./.test(s) ? '.+' : s.startsWith('[') ? '[^/\'"`?]+' : escapeRe(s)))
    .join('/');
  return `/${body}(?=['"\`?#]|$)`;
}

/** The module other files import a file by. A text area is only read through the dictionary. */
export function moduleOf(file) {
  if (file.startsWith('src/i18n/messages/')) return 'src/i18n/dictionaries';
  return file.replace(/\.(?:ts|tsx)$/, '').replace(/\/index$/, '');
}

/** The added lines of a unified diff, as one text. */
const addedLines = (diff) => diff.split('\n').filter((l) => l.startsWith('+')).join('\n');

/**
 * String literals on the removed lines of a unified diff, long enough to be copy.
 * `added` is where the text may have gone: the lines this diff adds, or those of
 * the whole change, so copy that moved to another file is not removed.
 */
export function removedCopy(diff, added = addedLines(diff)) {
  const out = new Set();
  for (const line of diff.split('\n')) {
    if (!line.startsWith('-') || line.startsWith('---')) continue;
    for (const m of line.matchAll(/(["'`])((?:\\.|(?!\1).){6,160})\1/g)) {
      const text = m[2].replace(/\\(['"`])/g, '$1');
      // A class list, a path or a key is not something a spec asserts as copy.
      if (!/\s/.test(text) || /(?:^|\s)(?:flex|text-|bg-|px-|rounded)/.test(text)) continue;
      if (!added.includes(m[2])) out.add(text);
    }
  }
  return [...out];
}

/** The module specifiers a file imports, resolved to repo paths without extension. */
export function importsOf(file, source) {
  const out = new Set();
  for (const m of source.matchAll(/(?:from\s+|import\s*\(?\s*)['"]((?:@\/|\.{1,2}\/)[^'"]+)['"]/g)) {
    const target = m[1].startsWith('@/') ? `src/${m[1].slice(2)}` : path.posix.join(path.posix.dirname(file), m[1]);
    out.add(target.replace(/\.(?:ts|tsx)$/, ''));
  }
  return out;
}

/**
 * Rank the specs. `changed`: [{ file, before, after, diff }]; `specs` and
 * `sources`: Map(path → text) of the tree after the change.
 */
export function rankSpecs({ changed, specs, sources, max = MAX_SPECS }) {
  const picked = new Map();
  const note = (spec, score, why) => {
    const cur = picked.get(spec) ?? { spec, score: 0, why: [] };
    cur.score += score;
    if (cur.why.length < 3) cur.why.push(why);
    picked.set(spec, cur);
  };

  const tokens = new Map(); // key → { re, weight, label }
  const addToken = (key, re, weight, label) => {
    if ((tokens.get(key)?.weight ?? 0) < weight) tokens.set(key, { re, weight, label });
  };
  const addFile = (file, text, weight) => {
    for (const id of testIdsIn(text)) {
      const re = id.endsWith('${') ? `['"\`=^]${escapeRe(id.slice(0, -2))}` : `['"\`=]${escapeRe(id)}['"\`\\]]`;
      addToken(`id:${id}`, new RegExp(re), weight, `testid ${id}`);
    }
    const route = routePatternOf(file);
    if (route) addToken(`url:${route}`, new RegExp(route, 'm'), weight, `route of ${file}`);
  };

  const added = changed.map((c) => addedLines(c.diff ?? '')).join('\n');
  const imports = new Map([...sources].map(([f, text]) => [f, importsOf(f, text)]));
  for (const { file, before = '', after = '', diff = '' } of changed) {
    if (SPEC.test(file) && specs.has(file)) note(file, Infinity, 'changed');
    const helper = HELPER.exec(file)?.[1];
    if (helper) addToken(`helper:${helper}`, new RegExp(`['"]\\./helpers/${escapeRe(helper)}['"]`), 1, `imports ${file}`);
    if (!SOURCE.test(file)) continue;
    addFile(file, `${before}\n${after}`, 1);
    const mod = moduleOf(file);
    addToken(`mod:${mod}`, new RegExp(`['"](?:@/|(?:\\.\\./)+src/)${escapeRe(mod.slice(4))}['"]`), 1, `imports ${mod}`);
    for (const text of removedCopy(diff, added)) addToken(`copy:${text}`, new RegExp(escapeRe(text)), 1, `removed copy "${text.slice(0, 40)}"`);
    const importers = [...imports].filter(([, targets]) => targets.has(mod)).map(([f]) => f);
    if (importers.length <= TOO_SHARED) {
      for (const f of importers) addFile(f, sources.get(f), IMPORTER_WEIGHT);
    }
  }

  for (const { re, weight, label } of tokens.values()) {
    const hits = [...specs].filter(([, text]) => re.test(text)).map(([f]) => f);
    if (hits.length === 0 || hits.length > TOO_COMMON) continue;
    for (const f of hits) note(f, weight / hits.length, label);
  }

  const ranked = [...picked.values()].sort((a, b) => (b.score === a.score ? a.spec.localeCompare(b.spec) : b.score - a.score));
  // Every changed spec runs, however many there are up to the cap.
  return { run: ranked.slice(0, max), dropped: ranked.slice(max) };
}

// ── git and the file system ─────────────────────────────────────────────────

function walk(dir, keep, out = new Map()) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(p, keep, out);
    else if (keep.test(p)) out.set(p, readFileSync(p, 'utf8'));
  }
  return out;
}

function main() {
  const i = process.argv.indexOf('--base');
  const base = i > 0 ? process.argv[i + 1] : '';
  if (!base) {
    console.error('usage: affected-specs.mjs --base <ref>');
    process.exit(2);
  }
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const files = git('diff', '--name-only', '--no-renames', '-z', base, '--').split('\0').filter((f) => SPEC.test(f) || SOURCE.test(f) || HELPER.test(f));
  const show = (f) => {
    try {
      return execFileSync('git', ['show', `${base}:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return ''; // added by this change
    }
  };
  const changed = files.map((file) => ({
    file,
    before: show(file),
    after: existsSync(file) ? readFileSync(file, 'utf8') : '',
    diff: SOURCE.test(file) ? git('diff', '--no-renames', '-U0', base, '--', file) : '',
  }));
  // Own server and flags (isolation), a capture producer (release-media), run by
  // the gate already (unit specs, the a11y scan) — not this job's to run.
  const skip = /^e2e\/isolation\/|release-media\.spec|\.unit\.spec\.ts$|a11y-scan\.spec/;
  const specs = new Map([...walk('e2e', SPEC)].filter(([f]) => !skip.test(f)));
  const { run, dropped } = rankSpecs({ changed, specs, sources: walk('src', SOURCE) });
  for (const r of run) console.error(`${r.score === Infinity ? 'changed' : r.score.toFixed(2)}  ${r.spec}  (${r.why.join('; ')})`);
  if (dropped.length) console.error(`not run, over the cap of ${MAX_SPECS}: ${dropped.map((d) => d.spec).join(', ')}`);
  for (const r of run) console.log(r.spec);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
