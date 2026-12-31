'use client';

import { useState } from 'react';
import { Copy, Printer } from 'lucide-react';

// Print the sheet, or put it on the clipboard as HTML: a word processor then
// pastes tables and headings, a plain text field gets the text.

const button = 'inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-2 rounded-xl px-6 py-3 font-semibold transition-colors';

export function TemplateActions({ sheetId, labels }: { sheetId: string; labels: { print: string; copy: string; copied: string; copyFailed: string } }) {
  const [said, setSaid] = useState<'copied' | 'failed' | null>(null);

  async function copy() {
    const sheet = document.getElementById(sheetId);
    if (!sheet) return;
    try {
      // Without the page's classes a pasted table has no lines.
      const clone = sheet.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('*').forEach((node) => node.removeAttribute('class'));
      clone.querySelectorAll('table').forEach((table) => { table.setAttribute('border', '1'); table.setAttribute('style', 'border-collapse:collapse;width:100%'); });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([clone.innerHTML], { type: 'text/html' }),
          'text/plain': new Blob([sheet.innerText], { type: 'text/plain' }),
        }),
      ]);
      setSaid('copied');
    } catch {
      setSaid('failed');
    }
  }

  return (
    <div>
      <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
        <button type="button" onClick={() => window.print()} className={`${button} bg-blue-600 text-white hover:bg-blue-700`} data-testid="template-print">
          <Printer className="h-4 w-4" aria-hidden="true" /> {labels.print}
        </button>
        <button type="button" onClick={() => void copy()} className={`${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`} data-testid="template-copy">
          <Copy className="h-4 w-4" aria-hidden="true" /> {labels.copy}
        </button>
      </div>
      <p role="status" className="mt-3 min-h-6 text-center text-sm text-gray-600">{said === 'copied' ? labels.copied : said === 'failed' ? labels.copyFailed : ''}</p>
    </div>
  );
}
