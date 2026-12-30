'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FileField } from '@/components/ui/FileField';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { formatMinorAmount } from '@/lib/money';
import { DATA_SHEETS, type DataIssue, type DataSheet, type PartnerTotal } from '@/lib/affiliateDataImportRule';
import { AffiliateTabs } from '../AffiliateTabs';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// The unified affiliate data import (#4080, docs/affiliate-module.md § Unified data
// import): one workbook → a check (what each sheet would do, every issue) → the
// real run, offered only after a clean check of exactly this file and cut-off
// day. The server decides everything again on the real run; this page only shows it.

type Status = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIP' | 'ERROR';
interface SheetReport {
  counts: Record<Status, number>;
  rows: { row: number; key: string; status: Status; reason?: string; differenceMinor?: number; refundMinor?: number }[];
}
interface Result {
  dryRun: boolean;
  written: boolean;
  blocked: boolean;
  failed?: string | null;
  issues: DataIssue[];
  issueCount: number;
  sheets: Record<DataSheet, SheetReport>;
  found: Partial<Record<DataSheet, string>>;
  partnerTotals: PartnerTotal[];
  currency: string;
}
const STATUSES: Status[] = ['CREATE', 'UPDATE', 'UNCHANGED', 'SKIP', 'ERROR'];

export default function AffiliateDataImportPage() {
  const t = useT();
  const L = t.affiliateDataImport;
  const locale = useLocale();
  const toast = useToast();
  const [canWrite, setCanWrite] = useState<boolean | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [cutoff, setCutoff] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // An unanswered question is not "you may only look": say so and ask again.
  const [failed, setFailed] = useState(false);
  const loadAccess = useCallback(async () => {
    setFailed(false);
    const res = await sendRequest('/api/admin/affiliate/settings');
    if (res.status === 403) setForbidden(true);
    else if (res.ok) setCanWrite(Boolean((await res.json()).canWrite));
    else setFailed(true);
  }, []);
  useEffect(() => { void loadAccess(); }, [loadAccess]);

  const key = file ? `${file.name}|${file.size}|${file.lastModified}|${cutoff}` : null;

  async function run(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('cutoff', cutoff);
      form.set('dryRun', dryRun ? 'true' : 'false');
      const res = await sendRequest('/api/admin/affiliate/data-import', { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(L.errors[body.code as keyof typeof L.errors] ?? adminFailure(res, body, t, { fallback: L.failed }), 'error');
        return;
      }
      setResult(body as Result);
      setCheckedKey(dryRun && !body.blocked ? key : null);
      if (body.written) toast(L.written);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => void loadAccess()} />;
  if (canWrite === null) return <SkeletonRows rows={4} />;

  const ready = result?.dryRun === true && !result.blocked && checkedKey === key;
  const issueText = (i: DataIssue) => {
    const where = [L.sheets[i.sheet], i.row ? interpolate(L.row, { n: String(i.row) }) : null, i.subject ?? null].filter(Boolean).join(' · ');
    return `${where}: ${L.issues[i.code] ?? i.code}`;
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.affiliateAdmin.title}</h1>
      <AffiliateTabs />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1">{L.title} <HelpTip helpKey="affiliateImport" moreHref={affiliateGuideHref('import')} /></CardTitle>
          <p className="text-sm text-gray-600 dark:text-gray-400">{L.intro}</p>
          <p className="text-sm">
            <a className="inline-block py-1 text-blue-700 underline dark:text-blue-300" href="/api/admin/affiliate/data-import/template" data-testid="data-import-template">
              {L.template}
            </a>
          </p>
        </CardHeader>
        {!canWrite ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">{L.readOnly}</p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="data-import-file">
                {L.file}
              </label>
              <FileField
                id="data-import-file"
                accept=".xlsx,.xls,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                chooseLabel={L.chooseFile}
                noneLabel={L.noFileChosen}
                fileName={file?.name ?? null}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setResult(null);
                }}
                data-testid="data-import-file"
              />
            </div>
            <div className="max-w-xs">
              <Input type="date" label={L.cutoff} hint={L.cutoffHint} value={cutoff} onChange={(e) => setCutoff(e.target.value)} data-testid="data-import-cutoff" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy || !file} onClick={() => void run(true)} data-testid="data-import-check">
                {L.check}
              </Button>
              <Button type="button" disabled={busy || !ready} onClick={() => setConfirming(true)} data-testid="data-import-run">
                {L.run}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {result && (
        <Card data-testid="data-import-result">
          <CardHeader>
            <CardTitle>{result.dryRun ? L.previewTitle : L.resultTitle}</CardTitle>
            <p className={`text-sm ${result.blocked || (!result.dryRun && !result.written) ? 'text-red-700 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`} role="status" data-testid="data-import-status">
              {result.written ? L.statusWritten : result.blocked ? L.statusBlocked : !result.dryRun && result.failed ? L.failed : L.statusReady}
            </p>
          </CardHeader>

          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="data-import-counts">
              <thead className="text-left text-gray-500">
                <tr>
                  <th className="px-3 py-2">{L.colSheet}</th>
                  {STATUSES.map((s) => (
                    <th key={s} className="px-3 py-2 text-right">
                      {L.status[s]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DATA_SHEETS.map((s) => (
                  <tr key={s} className="border-t border-gray-100 dark:border-gray-800" data-testid={`data-import-sheet-${s}`}>
                    <td className="px-3 py-2">
                      {L.sheets[s]}
                      {result.found[s] && <span className="ml-1 text-xs text-gray-500">({result.found[s]})</span>}
                    </td>
                    {STATUSES.map((st) => (
                      <td key={st} className="px-3 py-2 text-right tabular-nums">
                        {result.sheets[s].counts[st]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result.issueCount > 0 && (
            <div className="mt-4 space-y-1">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{interpolate(L.issueTitle, { n: String(result.issueCount) })}</h2>
              <ul className="max-h-72 list-disc space-y-0.5 overflow-y-auto pl-5 text-sm text-red-700 dark:text-red-400" data-testid="data-import-issues">
                {result.issues.map((i, n) => (
                  <li key={n}>{issueText(i)}</li>
                ))}
              </ul>
            </div>
          )}

          {result.partnerTotals.length > 0 && (
            <div className="mt-4">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{L.totalsTitle}</h2>
              <p className="text-sm text-gray-600 dark:text-gray-400">{L.totalsHint}</p>
              <div className="mt-2 max-h-72 overflow-auto">
                <table className="w-full text-sm" data-testid="data-import-totals">
                  <thead className="text-left text-gray-500">
                    <tr>
                      <th className="px-3 py-2">{L.colPartner}</th>
                      <th className="px-3 py-2 text-right">{L.colPaid}</th>
                      <th className="px-3 py-2 text-right">{L.colOpen}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.partnerTotals.map((p) => (
                      <tr key={p.code} className="border-t border-gray-100 dark:border-gray-800">
                        <td className="px-3 py-2">
                          {p.name && <>{p.name} </>}
                          <span className="font-mono text-xs text-gray-600 dark:text-gray-400">{p.code}</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMinorAmount(p.paidMinor, result.currency, locale)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMinorAmount(p.openMinor, result.currency, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300">{L.details}</summary>
            {DATA_SHEETS.filter((s) => result.sheets[s].rows.length > 0).map((s) => (
              <div key={s} className="mt-2">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{L.sheets[s]}</h3>
                <ul className="max-h-56 overflow-y-auto text-xs text-gray-700 dark:text-gray-300">
                  {result.sheets[s].rows.map((r) => (
                    <li key={`${s}-${r.row}`}>
                      {interpolate(L.row, { n: String(r.row) })} · <span className="font-mono">{r.key}</span> · {L.status[r.status]}
                      {r.differenceMinor !== undefined && <> · +{formatMinorAmount(r.differenceMinor, result.currency, locale)}</>}
                      {r.refundMinor !== undefined && <> · −{formatMinorAmount(r.refundMinor, result.currency, locale)}</>}
                      {r.reason && <> · {L.reasons[r.reason as keyof typeof L.reasons] ?? L.issues[r.reason as keyof typeof L.issues] ?? r.reason}</>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        </Card>
      )}

      <ConfirmDialog
        open={confirming}
        title={L.confirmTitle}
        message={L.confirmBody}
        confirmLabel={L.run}
        cancelLabel={L.cancel}
        loading={busy}
        onConfirm={() => void run(false)}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
