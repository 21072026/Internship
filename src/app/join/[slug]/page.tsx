import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SignedInNote } from '@/components/landing/SignedInNote';
import RegisterClient from '@/app/auth/register/RegisterClient';
import { interpolate } from '@/lib/interpolate';
import { BrandProvider } from '@/lib/brandClient';
import { openJoinLink } from '@/lib/joinLink';
import { pageMetadata } from '@/lib/pageMetadata';

type Props = { params: Promise<{ slug: string }> };

// Handed out by the programme itself, so it says whose it is when shared and
// stays out of the search index, like /apply/<mentor>.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const programme = await openJoinLink((await params).slug);
  if (!programme) return {};
  return {
    ...(await pageMetadata((t) => ({ title: interpolate(t.auth.joinTitle, { programme: programme.name }), description: t.auth.joinDescription }), `/join/${programme.slug}/opengraph-image`)),
    robots: { index: false, follow: true },
  };
}

// /join/<organization slug> (docs/join-link.md): the sign-up form, into that
// organization and in its brand.
export default async function JoinPage({ params }: Props) {
  const programme = await openJoinLink((await params).slug);
  if (!programme) notFound();
  const form = <RegisterClient programme={{ slug: programme.slug, name: programme.name }} signedIn={<SignedInNote className="mb-6" />} />;
  return programme.brand ? <BrandProvider brand={programme.brand}>{form}</BrandProvider> : form;
}
