import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterCrash, CRASH_LOOP_MS, decideLoad, downloadPath, isGatewayError, resumableUrl } from './webLoad.ts';

const O = 'https://interncrm.com';
const kind = (url: string, top?: boolean) => decideLoad(url, top, O).kind;

test('the product\'s own pages load, its native addresses open natively', () => {
  assert.equal(kind(`${O}/portal`), 'load');
  assert.equal(kind(`blob:${O}/0b1c`), 'load');
  assert.deepEqual(decideLoad(`${O}/messages/c/abc`, true, O), { kind: 'native', route: { kind: 'thread', id: 'abc' } });
});

test('another origin leaves the app, and only a known scheme reaches the phone', () => {
  for (const url of ['https://evil.example/', 'https://interncrm.com.evil.example/', 'http://interncrm.com/', 'mailto:a@b.c', 'tel:+49123', 'msteams:/l/x']) {
    assert.equal(kind(url), 'external', url);
  }
  for (const url of ['intent://x#Intent;end', 'file:///etc/hosts', 'javascript:alert(1)', 'data:text/html,x', 'content://x', 'unknownapp://x', '']) {
    assert.equal(kind(url), 'block', url);
  }
});

test('a frame inside the page stays inside the page', () => {
  // The video call and an e-mail preview; neither may open the browser.
  assert.equal(kind('https://8x8.vc/room', false), 'load');
  assert.equal(kind('about:srcdoc', false), 'load');
  assert.equal(kind(`${O}/messages`, false), 'load');
  assert.equal(kind('tel:+49123', false), 'block');
});

test('a rebuilt web view returns to the page, never to a sign-in or native one', () => {
  assert.equal(resumableUrl(`${O}/portal/goals?x=1`, O), `${O}/portal/goals?x=1`);
  for (const url of [`${O}/auth/signin`, `${O}/auth/resume?next=/`, `${O}/messages`, 'https://evil.example/', 'about:blank', '', null]) {
    assert.equal(resumableUrl(url, O), null, String(url));
  }
});

test('only a gateway error replaces the page with a retry', () => {
  assert.deepEqual([502, 503, 504, 404, 403, 500, 200].map(isGatewayError), [true, true, true, false, false, false, false]);
});

test('a page that keeps crashing is not rebuilt forever', () => {
  assert.equal(afterCrash(null, 1000), 'rebuild');
  assert.equal(afterCrash(1000, 1000 + CRASH_LOOP_MS), 'rebuild');
  assert.equal(afterCrash(1000, 1001), 'give-up');
});

test('only a file of the product itself is fetched with its session', () => {
  assert.equal(downloadPath(`${O}/api/offers/1/letter?x=1`, O), '/api/offers/1/letter?x=1');
  for (const url of [`blob:${O}/1`, 'https://evil.example/a.pdf', 'data:text/csv,a', 'file:///etc/passwd']) assert.equal(downloadPath(url, O), null, url);
});
