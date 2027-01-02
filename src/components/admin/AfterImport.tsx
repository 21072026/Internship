'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { UndoImport } from '@/components/admin/UndoImport';
import { May } from '@/lib/adminTierClient';
import { TagImported } from '@/components/admin/TagImported';
import { accessResult } from '@/lib/accessResult';
import { adminFailure } from '@/lib/adminFailure';
import { useVertical } from '@/lib/verticalClient';
import { useT } from '@/i18n/client';

// The bulk route takes 200 people at a time.
const ACCESS_PART = 200;

/**
 * What comes after the import: the people are records nobody can sign in to
 * yet. Sending the links is one button here because this is the only moment
 * the screen knows exactly who is new. Marketing leads never sign in.
 */
export function AfterImport({ ids, access, paired = false, onUndone }: {
  ids: string[];
  /** Says who the new people are; the import page's sentence when left out. */
  access?: string;
  /** The list brought its pairs along. */
  paired?: boolean;
  /** Offers to take the import back; told what came of it. */
  onUndone?: (result: { removed: number; kept: number }) => void;
}) {
  const t = useT();
  const s = t.peopleImport;
  const marketing = useVertical() === 'MARKETING';
  const [busy, setBusy] = useState(false);
  const [rest, setRest] = useState(ids);
  const [done, setDone] = useState({ updated: 0, skipped: 0, failed: 0 });
  const [error, setError] = useState('');
  const link = 'inline-flex min-h-[44px] items-center text-sm text-blue-600 hover:underline dark:text-blue-400';

  async function sendLinks() {
    setBusy(true);
    setError('');
    let left = rest;
    const sum = { ...done };
    while (left.length > 0) {
      const res = await fetch('/api/admin/candidates/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sendAccess', candidateIds: left.slice(0, ACCESS_PART) }),
      }).catch(() => null);
      const d = await res?.json().catch(() => ({}));
      if (!res?.ok) {
        setError(res ? adminFailure(res, d, t) : t.common.error);
        break;
      }
      sum.updated += d.updated ?? 0;
      sum.skipped += d.skipped ?? 0;
      sum.failed += d.failed ?? 0;
      left = left.slice(ACCESS_PART);
    }
    setRest(left);
    setDone(sum);
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-gray-200 p-4 dark:border-gray-700" data-testid="import-next">
      <h2 className="font-medium text-gray-900 dark:text-gray-100">{s.nextTitle}</h2>
      {!marketing && <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{access ?? s.nextAccess}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {!marketing && rest.length > 0 && (
          <Button type="button" size="sm" loading={busy} onClick={() => void sendLinks()} data-testid="import-send-access">
            {s.nextSend.replace('{n}', String(rest.length))}
          </Button>
        )}
        <Link href="/admin/candidates" className={link}>{s.nextList}</Link>
        {/* A list is matched in one round; one person is quicker paired by hand. */}
        {!marketing && !paired && <Link href={ids.length > 1 ? '/admin/matching/rounds' : '/admin/mentorship'} className={link} data-testid="import-next-pair">{s.nextPair}</Link>}
      </div>
      <p role="status" className="mt-2 text-sm text-gray-700 empty:hidden dark:text-gray-300">
        {done.updated + done.skipped + done.failed > 0 ? accessResult(t.candidates, done) : ''}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
      <TagImported ids={ids} />
      {onUndone && <May permission="user.erase"><UndoImport ids={ids} onUndone={onUndone} /></May>}
    </section>
  );
}
