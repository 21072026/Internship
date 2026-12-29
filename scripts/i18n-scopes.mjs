#!/usr/bin/env node
// Which dictionary namespaces each part of the app ships to the browser.
//
// WHY THIS EXISTS
//   The root layout used to hand the WHOLE client dictionary (≈430 KB of JSON
//   per locale, 265 namespaces) to every page, so /features — a page that reads
//   a handful of strings — was ~686 KB of HTML, most of it dictionary, serialized
//   and gzipped again on every request. On the shared box that was the cost the
//   nightly k6 run kept hitting (#2987).
//
//   Now the root layout ships only the SHELL namespaces (what the root layout,
//   the providers and the root not-found page can reach), and every top-level
//   directory of src/app gets a layout that adds the namespaces ITS files can
//   reach (`<I18nScope scope="…">`, src/i18n/scope.tsx). App Router keeps the
//   root layout across client navigations, which is exactly why the split cannot
//   be decided by path in the root layout: a trimmed root dict would outlive the
//   page it was trimmed for. Segment layouts are re-rendered per segment, so the
//   dictionary follows the navigation.
//
// HOW THE SETS ARE COMPUTED
//   Static and deliberately OVER-inclusive: from each scope's entry files, walk
//   the import graph inside src/, and count a namespace as used when its name
//   appears as a property access (`.ns`, `?.ns`) or as a key-path string
//   (`'ns.key'`; a bare `'ns'` is not one, #4116). A false positive ships a
//   few KB too much; a false negative would render an empty string, so the
//   scan errs one way only. The dictionary modules themselves are not scanned — they name every namespace.
//
// USAGE
//   node scripts/i18n-scopes.mjs           # write src/i18n/scopes.generated.ts
//   node scripts/i18n-scopes.mjs --check   # CI: a scope that is not mounted → exit 1
//
// The manifest is NOT committed (.gitignore). `npm install` (postinstall),
// `npm run dev` and `npm run build` write it, so it always matches the tree it
// was generated from — and a dozen parallel PRs that each add a namespace
// cannot conflict on it or leave main with a stale copy. Plain ESM on purpose:
// the build runs inside the Node 20 Docker image, which cannot import TS.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'src');
const APP = path.join(SRC, 'app');
const DICT = path.join(SRC, 'i18n', 'dictionaries.ts');
const MESSAGES = path.join(SRC, 'i18n', 'messages') + path.sep;
const OUT = path.join(SRC, 'i18n', 'scopes.generated.ts');
const CHECK = process.argv.includes('--check');

// Never scanned for tokens and never followed: they spell out every namespace.
const OPAQUE = new Set(
  ['i18n/dictionaries.ts', 'i18n/verticalOverlays.ts', 'i18n/emailDictionary.ts', 'i18n/scopes.generated.ts'].map((p) =>
    path.join(SRC, p),
  ),
);
const isOpaque = (file) => OPAQUE.has(file) || file.startsWith(MESSAGES);

// ── Namespaces, read from the source (no TS import: see the header) ──────────
function readNamespaces() {
  const names = [];
  const en = path.join(MESSAGES, 'en');
  for (const file of fs.readdirSync(en).filter((f) => f !== 'index.ts')) {
    const lines = fs.readFileSync(path.join(en, file), 'utf8').split('\n');
    const start = lines.findIndex((l) => /^const messages = \{/.test(l));
    if (start < 0) throw new Error(`i18n-scopes: \`const messages = {\` not found in messages/en/${file}`);
    for (let i = start + 1; i < lines.length && !/^\};/.test(lines[i]); i++) {
      const m = /^ {2}([A-Za-z_$][\w$]*): /.exec(lines[i]);
      if (m) names.push(m[1]);
    }
  }
  const so = /SERVER_ONLY_NAMESPACES = \[([^\]]*)\]/.exec(fs.readFileSync(DICT, 'utf8'));
  if (!so) throw new Error('i18n-scopes: SERVER_ONLY_NAMESPACES not found in dictionaries.ts');
  const serverOnly = new Set([...so[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
  if (names.length < 50) throw new Error(`i18n-scopes: read only ${names.length} namespaces — have the messages moved?`);
  return { client: new Set(names.filter((n) => !serverOnly.has(n))), serverOnly };
}

// ── Import graph ─────────────────────────────────────────────────────────────
const EXT = ['.tsx', '.ts', '.jsx', '.js', '.mjs'];
function resolveImport(from, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null; // a package — outside the app's own strings
  const tries = [base, ...EXT.map((e) => base + e), ...EXT.map((e) => path.join(base, 'index' + e))];
  for (const t of tries) if (fs.existsSync(t) && fs.statSync(t).isFile()) return t;
  return null;
}

const IMPORT_RE = [
  /(?:^|[\s;])import\s+(?!type\s)(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
  /(?:^|[\s;])export\s+(?!type\s)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
];
// A quoted name counts only as a key PATH (`'ns.key'`, the form a key-string
// lookup takes). A bare `'ns'` used to count too, and in this codebase every one
// of them was something else — a capability (`'placements'`), an e-mail group
// (`'announcements'`), a tab or route key (`'calendar'`, `'board'`), a form
// field (`'consent'`), an app mode (`'sales'`): ~200 scope × namespace pairs,
// the mentor chrome alone carrying `sales` and `projects` that way (#4116). A
// namespace is read as `t.ns` (`.ns` above) or `'ns.key'`; one picked
// dynamically was never visible to this scan (see CLAUDE.md).
const TOKEN_RE = [/(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/g, /['"`]([A-Za-z_$][\w$]*)(?=\.)/g];

// A file opts out of the token scan with this line in a comment; see scanFile.
const NO_DICTIONARY = /^\s*\/\/\s*i18n-scopes: no-dictionary\b/m;
const READS_DICTIONARY = /\buseT\s*\(|\bgetServerDictionary\b|\bClientDictionary\b|\bDictionary\b|from\s+['"]@\/i18n\/(?!config['"])/;

// A property read straight off a namespace is a KEY of that namespace, not a
// namespace of its own (#4069): `t.cookies.analytics` reads `cookies`, and
// `analytics` is one of its keys. Counting the second name had put `analytics`,
// `privacy`, `forCompanies` and `meetings` into the root shell — ~19 KB of
// dictionary JSON on every page, signed-out landing included. A namespace is
// read off the dictionary ROOT (`t.ns`, `dict.ns`, `useT().ns`), whose name is
// never itself a namespace, so skipping `<ns>.<name>` loses no real read.
const PRECEDING_MEMBER = /(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)\s*$/;
// The same one level deeper (#4445): `t.commandPalette.actions.invite` is a key
// of `commandPalette` however long the path. Only a path that visibly starts at
// the dictionary (`t.`, `useT().`) and goes straight into a namespace counts;
// any other path is scanned name by name, as before.
const DICTIONARY_CHAIN = /(?:^|[^\w$.?])(?:t|useT\(\))\.([A-Za-z_$][\w$]*)(?:\??\.[A-Za-z_$][\w$]*)+$/;
let ALL_NAMESPACES = null;
function readsInsideNamespace(text, index) {
  ALL_NAMESPACES ??= (() => {
    const { client, serverOnly } = readNamespaces();
    return new Set([...client, ...serverOnly]);
  })();
  const lead = text.slice(Math.max(0, index - 160), index);
  const before = PRECEDING_MEMBER.exec(lead);
  if (before && ALL_NAMESPACES.has(before[1])) return true;
  const chain = DICTIONARY_CHAIN.exec(lead);
  return !!chain && ALL_NAMESPACES.has(chain[1]);
}

// The same rule through a local name (#4368): after `const n = t.publicNav`,
// `n.forCompanies` is a key of `publicNav`. Most components read the dictionary
// this way, and every key that shares a namespace's name shipped that namespace.
// Skipping too much would ship too little, so a name counts as an alias only when
// EVERY binding of it in the file is `= <something>.<namespace>`: a name that is
// anywhere also the dictionary root, a prop, a parameter or an import is scanned
// as before.
function namespaceAliases(text) {
  readsInsideNamespace('', 0); // fills ALL_NAMESPACES
  const aliases = new Set();
  const rejected = new Set();
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*([^;\n]*)/g)) {
    const from = /^[A-Za-z_$][\w$]*(?:\(\))?\.([A-Za-z_$][\w$]*)\s*$/.exec(m[2]);
    if (from && ALL_NAMESPACES.has(from[1])) aliases.add(m[1]);
    else rejected.add(m[1]);
  }
  for (const name of aliases) {
    const id = name.replace(/[\\$]/g, '\\$&');
    // Bound some other way: a destructured name, a parameter, an arrow's bare
    // parameter, an import, or a typed prop.
    const elsewhere = new RegExp(
      `[{,(\\[]\\s*(?:\\.\\.\\.)?${id}\\s*(?:[,:)=}\\]?])|:\\s*${id}\\s*[,}=]|\\b${id}\\s*=>|\\bas\\s+${id}\\b|\\bimport\\s+${id}\\b|\\bof\\b\\s*${id}\\b`,
    );
    if (rejected.has(name) || elsewhere.test(text)) aliases.delete(name);
  }
  return aliases;
}

const READ_FROM = /(?:^|[^\w$.?])([A-Za-z_$][\w$]*)\s*$/;

const fileCache = new Map();
function scanFile(file) {
  let hit = fileCache.get(file);
  if (hit) return hit;
  const text = fs.readFileSync(file, 'utf8');
  const imports = new Set();
  for (const re of IMPORT_RE) for (const m of text.matchAll(re)) {
    const r = resolveImport(file, m[1]);
    if (r && !isOpaque(r)) imports.add(r);
  }
  const tokens = new Set();
  if (NO_DICTIONARY.test(text)) {
    // The file says it never reads the dictionary (#3599): its identifiers that
    // look like namespaces are something else — nav keys (`key: 'settings'`,
    // read as `t.nav[key]` by the component), permission names
    // (`'org.settings.write'`), tour step keys. Its imports are still followed.
    // The claim is checked, not trusted: a file that can reach the dictionary
    // fails the run instead of silently shipping too little.
    if (READS_DICTIONARY.test(text)) {
      throw new Error(`i18n-scopes: ${path.relative(ROOT, file)} is marked "i18n-scopes: no-dictionary" but reads the dictionary`);
    }
  } else {
    const aliases = namespaceAliases(text);
    for (const re of TOKEN_RE) for (const m of text.matchAll(re)) {
      if (re === TOKEN_RE[0]) {
        if (readsInsideNamespace(text, m.index)) continue;
        const from = READ_FROM.exec(text.slice(Math.max(0, m.index - 80), m.index));
        if (from && aliases.has(from[1])) continue;
      }
      tokens.add(m[1]);
    }
  }
  hit = { imports, tokens, client: USE_CLIENT.test(text) };
  fileCache.set(file, hit);
  return hit;
}

// Only the CLIENT module graph can read the client dictionary: it reaches a
// component through useT(), a hook, and a server component never calls it (it
// reads getServerDictionary(), the full dictionary, on the server). So server
// files are walked only to find the client components they render, and tokens
// are collected from a file once it is on the client side of a boundary — it
// says 'use client', or a client file imports it.
const USE_CLIENT = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*['"]use client['"]/;
function reachableTokens(entries, why) {
  const seen = new Set();
  const stack = entries.filter((f) => !isOpaque(f)).map((f) => [f, false]);
  const tokens = new Set();
  while (stack.length) {
    const [f, parentClient] = stack.pop();
    const { imports, tokens: t, client: own } = scanFile(f);
    const client = parentClient || own;
    const key = `${client ? 'c' : 's'}:${f}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (client) {
      for (const x of t) tokens.add(x);
      if (why && t.has(why)) console.error(`  ${why} ← ${path.relative(ROOT, f)}`);
    }
    for (const i of imports) stack.push([i, client]);
  }
  return tokens;
}

// ── Scopes ───────────────────────────────────────────────────────────────────
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const isRendered = (f) => /\.(tsx|ts|jsx|js)$/.test(f) && !/\/route\.(ts|js)$/.test(f) && !/\.(test|spec)\./.test(f);

// The shell: what renders around EVERY page, before any segment layout.
const SHELL_FILES = ['layout.tsx', 'providers.tsx', 'not-found.tsx', 'error.tsx', 'loading.tsx', 'template.tsx']
  .map((f) => path.join(APP, f))
  .filter((f) => fs.existsSync(f));

// One scope per top-level directory of src/app that renders a page (route
// groups included — `(unstreamed)/admin` is not under `admin/layout.tsx`), plus
// `home` for the root page, which has no directory of its own.
//
// A directory in NESTED is split one level further (#3599): `admin` alone held
// ~70 sections, and its one scope was the union of all of them — 220
// namespaces, ~600 KB of HTML on every admin page whichever screen it was. For
// such a directory the top-level scope is only its CHROME (the files directly in
// it: layout, error, loading — its own page excluded), every sub-directory that
// renders a page gets `<dir>/<sub>`, mounted by that sub-directory's layout, and
// the directory's own page gets `<dir>/index`, mounted by the page itself. A
// sub-scope leaves out what the shell and the chrome already ship, because it
// is only ever rendered inside both. Same rule as one level up: segment layouts
// re-render with the navigation, so each part follows it — never a path test.
//
// `auth` is split the same way (#4069): its one scope shipped every auth page's
// namespaces to all of them — /auth/signin carried `notifications` (32 KB) because
// /auth/partner-accept renders a notification preview. Measured on a production
// build, the dictionary JSON was ~35 % of /auth/signin's server time.
//
// `mentor` and `portal` follow (#4116): the authenticated k6 run's three SSR
// pages sat at the 2500 ms p95 budget, and two of them were the mentor and
// mentee dashboards — each carrying every section's namespaces (/mentor 265 KB
// of dictionary JSON, /portal 212 KB). Split, the dashboards ship 119 / 138 KB.
//
// `sales` and `affiliate` follow (#4445): the sales shell's one scope was 115 KB
// on every screen of a rep — the calendar's subscription card alone brought the
// mentee portal's and the privacy page's namespaces to the lead list.
const NESTED = new Set(['admin', 'affiliate', 'auth', 'mentor', 'portal', 'sales']);

// A section whose list page is light and whose record pages are heavy. Its own
// layout then carries what the files directly in it use (the list), and every
// sub-directory with a page adds the rest from a layout of its own. The two add
// up, so a record page gets what it always got while the list stops paying for it.
const SPLIT_SECTIONS = new Set(['admin/affiliates', 'admin/candidates', 'mentor/mentees']);

const hasPage = (files) => files.some((f) => /\/page\.(tsx|ts|jsx|js)$/.test(f));
const isPage = (f) => /\/page\.(tsx|ts|jsx|js)$/.test(f);
// What Next itself renders around a nested directory's pages. A component kept
// beside them (portal/…, affiliate/CopyLink.tsx) belongs to whoever imports it:
// the import graph finds it from there (#4445).
const isChrome = (f) => /\/(?:layout|template|error|loading|not-found|default)\.(tsx|ts|jsx|js)$/.test(f);

function scopeRoots() {
  const roots = [];
  for (const e of fs.readdirSync(APP, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === 'api' || e.name.startsWith('_')) continue;
    const dir = path.join(APP, e.name);
    const files = walk(dir);
    if (!hasPage(files)) continue;
    if (!NESTED.has(e.name)) {
      roots.push({ id: e.name, dir, layout: path.join(dir, 'layout.tsx'), entries: files.filter(isRendered) });
      continue;
    }
    const own = fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isFile()).map((x) => path.join(dir, x.name));
    const chrome = { id: e.name, dir, layout: path.join(dir, 'layout.tsx'), entries: own.filter(isChrome) };
    roots.push(chrome);
    const page = own.find(isPage);
    if (page) roots.push({ id: `${e.name}/index`, dir, layout: page, parent: chrome, entries: [page] });
    for (const sub of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue;
      const subDir = path.join(dir, sub.name);
      const subFiles = walk(subDir);
      if (!hasPage(subFiles)) continue;
      const id = `${e.name}/${sub.name}`;
      const section = { id, dir: subDir, layout: path.join(subDir, 'layout.tsx'), parent: chrome, entries: subFiles.filter(isRendered) };
      roots.push(section);
      if (!SPLIT_SECTIONS.has(id)) continue;
      section.entries = section.entries.filter((f) => path.dirname(f) === subDir);
      for (const deep of fs.readdirSync(subDir, { withFileTypes: true })) {
        if (!deep.isDirectory()) continue;
        const deepDir = path.join(subDir, deep.name);
        const deepFiles = walk(deepDir);
        if (!hasPage(deepFiles)) continue;
        roots.push({ id: `${id}/${deep.name}`, dir: deepDir, layout: path.join(deepDir, 'layout.tsx'), parent: section, entries: deepFiles.filter(isRendered) });
      }
    }
  }
  roots.sort((a, b) => (a.id < b.id ? -1 : 1));
  return roots;
}

function build() {
  const { client } = readNamespaces();
  const pick = (tokens) => [...client].filter((n) => tokens.has(n)).sort();
  const shell = pick(reachableTokens(SHELL_FILES));
  const shellSet = new Set(shell);
  const scopes = {};
  const home = path.join(APP, 'page.tsx');
  if (fs.existsSync(home)) scopes.home = pick(reachableTokens([home])).filter((n) => !shellSet.has(n));
  const roots = scopeRoots();
  // Parents come first in `roots` (sorted by id), so what a scope's ancestors
  // already ship is known when it is reached.
  const shippedBy = new Map();
  for (const r of roots) {
    const above = r.parent ? shippedBy.get(r.parent) : shellSet;
    scopes[r.id] = pick(reachableTokens(r.entries)).filter((n) => !above.has(n));
    shippedBy.set(r, new Set([...above, ...scopes[r.id]]));
  }
  return { shell, scopes, roots, total: client.size };
}

function render({ shell, scopes, total }) {
  const list = (a, pad) => (a.length ? `[\n${a.map((n) => `${pad}  '${n}',`).join('\n')}\n${pad}]` : '[]');
  const body = Object.entries(scopes)
    .map(([id, ns]) => `  '${id}': ${list(ns, '  ')},`)
    .join('\n');
  return `// GENERATED by scripts/i18n-scopes.mjs on install, dev and build — not committed, do not edit.
// ${total} client namespaces; the root layout ships SHELL_NAMESPACES, each top-level
// directory of src/app adds its own through <I18nScope scope="…"> (src/i18n/scope.tsx).

export const SHELL_NAMESPACES: readonly string[] = ${list(shell, '')};

export const SCOPE_NAMESPACES = {
${body}
} as const satisfies Record<string, readonly string[]>;

export type I18nScopeId = keyof typeof SCOPE_NAMESPACES;
`;
}

// Every scope must actually be mounted, or its pages would render with the
// shell alone: `home` in src/app/page.tsx, every other scope in its
// directory's layout.tsx.
// Every regex metacharacter, backslash included (a scope id is a directory name).
const escapeRegExp = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

function coverageProblems(roots) {
  const problems = [];
  const mounted = (file, id) =>
    fs.existsSync(file) && new RegExp(`<I18nScope\\s+scope=["']${escapeRegExp(id)}["']`).test(fs.readFileSync(file, 'utf8'));
  if (!mounted(path.join(APP, 'page.tsx'), 'home')) problems.push('src/app/page.tsx does not render <I18nScope scope="home">');
  for (const r of roots) {
    if (!mounted(r.layout, r.id)) problems.push(`${path.relative(ROOT, r.layout)} does not render <I18nScope scope="${r.id}">`);
  }
  return problems;
}

const WHY = process.argv.find((a) => a.startsWith('--why='))?.slice(6);
if (WHY) {
  // Debugging aid: which reachable files name a namespace, per scope.
  const scope = process.argv.find((a) => a.startsWith('--scope='))?.slice(8) ?? 'shell';
  const entries = scope === 'shell' ? SHELL_FILES : scope === 'home' ? [path.join(APP, 'page.tsx')] : scopeRoots().find((r) => r.id === scope)?.entries ?? [];
  reachableTokens(entries, WHY);
  process.exit(0);
}
// Written whole or not at all: to a temp file beside it, then renamed over it.
// Two unit tests regenerate this file while `node --test` runs files in
// parallel; an in-place write let one read the other's half-written file
// ("the admin chrome scope is missing", flaky on main).
function writeAtomic(file, contents) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, contents);
  fs.renameSync(tmp, file);
}

const result = build();
const text = render(result);
if (CHECK) {
  const problems = coverageProblems(result.roots);
  writeAtomic(OUT, text); // keep the working copy in step for the tsc that follows
  if (problems.length) {
    console.error('check:i18n-scopes failed:\n' + problems.map((p) => `  - ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`check:i18n-scopes OK — shell ${result.shell.length}/${result.total} namespaces, ${Object.keys(result.scopes).length} scopes`);
} else {
  writeAtomic(OUT, text);
  const sizes = Object.entries(result.scopes).map(([id, ns]) => `${id}:${ns.length}`).join(' ');
  console.log(`i18n-scopes: shell ${result.shell.length}/${result.total}; ${sizes}`);
}
