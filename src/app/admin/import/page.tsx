'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ImportPreview, type PreviewReport } from '@/components/ImportPreview';
import { MarketingAccountImport } from '@/components/MarketingAccountImport';
import { ColumnMapping, useColumnMapping } from '@/components/ColumnMapping';
import { ImportFileInput } from '@/components/ImportFileInput';
import { CANDIDATE_IMPORT_COLUMNS, candidateTable } from '@/lib/csvImport';
import { accessResult } from '@/lib/accessResult';
import { exportXlsx } from '@/lib/excel';
import { toCsv } from '@/lib/importFile';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { useVertical } from '@/lib/verticalClient';
import { OptionsError } from '@/components/ui/OptionsError';
import { useStaffOptions } from '@/lib/useOptions';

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
  const ownerOptions = useStaffOptions(marketing);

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
        {mode === 'marketing' ? <><OptionsError of={[ownerOptions]} /><MarketingAccountImport owners={ownerOptions.items} selfId={session?.user?.id ?? null} /></> : <PeopleCsvImport />}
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

// A list is checked as a whole and written in parts: one account takes the
// server a few milliseconds, and a request for thousands of them would run into
// the proxy's time limit. A repeated address lands on "already exists" in a
// later part, which is the verdict the check gave it.
const PART_ROWS = 500;

type PeopleReport = PreviewReport & { counts: Record<string, number> };

function PeopleCsvImport() {
  const t = useT();
  const s = t.peopleImport;
  const [csv, setCsv] = useState('');
  const columns = useColumnMapping(csv, CANDIDATE_IMPORT_COLUMNS);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  // The engine's shared report (#2072); look-alike existing candidates (#841) ride on its rows.
  const [report, setReport] = useState<PreviewReport | null>(null);
  const [created, setCreated] = useState<string[]>([]);

  async function send(text: string, dryRun: boolean): Promise<PeopleReport & { createdIds: string[] }> {
    const res = await fetch('/api/admin/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: text, dryRun }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.code === 'too_many_rows' ? t.importFile.tooManyRows.replace('{n}', String(d.maxRows)) : adminFailure(res, d, t));
    return { ...(d.report as PeopleReport), createdIds: d.createdIds ?? [] };
  }

  async function run(dryRun: boolean) {
    setBusy(true);
    setMessage(null);
    setReport(null);
    setCreated([]);
    const ids: string[] = [];
    const parts = dryRun ? [{ offset: 0, text: columns.mapped() }] : splitRows(columns.mapped());
    const total: PeopleReport = { dryRun, counts: { CREATE: 0, SKIP: 0, ERROR: 0 }, rows: [] };
    let failure: string | null = null;
    for (const [i, part] of parts.entries()) {
      if (parts.length > 1) setProgress(t.importFile.progress.replace('{n}', String(i + 1)).replace('{total}', String(parts.length)));
      try {
        const got = await send(part.text, dryRun);
        for (const [status, n] of Object.entries(got.counts)) total.counts[status] = (total.counts[status] ?? 0) + n;
        ids.push(...got.createdIds);
        total.rows.push(...got.rows.map((r) => ({ ...r, row: r.row + part.offset })));
      } catch (error) {
        failure = error instanceof Error && error.message ? error.message : t.common.error;
        break;
      }
    }
    setProgress(null);
    setBusy(false);
    // What was written stays on screen even when a later part failed.
    if (total.rows.length) setReport(total);
    setCreated(ids);
    if (failure) {
      setMessage({ text: total.rows.length ? `${t.importFile.stopped.replace('{n}', String(total.rows.length))} ${failure}` : failure, error: true });
      return;
    }
    const text = (dryRun ? s.dryRunResult : s.importResult)
      .replace('{c}', String(total.counts.CREATE))
      .replace('{s}', String(total.counts.SKIP))
      .replace('{e}', String(total.counts.ERROR));
    setMessage({ text, error: false });
    if (!dryRun) setCsv('');
  }

  // The empty table with the mapping's own column names, so a filled copy is recognised.
  const downloadTemplate = () => {
    const f = t.importFile.peopleFields;
    return exportXlsx(s.templateFile, [f.fullName, f.email, f.phone, f.university, f.department], []);
  };

  const blocked = !csv.trim() || columns.missing.length > 0;
  return (
    <div className="space-y-3">
      <p id="import-csv-hint" className="text-xs text-gray-500 dark:text-gray-400">{s.bulkImportHint}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ImportFileInput label={s.marketingImport.file} testId="import-file" onText={setCsv} />
        <button type="button" onClick={() => void downloadTemplate()} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-blue-600 hover:underline dark:text-blue-400" data-testid="import-template">
          <Download className="h-4 w-4" aria-hidden="true" />{s.template}
        </button>
      </div>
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
      <ColumnMapping state={columns} columns={CANDIDATE_IMPORT_COLUMNS} labels={t.importFile.peopleFields} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" loading={busy} disabled={blocked} onClick={() => void run(true)} data-testid="import-dry-run">{s.preview}</Button>
        <Button type="button" loading={busy} disabled={blocked} onClick={() => void run(false)} data-testid="import-run">{s.import}</Button>
        {progress && <span role="status" className="text-sm text-gray-600 dark:text-gray-400">{progress}</span>}
      </div>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-red-700 dark:text-red-400' : 'text-gray-700 dark:text-gray-300'}`}>
          {message.text}
        </p>
      )}
      {created.length > 0 && <AfterImport key={created[0]} ids={created} />}
      {report && <ImportPreview report={report} maxHeight="max-h-56" />}
    </div>
  );
}

// The bulk route takes 200 people at a time.
const ACCESS_PART = 200;

/**
 * What comes after the import: the people are records nobody can sign in to
 * yet. Sending the links is one button here because this is the only moment
 * the screen knows exactly who is new. Marketing leads never sign in.
 */
function AfterImport({ ids }: { ids: string[] }) {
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
      {!marketing && <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{s.nextAccess}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {!marketing && rest.length > 0 && (
          <Button type="button" size="sm" loading={busy} onClick={() => void sendLinks()} data-testid="import-send-access">
            {s.nextSend.replace('{n}', String(rest.length))}
          </Button>
        )}
        <Link href="/admin/candidates" className={link}>{s.nextList}</Link>
        {/* A list is matched in one round; one person is quicker paired by hand. */}
        {!marketing && <Link href={ids.length > 1 ? '/admin/matching/rounds' : '/admin/mentorship'} className={link} data-testid="import-next-pair">{s.nextPair}</Link>}
      </div>
      <p role="status" className="mt-2 text-sm text-gray-700 empty:hidden dark:text-gray-300">
        {done.updated + done.skipped + done.failed > 0 ? accessResult(t.candidates, done) : ''}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
    </section>
  );
}

/** The list in parts, each with the header row it needs. */
function splitRows(csv: string): { offset: number; text: string }[] {
  const table = candidateTable(csv);
  const parts = [];
  for (let at = 0; at < table.rows.length; at += PART_ROWS) {
    parts.push({ offset: at, text: toCsv([table.header, ...table.rows.slice(at, at + PART_ROWS).map((r) => r.values)]) });
  }
  return parts;
}
