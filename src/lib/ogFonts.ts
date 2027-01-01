// The font of the share cards (next/og). Its built-in one has neither ş ğ ı İ nor a
// bold weight: the missing letters were asked of Google Fonts while the card was
// drawn, a public profile's name among them, and every title came out light.
// Liberation Sans from public/fonts has both. Server-only.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { logger } from '@/lib/logger';

interface CardFont { name: string; data: Buffer; weight: 400 | 700; style: 'normal' }

const read = async (file: string, weight: 400 | 700): Promise<CardFont> => ({
  name: 'Liberation Sans', data: await readFile(path.join(process.cwd(), 'public', 'fonts', file)), weight, style: 'normal',
});

let loaded: Promise<CardFont[] | undefined> | null = null;

/** Spread into the ImageResponse options; without the files the card falls back to next/og's font. */
export async function cardFonts(): Promise<{ fonts?: CardFont[] }> {
  loaded ??= Promise.all([read('LiberationSans-Regular.ttf', 400), read('LiberationSans-Bold.ttf', 700)]).catch((e) => {
    logger.warning('og.fonts_unavailable', { error: e instanceof Error ? e.message : String(e) });
    return undefined;
  });
  const fonts = await loaded;
  return fonts ? { fonts } : {};
}
