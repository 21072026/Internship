// Readable brand colours (#2775). Dependency-free so `npm test` pins it.

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The brand colour as TEXT or an icon on `bg`. A product's colour is chosen to
 * carry white text, which makes it nearly invisible on a dark screen, so it is
 * mixed with white (or black on a light screen) until it reads at 4.5:1.
 */
export function readableOn(color: string, bg: string): string {
  const toward = luminance(bg) < 0.5 ? 255 : 0;
  for (let mix = 0; mix <= 1; mix += 0.05) {
    const hex = `#${channels(color)
      .map((v) => Math.round(v + (toward - v) * mix).toString(16).padStart(2, '0'))
      .join('')}`;
    if (contrast(hex, bg) >= 4.5) return hex;
  }
  return toward === 255 ? '#ffffff' : '#000000';
}
