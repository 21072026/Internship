import { test, expect } from '@playwright/test';
import { createElement } from 'react';
import { ImageResponse } from 'next/og';
import { cardFonts } from '../src/lib/ogFonts';

// next/og asks Google Fonts for every letter its own font lacks; a shared profile's
// Turkish name was sent there by our server.
test('a share card with a Turkish name is drawn without asking anybody for a font', async () => {
  const fonts = await cardFonts();
  expect(fonts.fonts?.map((f) => f.weight)).toEqual([400, 700]);

  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (input) => {
    asked.push(String(input instanceof Request ? input.url : input));
    throw new Error('no network here');
  };
  const draw = async (options: object) => {
    asked.length = 0;
    const card = createElement('div', { style: { display: 'flex', fontSize: 64, fontWeight: 700 } }, 'Şule Yıldız Güneş İğdır');
    await new ImageResponse(card, { width: 600, height: 200, ...options }).arrayBuffer().catch(() => null);
    return [...asked];
  };
  try {
    expect((await draw({})).some((url) => new URL(url).hostname === 'fonts.googleapis.com'), 'the built-in font still asks, so the next line proves something').toBe(true);
    expect(await draw(fonts)).toEqual([]);
  } finally {
    globalThis.fetch = real;
  }
});
