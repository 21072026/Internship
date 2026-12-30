import Link from 'next/link';
import { getServerDictionary } from '@/i18n/server';

/** For the company's own people on their public page: what they are looking at, and where to change it. */
export async function OwnEmployerNote({ href, role = false }: { href: string; role?: boolean }) {
  const { t } = await getServerDictionary();
  const e = t.employerPage;
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-gray-800" data-testid="own-employer-note">
      <p>{role ? e.ownRole : e.ownPage}</p>
      <Link href={href} className="inline-flex min-h-[44px] items-center font-medium text-blue-700 hover:underline dark:text-blue-400">
        {role ? e.editRole : e.editPage}
      </Link>
    </div>
  );
}
