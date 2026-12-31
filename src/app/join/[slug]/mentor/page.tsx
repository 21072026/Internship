import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ApplyMentorForm } from '@/components/forms/ApplyMentorForm';
import { PublicShell } from '@/components/landing/PublicShell';
import { SignedInNote } from '@/components/landing/SignedInNote';
import { interpolate } from '@/lib/interpolate';
import { openMentorLink } from '@/lib/joinLink';
import { pageMetadata } from '@/lib/pageMetadata';

type Props = { params: Promise<{ slug: string }> };

// Handed out by the programme itself, like /join/<slug>: named when shared, not indexed.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const programme = await openMentorLink((await params).slug);
  if (!programme) return {};
  return {
    ...(await pageMetadata((t) => ({ title: interpolate(t.applyMentor.titleFor, { programme: programme.name }), description: t.seo.applyAsMentorDescription }), `/join/${programme.slug}/mentor/opengraph-image`)),
    robots: { index: false, follow: true },
  };
}

// /join/<organization slug>/mentor (docs/join-link.md): the mentor application,
// filed in that organization, whose admins decide.
export default async function MentorLinkPage({ params }: Props) {
  const programme = await openMentorLink((await params).slug);
  if (!programme) notFound();
  return (
    // "Register" up there opens an account in another organization.
    <PublicShell showRegister={false}>
      <div className="mx-auto w-full max-w-lg px-4 pt-8 empty:hidden"><SignedInNote mentorForm /></div>
      <ApplyMentorForm programme={{ slug: programme.slug, name: programme.name }} />
    </PublicShell>
  );
}
