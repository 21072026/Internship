'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';

// Switching off an account that still looks after people (#4795). The pairs stay
// as they are, with somebody who can no longer sign in, and nothing on the screen
// said so. Asked only when there is somebody to hand over: every other account is
// still switched off with one click.

interface Person {
  id: string;
  fullName: string;
  isActive: boolean;
  /** From GET /api/users: the people `/admin/candidates?owner=<id>` lists. */
  activeMentees?: number;
}

export function useDeactivateQuestion(): (person: Person) => Promise<boolean> {
  const t = useT();
  const confirm = useConfirm();
  return useCallback(
    async (person) => {
      if (!person.activeMentees) return true;
      return confirm({
        message: t.usersAdmin.deactivateWithMentees
          .replace(/\{name\}/g, () => person.fullName)
          .replace('{n}', String(person.activeMentees)),
        confirmLabel: t.usersAdmin.deactivate,
        danger: true,
      });
    },
    [confirm, t],
  );
}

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
