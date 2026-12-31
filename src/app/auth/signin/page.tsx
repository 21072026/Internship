import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { IS_DEMO_MODE, DEMO_PASSWORD, demoAccountsFor } from '@/lib/demoMode';
import { headers } from 'next/headers';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { discoverSsoForHost } from '@/lib/ssoDiscovery';
import { signUpDoorForHost } from '@/lib/joinLink';
import { worldForHeaders } from '@/lib/hostWorld';
import { demoFormOpen } from '@/lib/demoForm';
import { socialButtonsForHeaders } from '@/lib/socialSignIn';
import { SignInClient } from './SignInClient';

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata((t) => ({ title: t.seo.signInTitle, description: t.seo.signInDescription }));
}

// Server wrapper: IS_DEMO_MODE is a server-only env flag (deliberately not
// NEXT_PUBLIC_), so the demo quick-login accounts are resolved here and handed
// to the client form as a prop. On every non-demo instance the prop is null
// and the sign-in page renders exactly as before.
//
// Per-tenant SSO discovery (#1665): on a tenant's own verified host the page
// leads with "Continue with <tenant> SSO". On the default host this is null and
// nothing changes.
export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const h = await headers();
  const query = await searchParams;
  // Straight from the registration form: "Welcome back" is not the thing to say.
  const arrivedAs = query.pending || query.error === 'social_pending_approval' ? 'pending' : query.error ? null : query.verify ? 'verify' : query.registered ? 'registered' : null;
  const tenantSso = await discoverSsoForHost(requestHostHeader(h));
  // Social sign-in (#1962): only the providers the operator configured.
  const social = socialButtonsForHeaders((n) => h.get(n));
  return (
    <SignInClient
      arrivedAs={arrivedAs}
      tenantSso={tenantSso}
      social={social}
      registerDoor={await signUpDoorForHost(requestHostHeader(h))}
      offerDemo={await demoFormOpen()}
      demo={
        IS_DEMO_MODE
          ? { accounts: demoAccountsFor(worldForHeaders((n) => h.get(n)) === 'MARKETING').map((a) => ({ ...a })), password: DEMO_PASSWORD }
          : null
      }
    />
  );
}
