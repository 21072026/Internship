'use client';

import { useState } from 'react';
import { Eye, Upload } from 'lucide-react';
import { FileField } from '@/components/ui/FileField';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { sendRequest } from '@/lib/sendRequest';

// The card behind the "one row per person" CSV imports (attribute values, mentor
// limits): paste or pick a CSV, preview it (the same run without writes), then
// apply. The report lists every row that was not written, with its reason, so
// unmatched addresses are visible rather than silently dropped; with a
// `changeRow` label it also lists what each updated row changes.

type Status = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIP' | 'ERROR';

interface Report {
  dryRun: boolean;
  total: number;
  counts: Record<Status, number>;
  rows: { row: number; key: string; status: Status; reason?: string; changed?: string[] }[];
}

export interface PersonCsvImportLabels {
  title: string;
  hint: string;
  file: string;
  text: string;
  preview: string;
  apply: string;
  previewResult: string;
  applied: string;
  counts: string;
  issueRow: string;
  changeRow?: string;
  reasons: Record<string, string>;
  noEmailColumn: string;
  unknownColumn: string;
  duplicateColumn: string;
  tooManyRows: string;
  fileTooLarge: string;
}

interface Props {
  labels: PersonCsvImportLabels;
  endpoint: string;
  /** The refusal when the file has no column besides the e-mail one. */
  noColumn: { code: string; message: string };
  /** An example file: header line plus one row. */
  placeholder: string;
  /** Prefix of every data-testid on the card. */
  testId: string;
  className: string;
  onApplied: () => void;
}

export function PersonCsvImport({ labels: L, endpoint, noColumn, placeholder, testId, className, onApplied }: Props) {
  const t = useT();
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState<'' | 'preview' | 'apply'>('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<Report | null>(null);

  const messageFor = (body: { code?: string; column?: string; maxRows?: number }) => {
    const known: Record<string, string> = {
      no_email_column: L.noEmailColumn,
      unknown_column: L.unknownColumn.replace('{column}', body.column ?? ''),
      duplicate_column: L.duplicateColumn.replace('{column}', body.column ?? ''),
      [noColumn.code]: noColumn.message,
      too_many_rows: L.tooManyRows.replace('{n}', String(body.maxRows ?? '')),
      file_too_large: L.fileTooLarge,
    };
    return (body.code && known[body.code]) || t.common.error;
  };

  const run = async (apply: boolean) => {
    setBusy(apply ? 'apply' : 'preview');
    setError('');
    try {
      const res = await sendRequest(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, apply }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReport(null);
        setError(messageFor(body));
        return;
      }
      setReport(body);
      if (apply) onApplied();
    } finally {
      setBusy('');
    }
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setText(await file.text());
    setReport(null);
  };

  const issues = report?.rows.filter((r) => r.status === 'SKIP' || r.status === 'ERROR') ?? [];
  const changes = L.changeRow ? report?.rows.filter((r) => r.status === 'UPDATE') ?? [] : [];

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{L.title}</CardTitle>
        <CardDescription>{L.hint}</CardDescription>
      </CardHeader>
      <div className="space-y-3">
        <FileField
          id={`${testId}-file`}
          accept=".csv,text/csv,text/plain"
          chooseLabel={t.common.chooseFile}
          noneLabel={t.common.noFileChosen}
          fileName={fileName}
          onChange={(e) => void pickFile(e.target.files?.[0])}
          aria-label={L.file}
          data-testid={`${testId}-file`}
        />
        <textarea
          className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
          rows={6}
          placeholder={placeholder}
          aria-label={L.text}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setReport(null);
          }}
          data-testid={`${testId}-text`}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={!text.trim()} loading={busy === 'preview'} onClick={() => run(false)} data-testid={`${testId}-preview`}>
            <Eye className="mr-1 h-4 w-4" /> {L.preview}
          </Button>
          <Button type="button" disabled={!report?.dryRun} loading={busy === 'apply'} onClick={() => run(true)} data-testid={`${testId}-apply`}>
            <Upload className="mr-1 h-4 w-4" /> {L.apply}
          </Button>
        </div>
        {error && <p className="text-sm text-red-600" role="alert" data-testid={`${testId}-error`}>{error}</p>}
        {report && (
          <div className="space-y-2 text-sm text-gray-700 dark:text-gray-200" data-testid={`${testId}-report`}>
            <p className="font-medium">{report.dryRun ? L.previewResult : L.applied}</p>
            <p data-testid={`${testId}-counts`}>
              {L.counts
                .replace('{create}', String(report.counts.CREATE))
                .replace('{update}', String(report.counts.UPDATE))
                .replace('{unchanged}', String(report.counts.UNCHANGED))
                .replace('{skip}', String(report.counts.SKIP))
                .replace('{error}', String(report.counts.ERROR))}
            </p>
            {changes.length > 0 && (
              <ul className="max-h-60 space-y-0.5 overflow-auto text-xs" data-testid={`${testId}-changes`}>
                {changes.map((r) => (
                  <li key={r.row}>
                    {(L.changeRow ?? '').replace('{row}', String(r.row)).replace('{email}', r.key)}{' '}
                    <span className="font-mono text-gray-500">{(r.changed ?? []).join(', ')}</span>
                  </li>
                ))}
              </ul>
            )}
            {issues.length > 0 && (
              <ul className="max-h-60 space-y-0.5 overflow-auto text-xs" data-testid={`${testId}-issues`}>
                {issues.map((r) => (
                  <li key={r.row}>
                    {L.issueRow.replace('{row}', String(r.row)).replace('{email}', r.key || '—')}{' '}
                    <span className="text-gray-500">{(r.reason && L.reasons[r.reason]) || r.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
