import { BrandProvider } from '@/lib/brandClient';
import { invitationLanding } from '@/lib/invitationBrand';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { CLOSED_JOIN_PATH, referralDetour, signUpDoorForHost } from '@/lib/joinLink';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { SignedInNote } from '@/components/landing/SignedInNote';
import RegisterClient from './RegisterClient';
import { demoFormOpen } from '@/lib/demoForm';
import { socialButtonsForHeaders } from '@/lib/socialSignIn';

// The invitation landing wears the inviting organization's brand (#1663): an
// invitee arrives on the default host with nothing but `?token=`, so the
// request's own brand (host, session) is the default one. A live invitation of
// this host's world overrides it for this page; anything else (no token, an
// unknown, used, expired, revoked or other-world one) leaves the request's
// brand as it was — the same answer, so the page says nothing about a token.
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ token?: string | string[]; ref?: string | string[]; callbackUrl?: string | string[] }> }) {
  const { token, ref, callbackUrl } = await searchParams;
  const h = await headers();
  // On a tenant's own domain the way in without an invitation is that tenant's.
  const door = token ? '/auth/register' : await signUpDoorForHost(requestHostHeader(h));
  if (door !== '/auth/register') {
    const kept = new URLSearchParams();
    if (typeof ref === 'string') kept.set('ref', ref);
    if (typeof callbackUrl === 'string') kept.set('callbackUrl', callbackUrl);
    redirect(door ? `${door}${kept.size ? `?${kept}` : ''}` : CLOSED_JOIN_PATH);
  }
  // A referral link shared by a member of another organization: signing up here
  // would open the account in the default one.
  const detour = !token && typeof ref === 'string' ? await referralDetour(ref) : null;
  if (detour) redirect(detour);
  const found = await invitationLanding(typeof token === 'string' ? token : null);
  const landing = found === 'dead' ? null : found;
  // Social sign-up (#1962): only the providers the operator configured.
  const social = socialButtonsForHeaders((n) => h.get(n));
  const offerDemo = await demoFormOpen();
  const invitation = landing && { inviter: landing.inviter, role: landing.role, boundToEmail: landing.boundToEmail, company: landing.company, registrant: landing.registrant };
  const form = <RegisterClient social={social} offerDemo={offerDemo} invitation={invitation} deadInvitation={found === 'dead'} signedIn={<SignedInNote className="mb-6" />} />;
  return landing?.brand ? <BrandProvider brand={landing.brand}>{form}</BrandProvider> : form;
}
