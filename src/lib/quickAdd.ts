// i18n-scopes: no-dictionary — ids and permission names, no text.
// What an administrator adds without looking for its page: one list, drawn by the
// "New" menu of the header and by the command palette. Every entry is a link that
// opens a form; nothing is written from here. Pure; unit-tested in
// scripts/test/quick-add.test.mjs. Called on the server (the layouts): it brings the
// permission table along, which no first load needs.
import { TIER_PERMISSIONS, type AdminTier, type Permission } from './authzRule';
import type { VerticalCapability } from './verticals';

export type QuickAddId = 'lead' | 'invite' | 'company' | 'role' | 'meeting' | 'todo';

interface QuickAddEntry {
  id: QuickAddId;
  href: string;
  /** Without it the form would be refused, so the entry is not offered. */
  permission: Permission;
  capability?: VerticalCapability;
  /** For a product without this capability only. */
  without?: VerticalCapability;
}

const ENTRIES: readonly QuickAddEntry[] = [
  // The manual lead form is the sales product's; the internship one takes people in by invitation.
  { id: 'lead', href: '/admin/companies?new=lead', permission: 'company.write', without: 'mentorship' },
  { id: 'invite', href: '/admin/invite', permission: 'org.invite' },
  { id: 'company', href: '/admin/companies?new=company', permission: 'company.write' },
  { id: 'role', href: '/admin/requisitions?new=role', permission: 'company.write', capability: 'placements' },
  { id: 'meeting', href: '/admin/meetings', permission: 'relation.write', capability: 'mentorship' },
  { id: 'todo', href: '/todos?new=todo', permission: 'relation.write' },
];

export function quickAddFor(tier: AdminTier | null | undefined, capabilities: readonly VerticalCapability[] | undefined): QuickAddEntry[] {
  // Unknown tier or product: what an organisation's own administrator in the internship product has.
  const held = TIER_PERMISSIONS[tier ?? 'ORG_ADMIN'];
  const has = (c: VerticalCapability) => !capabilities || capabilities.includes(c);
  return ENTRIES.filter((e) => held.has(e.permission) && (!e.capability || has(e.capability)) && (!e.without || !has(e.without)));
}
