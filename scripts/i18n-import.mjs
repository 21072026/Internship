#!/usr/bin/env node
// Merge a translator's file back into the dictionary (#2082, docs/i18n.md).
//
//   npm run i18n:import -- i18n/exports/de.json            write src/i18n/messages/de/*.ts in place
//   npm run i18n:import -- i18n/exports/de.json --check    report only, write nothing
//   npm run i18n:import -- i18n/exports/fr.json --create   a NEW locale: add its folder and list it in dictionaries.ts and config.ts
//   options: --dir <i18n directory>
//
// Only the literals whose value changed are rewritten; formatting, comments and
// key order stay. Refuses — and writes nothing — when the file would drop a
// key, names an unknown one, still has MISSING or unreviewed MT strings, or
// changes a string's {placeholders}.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ImportRefused, addLocaleToConfig, addLocaleToDictionaries, applyImport, loadMessages } from './i18n-dict-lib.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--dir');
if (!file) {
  console.error('usage: npm run i18n:import -- <export.json> [--check] [--create] [--dir <i18n directory>]');
  process.exit(2);
}
const dir = opt('dir', 'src/i18n');
const config = join(dir, 'config.ts');
const dictionaries = join(dir, 'dictionaries.ts');
const check = args.includes('--check');
try {
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const before = loadMessages(join(dir, 'messages'));
  const res = applyImport(before, doc, { create: args.includes('--create') });
  for (const w of res.warnings) console.warn(`warning: ${w}`);
  if (!check && res.created) {
    // Both edits are computed before anything is written: either all of it lands or none.
    const edits = [
      [config, addLocaleToConfig(readFileSync(config, 'utf8'), res.created)],
      [dictionaries, addLocaleToDictionaries(readFileSync(dictionaries, 'utf8'), res.created)],
    ];
    for (const [path, text] of edits) writeFileSync(path, text);
  }
  for (const [path, text] of check ? [] : res.files) {
    if (before.get(path) === text) continue;
    const target = join(dir, 'messages', path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const verb = check ? 'would change' : 'changed';
  console.log(
    res.created
      ? `i18n:import ${res.created}: new locale with ${res.changed.length} string(s) ${check ? 'would be added' : `added, and listed in ${dictionaries} and ${config}`}.`
      : `i18n:import ${doc.meta.locale}: ${res.changed.length} string(s) ${verb}${res.warnings.length ? `, ${res.warnings.length} warning(s)` : ''}.`,
  );
  if (res.created && !check) console.log('Next: npx tsc --noEmit lists every Record<Locale, …> that needs the new language (docs/i18n.md § Adding a locale).');
  else if (res.changed.length && !check) console.log('Next: npm run check:i18n && npx tsc --noEmit');
} catch (e) {
  console.error(e instanceof ImportRefused ? e.message : `i18n:import failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
