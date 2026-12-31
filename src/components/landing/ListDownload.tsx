'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';

// The list as a workbook, made in the browser: the empty table first, because
// the import reads the first sheet, and what goes into each column behind it.

export function ListDownload({ file, title, headers, guide, guideName, labels }: {
  file: string;
  title: string;
  headers: readonly string[];
  guide: readonly (readonly string[])[];
  guideName: string;
  labels: { download: string; failed: string };
}) {
  const [failed, setFailed] = useState(false);

  async function download() {
    setFailed(false);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.utils.book_new();
      const list = XLSX.utils.aoa_to_sheet([[...headers]]);
      list['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 4) }));
      list['!autofilter'] = { ref: list['!ref']! };
      XLSX.utils.book_append_sheet(book, list, title.slice(0, 31));
      const how = XLSX.utils.aoa_to_sheet(guide.map((row) => [...row]));
      how['!cols'] = [0, 1, 2].map((i) => ({ wch: Math.max(...guide.map((row) => row[i].length)) + 2 }));
      XLSX.utils.book_append_sheet(book, how, guideName.slice(0, 31));
      XLSX.writeFile(book, `${file}.xlsx`);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div>
      <button type="button" onClick={() => void download()} className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-blue-700 sm:w-auto" data-testid="template-download">
        <Download className="h-4 w-4" aria-hidden="true" /> {labels.download}
      </button>
      <p role="status" className="mt-3 min-h-6 text-center text-sm text-gray-600">{failed ? labels.failed : ''}</p>
    </div>
  );
}
