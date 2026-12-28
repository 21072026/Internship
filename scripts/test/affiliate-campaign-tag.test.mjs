// Unit tests for the channel link of the partner portal
// (src/lib/affiliateCampaignTag.ts, #4214). Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { campaignLink, campaignTagFromName, parseCampaignTag } = await import('../../src/lib/affiliateCampaignTag.ts');

test('a typed channel name becomes a tag the click route accepts as it is', () => {
  assert.equal(campaignTagFromName('Instagram Bio'), 'instagram-bio');
  assert.equal(campaignTagFromName('Küche & Straße'), 'kueche-strasse');
  assert.equal(campaignTagFromName('İstanbul Işık'), 'istanbul-isik');
  assert.equal(campaignTagFromName('  YT_2026  '), 'yt_2026');
  for (const name of ['Instagram Bio', 'x'.repeat(80), `${'x'.repeat(31)} y`, 'é à ç', 'a/b?c=d&e']) {
    const tag = campaignTagFromName(name);
    assert.ok(tag, name);
    assert.equal(parseCampaignTag(tag), tag, name);
  }
});

test('a name without a usable character leaves the plain link', () => {
  for (const name of ['', '   ', '!!!', '---']) {
    assert.equal(campaignTagFromName(name), null, name);
    assert.equal(campaignLink('https://shop.example/r/ada', name), 'https://shop.example/r/ada');
  }
  assert.equal(campaignLink('https://shop.example/r/ada', 'News'), 'https://shop.example/r/ada?c=news');
});
