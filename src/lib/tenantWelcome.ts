// The tenant welcome page — the database half (#1664). The rules (what counts
// as a welcome, how the body becomes text) are pure in ./tenantWelcomeRule.ts.
//
// WHOSE PAGE. Only an org whose ownership of this host is PROVEN gets to greet
// people on it: resolveOrgFromHost() (src/lib/hostOrg.ts, #1661) answers a
// DNS-verified `publicHost` or a `<slug>.<APP_ROOT_DOMAIN>` host and nothing
// else. An operator mapping that is not verified yet keeps our landing. A host
// we serve ourselves (servedHosts()) is never a tenant's, so the most-hit page
// in the app asks the database nothing for it.
//
// SERVER-ONLY (Prisma). Failing is the landing page: a public page must render.

import type { Metadata } from 'next';
import { prisma } from '@/lib/prisma';
import { snippet } from '@/lib/snippet';
import { DEFAULT_CARD } from '@/lib/pageMetadata';
import { resolveOrgFromHost } from '@/lib/hostOrg';
import { hostnameOf, isServedHost, requestOrigin } from '@/lib/servedHosts';
import { getOrgBranding } from '@/lib/orgBranding';
import { productNameFor, verticalHasCapability } from '@/lib/verticals';
import { signUpDoorForHost } from '@/lib/joinLink';
import { logger } from '@/lib/logger';
import { hasWelcome } from '@/lib/tenantWelcomeRule';

export interface TenantWelcome {
  orgId: string;
  title: string;
  body: string | null;
  brandName: string;
  logoUrl: string | null;
  color: string | null;
  /** Where somebody new signs up (docs/join-link.md); null when the org's product or its settings leave no such door. */
  applyHref: string | null;
  /** Our product's name for the org's vertical — the "powered by" line, never the tenant's brand. */
  product: string;
}

/** The welcome page the request's host should show at `/`, or null for the normal landing. */
export async function tenantWelcomeFor(hostHeader: string | null | undefined): Promise<TenantWelcome | null> {
  if (!hostHeader || isServedHost(hostHeader)) return null;
  try {
    const org = await resolveOrgFromHost(hostHeader);
    if (!org) return null;
    const row = await prisma.organization.findUnique({
      where: { id: org.id },
      select: { welcomeTitle: true, welcomeBody: true, vertical: true },
    });
    if (!row || !hasWelcome(row)) return null;
    const brand = await getOrgBranding(org.id);
    return {
      orgId: org.id,
      title: row.welcomeTitle!.trim(),
      body: row.welcomeBody,
      brandName: brand.name,
      logoUrl: brand.logoUrl,
      color: brand.color,
      applyHref: verticalHasCapability(row.vertical, 'mentorship') ? await signUpDoorForHost(hostHeader) : null,
      product: productNameFor(row.vertical),
    };
  } catch (e) {
    logger.warning('tenant_welcome.lookup_failed', { error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/**
 * The tab title, search snippet and share card of the welcome page: the
 * tenant's words on the tenant's address. Without it a link to their own domain
 * was shared, and indexed, as our landing page.
 */
export function welcomeMetadata(welcome: TenantWelcome, get: (name: string) => string | null): Metadata {
  // tenantWelcomeFor() answered, so this host's ownership is proven.
  const host = hostnameOf(get('x-forwarded-host') ?? get('host'));
  const title = welcome.title === welcome.brandName ? welcome.title : `${welcome.title} · ${welcome.brandName}`;
  const description = snippet(welcome.body) ?? welcome.title;
  return {
    metadataBase: new URL(requestOrigin(get, new Set(host ? [host] : []))),
    title: { absolute: title },
    description,
    alternates: { canonical: '/' },
    applicationName: welcome.brandName,
    openGraph: { type: 'website', siteName: welcome.brandName, url: '/', title: welcome.title, description, images: [{ url: DEFAULT_CARD, width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title: welcome.title, description, images: [DEFAULT_CARD] },
  };
}
