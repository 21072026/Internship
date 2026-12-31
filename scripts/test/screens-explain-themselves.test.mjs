// A signed-in screen explains itself in the reader's language. A link to a file
// under docs/ sends a customer to an English developer document on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const AREAS = ['src/app/(unstreamed)', 'src/app/admin', 'src/app/mentor', 'src/app/portal', 'src/app/company', 'src/app/sales', 'src/app/affiliate', 'src/components'];
const DOC_LINK = /github\.com\/[^'"`]*\/blob\/[^'"`]*docs\//;

test('no signed-in screen links to a developer document', () => {
  const hits = [];
  for (const area of AREAS) {
    for (const file of readdirSync(join(ROOT, area), { recursive: true })) {
      if (!/\.tsx?$/.test(file)) continue;
      if (DOC_LINK.test(readFileSync(join(ROOT, area, file), 'utf8'))) hits.push(join(area, file));
    }
  }
  assert.deepEqual(hits, [], 'put the explanation on the page (a <details> is enough), in all three languages');
});
