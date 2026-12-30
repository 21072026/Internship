import Link from 'next/link';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { getServerDictionary } from '@/i18n/server';
import { requestSession } from '@/lib/requestSession';
import { roleHome } from '@/lib/roleHome';
import { hasSessionCookie } from '@/lib/sessionCookie';

/**
 * Above a form that opens a NEW account, for somebody who already has one and
 * is signed in: whose session this is, and the way back to it. Nothing for a
 * signed-out visitor. `mentorForm`: applying does nothing for an existing
 * account, so that person is sent to the team instead.
 */
export async function SignedInNote({ mentorForm = false, className = '' }: { mentorForm?: boolean; className?: string }) {
  const session = (await hasSessionCookie()) ? await requestSession() : null;
  if (!session?.user?.email) return null;
  const { t } = await getServerDictionary();
  const n = t.signedInNote;
  const toTeam = mentorForm && session.user.role !== 'MENTOR';
  return (
    <div className={`rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-gray-800 ${className}`} data-testid="signed-in-note">
      <p>
        {fillTemplate(n.signedInAs, { email: <strong className="break-all">{session.user.email}</strong> })}{' '}
        {toTeam ? t.applyMentor.signedIn : n.newAccount}
      </p>
      <Link
        href={toTeam ? '/messages/support' : roleHome(session.user.role)}
        className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 font-medium text-white hover:bg-blue-700"
      >
        {toTeam ? n.writeTeam : n.dashboard}
      </Link>
    </div>
  );
}
