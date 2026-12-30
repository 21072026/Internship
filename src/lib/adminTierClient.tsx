'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { TIER_PERMISSIONS, type AdminTier, type Permission } from '@/lib/authzRule';

// The viewer's admin tier, for the controls inside the pages. Presentation
// only: the 403 of the API (src/lib/authz.ts, src/lib/readOnlyTierRule.ts) is
// the control, this only stops a screen from offering what it would refuse.
// Set by <AdminNavProvider>; outside the admin shell nothing is judged here.

const TierContext = createContext<AdminTier | null | undefined>(undefined);
export const AdminTierProvider = TierContext.Provider;

/** The viewer's admin tier; null = an ADMIN without a known one, undefined = not in the admin shell. */
export function useAdminTier(): AdminTier | null | undefined {
  return useContext(TierContext);
}

/** Does the viewer's admin tier hold this permission? True outside the admin shell. */
export function useMay(permission: Permission): boolean {
  const tier = useAdminTier();
  if (tier === undefined) return true;
  return tier !== null && TIER_PERMISSIONS[tier].has(permission);
}

/** Does the viewer read the whole organization? False for a PROGRAM_ADMIN, true outside the admin shell. */
export function useWholeOrg(): boolean {
  const tier = useAdminTier();
  return tier === undefined || tier === 'ORG_ADMIN' || tier === 'OBSERVER';
}

/**
 * Draws its children only for somebody who may do it. `wholeOrg`: the request
 * names no cohort or company, so a PROGRAM_ADMIN is refused whatever they hold.
 */
export function May({ permission, wholeOrg = false, children }: { permission: Permission; wholeOrg?: boolean; children: ReactNode }) {
  const may = useMay(permission);
  const reachesOrg = useWholeOrg();
  return may && (reachesOrg || !wholeOrg) ? <>{children}</> : null;
}

/**
 * A block of form fields the viewer may read but not change: every field in it
 * shows its value and takes no input. Unchanged markup for somebody who may write.
 */
export function EditableFields({ permission, className = 'contents', children }: { permission: Permission; className?: string; children: ReactNode }) {
  return useMay(permission) ? <>{children}</> : <fieldset disabled className={className} data-testid="read-only-fields">{children}</fieldset>;
}
