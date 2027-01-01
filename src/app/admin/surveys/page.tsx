'use client';

import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Smile, ArrowRight } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useLocale, useT } from '@/i18n/client';
import { pickLocalized, surveyWindow } from '@/lib/surveySchema';
import { formatDate } from '@/lib/relativeTime';
import { SurveyEditDialog, type EditedSurvey } from '@/components/admin/SurveyEditDialog';
import { SurveyCampaigns } from '@/components/admin/SurveyCampaigns';
import { SurveyFromInstrument, type Instrument } from '@/components/admin/SurveyFromInstrument';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { interpolate } from '@/lib/interpolate';
import { May } from '@/lib/adminTierClient';

// The programme's surveys (#1910): how many have answered each one, and the
// way into its completion console (#1889) and its results. A survey is created
// here from a built-in instrument (#1877); a free-form question builder is not
// part of this screen.

interface SurveyRow extends EditedSurvey {
  status: 'DRAFT' | 'OPEN' | 'CLOSED';
  anonymity: 'IDENTIFIED' | 'CONFIDENTIAL' | 'ANONYMOUS';
  _count: { invitations: number; responses: number };
}

const STATUS_VARIANT = { DRAFT: 'default', OPEN: 'success', CLOSED: 'info' } as const;

export default function AdminSurveysPage() {
  const t = useT();
  const s = t.surveyResults;
  const locale = useLocale();
  const [rows, setRows] = useState<SurveyRow[] | null>(null);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<SurveyRow | null>(null);
  const confirm = useConfirm();
  const write = useAdminWrite();

  useEffect(() => {
    setFailed(false);
    fetch('/api/admin/surveys')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body) => {
        setRows(body.surveys);
        setInstruments(body.instruments ?? []);
      })
      .catch(() => setFailed(true));
  }, [reload]);

  // A draft takes no answers and a campaign of it invites nobody, until it is opened here.
  const setStatus = async (row: SurveyRow, status: 'OPEN' | 'CLOSED') => {
    if (status === 'CLOSED' && !(await confirm({ message: interpolate(s.closeConfirm, { name: pickLocalized(row.title, locale) }), confirmLabel: s.closeSurvey }))) return;
    setBusy(row.id);
    try {
      const res = await write(`/api/admin/surveys/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) setReload((n) => n + 1);
    } finally {
      setBusy('');
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
          <Smile className="h-6 w-6 text-blue-500" /> {s.listTitle}
        </h1>
        <p className="text-gray-500 mt-1 max-w-3xl">{s.listSubtitle}</p>
      </div>
      {instruments.length > 0 && <May permission="content.write"><SurveyFromInstrument instruments={instruments} empty={rows?.length === 0} onCreated={() => setReload((n) => n + 1)} /></May>}
      <SurveyCampaigns reload={reload} surveys={rows ?? []} />
      {failed && <LoadErrorCard onRetry={() => setReload((n) => n + 1)} testId="surveys-load-error" />}
      {!rows && !failed && <p className="text-gray-500">{t.common.loading}</p>}
      {rows && rows.length === 0 && <Card><p className="text-gray-500">{s.empty}</p></Card>}
      {rows && rows.length > 0 && (
        <ul className="space-y-3" data-testid="survey-list">
          {rows.map((row) => (
            <li key={row.id}>
              <Card padding="sm" className="flex flex-wrap items-center gap-3" data-testid={`survey-row-${row.id}`}>
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <p className="font-medium text-gray-900 dark:text-gray-100 break-words">{pickLocalized(row.title, locale)}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500">
                    {row.status === 'OPEN' && surveyWindow(row) !== 'inside' ? (
                      <Badge variant="warning" data-testid={`survey-window-${row.id}`}>{surveyWindow(row) === 'before' ? s.window_before : s.window_after}</Badge>
                    ) : (
                      <Badge variant={STATUS_VARIANT[row.status]}>{s[`status_${row.status}`]}</Badge>
                    )}
                    <Badge variant="purple">{s[`anonymity_${row.anonymity}`]}</Badge>
                    <span>{s.responses.replace('{n}', String(row._count.responses))}</span>
                    {row.opensAt && surveyWindow(row) === 'before' && <span>{s.editOpens}: {formatDate(row.opensAt, locale)}</span>}
                    {row.closesAt && <span data-testid={`survey-closes-${row.id}`}>{s.editCloses}: {formatDate(row.closesAt, locale)}</span>}
                  </div>
                </div>
                <May permission="content.write">
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditing(row)} aria-label={`${t.common.edit}: ${pickLocalized(row.title, locale)}`} data-testid={`survey-edit-${row.id}`}>{t.common.edit}</Button>
                  <Button type="button" size="sm" variant="outline" loading={busy === row.id} onClick={() => void setStatus(row, row.status === 'OPEN' ? 'CLOSED' : 'OPEN')} data-testid={`survey-status-${row.id}`}>
                    {row.status === 'OPEN' ? s.closeSurvey : row.status === 'DRAFT' ? s.openSurvey : s.reopenSurvey}
                  </Button>
                </May>
                <Link
                  href={`/admin/surveys/${row.id}`}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400"
                  data-testid={`survey-completion-link-${row.id}`}
                >
                  {t.surveyCompletion.completionLink}
                </Link>
                <Link
                  href={`/admin/surveys/${row.id}/results`}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400"
                  data-testid={`survey-results-link-${row.id}`}
                >
                  {s.viewResults} <ArrowRight className="h-4 w-4" />
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {editing && <SurveyEditDialog survey={editing} onClose={() => setEditing(null)} onSaved={() => setReload((n) => n + 1)} />}
    </div>
  );
}
