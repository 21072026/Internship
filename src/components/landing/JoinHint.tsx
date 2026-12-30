import { PublicLink as Link } from '@/components/landing/PublicLink';
import { headers } from 'next/headers';
import { getServerDictionary } from '@/i18n/server';
import { signUpDoorForHost, signUpDoorForOrg } from '@/lib/joinLink';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { withTarget } from '@/lib/signInTarget';

/**
 * What a signed-out reader of a public record can do next. Signing in or
 * creating an account comes back to `backTo`, where the action itself is.
 * `orgId`: the record's organization, since an account in another one could not
 * act on it; left out for a list, which goes by the host. Where that
 * organization takes people by invitation only, the hint says so.
 */
export async function JoinHint({ text, backTo, testId, orgId }: { text: string; backTo: string; testId: string; orgId?: string | null }) {
  const { t } = await getServerDictionary();
  const door = orgId === undefined ? await signUpDoorForHost(requestHostHeader(await headers())) : await signUpDoorForOrg(orgId);
  return (
    <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4" data-testid={testId}>
      <p className="text-sm text-gray-800">{door ? text : t.auth.joinByInvitation}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link
          href={`/auth/signin?callbackUrl=${encodeURIComponent(backTo)}`}
          className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
        >
          {t.auth.signIn}
        </Link>
        {door && (
          <Link href={withTarget(door, backTo)} className="inline-flex min-h-[44px] items-center text-sm font-medium text-blue-700 underline hover:no-underline">
            {t.auth.createAccount}
          </Link>
        )}
      </div>
    </div>
  );
}
