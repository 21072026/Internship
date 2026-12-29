import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { FILE_HOOK_JS, isPrintMessage, MAX_PAGE_FILE_BYTES, parsePageFile } from './pageFiles.ts';

/** Just enough of a page to run the injected script in. */
function page() {
  const posted: string[] = [];
  const left: string[] = [];
  let onPost = () => {};
  let n = 0;
  class Anchor {
    href = '';
    download: string | null = null;
    hasAttribute() { return this.download !== null; }
    getAttribute() { return this.download; }
    click() { left.push(this.href); }
  }
  class FileReader {
    result = '';
    onload = () => {};
    readAsDataURL(b: Blob) {
      void b.arrayBuffer().then((buf) => {
        this.result = `data:${b.type};base64,${Buffer.from(buf).toString('base64')}`;
        this.onload();
      });
    }
  }
  const URL = { createObjectURL: (_: unknown) => `blob:https://x/${++n}`, revokeObjectURL: (_: string) => {} };
  const opened: unknown[] = [];
  const window = { print() {}, open: (u?: string, _n?: string, _f?: string): unknown => opened.push(u), ReactNativeWebView: { postMessage: (m: string) => { posted.push(m); onPost(); } } };
  runInNewContext(FILE_HOOK_JS, { window, URL, Blob, FileReader, HTMLAnchorElement: Anchor, document: { addEventListener() {} } });
  return { Anchor, URL, window, opened, posted, left, next: () => new Promise<void>((r) => { onPost = r; }) };
}

test('a file the page builds reaches the app, although its address is revoked at once', async () => {
  const p = page();
  const a = new p.Anchor();
  a.href = p.URL.createObjectURL(new Blob(['ad;şehir\n'], { type: 'text/csv;charset=utf-8' }));
  a.download = 'adaylar.csv';
  const got = p.next();
  a.click();
  p.URL.revokeObjectURL(a.href);
  await got;
  const file = parsePageFile(p.posted[0]);
  assert.ok(file && file !== 'failed');
  assert.deepEqual([file.name, file.type, new TextDecoder().decode(file.bytes)], ['adaylar.csv', 'text/csv', 'ad;şehir\n']);
  assert.deepEqual(p.left, []);
});

test('every other link still does what it did', () => {
  const p = page();
  const a = new p.Anchor();
  a.href = 'https://x/api/export';
  a.download = 'x.csv';
  a.click();
  const b = new p.Anchor();
  b.href = p.URL.createObjectURL(new Blob(['x']));
  b.click();
  assert.deepEqual(p.left, [a.href, b.href]);
  assert.deepEqual(p.posted, []);
});

test('a file too large to hand over is said, not dropped', () => {
  const p = page();
  const a = new p.Anchor();
  a.href = p.URL.createObjectURL(new Blob([new Uint8Array(MAX_PAGE_FILE_BYTES + 1)]));
  a.download = 'big.csv';
  a.click();
  assert.equal(parsePageFile(p.posted[0]), 'failed');
});

test('other messages and broken ones are not files', () => {
  assert.equal(parsePageFile('{"type":"meta","title":"x"}'), null);
  assert.equal(parsePageFile('nonsense'), null);
  assert.equal(parsePageFile('{"type":"file","name":"x","data":"%%%"}'), 'failed');
  assert.equal(parsePageFile('{"type":"file"}'), 'failed');
});

test('printing is handed to the app and never overwrites the page', () => {
  const p = page();
  p.window.print();
  assert.equal(p.window.open(''), null);
  assert.equal(p.window.open('', '', 'popup=yes'), null);
  assert.deepEqual(p.posted.map(isPrintMessage), [true, true]);
  p.window.open('https://meet.example/x');
  assert.deepEqual(p.opened, ['https://meet.example/x']);
  assert.equal(isPrintMessage('null'), false);
});
