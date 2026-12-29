// i18n-scopes: no-dictionary — ids here index the help blocks, which only the server reads.
// The in-app help (#4287): which guides /help has, who sees which, and in which
// order their sections come. The words are dictionary blocks read on the server
// (`helpCenter`, src/app/help/page.tsx), so the browser never downloads a guide.
//
// A section id is also its anchor (`/help#follow-up`), so a help tip can link to
// it. Renaming an id breaks those links — add a new one instead. `screen` is the
// page the section explains; scripts/test/help-guides.test.mjs fails when that
// page no longer exists, which is how a guide is kept from outliving its screen.
// The affiliate module has its own two guides (affiliateGuide.ts, affiliatePartnerGuide.ts).
import type { VerticalCapability } from '@/lib/verticals';

export interface GuideSectionDef {
  id: string;
  /** The page this section explains, or null when it is about no single page. */
  screen: string | null;
}

export interface HelpGuideDef {
  sections: readonly GuideSectionDef[];
  /** Question ids, in display order; each is also the anchor `#faq-<id>`. */
  faq: readonly string[];
}

export const HELP_GUIDES = {
  // A sales rep: a MENTOR of a vertical without `mentorship` (src/lib/salesSurface.ts).
  sales: {
    sections: [
      { id: 'day', screen: '/sales' },
      { id: 'new-lead', screen: '/sales' },
      { id: 'board', screen: '/sales/board' },
      { id: 'lead-list', screen: '/sales/leads' },
      { id: 'follow-up', screen: null },
      { id: 'interactions', screen: null },
      { id: 'hand-over', screen: '/sales/board' },
      { id: 'calendar', screen: '/sales/calendar' },
      { id: 'trial', screen: null },
      { id: 'value', screen: null },
      { id: 'accounts', screen: '/sales/accounts' },
      { id: 'outbox', screen: '/sales/outbox' },
      { id: 'team', screen: '/sales/team' },
    ],
    faq: ['attempt', 'already-exists', 'colleague-lead', 'lost-too-early', 'came-back', 'who-sees-notes', 'wrong-stage'],
  },
} as const satisfies Record<string, HelpGuideDef>;

export type HelpGuideId = keyof typeof HELP_GUIDES;

/** The sections every guide ends with: the parts of the product all roles share. */
export const HELP_COMMON_SECTIONS = [
  { id: 'notifications', screen: '/notifications' },
  { id: 'account', screen: '/account' },
  { id: 'display', screen: null },
  { id: 'problem', screen: '/account/feedback' },
] as const satisfies readonly GuideSectionDef[];

/**
 * The guides a person may read, their own first. An admin also gets the guides of
 * the roles they look after. Empty for an account without a working surface (a
 * lead or a customer of the sales product): /help then shows the common part only.
 * Pure.
 */
export function guidesFor(role: string | null | undefined, capabilities: readonly VerticalCapability[]): HelpGuideId[] {
  const sells = capabilities.includes('pipeline') && !capabilities.includes('mentorship');
  if (sells) return role === 'MENTOR' || role === 'ADMIN' ? ['sales'] : [];
  return [];
}
