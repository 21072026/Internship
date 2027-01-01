'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ADMIN_NAV_LINKS, navAudienceAllows, tierAudience, visibleNavLinks, type NavLink } from '@/lib/navLinks';
import { AdminTierProvider } from '@/lib/adminTierClient';
import type { AdminTier } from '@/lib/authzRule';
import type { VerticalCapability } from '@/lib/verticals';
import { useOutboxPending } from '@/components/outbox/OutboxBadge';
import { useRecordVersion } from '@/lib/recordChange';

// What the admin sidebar and the section tabs (#4138) both need: the links this
// admin may see, and the queue counts worn as badges. One provider around the
// shell, so the two can never disagree and each count is asked for once.

interface AdminNavState {
  links: NavLink[];
  /** Open work per nav key; a key without an entry has no badge. */
  counts: Record<string, number>;
}

const AdminNavContext = createContext<AdminNavState | null>(null);

export function useAdminNav(): AdminNavState {
  const value = useContext(AdminNavContext);
  if (!value) throw new Error('useAdminNav() needs <AdminNavProvider> around the admin shell');
  return value;
}

/**
 * The size of a queue, refetched on navigation and after a decision on the page
 * (recordChanged()) rather than on a timer. Asked only where the link survived the vertical and
 * tier filters — anywhere else the API answers 403.
 */
function useQueueCount(enabled: boolean, url: string, field: string, pathname: string): number {
  const [count, setCount] = useState(0);
  const version = useRecordVersion();
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setCount(typeof d?.[field] === 'number' ? d[field] : 0); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled, url, field, pathname, version]);
  return count;
}

export function AdminNavProvider({
  capabilities,
  superAdmin = false,
  operator = false,
  adminTier,
  children,
}: {
  capabilities?: readonly VerticalCapability[];
  superAdmin?: boolean;
  operator?: boolean;
  /** The admin's effective tier (#1579): hides the few links its tier cannot open. Cosmetic — the 403 is the control. */
  adminTier?: AdminTier | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? '';
  // The vertical's capability set, resolved by the layout (#2351). Undefined
  // means "not passed" — treated as the full product, so nothing is hidden by
  // capability. Super-admin-only links (#1575) need `superAdmin` either way.
  const links = useMemo(() => {
    const audience = { superAdmin, operator, ...tierAudience(adminTier) };
    return capabilities
      ? visibleNavLinks(ADMIN_NAV_LINKS, capabilities, audience)
      : ADMIN_NAV_LINKS.filter((l) => navAudienceAllows(l, audience));
  }, [capabilities, superAdmin, operator, adminTier]);

  const has = (key: string) => links.some((l) => l.key === key);
  const mentorApplications = useQueueCount(has('mentorApplications'), '/api/mentor-applications?status=PENDING', 'total', pathname);
  // Sent-but-undecided offers (#1873). pageSize=1 because only the total is wanted.
  const offers = useQueueCount(has('offers'), '/api/offers?status=SENT&pageSize=1', 'total', pathname);
  // Interview requests awaiting a decision plus offers expiring this week (#1874).
  const hiring = useQueueCount(has('hiring'), '/api/admin/hiring/queues?summary=1', 'actionable', pathname);
  // Mail held for approval (#2960).
  const outbox = useOutboxPending(has('outbox'), pathname);

  const value = useMemo(
    () => ({ links, counts: { mentorApplications, offers, hiring, outbox } }),
    [links, mentorApplications, offers, hiring, outbox],
  );
  return (
    <AdminTierProvider value={adminTier}>
      <AdminNavContext.Provider value={value}>{children}</AdminNavContext.Provider>
    </AdminTierProvider>
  );
}
