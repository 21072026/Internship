import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCENT_COLORS, ACCENT_SWATCH } from '../src/lib/accent';

// Every accent a person can pick has to stay readable: the -600 carries white
// button text and is the link colour, the -500 is the focus ring. No browser
// needed.

const css = readFileSync(join(__dirname, '..', 'src', 'app', 'globals.css'), 'utf8');

function ramp(accent: string): Record<string, string> {
  const block = css.match(new RegExp(`html\\[data-accent="${accent}"\\] \\{([^}]*)\\}`))![1];
  return Object.fromEntries([...block.matchAll(/--accent-(\d+):(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

for (const accent of ACCENT_COLORS) {
  test(`the ${accent} accent clears AA`, { tag: '@smoke' }, () => {
    const shades = ramp(accent);
    expect(contrast(shades[600], '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(shades[600], '#f9fafb')).toBeGreaterThanOrEqual(4.5); // the page itself
    expect(contrast(shades[700], shades[50])).toBeGreaterThanOrEqual(4.5); // the active menu row
    expect(contrast(shades[500], '#ffffff')).toBeGreaterThanOrEqual(3); // the focus ring
    expect(ACCENT_SWATCH[accent]).toBe(shades[600]); // the picker shows what you get
  });
}
