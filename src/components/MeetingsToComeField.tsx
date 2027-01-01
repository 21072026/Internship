'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { loadJson } from '@/lib/loadJson';

type MeetingsToCome = { count: number; cancel: boolean; setCancel: (cancel: boolean) => void };

/**
 * How many meetings a pairing still has ahead, read when a dialog that ends it
 * opens (`relationId` set), and whether to call them off with it.
 */
export function useMeetingsToCome(relationId: string | null): MeetingsToCome {
  const [count, setCount] = useState(0);
  const [wanted, setWanted] = useState(true);
  useEffect(() => {
    setCount(0);
    setWanted(true);
    if (!relationId) return;
    let open = true;
    // Unread, the dialog works as before: the meetings stay where they are.
    void loadJson<{ meetingsToCome: number }>(`/api/mentorship/${relationId}/lifecycle`).then((got) => {
      if (open && got.state === 'ok') setCount(got.data.meetingsToCome);
    });
    return () => { open = false; };
  }, [relationId]);
  return { count, cancel: count > 0 && wanted, setCancel: setWanted };
}

export function MeetingsToComeField({ count, cancel, setCancel }: MeetingsToCome) {
  const L = useT().relationLifecycle;
  if (count === 0) return null;
  return (
    <label className="flex items-start gap-3 rounded-lg border border-gray-200 p-3 text-sm text-gray-700 dark:border-gray-700 dark:text-gray-200">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={cancel} onChange={(e) => setCancel(e.target.checked)} data-testid="cancel-meetings" />
      <span>
        {L.cancelMeetings.replace('{n}', String(count))}
        <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{L.cancelMeetingsHint}</span>
      </span>
    </label>
  );
}
