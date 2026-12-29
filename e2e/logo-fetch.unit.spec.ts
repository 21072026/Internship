import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { tryEmbedImage } from '../src/lib/certificatePdf';

// The certificate logo is fetched by the server from a tenant-supplied URL.
// `fetch` is replaced: 8.8.8.8 is only a public literal that needs no DNS.

const LOGO = 'https://8.8.8.8/logo.png';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function embedWith(answer: (url: string) => Response) {
  const real = globalThis.fetch;
  const seen: { url: string; redirect?: RequestRedirect }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), redirect: init?.redirect });
    return answer(String(input));
  }) as typeof fetch;
  try {
    return { image: await tryEmbedImage(await PDFDocument.create(), LOGO), seen };
  } finally {
    globalThis.fetch = real;
  }
}

test('a public logo is embedded', { tag: '@smoke' }, async () => {
  const { image } = await embedWith(() => new Response(new Uint8Array(PIXEL)));
  expect(image?.width).toBe(1);
});

test('a redirect is not followed blindly: its target is checked like the first URL', { tag: '@smoke' }, async () => {
  const { image, seen } = await embedWith((url) =>
    url === LOGO ? new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/internal' } }) : new Response(new Uint8Array(PIXEL))
  );
  expect(image).toBeNull();
  expect(seen).toEqual([{ url: LOGO, redirect: 'manual' }]);
});

test('an oversized logo is skipped', { tag: '@smoke' }, async () => {
  const { image } = await embedWith(() => new Response(new Uint8Array(Buffer.concat([PIXEL, Buffer.alloc(6 * 1024 * 1024)]))));
  expect(image).toBeNull();
});
