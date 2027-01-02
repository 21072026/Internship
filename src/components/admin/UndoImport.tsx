'use client';

import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { adminFailure } from '@/lib/adminFailure';
import { interpolate } from '@/lib/interpolate';
import { sendRequest } from '@/lib/sendRequest';
import { useT } from '@/i18n/client';

// The most the route takes at a time.
const PART = 25;

/** The wrong file: takes back whoever the import created and nobody has worked with since. */
export function UndoImport({ ids, onUndone, companies = false }: {
  ids: string[];
  onUndone: (result: { removed: number; kept: number }) => void;
  /** The ids are companies of a marketing import; their leads go with them. */
  companies?: boolean;
}) {
  const t = useT();
  const s = { undoAction: t.peopleImport.undoAction, ...(companies ? t.peopleImport.marketingImport.undo : { hint: t.peopleImport.undoHint, confirm: t.peopleImport.undoConfirm }) };
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [rest, setRest] = useState(ids);
  const [sum, setSum] = useState({ removed: 0, kept: 0 });
  const [error, setError] = useState('');

  async function undo() {
    if (!(await confirm({ message: interpolate(s.confirm, { n: String(rest.length) }), confirmLabel: s.undoAction, danger: true }))) return;
    setBusy(true);
    setError('');
    let left = rest;
    const total = { ...sum };
    while (left.length > 0) {
      const res = await sendRequest(companies ? '/api/admin/import/marketing-accounts/undo' : '/api/admin/import/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: left.slice(0, PART) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(adminFailure(res, d, t));
        break;
      }
      total.removed += d.removed ?? 0;
      total.kept += d.kept ?? 0;
      left = left.slice(PART);
    }
    setRest(left);
    setSum(total);
    setBusy(false);
    if (left.length === 0) onUndone(total);
  }

  return (
    <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
      <p className="text-sm text-gray-600 dark:text-gray-400">{s.hint}</p>
      <Button type="button" size="sm" variant="outline" className="mt-2" loading={busy} onClick={() => void undo()} data-testid="import-undo">
        <Undo2 className="h-4 w-4" aria-hidden="true" />{s.undoAction}
      </Button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}
