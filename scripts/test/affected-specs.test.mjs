// Run: node --test scripts/test/affected-specs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importsOf, rankSpecs, removedCopy, routePatternOf, testIdsIn, TOO_COMMON } from '../affected-specs.mjs';

const map = (o) => new Map(Object.entries(o));
const names = (r) => r.run.map((x) => x.spec);
const component = 'src/app/affiliate/Terms.tsx';

test('test ids: plain, templated (as a prefix), and passed as a prop', () => {
  assert.deepEqual(
    testIdsIn('<a data-testid="terms-box" /><b data-testid={`row-${id}`} /><C testId="terms-pick" /><i data-testid="x" />'),
    ['terms-box', 'row-${', 'terms-pick'],
  );
});

test('route patterns: groups drop out, a dynamic segment matches one segment, the end is anchored', () => {
  const page = new RegExp(routePatternOf('src/app/(unstreamed)/admin/companies/[id]/page.tsx'));
  assert.match("goto(`/admin/companies/${c.id}`)", page);
  assert.doesNotMatch("goto('/admin/companies')", page);
  assert.doesNotMatch("goto('/admin/companies/1/edit')", page);
  assert.match("request.get('/api/goals?x=1')", new RegExp(routePatternOf('src/app/api/goals/route.ts')));
  assert.equal(routePatternOf('src/app/page.tsx'), null);
  assert.equal(routePatternOf('src/lib/goals.ts'), null);
});

test('removed copy: only text the change really dropped, never a class list', () => {
  const diff = [
    '--- a/x', '+++ b/x',
    "-  title: 'No mentor assigned yet',", "+  title: 'You have no mentor yet',",
    '-  <p className="flex items-center gap-2">',
    "-  moved: 'Still the same words',", "+    moved: 'Still the same words',",
  ].join('\n');
  assert.deepEqual(removedCopy(diff), ['No mentor assigned yet']);
});

test('copy that moved to another file of the change is not removed copy', () => {
  const r = rankSpecs({
    changed: [
      { file: 'src/lib/old.ts', diff: "-  a: 'Moved to a new file',\n-  b: 'Gone for good now'," },
      { file: 'src/lib/new.ts', diff: "+  a: 'Moved to a new file'," },
    ],
    sources: map({}),
    specs: map({ 'e2e/moved.spec.ts': "getByText('Moved to a new file')", 'e2e/gone.spec.ts': "getByText('Gone for good now')" }),
  });
  assert.deepEqual(names(r), ['e2e/gone.spec.ts']);
});

test('a changed text file reaches the specs that import the dictionary', () => {
  const r = rankSpecs({
    changed: [{ file: 'src/i18n/messages/de/sales.ts', after: '' }],
    sources: map({}),
    specs: map({ 'e2e/a.spec.ts': "import { dictionaries } from '../src/i18n/dictionaries';", 'e2e/b.spec.ts': "from '../src/i18n/config';" }),
  });
  assert.deepEqual(names(r), ['e2e/a.spec.ts']);
});

test('imports resolve through the alias and relative paths', () => {
  const src = "import a from '@/lib/a';\nimport { b } from './b';\nimport c from '../lib/c.ts';\nimport 'react';";
  assert.deepEqual([...importsOf('src/components/X.tsx', src)], ['src/lib/a', 'src/components/b', 'src/lib/c']);
});

test('the shape of #4251: the spec that names the changed card is picked, an unrelated one is not', () => {
  const after = '<div data-testid="affiliate-terms"><HelpTip /></div>';
  const r = rankSpecs({
    changed: [{ file: component, before: '<div data-testid="affiliate-terms" />', after }],
    sources: map({ [component]: after }),
    specs: map({
      'e2e/portal.spec.ts': "page.getByTestId('affiliate-terms')",
      'e2e/other.spec.ts': "page.getByTestId('affiliate-terms-of-use')",
    }),
  });
  assert.deepEqual(names(r), ['e2e/portal.spec.ts']);
});

test('a module without ids of its own reaches the specs of its importers', () => {
  const r = rankSpecs({
    changed: [{ file: 'src/lib/rule.ts', after: 'export const x = 2' }],
    sources: map({ 'src/lib/rule.ts': '', 'src/components/Card.tsx': "import { x } from '@/lib/rule';\n<p data-testid=\"rule-card\" />" }),
    specs: map({ 'e2e/a.spec.ts': "getByTestId('rule-card')", 'e2e/b.spec.ts': "import { x } from '../src/lib/rule';" }),
  });
  // Importing the module itself outweighs naming a screen that uses it.
  assert.deepEqual(names(r), ['e2e/b.spec.ts', 'e2e/a.spec.ts']);
});

test('a changed e2e helper reaches the specs that import it', () => {
  const r = rankSpecs({
    changed: [{ file: 'e2e/helpers/confirm.ts', after: '' }],
    sources: map({}),
    specs: map({ 'e2e/a.spec.ts': "from './helpers/confirm';", 'e2e/b.spec.ts': "from './helpers/confirmation';" }),
  });
  assert.deepEqual(names(r), ['e2e/a.spec.ts']);
});

test('a changed or new spec always runs; a deleted one is not asked for', () => {
  const r = rankSpecs({
    changed: [{ file: 'e2e/new.spec.ts', after: 'x' }, { file: 'e2e/gone.spec.ts', before: 'x' }],
    sources: map({}),
    specs: map({ 'e2e/new.spec.ts': 'x', 'e2e/z.spec.ts': 'y' }),
  });
  assert.deepEqual(names(r), ['e2e/new.spec.ts']);
});

test('an id half the suite names picks nothing, and the cap reports what it left out', () => {
  const file = 'src/components/Shell.tsx';
  const many = (n) => map(Object.fromEntries(Array.from({ length: n }, (_, i) => [`e2e/${String(i).padStart(3, '0')}.spec.ts`, "getByTestId('shell-menu')"])));
  const changed = [{ file, after: '<i data-testid="shell-menu" />' }];
  assert.equal(rankSpecs({ changed, sources: map({}), specs: many(TOO_COMMON + 1) }).run.length, 0);
  const capped = rankSpecs({ changed, sources: map({}), specs: many(10), max: 4 });
  assert.equal(capped.run.length, 4);
  assert.equal(capped.dropped.length, 6);
});

test('the PR gate runs the picked specs and the required check waits for them', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/e2e.yml', import.meta.url), 'utf8');
  // A step of the smoke shards, whose result the required check reads. The diff
  // needs the merge commit's first parent in the checkout.
  const shards = workflow.slice(workflow.indexOf('\n  e2e:\n'), workflow.indexOf('\n  isolation-gate:\n'));
  assert.match(shards, /node scripts\/affected-specs\.mjs --base HEAD\^1/);
  assert.match(shards, /fetch-depth: 2/);
  assert.match(workflow.slice(workflow.indexOf('\n  smoke:\n')), /RESULT: \$\{\{ needs\.e2e\.result \}\}/);
});
