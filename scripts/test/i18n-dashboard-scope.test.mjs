// The mentor and mentee dashboards ship only their own dictionary namespaces (#4116).
//
// /mentor and /portal are two of the three SSR pages the authenticated k6 run
// measures, and both sat at its 2500 ms p95 budget (#4112). Each area used to be
// one scope — the union of every section — so the dashboards carried 265 KB and
// 212 KB of dictionary JSON. Since #4116 both are split like admin and auth
// (NESTED in scripts/i18n-scopes.mjs): the area scope is its chrome, the
// dashboard page mounts `<area>/index`, every section its own layout.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function scope(generated, id) {
  const block = new RegExp(`'${id.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}': (\\[[^\\]]*\\]|\\[\\])`).exec(generated);
  assert.ok(block, `the ${id} scope is missing from scopes.generated.ts`);
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test('the mentor and mentee dashboards do not carry their sections’ namespaces', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  for (const area of ['mentor', 'portal']) {
    const dashboard = new Set([...scope(generated, area), ...scope(generated, `${area}/index`)]);
    // Each is read only by a section page (profile, mentees, AI tools …), never
    // by the dashboard; `settings` came from a file name in a comment (#4116).
    for (const heavy of ['organizations', 'ai', 'settings', 'emptyStates', 'programJourney']) {
      assert.ok(
        !dashboard.has(heavy),
        `the ${area} dashboard ships \`${heavy}\` again — run \`node scripts/i18n-scopes.mjs --why=${heavy} --scope=${area}/index\` (and --scope=${area})`,
      );
    }
    // A section still gets what it renders.
    assert.ok(scope(generated, `${area}/profile`).length > 0, `${area}/profile scope is empty`);
  }
});

test('the signed-in chrome carries neither whole-page namespaces nor bare-literal ones', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  // `account` / `auth` came from eight strings the account menu, language badge
  // and e-mail banner render (now `accountChrome`); `sales` / `projects` from a
  // mode key and a comment sentence in appMode.ts; `notifications` from the bell
  // (#4116). Each was 5–31 KB on every signed-in page.
  for (const chrome of ['mentor', 'portal', 'admin', 'messages']) {
    const ns = scope(generated, chrome);
    for (const heavy of ['account', 'auth', 'sales', 'notifications']) {
      assert.ok(!ns.includes(heavy), `the ${chrome} chrome ships \`${heavy}\` again — run \`node scripts/i18n-scopes.mjs --why=${heavy} --scope=${chrome}\``);
    }
  }
});

test('the shared chrome does not carry a whole page block for one string', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  // #4445: a count badge, a role name, the tour copy and a command palette label
  // had brought these to every signed-in page (admin chrome 46 -> 12 KB).
  for (const chrome of ['admin', 'mentor', 'portal', 'sales']) {
    const ns = scope(generated, chrome);
    for (const heavy of ['usersAdmin', 'mentorApplicationsAdmin', 'offersAdmin', 'hiringDesk', 'outbox', 'programTemplates', 'documentRequirements', 'invite', 'messages', 'guidance']) {
      assert.ok(!ns.includes(heavy), `the ${chrome} chrome ships \`${heavy}\` again — run \`node scripts/i18n-scopes.mjs --why=${heavy} --scope=${chrome}\``);
    }
  }
});

test('a sales and a partner screen carry their own section only', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  // The calendar's subscription card reads `portal`; only the calendar may ship it.
  for (const id of ['sales', 'sales/index', 'sales/leads', 'sales/board', 'sales/accounts']) {
    assert.ok(!scope(generated, id).includes('portal'), `${id} ships \`portal\``);
  }
  assert.ok(scope(generated, 'sales/calendar').includes('portal'));
  for (const heavy of ['affiliateGuide', 'affiliatePortal']) assert.ok(!scope(generated, 'affiliate').includes(heavy), `the partner chrome ships \`${heavy}\``);
  assert.ok(scope(generated, 'affiliate/help').includes('affiliateGuide'));
});

test('a list page does not carry what only its record page renders', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  // SPLIT_SECTIONS: the mentee list had shipped the mentee record's blocks
  // (110 KB instead of 24 KB of German dictionary JSON on /mentor/mentees).
  for (const [list, record] of [['mentor/mentees', 'mentor/mentees/[id]'], ['admin/candidates', 'admin/candidates/[id]']]) {
    for (const heavy of ['meetings', 'projects']) {
      assert.ok(!scope(generated, list).includes(heavy), `${list} ships \`${heavy}\` — run \`node scripts/i18n-scopes.mjs --why=${heavy} --scope=${list}\``);
      assert.ok(scope(generated, record).includes(heavy), `${record} lost \`${heavy}\``);
    }
  }
});
