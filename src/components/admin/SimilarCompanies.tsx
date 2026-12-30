'use client';

import Link from 'next/link';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';

/** What the server names in a `409 possible_duplicate` for a company (#4541). */
interface SimilarCompany {
  id: string;
  name: string;
  contactEmail: string | null;
}

/**
 * Asks whether to add a company although similar ones are on file. Takes the
 * refused answer's body; any other body is not a question and answers null.
 */
export function useConfirmSimilarCompanies(): (body: unknown) => Promise<boolean | null> {
  const confirm = useConfirm();
  const t = useT();
  return async (body) => {
    const refusal = body as { code?: string; possibleDuplicates?: SimilarCompany[] } | null;
    if (refusal?.code !== 'possible_duplicate' || !refusal.possibleDuplicates) return null;
    return confirm({
      message: (
        <div data-testid="similar-companies">
          <p>{t.similarCompanies.hint}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {refusal.possibleDuplicates.map((c) => (
              <li key={c.id}>
                <Link href={`/admin/companies/${c.id}`} target="_blank" className="font-medium text-blue-700 underline dark:text-blue-300">
                  {c.name}
                </Link>
                {c.contactEmail && ` · ${c.contactEmail}`}
              </li>
            ))}
          </ul>
        </div>
      ),
      confirmLabel: t.similarCompanies.addAnyway,
    });
  };
}
