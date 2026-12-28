import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import ts from 'typescript';
import { test, expect } from '@playwright/test';
import { apiFailure } from '@/lib/apiFailure';
import { NO_CONNECTION, sendRequest } from '@/lib/sendRequest';
import { dictionaries } from '@/i18n/dictionaries';

// A save that did not go through says so (#4191).

test('a dropped connection is a refusal with a sentence, an abort still throws', { tag: '@smoke' }, async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const res = await sendRequest('/api/goals', { method: 'POST' });
    const body = await res.json();
    expect(res.ok).toBe(false);
    expect(body.code).toBe(NO_CONNECTION);
    for (const t of Object.values(dictionaries)) expect(apiFailure(res, body, t)).toBe(t.apiErrors.codes.no_connection);

    globalThis.fetch = async () => { throw new DOMException('Aborted', 'AbortError'); };
    await expect(sendRequest('/api/goals', { method: 'POST' })).rejects.toThrow('Aborted');
  } finally {
    globalThis.fetch = real;
  }
});

// Marking something read is not worth a message, and the Teams tab signs in
// inside a host that shows its own failure.
const QUIET = new Set(['src/app/notifications/page.tsx', 'src/components/NotificationBell.tsx', 'src/components/embed/TeamsTabSignIn.tsx']);

function screens(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'api' || e.name === 'admin' || e.name === 'analytics' ? [] : screens(path);
    return e.name.endsWith('.tsx') ? [path] : [];
  });
}

/** Lines of a bare `await fetch(…, { method: 'POST' … })` that no `catch` covers. */
function uncaughtSaves(source: string): number[] {
  const file = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines: number[] = [];
  const visit = (node: ts.Node, caught: boolean) => {
    // A new function starts uncaught: the `try` around its definition does not cover its call.
    if (ts.isArrowFunction(node) || ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) {
      ts.forEachChild(node, (child) => visit(child, false));
      return;
    }
    if (ts.isTryStatement(node)) {
      visit(node.tryBlock, caught || !!node.catchClause);
      if (node.catchClause) visit(node.catchClause.block, caught);
      if (node.finallyBlock) visit(node.finallyBlock, caught);
      return;
    }
    if (
      !caught && ts.isAwaitExpression(node) && ts.isCallExpression(node.expression) &&
      node.expression.expression.getText(file) === 'fetch' &&
      /method:\s*(['"`](POST|PUT|PATCH|DELETE)|[a-z])/.test(node.expression.getText(file))
    ) {
      lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
    }
    ts.forEachChild(node, (child) => visit(child, caught));
  };
  visit(file, false);
  return lines;
}

test('the scan sees an uncaught save and nothing else', { tag: '@smoke' }, () => {
  expect(uncaughtSaves("const a = async () => { try { await fetch('/x', { method: 'POST' }); } finally { b(); } };")).toEqual([1]);
  expect(uncaughtSaves("const a = async () => { try { await fetch('/x', { method: 'POST' }); } catch { b(); } };")).toEqual([]);
  expect(uncaughtSaves("const a = async () => { await fetch('/x'); };")).toEqual([]);
  expect(uncaughtSaves("const a = async () => { await sendRequest('/x', { method: 'POST' }); };")).toEqual([]);
});

test('no daily screen saves with a fetch whose failure nobody catches', { tag: '@smoke' }, () => {
  const root = process.cwd();
  const hits = [join(root, 'src/app'), join(root, 'src/components')]
    .flatMap(screens)
    .map((file) => relative(root, file))
    .filter((file) => !QUIET.has(file))
    .flatMap((file) => uncaughtSaves(readFileSync(join(root, file), 'utf8')).map((line) => `${file}:${line} — use sendRequest() or useSave()`));
  expect(hits).toEqual([]);
});
