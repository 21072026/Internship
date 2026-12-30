import { PublicLink as Link } from '@/components/landing/PublicLink';
import { getServerDictionary } from '@/i18n/server';

/**
 * What a signed-out reader of a public record can do next. Signing in or
 * creating an account comes back to `backTo`, where the action itself is.
 */
export async function JoinHint({ text, backTo, testId }: { text: string; backTo: string; testId: string }) {
  const { t } = await getServerDictionary();
  return (
    <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4" data-testid={testId}>
      <p className="text-sm text-gray-800">{text}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link
          href={`/auth/signin?callbackUrl=${encodeURIComponent(backTo)}`}
          className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
        >
          {t.auth.signIn}
        </Link>
        <Link href={`/auth/register?callbackUrl=${encodeURIComponent(backTo)}`} className="inline-flex min-h-[44px] items-center text-sm font-medium text-blue-700 underline hover:no-underline">
          {t.auth.createAccount}
        </Link>
      </div>
    </div>
  );
}
