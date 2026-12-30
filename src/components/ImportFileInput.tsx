'use client';

import { useState } from 'react';
import { FileField } from '@/components/ui/FileField';
import { useT } from '@/i18n/client';
import { ImportFileError, readImportFile } from '@/lib/importFile';

/** What `<input type="file">` offers on every import screen. */
export const IMPORT_FILE_ACCEPT =
  '.xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values,text/plain';

/** The file picker of an import screen (#4371): hands over the file's text, whatever wrote it, or says why it cannot. */
export function ImportFileInput({ onText, label, id, testId }: {
  onText: (text: string) => void;
  /** Its name when no visible <label htmlFor> points at `id`. */
  label?: string;
  id?: string;
  testId: string;
}) {
  const t = useT();
  const f = t.importFile;
  const [status, setStatus] = useState<{ text: string; error: boolean; quiet?: boolean } | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setStatus(null);
    setFileName(null);
    try {
      const { text, sheet } = await readImportFile(file);
      onText(text);
      setFileName(file.name);
      const loaded = f.loaded.replace('{name}', file.name);
      setStatus({ text: sheet ? `${loaded} · ${f.sheet.replace('{sheet}', sheet)}` : loaded, error: false, quiet: !sheet });
    } catch (error) {
      setStatus({ text: f.errors[error instanceof ImportFileError ? error.code : 'unreadable'], error: true });
    }
  };

  return (
    <div>
      <FileField
        id={id ?? testId}
        accept={IMPORT_FILE_ACCEPT}
        chooseLabel={t.common.chooseFile}
        noneLabel={t.common.noFileChosen}
        fileName={fileName}
        aria-label={label}
        data-testid={testId}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          // The same file, corrected and picked again, has to load again.
          e.target.value = '';
        }}
      />
      {status && (
        <p role={status.error ? 'alert' : 'status'} data-testid={`${testId}-status`} className={`mt-1 text-xs ${status.quiet ? 'sr-only' : ''} ${status.error ? 'text-red-700 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
          {status.text}
        </p>
      )}
    </div>
  );
}
