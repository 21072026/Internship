import { BrandProvider } from '@/lib/brandClient';
import { invitationLanding } from '@/lib/invitationBrand';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { referralDetour } from '@/lib/joinLink';
import RegisterClient from './RegisterClient';
import { demoFormOpen } from '@/lib/demoForm';
import { socialButtonsForHeaders } from '@/lib/socialSignIn';

// The invitation landing wears the inviting organization's brand (#1663): an
// invitee arrives on the default host with nothing but `?token=`, so the
// request's own brand (host, session) is the default one. A live invitation of
// this host's world overrides it for this page; anything else (no token, an
// unknown, used, expired, revoked or other-world one) leaves the request's
// brand as it was — the same answer, so the page says nothing about a token.
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ token?: string | string[]; ref?: string | string[] }> }) {
  const { token, ref } = await searchParams;
  // A referral link shared by a member of another organization: signing up here
  // would open the account in the default one.
  const detour = !token && typeof ref === 'string' ? await referralDetour(ref) : null;
  if (detour) redirect(detour);
  const found = await invitationLanding(typeof token === 'string' ? token : null);
  const landing = found === 'dead' ? null : found;
  const h = await headers();
  // Social sign-up (#1962): only the providers the operator configured.
  const social = socialButtonsForHeaders((n) => h.get(n));
  const offerDemo = await demoFormOpen();
  const invitation = landing && { inviter: landing.inviter, role: landing.role, boundToEmail: landing.boundToEmail, company: landing.company };
  const form = <RegisterClient social={social} offerDemo={offerDemo} invitation={invitation} deadInvitation={found === 'dead'} />;
  return landing?.brand ? <BrandProvider brand={landing.brand}>{form}</BrandProvider> : form;
}
