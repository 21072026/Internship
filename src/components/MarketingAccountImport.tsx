'use client';

// The "Marketing accounts" mode of the /admin/import page (#2552).
//
// A thin client for POST /api/admin/import/marketing-accounts, which runs the
// ONE marketing import engine (src/lib/marketingImportStore.ts) — the preview
// and the apply are the same request with `apply` false or true. Nothing here
// parses the file or predicts a result: the report on screen is the report the
// engine produced.
//
// Two guards are UX, not security (the route enforces the real ones):
//   • Apply stays disabled until THIS exact input (text, owner, overwrite flag)
//     has been previewed, so what is written is what was read on screen;
//   • Apply asks once. What it ADDED can be taken back for a day (`UndoImport`);
//     what it changed on an existing company cannot (docs/marketing-import.md).

import { TagImported } from '@/components/admin/TagImported';
import { UndoImport } from '@/components/admin/UndoImport';
import { May } from '@/lib/adminTierClient';
import { interpolate } from '@/lib/interpolate';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { ColumnMapping, useColumnMapping } from '@/components/ColumnMapping';
import { ImportFileInput } from '@/components/ImportFileInput';
import { MARKETING_IMPORT_COLUMNS } from '@/lib/marketingImportColumns';
import { importFieldLabels } from '@/lib/marketingImportLabels';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { importReasonText, unknownStageWords } from '@/lib/importReasonText';
import { translateColumn, wordKey } from '@/lib/importColumns';

type RowStatus = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIP' | 'ERROR';
const STATUSES: RowStatus[] = ['CREATE', 'UPDATE', 'UNCHANGED', 'SKIP', 'ERROR'];

interface ReportRow {
  row: number;
  status: RowStatus;
  key: string;
  name: string | null;
  reason?: string;
  changed?: string[];
}

interface Report {
  dryRun: boolean;
  total: number;
  counts: Record<RowStatus, number>;
  /** The PII-free cutover numbers (#2555), from marketingImportMetrics(). */
  metrics?: {
    accounts: number;
    leads: number;
    withoutStage: number;
    matched: number;
    withExternalId: number;
    trials: number;
    trialEnd: Record<'file' | 'kept' | 'default' | 'missing', number>;
  };
  rows: ReportRow[];
  /** The leads an apply added. */
  createdIds?: string[];
  /** The companies an apply added. */
  createdCompanyIds?: string[];
  /** Stage key → its name, for the notes that name stages. */
  stageLabels?: Record<string, string>;
  /** Who owns the rows that name no owner_email — resolved by the server, the same way for the preview and the apply. */
  owner?: { id: string; email: string };
}

// -700 on white (≥ 4.5:1), -400 in dark mode — the same pairing the mentee
// import rows above use (#2131).
const STATUS_CLASS: Record<RowStatus, string> = {
  CREATE: 'text-green-700 dark:text-green-400',
  UPDATE: 'text-blue-700 dark:text-blue-400',
  UNCHANGED: 'text-gray-600 dark:text-gray-400',
  SKIP: 'text-amber-700 dark:text-amber-400',
  ERROR: 'text-red-700 dark:text-red-400',
};

export function MarketingAccountImport({
  owners,
  selfId,
}: {
  /** The org's active admins and reps (the settings page already loads them). */
  owners: { id: string; fullName: string; role: string }[];
  selfId: string | null;
}) {
  const t = useT();
  const confirm = useConfirm();
  const m = t.peopleImport.marketingImport;
  const [text, setText] = useState('');
  const columns = useColumnMapping(text, MARKETING_IMPORT_COLUMNS);
  const [ownerId, setOwnerId] = useState('');
  const [authoritative, setAuthoritative] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  const words = { fields: t.importFile.accountFields, parts: m.parts };
  const show = { fields: (names: string[]) => importFieldLabels(names, words), stage: (key: string) => report?.stageLabels?.[key] ?? key };
  const [showAll, setShowAll] = useState(false);
  // The admin's own status words: wordKey → a stage key, '' for "no stage".
  const [stageWords, setStageWords] = useState<Record<string, string>>({});
  // The stage of rows that name none; '' = companies only.
  const [defaultStage, setDefaultStage] = useState('');
  // Every unknown word a preview of this file has named, so a chosen one stays in view.
  const [listWords, setListWords] = useState<string[]>([]);
  // The input the last successful PREVIEW ran on. Apply is offered only for it.
  const [previewedInput, setPreviewedInput] = useState<string | null>(null);

  const inputKey = `${ownerId}\u0000${authoritative ? 1 : 0}\u0000${JSON.stringify(columns.mapping)}\u0000${JSON.stringify(stageWords)}\u0000${defaultStage}\u0000${text}`;
  const previewed = text.trim().length > 0 && previewedInput === inputKey;
  // A file whose every row is refused has nothing to apply.
  const usable = !!report && (['CREATE', 'UPDATE', 'UNCHANGED'] as const).some((s) => report.counts[s] > 0);
  const canApply = previewed && usable;

  const run = async (apply: boolean) => {
    if (!text.trim()) return;
    if (apply && !(await confirm({ message: m.confirmApply, confirmLabel: m.apply }))) return;
    setBusy(true);
    setError(null);
    setUndone(null);
    try {
      const res = await fetch('/api/admin/import/marketing-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: translateColumn(columns.mapped(), 'stage', stageWords), apply, authoritative, ...(ownerId ? { ownerId } : {}), ...(defaultStage ? { defaultStage } : {}) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReport(null);
        const code = typeof d.code === 'string' ? d.code : res.status === 429 ? 'rate_limited' : 'generic';
        const known = m.errors[code as keyof typeof m.errors];
        setError(
          known
            ? known.replace('{n}', String(d.maxRows ?? ''))
            : adminFailure(res, d, t, { fallback: m.errors.generic }),
        );
        return;
      }
      setReport(d as Report);
      const unknown = unknownStageWords((d as Report).rows.map((r) => r.reason));
      setListWords((prev) => [...prev, ...unknown.filter((w) => !prev.some((p) => wordKey(p) === wordKey(w)))]);
      setShowAll(false);
      // A preview unlocks apply for exactly this input; an apply spends it, so a
      // second apply is preceded by the re-check preview the guide asks for.
      setPreviewedInput(apply ? null : inputKey);
    } catch {
      setError(m.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  const attention = useMemo(
    () => (report ? report.rows.filter((r) => r.status === 'ERROR' || r.status === 'SKIP' || r.reason) : []),
    [report],
  );
  const shown = report ? (showAll ? report.rows : attention) : [];

  return (
    <div className="space-y-3" data-testid="marketing-import">
      <p className="text-xs text-gray-500 dark:text-gray-400">{m.hint}</p>

      <div>
        <label htmlFor="marketing-import-file" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          {m.file}
        </label>
        <ImportFileInput id="marketing-import-file" testId="marketing-import-file" onText={(next) => {
          setText(next);
          setStageWords({});
          setListWords([]);
        }} />
      </div>

      <div>
        <label htmlFor="marketing-import-text" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          {m.paste}
        </label>
        <textarea
          id="marketing-import-text"
          data-testid="marketing-import-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder={'name,country,vat_id,external_id,stage,contact_email\nNordlicht Handel GmbH,DE,DE811234567,5f00…,LEAD_QUALIFIED,lena@nordlicht.example'}
          className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono"
        />
      </div>

      <ColumnMapping state={columns} columns={MARKETING_IMPORT_COLUMNS} labels={t.importFile.accountFields} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="marketing-import-owner" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            {m.owner}
          </label>
          <select
            id="marketing-import-owner"
            data-testid="marketing-import-owner"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="">{m.ownerSelf}</option>
            {owners
              .filter((o) => o.id !== selfId)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.fullName}
                </option>
              ))}
          </select>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{m.ownerHint}</p>
        </div>
        <div>
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              data-testid="marketing-import-authoritative"
              checked={authoritative}
              onChange={(e) => setAuthoritative(e.target.checked)}
              className="mt-0.5"
            />
            <span>{m.authoritative}</span>
          </label>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{m.authoritativeHint}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          loading={busy}
          disabled={!text.trim() || columns.missing.length > 0}
          onClick={() => run(false)}
          data-testid="marketing-import-preview"
        >
          {m.preview}
        </Button>
        <Button type="button" loading={busy} disabled={!canApply} onClick={() => run(true)} data-testid="marketing-import-apply">
          {m.apply}
        </Button>
        {!canApply && text.trim() && (
          <span className="text-xs text-gray-500 dark:text-gray-400" data-testid="marketing-import-apply-note">
            {previewed ? m.nothingToApply : m.applyNeedsPreview}
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400" data-testid="marketing-import-error">
          {error}
        </p>
      )}

      {undone && <p role="status" className="text-sm text-green-700 dark:text-green-400" data-testid="marketing-import-undone">{undone}</p>}

      {report && (
        <div className="space-y-2" data-testid="marketing-import-report" data-dry-run={report.dryRun ? 'true' : 'false'}>
          <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
            {report.dryRun ? m.summaryPreview : m.summaryApplied} · {m.total.replace('{n}', String(report.total))}
          </p>
          <ul className="flex flex-wrap gap-2 text-xs">
            {STATUSES.map((s) => (
              <li
                key={s}
                data-testid={`marketing-import-count-${s}`}
                data-count={report.counts[s] ?? 0}
                className="rounded-full border border-gray-200 dark:border-gray-700 px-2 py-0.5"
              >
                <span className={`font-medium ${STATUS_CLASS[s]}`}>{m.status[s]}</span> {report.counts[s] ?? 0}
              </li>
            ))}
          </ul>
          {report.owner && (
            <p className="text-xs text-gray-600 dark:text-gray-400" data-testid="marketing-import-owner-used" data-owner-id={report.owner.id}>
              {m.ownerUsed.replace(
                '{name}',
                owners.find((o) => o.id === report.owner?.id)?.fullName ?? report.owner.email,
              )}
            </p>
          )}
          {/* The cutover numbers: only for a file that brings ids or trials. */}
          {report.metrics && report.metrics.withExternalId + report.metrics.trials > 0 && (
            <p className="text-xs text-gray-600 dark:text-gray-400" data-testid="marketing-import-metrics">
              {m.metrics
                .replace('{a}', String(report.metrics.accounts))
                .replace('{m}', String(report.metrics.matched))
                .replace('{x}', String(report.metrics.withExternalId))
                .replace('{t}', String(report.metrics.trials))
                .replace('{tf}', String(report.metrics.trialEnd.file))
                .replace('{tk}', String(report.metrics.trialEnd.kept))
                .replace('{td}', String(report.metrics.trialEnd.default))
                .replace('{tm}', String(report.metrics.trialEnd.missing))}
            </p>
          )}
          {!report.dryRun && <p className="text-xs text-gray-600 dark:text-gray-400">{m.recheck}</p>}

          {!report.dryRun && (report.metrics?.accounts ?? 0) > 0 && (
            <nav aria-label={t.peopleImport.nextTitle} className="flex flex-wrap items-center gap-x-4" data-testid="marketing-import-next">
              {(report.metrics?.leads ?? 0) > 0 && (
                <Link href="/admin/candidates" className="inline-flex min-h-[44px] items-center text-sm text-blue-600 hover:underline dark:text-blue-400">{m.nextLeads}</Link>
              )}
              <Link href="/admin/companies" className="inline-flex min-h-[44px] items-center text-sm text-blue-600 hover:underline dark:text-blue-400">{m.nextCompanies}</Link>
            </nav>
          )}
          {!!report.createdIds?.length && <TagImported key={report.createdIds[0]} ids={report.createdIds} />}
          {!report.dryRun && !!report.createdCompanyIds?.length && (
            <May permission="user.erase">
              <UndoImport
                companies
                key={report.createdCompanyIds[0]}
                ids={report.createdCompanyIds}
                onUndone={({ removed, kept }) => {
                  setReport(null);
                  setUndone([interpolate(m.undo.done, { r: String(removed) }), kept > 0 && interpolate(t.peopleImport.undoKept, { k: String(kept) })].filter(Boolean).join(' '));
                }}
              />
            </May>
          )}

          {report.dryRun && (report.metrics?.withoutStage ?? 0) > 0 && report.stageLabels && (
            <div className="rounded-lg border border-amber-300 p-3 dark:border-amber-700">
              <label className="block">
                <span className="block text-sm font-medium text-gray-800 dark:text-gray-200">{m.noStage.replace('{n}', String(report.metrics?.withoutStage))}</span>
                <span className="block text-xs text-gray-600 dark:text-gray-400">{m.noStageHint}</span>
                <select
                  value={defaultStage}
                  onChange={(e) => setDefaultStage(e.target.value)}
                  data-testid="marketing-import-default-stage"
                  className="mt-2 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm sm:max-w-sm dark:border-gray-700 dark:bg-gray-900"
                >
                  <option value="">{m.stageWordNone}</option>
                  {Object.entries(report.stageLabels).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
              </label>
              {!previewed && listWords.length === 0 && (
                <Button type="button" variant="outline" className="mt-3" loading={busy} onClick={() => run(false)} data-testid="marketing-import-default-stage-preview">
                  {m.preview}
                </Button>
              )}
            </div>
          )}

          {listWords.length > 0 && report.stageLabels && (
            <fieldset className="rounded-lg border border-amber-300 p-3 dark:border-amber-700" data-testid="marketing-import-stage-words">
              <legend className="px-1 text-sm font-medium text-gray-800 dark:text-gray-200">{m.stageWords}</legend>
              <p className="text-xs text-gray-600 dark:text-gray-400">{m.stageWordsHint}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {listWords.map((word, i) => {
                  const chosen = stageWords[wordKey(word)];
                  return (
                    <label key={wordKey(word)} className="block min-w-0">
                      <span className="block break-words text-xs text-gray-600 dark:text-gray-400">{word}</span>
                      <select
                        value={chosen === undefined ? 'open' : `to:${chosen}`}
                        onChange={(e) => {
                          const value = e.target.value;
                          setStageWords(({ [wordKey(word)]: _before, ...rest }) =>
                            value === 'open' ? rest : { ...rest, [wordKey(word)]: value.slice('to:'.length) },
                          );
                        }}
                        data-testid={`marketing-import-stage-word-${i}`}
                        className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900"
                      >
                        <option value="open">{m.stageWordOpen}</option>
                        {Object.entries(report.stageLabels ?? {}).map(([key, label]) => (
                          <option key={key} value={`to:${key}`}>
                            {label}
                          </option>
                        ))}
                        <option value="to:">{m.stageWordNone}</option>
                      </select>
                    </label>
                  );
                })}
              </div>
              {!previewed && (
                <Button type="button" variant="outline" className="mt-3" loading={busy} onClick={() => run(false)} data-testid="marketing-import-stage-words-preview">
                  {m.preview}
                </Button>
              )}
            </fieldset>
          )}

          <div className="flex gap-2 text-xs">
            <button
              type="button"
              aria-pressed={!showAll}
              onClick={() => setShowAll(false)}
              className={`rounded px-2 py-0.5 ${!showAll ? 'bg-gray-100 dark:bg-gray-800 font-medium' : ''}`}
            >
              {m.attention} ({attention.length})
            </button>
            <button
              type="button"
              aria-pressed={showAll}
              onClick={() => setShowAll(true)}
              className={`rounded px-2 py-0.5 ${showAll ? 'bg-gray-100 dark:bg-gray-800 font-medium' : ''}`}
            >
              {m.allRows} ({report.rows.length})
            </button>
          </div>

          {shown.length > 0 && (
            <div className="max-h-80 overflow-auto border border-gray-100 dark:border-gray-800 rounded-lg">
              <table className="w-full text-xs" data-testid="marketing-import-rows">
                <thead className="text-left text-gray-500 dark:text-gray-400">
                  <tr>
                    <th scope="col" className="px-2 py-1 font-medium">{m.colRow}</th>
                    <th scope="col" className="px-2 py-1 font-medium">{m.colStatus}</th>
                    <th scope="col" className="px-2 py-1 font-medium">{m.colAccount}</th>
                    <th scope="col" className="px-2 py-1 font-medium">{m.colNote}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.row} data-testid={`marketing-import-row-${r.row}`} data-status={r.status} className="border-t border-gray-50 dark:border-gray-800 align-top">
                      <td className="px-2 py-1 text-gray-500">{r.row}</td>
                      <td className={`px-2 py-1 font-medium whitespace-nowrap ${STATUS_CLASS[r.status]}`}>{m.status[r.status] ?? r.status}</td>
                      <td className="px-2 py-1 text-gray-800 dark:text-gray-200 break-words">{r.name ?? r.key}</td>
                      <td className="px-2 py-1 text-gray-600 dark:text-gray-400 break-words">
                        {r.reason ? importReasonText(r.reason, t.importReasons, show) : r.changed ? importFieldLabels(r.changed, words) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
