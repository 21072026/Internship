// An OBSERVER admin changes nothing — the pure rule of the central refusal.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { observerWriteBlocks, TIER_REFUSAL_PATH } = await import('../../src/lib/readOnlyTierRule.ts');
const ROOT = new URL('../../', import.meta.url).pathname;

test('a write to the organisation\'s records is refused, whatever the method or the route', () => {
  for (const [m, p] of [
    ['POST', '/api/goals'],
    ['PATCH', '/api/goals/x'],
    ['DELETE', '/api/agendas/x'],
    ['PUT', '/api/projects/x'],
    ['patch', '/api/meetings/x'],
    ['POST', '/api/sales/leads/x/notes'],
    ['POST', '/api/a-route-added-tomorrow'],
  ]) {
    assert.equal(observerWriteBlocks(m, p), true, `${m} ${p}`);
  }
});

test('reads, pages, and the person\'s own account stay open', () => {
  for (const [m, p] of [
    ['GET', '/api/goals'],
    ['HEAD', '/api/goals'],
    ['POST', '/goals'],
    ['PUT', '/api/profile'],
    ['PUT', '/api/account'],
    ['POST', '/api/notifications'],
    ['POST', '/api/push/subscribe'],
    ['POST', '/api/messages'],
    ['POST', '/api/events/x/register'],
    ['POST', '/api/meetings/x/feedback'],
    ['PATCH', '/api/admin/roles'],
  ]) {
    assert.equal(observerWriteBlocks(m, p), false, `${m} ${p}`);
  }
});

test('an open area is a whole path segment, and an open route is exact', () => {
  assert.equal(observerWriteBlocks('POST', '/api/mailing'), true);
  assert.equal(observerWriteBlocks('POST', '/api/profiles/x'), true);
  assert.equal(observerWriteBlocks('POST', '/api/events/x/cancel'), true);
  assert.equal(observerWriteBlocks('POST', '/api/events/x/register/y'), true);
  assert.equal(observerWriteBlocks('POST', '/api/meetings/x/feedback/y'), true);
});

test('the refusal is itself reachable, and answers every write method', () => {
  assert.equal(observerWriteBlocks('POST', TIER_REFUSAL_PATH), false);
  const file = join(ROOT, 'src/app', TIER_REFUSAL_PATH, 'route.ts');
  assert.ok(existsSync(file));
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.match(readFileSync(file, 'utf8'), new RegExp(`export async function ${m}\\(`));
});

test('no admin route may write without asking the permission layer — `admin` is an open area because of it', () => {
  const GUARD = /requirePermission|requireRoleOrPermission|sessionCan|journeyProgramFor|programGate/;
  const bad = readdirSync(join(ROOT, 'src/app/api/admin'), { recursive: true })
    .filter((f) => String(f).endsWith('route.ts'))
    .filter((f) => {
      const src = readFileSync(join(ROOT, 'src/app/api/admin', String(f)), 'utf8');
      return /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(src) && !GUARD.test(src);
    });
  assert.deepEqual(bad, []);
});
