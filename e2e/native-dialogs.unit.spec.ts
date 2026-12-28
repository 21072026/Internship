import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// #4210: a question is asked through `useConfirm()` / `useAskText()` or
// <ConfirmDialog>, never through the browser's own box. The files below still
// use it; the list only shrinks. No browser needed.

const STILL_NATIVE = [
  // By decision: synchronous on purpose, between Swagger building a request and sending it.
  'src/components/ApiExplorer.tsx',
  // By decision: shows a link to copy when the clipboard is blocked.
  'src/components/meeting/MeetingLauncher.tsx',
  // Not moved yet.
  'src/app/admin/acquisition/[id]/page.tsx',
  'src/app/admin/cohorts/page.tsx',
  'src/app/admin/integrations/page.tsx',
  'src/app/admin/nudges/[id]/page.tsx',
  'src/app/admin/organizations/page.tsx',
  'src/app/admin/placements/page.tsx',
  'src/app/admin/users/page.tsx',
  'src/components/admin/AuditDrainsCard.tsx',
  'src/components/admin/CompanyVerificationControl.tsx',
  'src/components/admin/ContactPermissionEditor.tsx',
  'src/components/admin/OrgLifecycleCard.tsx',
  'src/components/admin/ProspectRetentionPanel.tsx',
].sort();

const root = join(__dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

/** `window.confirm(`, `window.prompt(`, or a bare `confirm('…')` / `confirm(t.…)` nobody declared locally. */
function asksNatively(source: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  if (/\bwindow\.(confirm|prompt|alert)\(/.test(code)) return true;
  const declared = /\b(const|function|async function)\s+confirm\b/.test(code);
  return !declared && /(^|[^.\w])confirm\(/m.test(code);
}

test('the detector sees both spellings and ignores the hook', { tag: '@smoke' }, () => {
  expect(asksNatively('if (!window.confirm(x)) return;')).toBe(true);
  expect(asksNatively('if (!confirm(t.a.b)) return;')).toBe(true);
  expect(asksNatively('const confirm = useConfirm(); await confirm({ message });')).toBe(false);
  expect(asksNatively('// window.confirm(x)')).toBe(false);
});

test('no new screen asks through the browser\'s own dialog', { tag: '@smoke' }, () => {
  const found = sources(join(root, 'src')).filter((f) => asksNatively(readFileSync(f, 'utf8'))).map((f) => relative(root, f)).sort();
  expect(found).toEqual(STILL_NATIVE);
});
