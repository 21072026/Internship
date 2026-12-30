import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { adminTierFor } from '@/lib/authzRule';
import { tierAudience } from '@/lib/navLinks';
import { appNavLinks } from '@/lib/appNavigation';
import { hasFeature } from '@/lib/entitlements';
import { isPartnerRole, partnerNavLinks } from '@/lib/partnerNavLinks';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { getServerDictionary } from '@/i18n/server';
import { isSuperAdmin } from '@/lib/superAdmin';
import { resolveQueueScope } from '@/lib/mailQueueAdmin';

// GET — the caller's web sidebar as data, for the native app's menu (#2775).
// Same list, same capability filter and the same labels as the web shell
// (src/lib/appNavigation.ts); presentation only — every destination is still
// guarded by its own layout and handlers.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const [capabilities, { t }, superAdmin] = await Promise.all([
    shellCapabilities(session.user.orgId),
    getServerDictionary(),
    isSuperAdmin(session),
  ]);
  // A company or referral partner wears PartnerShell on the web, never the portal menu.
  if (isPartnerRole(session.user.role)) {
    const talentPool = session.user.role === 'COMPANY' && (await hasFeature(session.user.companyId, 'TALENT_POOL_SEARCH'));
    const items = partnerNavLinks(session.user.role, capabilities, { talentPool }).map((l) => ({
      key: l.key,
      href: l.href,
      label: l.label(t),
      group: null,
    }));
    return NextResponse.json({ items });
  }
  const nav = t.nav as Record<string, string>;
  // Only an ADMIN can be an operator (#1607); resolveQueueScope() answers null otherwise.
  const operator = superAdmin || (await resolveQueueScope(session)) !== null;
  const items = appNavLinks(session.user.role, capabilities, {
    superAdmin,
    operator,
    // Null for every other role, which no tag is judged by.
    ...tierAudience(adminTierFor(session.user.role, session.user.adminLevel) ?? undefined),
  }).map((l) => ({
    key: l.key,
    href: l.href,
    label: nav[l.key] ?? l.key,
    // The admin sidebar's group (#3752); null for a daily item and for the
    // other shells. The app may ignore it — it is additive.
    group: l.group ?? null,
  }));
  return NextResponse.json({ items });
}
