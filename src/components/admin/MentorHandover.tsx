'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { ACCOUNT_LEFTOVERS, LEFTOVER_PAGES, leftoverLines, type AccountLeftovers, type LeftoverItems } from '@/lib/accountLeftovers';
import { usePanelData } from '@/lib/usePanelData';

// Switching off an account that still looks after people (#4795). The pairs stay
// as they are, with somebody who can no longer sign in, and nothing on the screen
// said so. Asked only when something stays behind (mentees, meetings, open roles, …):
// every other account is still switched off with one click.

interface Person {
  id: string;
  fullName: string;
  isActive: boolean;
  /** From GET /api/users: the people `/admin/candidates?owner=<id>` lists. */
  activeMentees?: number;
  /** Those of them nobody was in contact with lately: `&status=quiet`. */
  quietMentees?: number;
  /** Those whose planned follow-up day has passed: `&status=follow-up-late`. */
  lateMentees?: number;
}

export function useDeactivateQuestion(): (person: Person) => Promise<boolean> {
  const t = useT();
  const confirm = useConfirm();
  return useCallback(
    async (person) => {
      // Not read is not "nothing": the question about the mentees stands by itself.
      const got = await loadJson<{ work?: Partial<AccountLeftovers> }>(`/api/admin/users/${person.id}/leftovers`);
      const lines = leftoverLines(got.state === 'ok' ? got.data.work : null, t.usersAdmin.openWork);
      if (!person.activeMentees && lines.length === 0) return true;
      const named = (text: string) => text.replace(/\{name\}/g, () => person.fullName);
      return confirm({
        message: (
          <>
            {!!person.activeMentees && <span className="block">{named(t.usersAdmin.deactivateWithMentees).replace('{n}', String(person.activeMentees))}</span>}
            {lines.length > 0 && (
              <span className={`block ${person.activeMentees ? 'mt-3' : ''}`} data-testid="deactivate-open-work">
                {named(person.activeMentees ? t.usersAdmin.openWorkToo : t.usersAdmin.openWorkStays)}
                {lines.map((line) => <span key={line} className="mt-1 block">• {line}</span>)}
              </span>
            )}
          </>
        ),
        confirmLabel: t.usersAdmin.deactivate,
        danger: true,
      });
    },
    [confirm, t],
  );
}

/** Under a refusal (`active_mentees`): the people to hand over first. */
export function HandoverFirst({ userId, count }: { userId: string; count: number }) {
  const t = useT();
  return (
    <p className="mt-2 text-sm">
      <Link href={`/admin/candidates?owner=${userId}`} data-testid={`handover-first-${userId}`} className="font-medium text-blue-600 underline hover:text-blue-700 dark:text-blue-400">
        {t.usersAdmin.menteesToHandOver.replace('{n}', String(count))}
      </Link>
    </p>
  );
}

const WAITING = 'text-xs font-medium text-amber-800 underline hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200';

/** On an active account, or a cohort: the people waiting in it, and the list of them. */
export function WaitingLinks({ person, by = 'owner' }: { person: Pick<Person, 'id' | 'isActive' | 'quietMentees' | 'lateMentees'>; by?: 'owner' | 'cohort' }) {
  const t = useT();
  if (!person.isActive || !(person.quietMentees || person.lateMentees)) return null;
  const list = `/admin/candidates?${by}=${person.id}&status=`;
  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-2 sm:flex-col">
      {!!person.lateMentees && (
        <Link href={`${list}follow-up-late`} data-testid={`follow-up-late-${person.id}`} className={WAITING}>
          {t.usersAdmin.lateMentees.replace('{n}', String(person.lateMentees))}
        </Link>
      )}
      {!!person.quietMentees && (
        <Link href={`${list}quiet`} data-testid={`quiet-${person.id}`} className={WAITING}>
          {t.usersAdmin.quietMentees.replace('{n}', String(person.quietMentees))}
        </Link>
      )}
    </span>
  );
}

/** What is with this account besides its people, read when opened: each by name, with the page that hands it over. */
export function LeftoversList({ userId, asCard = false }: { userId: string; asCard?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { data, failed, reload } = usePanelData<{ work?: Partial<AccountLeftovers>; items?: LeftoverItems }>(open ? `/api/admin/users/${userId}/leftovers?items=1` : null);
  const kinds = ACCOUNT_LEFTOVERS.filter((kind) => (data?.work?.[kind] ?? 0) > 0);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="w-full min-w-0 text-sm" data-testid={`leftovers-${userId}`}>
      <summary className={`cursor-pointer ${asCard ? 'text-base font-semibold text-gray-900 dark:text-gray-100' : 'text-xs font-medium text-gray-600 dark:text-gray-300'}`}>{t.usersAdmin.leftovers}</summary>
      {open && (
        <div className="mt-2 space-y-2">
          {failed ? <LoadErrorLine onRetry={reload} /> : !data ? (
            <p className="text-gray-500">{t.common.loading}</p>
          ) : kinds.length === 0 ? (
            <p className="text-gray-500">{t.usersAdmin.leftoversNone}</p>
          ) : kinds.map((kind) => {
            const label = t.usersAdmin.openWork[kind].replace('{n}', String(data.work![kind]));
            const page = LEFTOVER_PAGES[kind];
            return (
              <div key={kind}>
                <p className="text-gray-700 dark:text-gray-200">{page ? <Link href={page} className={LEFTOVER}>{label}</Link> : label}</p>
                {!!data.items?.[kind]?.length && (
                  <ul className="ml-4 list-disc">
                    {data.items[kind].map((item) => <li key={item.id} className="break-words"><Link href={item.href} className={LEFTOVER}>{item.name}</Link></li>)}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </details>
  );
}

const LEFTOVER = 'text-blue-600 hover:underline dark:text-blue-400';

/** On a deactivated account: the way to the people it left behind. */
export function HandoverLink({ person }: { person: Person }) {
  const t = useT();
  if (person.isActive || !person.activeMentees) return null;
  return (
    <Link
      href={`/admin/candidates?owner=${person.id}`}
      data-testid={`handover-${person.id}`}
      className="text-xs font-medium text-amber-800 underline hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200"
    >
      {t.usersAdmin.menteesToHandOver.replace('{n}', String(person.activeMentees))}
    </Link>
  );
}
