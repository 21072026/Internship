import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusedExports, valueExports } from '../check-route-exports.mjs';

test('every way of exporting a value is seen', () => {
  assert.deepEqual(
    valueExports(`
      export const a = 1, { b, c: [d] } = x;
      export async function e() {}
      export class F {}
      const g = 1; export { g, g as h };
      export * from './i'; export * as j from './j'; export { k } from './k';
      export default 1;
    `),
    ['a', 'b', 'd', 'e', 'F', 'g', 'h', '*', 'j', 'k', 'default'],
  );
});

test('types are free: they do not exist at runtime', () => {
  assert.deepEqual(valueExports(`export type A = 1; export interface B {} export type { C } from './c'; export { type D } from './d';`), []);
});

test('a route may export handlers and segment config, and nothing else', () => {
  const ok = `export const dynamic = 'force-dynamic'; export async function GET() {} export { POST } from '@/lib/x';`;
  assert.deepEqual(refusedExports('src/app/api/a/route.ts', ok), []);
  assert.deepEqual(refusedExports('src/app/api/a/route.ts', `${ok} export const helper = 1;`), ['helper']);
  assert.deepEqual(refusedExports('src/app/a/page.tsx', 'export default () => <i />; export const metadata = {}; export function Row() {}'), ['Row']);
  // Not a route file.
  assert.deepEqual(refusedExports('src/app/a/rows.tsx', 'export const Row = 1;'), []);
});
