'use client';

import { useEffect, useRef, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import { GuestInviteField, type PendingGuest } from '@/components/meeting/GuestInviteField';
import { MAX_GUESTS_PER_MEETING } from '@/lib/meetingGuestLimits';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useT } from '@/i18n/client';

export interface MeetingGuest {
  id: string;
  email: string;
  name?: string | null;
  rsvp: 'PENDING' | 'ACCEPTED' | 'DECLINED';
}

const RSVP_VARIANT = { PENDING: 'warning', ACCEPTED: 'success', DECLINED: 'danger' } as const;

/**
 * The outsiders on a meeting and what each of them answered (#1446).
 *
 * Rendered next to the meeting rather than folded into the participant list:
 * an outside guest is reached only by the address someone typed, so "did that
 * address actually reply?" is the question the organizer has — and the one an
 * invite with no visible answer leaves open.
 *
 * With `editable` (an open meeting, #4369) somebody forgotten can still be
 * invited, and a mistyped address withdrawn: its link stops working.
 */
export function MeetingGuestList({ meetingId, guests: loaded, editable = false }: { meetingId: string; guests: MeetingGuest[]; editable?: boolean }) {
  const t = useT();
  const g = t.meetings.guests;
  const confirm = useConfirm();
  const toast = useToast();
  const [guests, setGuests] = useState(loaded);
  const [adding, setAdding] = useState(false);
  const [pending, setPendingState] = useState<PendingGuest[]>([]);
  // Read by invite() right after the field commits its draft, before a re-render.
  const latest = useRef<PendingGuest[]>([]);
  const setPending = (next: PendingGuest[]) => { latest.current = next; setPendingState(next); };
  const [busy, setBusy] = useState(false);
  useEffect(() => setGuests(loaded), [loaded]);

  if (guests.length === 0 && !editable) return null;

  const url = `/api/meetings/${meetingId}/guests`;
  const send = async (method: 'POST' | 'DELETE', body: object) => {
    setBusy(true);
    const res = await sendRequest(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) toast(apiFailure(res, data, t), 'error');
    return res.ok ? data : null;
  };

  const invite = async () => {
    // An address still in the box counts: leaving the field commits it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (latest.current.length === 0) return;
    const data = await send('POST', { guests: latest.current });
    if (!data) return;
    const invited = data.guests as MeetingGuest[];
    setGuests((prev) => [...prev, ...invited]);
    setPending([]);
    setAdding(false);
    if (invited.length > 0) toast(g.invited.replace('{n}', String(invited.length)), 'success');
    for (const email of data.rejectedAsMembers as string[]) toast(g.isMember.replace('{email}', email), 'success');
  };

  const withdraw = async (guest: MeetingGuest) => {
    if (!(await confirm({ message: g.removeConfirm.replace('{email}', guest.email), confirmLabel: g.withdraw, danger: true }))) return;
    if (await send('DELETE', { guestId: guest.id })) setGuests((prev) => prev.filter((x) => x.id !== guest.id));
  };

  return (
    <div className="mt-1" data-testid="meeting-guests">
      {guests.length > 0 && (
        <>
          <p className="text-xs font-medium text-gray-500">{g.title}</p>
          <ul className="mt-0.5 space-y-0.5">
            {guests.map((guest) => (
              <li key={guest.id} className="flex items-center gap-2 text-xs" data-testid={`meeting-guest-${guest.email}`}>
                <span className="truncate text-gray-600 dark:text-gray-300 max-w-[14rem]">
                  {guest.name ? `${guest.name} · ${guest.email}` : guest.email}
                </span>
                <Badge variant={RSVP_VARIANT[guest.rsvp]}>
                  {t.meetings[guest.rsvp.toLowerCase() as 'pending' | 'accepted' | 'declined']}
                </Badge>
                {editable && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void withdraw(guest)}
                    aria-label={g.remove.replace('{email}', guest.email)}
                    data-testid={`meeting-guest-remove-${guest.email}`}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-gray-500 hover:text-red-600 disabled:opacity-50 dark:text-gray-400"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {editable && !adding && guests.length < MAX_GUESTS_PER_MEETING && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          data-testid={`meeting-guest-add-${meetingId}`}
          className="inline-flex min-h-6 items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> {g.addLater}
        </button>
      )}
      {editable && adding && (
        <div className="mt-2 max-w-md space-y-2">
          <GuestInviteField
            guests={pending}
            onChange={setPending}
            taken={guests.map((x) => x.email)}
            max={MAX_GUESTS_PER_MEETING - guests.length}
            disabled={busy}
            testIdPrefix={`meeting-guest-${meetingId}`}
          />
          <div className="flex gap-2">
            {/* The press must not take the focus: that would commit the draft, and
                its chip pushes this button away before the click lands. */}
            <Button size="sm" loading={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void invite()} data-testid={`meeting-guest-send-${meetingId}`}>{g.send}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { setPending([]); setAdding(false); }}>{t.common.cancel}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
