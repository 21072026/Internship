// `tenantWhere()` also asks for `orgId IS NULL` on the default org. Prisma refuses
// that question for a model whose `orgId` is required, so such a query works in
// every test tenant and answers 500 to the default org alone: the ROI report, the
// "hires by company" report and the weekly-report insights did (#5020).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const schema = readFileSync(new URL('prisma/schema.prisma', root), 'utf8');
const required = new Set(
  [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
    .filter(([, , body]) => /^\s+orgId\s+String\s/m.test(body))
    .map(([, name]) => name[0].toLowerCase() + name.slice(1)),
);

/** The calls on a required-org model that are narrowed by the nullable tenant. */
function wrongCalls(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '');
  return [...code.matchAll(/\b(?:prisma|tx|db)\.(\w+)\.\w+\(/g)].flatMap((m) => {
    if (!required.has(m[1])) return [];
    let depth = 1;
    let end = m.index + m[0].length;
    for (; depth > 0 && end < code.length; end++) depth += '([{'.includes(code[end]) ? 1 : ')]}'.includes(code[end]) ? -1 : 0;
    const call = code.slice(m.index, end);
    const named = /\borgId\b/.test(call) || call.includes('requiredOrgTenant(');
    return /\bwithinTenant\b/.test(call) && !named ? [`${m[1]}: ${call.slice(0, 80)}`] : [];
  });
}

test('a model with a required orgId is never asked for rows without one', () => {
  assert.ok(required.has('placement') && !required.has('company'));
  assert.equal(wrongCalls('prisma.placement.findMany({ where: withinTenant({ id }, tenant) })').length, 1);
  assert.equal(wrongCalls('prisma.placement.findMany({ where: withinTenant({ id }, requiredOrgTenant(tenant)) })').length, 0);
  const found = readdirSync(new URL('src/', root), { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) => wrongCalls(readFileSync(new URL(`src/${f}`, root), 'utf8')).map((c) => `${f} ${c}`));
  assert.deepEqual(found, [], 'use withinTenant(where, requiredOrgTenant(tenant))');
});
