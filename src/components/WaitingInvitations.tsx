'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { loadJson } from '@/lib/loadJson';
import { May } from '@/lib/adminTierClient';

/**
 * Under an admin's empty list of people: how many invitations nobody answered
 * yet, with the way to them. People enter those lists only once they accept, so
 * without this line "send the first invitation" was still the advice the day
 * after it was sent. A failed read shows nothing: the list itself loaded.
 */
export function WaitingInvitations() {
  // The list of invitations belongs to whoever runs the whole organization.
  return <May permission="user.read" wholeOrg><WaitingLine /></May>;
}

function WaitingLine() {
  const t = useT();
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    let live = true;
    void loadJson<{ counts?: { sent: number; opened: number } }>('/api/admin/invitations').then((got) => {
      if (live && got.state === 'ok' && got.data.counts) setWaiting(got.data.counts.sent + got.data.counts.opened);
    });
    return () => {
      live = false;
    };
  }, []);

  if (waiting === 0) return null;
  return (
    <p className="-mt-8 px-4 pb-8 text-center text-sm text-gray-700 dark:text-gray-300" data-testid="waiting-invitations">
      {interpolate(t.emptyStates.waitingInvitations, { n: waiting })}{' '}
      <Link href="/admin/invitations" className="font-medium text-blue-600 hover:underline">{t.emptyStates.openInvitations}</Link>
    </p>
  );
}
