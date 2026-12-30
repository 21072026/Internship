import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { PublicShell } from '@/components/landing/PublicShell';
import { SignedInNote } from '@/components/landing/SignedInNote';
import { ApplyMentorForm } from '@/components/forms/ApplyMentorForm';
import { requestVerticalHas, requireVerticalCapability } from '@/lib/verticalPage';

export async function generateMetadata(): Promise<Metadata> {
  // Emitted on the page's 404 too (see /for-companies).
  if (!(await requestVerticalHas('mentorship'))) return {};
  return pageMetadata((t) => ({ title: t.seo.applyAsMentorTitle, description: t.seo.applyAsMentorDescription }), '/apply-as-mentor/opengraph-image');
}


// Public mentor application. The form is a client component (#1197); the page
// stays on the server so it wears the same chrome as every other public page —
// it used to render a bare card with no header, no footer and a stray language
// switcher under the submit button.
export default async function ApplyAsMentorPage() {
  // Becoming a mentor is the `mentorship` module's front door (#2544).
  await requireVerticalCapability('mentorship');
  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-lg px-4 pt-8 empty:hidden"><SignedInNote mentorForm /></div>
      <ApplyMentorForm />
    </PublicShell>
  );
}
