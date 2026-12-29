'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ImportPreview, type PreviewReport } from '@/components/ImportPreview';
import { MarketingAccountImport } from '@/components/MarketingAccountImport';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { useVertical } from '@/lib/verticalClient';

// The one entry for bringing lists in. It used to be a card at the end of the
// settings page; the programme migration and the scheduled roster feed are the
// tabs beside it (NAV_FAMILIES.imports), the bulk invitation is linked.
//
// The marketing account import (#2552) is a second MODE, offered to MARKETING
// orgs only (its route answers everyone else 403 vertical_mismatch). It runs the
// marketing import engine; nothing of the people importer is shared with it.
type Mode = 'marketing' | 'mentees';

export default function AdminImportPage() {
  const t = useT();
  const s = t.peopleImport;
  const { data: session } = useSession();
  const marketing = useVertical() === 'MARKETING';
  // The vertical settles after the first render, so the effective mode is derived.
  const [chosen, setChosen] = useState<Mode | null>(null);
  const mode: Mode = marketing ? (chosen ?? 'marketing') : 'mentees';

  // The people an account may belong to: this org's active admins and reps, the
  // same set the API accepts (src/lib/leadOwner.ts).
  const [owners, setOwners] = useState<{ id: string; fullName: string; role: string }[]>([]);
  useEffect(() => {
    if (!marketing) return;
    const fetchRole = (role: string) =>
      fetch(`/api/users?view=picker&status=active&role=${role}`)
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d) => (d.users ?? []) as { id: string; fullName: string; role: string }[])
        .catch(() => []);
    Promise.all([fetchRole('ADMIN'), fetchRole('MENTOR')]).then(([admins, reps]) =>
      setOwners([...admins, ...reps].sort((a, b) => a.fullName.localeCompare(b.fullName))),
    );
  }, [marketing]);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{s.title}</h1>
        <p className="mt-1 text-gray-500">{s.subtitle}</p>
      </div>

      {marketing && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={s.importMode}>
          <span className="text-gray-500 dark:text-gray-400">{s.importMode}:</span>
          {(['marketing', 'mentees'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              data-testid={`import-mode-${m}`}
              onClick={() => setChosen(m)}
              className={`rounded-lg border px-3 py-1.5 ${mode === m ? 'border-blue-600 bg-blue-50 text-blue-700 font-medium' : 'border-gray-300 text-gray-700 dark:border-gray-700 dark:text-gray-300'}`}
            >
              {m === 'marketing' ? s.importModeMarketing : s.importModeMentees}
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>{mode === 'marketing' ? s.importModeMarketing : s.bulkImport}</CardTitle></CardHeader>
        {mode === 'marketing' ? <MarketingAccountImport owners={owners} selfId={session?.user?.id ?? null} /> : <PeopleCsvImport />}
      </Card>

      <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
        {s.inviteHint}{' '}
        <Link href="/admin/invite/bulk" className="text-blue-600 hover:underline dark:text-blue-400" data-testid="import-bulk-invite-link">
          {s.inviteLink}
        </Link>
      </p>
    </div>
  );
}

function PeopleCsvImport() {
  const t = useT();
  const s = t.peopleImport;
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  // The engine's shared report (#2072); look-alike existing candidates (#841) ride on its rows.
  const [report, setReport] = useState<PreviewReport | null>(null);

  async function run(dryRun: boolean) {
    setBusy(true);
    setMessage(null);
    setReport(null);
    try {
      const res = await fetch('/api/admin/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv, dryRun }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ text: adminFailure(res, d, t), error: true });
        return;
      }
      setReport(d.report ?? null);
      const text = (dryRun ? s.dryRunResult : s.importResult)
        .replace('{c}', String(dryRun ? d.willCreate : d.created))
        .replace('{s}', String(d.skipped))
        .replace('{e}', String(d.errors));
      setMessage({ text, error: false });
      if (!dryRun) setCsv('');
    } catch {
      setMessage({ text: t.common.error, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p id="import-csv-hint" className="text-xs text-gray-500">{s.bulkImportHint}</p>
      <textarea
        value={csv}
        onChange={(e) => setCsv(e.target.value)}
        rows={8}
        aria-label={s.bulkImport}
        aria-describedby="import-csv-hint"
        data-testid="import-csv"
        placeholder={'fullName,email,phone,university,department\nAyşe Yılmaz,ayse@example.com,,Boğaziçi,CS'}
        className="block w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-base sm:text-sm"
      />
      <div className="flex gap-2">
        <Button type="button" variant="outline" loading={busy} disabled={!csv.trim()} onClick={() => void run(true)} data-testid="import-dry-run">{s.preview}</Button>
        <Button type="button" loading={busy} disabled={!csv.trim()} onClick={() => void run(false)} data-testid="import-run">{s.import}</Button>
      </div>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-red-700 dark:text-red-400' : 'text-gray-700 dark:text-gray-300'}`}>
          {message.text}
        </p>
      )}
      {report && <ImportPreview report={report} maxHeight="max-h-56" />}
    </div>
  );
}
