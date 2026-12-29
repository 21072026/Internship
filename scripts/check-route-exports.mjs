#!/usr/bin/env node
// A route.ts, page.tsx or layout.tsx may export only what Next knows.
//
// Next refuses anything else (`"notAllowed" is not a valid Route export field`),
// but only in the type check of a full `next build`: it compares the exports in
// the files the build writes under `.next/types/app`. `next typegen` + `tsc`,
// which is what ci.yml runs (#4349), checks handlers and props and lets an extra
// export through, so the prod image build would be the first to say no, after
// the merge. A helper that a route wants to share belongs in src/lib.
//
// The lists are the ones Next 15.5 writes into those files.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const SEGMENT = [
  'config', 'generateStaticParams', 'revalidate', 'dynamic', 'dynamicParams',
  'fetchCache', 'preferredRegion', 'runtime', 'maxDuration',
];
const UI = ['default', ...SEGMENT, 'metadata', 'generateMetadata', 'viewport', 'generateViewport', 'experimental_ppr'];
const ALLOWED = {
  route: ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'DELETE', 'PATCH', ...SEGMENT],
  page: UI,
  layout: UI,
};

/** Names a module exports as values. Types vanish at compile time and are free. */
export function valueExports(source, file = 'route.ts') {
  const names = [];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const bound = (name) => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bound(e.name))));
  for (const node of ast.statements) {
    if (ts.isExportAssignment(node)) names.push('default');
    else if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly) continue;
      if (!node.exportClause) names.push('*');
      else if (ts.isNamespaceExport(node.exportClause)) names.push(node.exportClause.name.text);
      else names.push(...node.exportClause.elements.filter((e) => !e.isTypeOnly).map((e) => e.name.text));
    } else {
      const mods = ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : [];
      const has = (kind) => mods.some((m) => m.kind === kind);
      if (!has(ts.SyntaxKind.ExportKeyword) || has(ts.SyntaxKind.DeclareKeyword)) continue;
      if (has(ts.SyntaxKind.DefaultKeyword)) names.push('default');
      else if (ts.isVariableStatement(node)) names.push(...node.declarationList.declarations.flatMap((d) => bound(d.name)));
      else if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) names.push(node.name.text);
    }
  }
  return names;
}

/** The exports of `file` that Next would refuse; empty for any other file. */
export function refusedExports(file, source) {
  const allowed = ALLOWED[path.basename(file).match(/^(route|page|layout)\.tsx?$/)?.[1]];
  return allowed ? valueExports(source, file).filter((n) => !allowed.includes(n)) : [];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = 'src/app';
  let checked = 0;
  const bad = [];
  for (const rel of readdirSync(root, { recursive: true })) {
    if (!/(^|[\\/])(route|page|layout)\.tsx?$/.test(rel)) continue;
    const file = path.join(root, rel);
    checked += 1;
    for (const name of refusedExports(file, readFileSync(file, 'utf8'))) bad.push(`${file}: ${name}`);
  }
  // A moved directory must not read as "nothing to complain about".
  if (checked < 100) {
    console.error(`check-route-exports: found only ${checked} route files under ${root}`);
    process.exit(1);
  }
  if (bad.length > 0) {
    console.error('check-route-exports: Next refuses these exports (move the helper to src/lib):');
    for (const b of bad) console.error(`  ${b}`);
    process.exit(1);
  }
  console.log(`check-route-exports: ${checked} route files export only what Next knows`);
}
