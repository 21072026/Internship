// The browser gets the dictionary per scope (src/i18n/scope.tsx), never as a
// module: one client component that imports src/i18n/dictionaries.ts for a few
// strings puts every text, in every language, server-only ones included, into
// that page's bundle (2.5 MB). Four pages did, each through a different file.
// This walks the runtime imports from every 'use client' file. A type-only
// import is fine: it is gone after compilation.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const SRC = path.resolve(import.meta.dirname, '../../src');
const DICTIONARY = path.join(SRC, 'i18n/dictionaries.ts');

const files = readdirSync(SRC, { recursive: true })
  .map((f) => path.join(SRC, f))
  .filter((f) => /\.tsx?$/.test(f));

function resolve(from, spec) {
  const base = spec.startsWith('@/') ? path.join(SRC, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  return ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
}

/** The modules a file still imports after compilation. */
export function runtimeImports(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = [];
  for (const s of sf.statements) {
    if (ts.isImportDeclaration(s)) {
      const c = s.importClause;
      const named = c?.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements : null;
      const typeOnly = c && (c.isTypeOnly || (!c.name && named?.length && named.every((e) => e.isTypeOnly)));
      if (!typeOnly) out.push(s.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(s) && s.moduleSpecifier && !s.isTypeOnly) {
      out.push(s.moduleSpecifier.text);
    }
  }
  for (const m of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}

const cache = new Map();
const importsOf = (file) => {
  if (!cache.has(file)) cache.set(file, runtimeImports(file, readFileSync(file, 'utf8')).map((s) => resolve(file, s)).filter(Boolean));
  return cache.get(file);
};
/** Whether the file opens with this directive; comments may stand above it. */
function hasDirective(file, directive) {
  const text = readFileSync(file, 'utf8');
  if (!text.includes(directive)) return false;
  const first = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX).statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === directive;
}

function chainToDictionary(entry) {
  const from = new Map([[entry, null]]);
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift();
    if (file === DICTIONARY) {
      const chain = [];
      for (let f = file; f; f = from.get(f)) chain.unshift(path.relative(SRC, f));
      return chain.join(' → ');
    }
    for (const next of importsOf(file)) {
      if (from.has(next) || hasDirective(next, 'use server')) continue;
      from.set(next, file);
      queue.push(next);
    }
  }
  return null;
}

test('no client component imports the dictionary at runtime, directly or through a helper', () => {
  const clients = files.filter((f) => hasDirective(f, 'use client'));
  assert.ok(clients.length > 300, `only ${clients.length} client files found: has the directive check gone blind?`);
  assert.deepEqual(
    clients.map(chainToDictionary).filter(Boolean),
    [],
    'read the texts through useT(), or pass them as props from the server page',
  );
});

test('the walk sees a runtime import and ignores a type-only one', () => {
  const read = (text) => runtimeImports('x.tsx', text);
  assert.deepEqual(read("import { getDictionary } from '@/i18n/dictionaries';"), ['@/i18n/dictionaries']);
  assert.deepEqual(read("import { getDictionary, type Dictionary } from '@/i18n/dictionaries';"), ['@/i18n/dictionaries']);
  assert.deepEqual(read("import type { Dictionary } from 'a';\nimport { type Dictionary } from 'b';\nexport type { X } from 'c';"), []);
  assert.deepEqual(read("export { x } from './a';\nimport './b';\nconst c = () => import('./c');"), ['./a', './b', './c']);
});
