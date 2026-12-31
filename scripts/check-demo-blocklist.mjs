import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Consistency check for the public demo's write blocklist (#966).
//
// WHY THIS EXISTS
//   DEMO_BLOCKED_WRITES in src/lib/demoMode.ts is a list of path patterns. The
//   realistic way it breaks is not a bad regex — it is a route being renamed or
//   moved months later, leaving a pattern that matches nothing. Nothing fails
//   when that happens: the demo just quietly starts accepting password changes
//   and file uploads again. This check makes that a red build instead.
//
//   The reverse direction is checked too: the upload and account-security routes
//   the demo is supposed to refuse must each be covered by some pattern, so a
//   NEW upload endpoint cannot be added without either covering it or
//   deliberately editing the expectation below.
//
// Usage: node scripts/check-demo-blocklist.mjs   (npm run check:demo-blocklist)

const API_DIR = 'src/app/api';
const DEMO_MODE_FILE = 'src/lib/demoMode.ts';

// Every API route, as the pathname the middleware actually sees. Dynamic
// segments become a concrete placeholder so the patterns can be tested against
// a real string.
function routeFiles(dir, prefix = '/api') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      const segment = entry.startsWith('[') ? 'SEGMENT' : entry;
      out.push(...routeFiles(full, `${prefix}/${segment}`));
    } else if (entry === 'route.ts') {
      out.push({ path: prefix, file: full });
    }
  }
  return out;
}

// Pull the pattern/reason pairs straight out of the source, so this cannot pass
// against a stale copy of the list.
function blockedPatterns() {
  const src = readFileSync(DEMO_MODE_FILE, 'utf8');
  const block = src.match(/DEMO_BLOCKED_WRITES[^=]*=\s*\[([\s\S]*?)\n\];/);
  if (!block) throw new Error(`Could not find DEMO_BLOCKED_WRITES in ${DEMO_MODE_FILE}`);
  const found = [...block[1].matchAll(/\[\s*(\/(?:\\.|[^/\\])+\/)\s*,/g)].map((m) => m[1]);
  if (found.length === 0) throw new Error('DEMO_BLOCKED_WRITES parsed as empty');
  return found.map((literal) => {
    const body = literal.slice(1, -1);
    return { literal, re: new RegExp(body) };
  });
}

// Routes the demo must refuse. Each entry is [routePath, why] — kept here rather
// than derived, because "this endpoint stores a file" is a judgement about the
// route, not something a regex over the tree can tell.
const MUST_BE_BLOCKED = [
  ['/api/account', 'changes the shared account email/password'],
  ['/api/account/2fa', 'locks the shared account behind an authenticator'],
  ['/api/account/sign-out-all', 'signs other visitors out'],
  ['/api/admin/users/SEGMENT/erase', 'erases an account'],
  ['/api/admin/users/SEGMENT/reset-password', 'rotates a shared password'],
  ['/api/admin/webhooks', 'POSTs from the production host to any URL'],
  ['/api/admin/api-keys', 'mints a real credential'],
  ['/api/admin/roster-feeds', 'stores a real remote credential (#1964)'],
  ['/api/admin/email-test', 'mails an arbitrary recipient'],
  ['/api/cv', 'uploads a file'],
  ['/api/avatar', 'uploads a file'],
  ['/api/documents', 'uploads a file'],
  ['/api/admin/organizations/SEGMENT/brand-mark', 'uploads the logo every visitor would then see as the app icon'],
];

const routes = routeFiles(API_DIR).map((r) => r.path);
const patterns = blockedPatterns();
const problems = [];

// 1. Every pattern must still match a route that exists.
for (const { literal, re } of patterns) {
  if (!routes.some((r) => re.test(r))) {
    problems.push(
      `pattern ${literal} matches no current API route — the route was probably renamed or removed, ` +
      `so the demo no longer refuses it. Update or drop the pattern.`
    );
  }
}

// 2. Every route that must be refused has to be matched by some pattern.
for (const [path, why] of MUST_BE_BLOCKED) {
  if (!routes.includes(path)) {
    problems.push(`expected route ${path} does not exist — update MUST_BE_BLOCKED in this script.`);
    continue;
  }
  if (!patterns.some(({ re }) => re.test(path))) {
    problems.push(`${path} is not blocked on the demo, but it ${why}. Add a pattern to DEMO_BLOCKED_WRITES.`);
  }
}

// 3. Every route that reads a form can receive a file: it is refused by path, or
// it decides for itself once it knows whether a file came (src/lib/demoUploads.ts).
// The SAML endpoints read a form an identity provider posts, never a file.
const NO_FILE_FORMS = /^\/api\/auth\/sso\//;
const READS_A_FORM = /\.formData\(\)|readSupportMessage/;
let formRoutes = 0;
for (const { path, file } of routeFiles(API_DIR)) {
  const source = readFileSync(file, 'utf8');
  if (!READS_A_FORM.test(source) || NO_FILE_FORMS.test(path)) continue;
  formRoutes += 1;
  if (patterns.some(({ re }) => re.test(path)) || /demoFileRefusal\(|IS_DEMO_MODE/.test(source)) continue;
  problems.push(
    `${path} reads a form, so a demo visitor can store a file there. ` +
    `Add a pattern to DEMO_BLOCKED_WRITES, or call demoFileRefusal() when it also takes plain text.`
  );
}

// 4. A route that writes a whole list of people or companies keeps its preview on
// the demo and refuses the run itself (demoBulkRefusal in src/lib/demoUploads.ts).
const PREVIEW_ONLY = ['/api/admin/import', '/api/admin/import/marketing-accounts', '/api/admin/migrate', '/api/admin/invite/bulk'];
for (const path of PREVIEW_ONLY) {
  const route = routeFiles(API_DIR).find((r) => r.path === path);
  if (!route) problems.push(`expected route ${path} does not exist — update PREVIEW_ONLY in this script.`);
  else if (!/demoBulkRefusal\(/.test(readFileSync(route.file, 'utf8'))) problems.push(`${path} writes a list a demo visitor brings. Call demoBulkRefusal() before the run.`);
}

if (problems.length > 0) {
  console.error('demo blocklist check FAILED:\n');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(
  `demo blocklist OK — ${patterns.length} patterns, all matching live routes; ` +
  `${MUST_BE_BLOCKED.length} must-block routes and ${formRoutes} form routes all covered (${routes.length} API routes scanned)`
);
