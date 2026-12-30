// A country written out ("Almanya", "Deutschland", "Germany") → its ISO code
// (#4371). The names come from the runtime's own CLDR data in the languages the
// app speaks, so there is no list to keep.
import { locales } from '@/i18n/config';
import { transliterate } from './transliterate';

let byName: Map<string, string> | null = null;

const nameKey = (s: string) => transliterate(s).toLowerCase().replace(/[^a-z]+/g, '');

export function countryCodeFromName(raw: string): string {
  if (!byName) {
    byName = new Map();
    for (const locale of locales) {
      const names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
      for (let a = 65; a <= 90; a++) {
        for (let b = 65; b <= 90; b++) {
          const code = String.fromCharCode(a, b);
          // Retired and grouping codes share a name with the country itself.
          if (new Intl.Locale(`und-${code}`).region !== code || ['EU', 'EZ', 'UN', 'XA', 'XB', 'ZZ'].includes(code)) continue;
          const name = names.of(code);
          if (name && !byName.has(nameKey(name))) byName.set(nameKey(name), code);
        }
      }
    }
    // What people write that CLDR names differently.
    byName.set('turkey', 'TR');
    byName.set('usa', 'US');
    byName.set('abd', 'US');
    byName.set('uk', 'GB');
    byName.set('england', 'GB');
  }
  return byName.get(nameKey(raw)) ?? '';
}
