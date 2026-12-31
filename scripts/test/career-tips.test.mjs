import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { CAREER_TIPS, TIP_LABELS, TIP_TITLES, TIP_TOPICS, tipPath, tipsAfter } = await import('../../src/lib/careerTips.ts');
const { PUBLIC_ROUTES } = await import('../../src/lib/publicRoutes.ts');
const { locales } = await import('../../src/i18n/config.ts');

test('every issue of the library has a title that fits a search result, in every language', () => {
  assert.deepEqual(Object.keys(TIP_TITLES).sort(), CAREER_TIPS.map((t) => t.key).sort());
  const seen = new Set();
  for (const [key, titles] of Object.entries(TIP_TITLES)) {
    for (const l of locales) {
      assert.ok(titles[l]?.length > 0 && titles[l].length <= 60, `${key} ${l}: ${titles[l]?.length}`);
      assert.ok(!seen.has(`${l}:${titles[l]}`), `${key} ${l}: the same title twice`);
      seen.add(`${l}:${titles[l]}`);
    }
  }
});

test('the sitemap lists exactly the pages that exist', () => {
  const listed = PUBLIC_ROUTES.filter((r) => r.path.startsWith('/career-tips'));
  assert.deepEqual(listed.map((r) => r.path), ['/career-tips', ...CAREER_TIPS.map((t) => tipPath(t.key))]);
  assert.ok(listed.every((r) => r.needs === 'default-vertical'));
});

test('every topic is on the index, and a tip never recommends itself', () => {
  assert.deepEqual([...TIP_TOPICS].sort(), [...new Set(CAREER_TIPS.map((t) => t.topic))].sort());
  for (const l of locales) for (const topic of TIP_TOPICS) assert.ok(TIP_LABELS[l].topics[topic]);
  for (const tip of CAREER_TIPS) {
    const next = tipsAfter(tip);
    assert.equal(new Set(next).size, 3);
    assert.ok(!next.includes(tip));
  }
});

test('an issue carries no link of its own: the public page would not show it', () => {
  for (const tip of CAREER_TIPS) for (const l of locales) assert.equal(tip.content[l].cta, undefined, tip.key);
});
