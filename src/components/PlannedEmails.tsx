'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useLocale, useT } from '@/i18n/client';
import type { EmailContent, EmailVariants } from '@/lib/localizedEmail';
import { resolveEmail } from '@/lib/localizedEmail';
import { interpolate } from '@/lib/interpolate';
import { loadJson } from '@/lib/loadJson';
import { formatDateTime } from '@/lib/relativeTime';

type Content = { canonical: EmailContent; variants: EmailVariants };

interface Planned {
  id: string;
  scheduledAt: string;
  recipients: number;
  done: number;
  failed: boolean;
  sender: { id: string; fullName: string };
  content: Content | null;
}

/** The e-mails to mentees that wait for their time. Nothing is drawn while there are none. */
export function PlannedEmails({ changed, onCancelled }: {
  /** Counts up when one was added. */
  changed: number;
  /** Called off; the text, when the one who wrote it did so. */
  onCancelled: (content: Content | null) => void;
}) {
  const t = useT();
  const L = t.mentorEmail;
  const locale = useLocale();
  const { data: session } = useSession();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const [rows, setRows] = useState<Planned[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const res = await loadJson<{ planned: Planned[] }>('/api/mentor/email/planned');
    setFailed(res.state === 'failed');
    if (res.state === 'ok') setRows(res.data.planned);
  }, []);
  useEffect(() => { void load(); }, [load, changed]);

  const cancel = async (row: Planned) => {
    if (!(await confirm({ message: L.cancelPlanAsk, confirmLabel: L.cancelPlan, danger: true }))) return;
    setBusy(row.id);
    try {
      const res = await write(`/api/mentor/email/planned/${row.id}`, { method: 'DELETE' });
      if (res.ok) onCancelled(row.sender.id === session?.user?.id ? row.content : null);
      await load();
    } finally {
      setBusy('');
    }
  };

  if (failed) return <LoadErrorLine onRetry={() => void load()} testId="planned-emails-error" />;
  if (rows.length === 0) return null;
  return (
    <Card className="mb-6" data-testid="planned-emails">
      <CardHeader>
        <CardTitle>{L.plannedTitle} ({rows.length})</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {rows.map((row) => {
          const n = String(row.recipients);
          return (
            <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid={`planned-email-${row.id}`}>
              <Mail className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                  {row.content ? resolveEmail(row.content.variants, row.content.canonical, locale).subject : '—'}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {formatDateTime(row.scheduledAt, locale)}
                  {' · '}
                  {row.done > 0 ? interpolate(L.plannedDone, { done: String(row.done), n }) : interpolate(L.plannedFor, { n })}
                  {row.sender.id !== session?.user?.id && ` · ${interpolate(L.plannedBy, { name: row.sender.fullName })}`}
                </p>
                {row.failed && <p className="text-xs text-red-600 dark:text-red-400">{L.plannedRefused}</p>}
              </div>
              <Button size="sm" variant="outline" loading={busy === row.id} onClick={() => void cancel(row)} data-testid={`planned-email-cancel-${row.id}`}>{L.cancelPlan}</Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
