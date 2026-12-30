import type { Locale } from './config';
import en, { type Dict } from './messages/en/index.ts';
import tr from './messages/tr/index.ts';
import de from './messages/de/index.ts';

// UI string dictionary: the one import path for the texts, which live in
// messages/<locale>/<area>.ts. Add a key to the same area file of every locale
// and reference it via getDictionary() (server components) or the useT() hook
// (client components). A namespace is in exactly one area
// (scripts/test/dictionary-structure.test.mjs).
//
// Imports in messages/ name the `.ts` extension: the check scripts and the unit
// tests load this module in plain Node, which does not guess extensions.

export const dictionaries: Record<Locale, Dict> = { en, tr, de };
export type Dictionary = Dict;

export function getDictionary(locale: Locale): Dict {
  return dictionaries[locale] ?? en;
}

// Namespaces that are only ever read in server components (via
// getServerDictionary), never through useT() on the client — e.g. the landing
// marketing copy. They are stripped from the dictionary serialized into every
// page's client payload to keep it lean (#502).
//
// `pricing` joined them in #2475. Its only reader is the /pricing server
// component, and it is ~65 strings of one vertical's price model — the free
// core, the plan bands, the matched-pair meter — which were being serialized
// into the client payload of every page on every host, the MARKETING one
// included. Membership here is enforced by the type: a client component that
// reaches for `t.pricing` no longer compiles.
export const SERVER_ONLY_NAMESPACES = ['landing', 'featureCatalog', 'trust', 'accessibility', 'pricing', 'seo', 'personMail', 'mentorshipMail', 'tourCopy'] as const;
export type ClientDictionary = Omit<Dictionary, (typeof SERVER_ONLY_NAMESPACES)[number]>;

/**
 * Strip the server-only namespaces from an already-resolved dictionary.
 *
 * Separate from {@link getClientDictionary} because the root layout must apply
 * the vertical overlay FIRST and strip afterwards (#2475). Stripping first and
 * merging after put every server-only namespace the overlay touches straight
 * back into the client payload: the deep merge adds a key the base no longer
 * has, so a MARKETING host was shipping the whole marketing `landing` overlay
 * to the browser — the exact payload SERVER_ONLY_NAMESPACES exists to avoid.
 */
export function toClientDictionary(dict: Dictionary): ClientDictionary {
  const clientDict: Partial<Dictionary> = { ...dict };
  for (const ns of SERVER_ONLY_NAMESPACES) delete clientDict[ns];
  return clientDict as ClientDictionary;
}

export function getClientDictionary(locale: Locale): ClientDictionary {
  return toClientDictionary(getDictionary(locale));
}
