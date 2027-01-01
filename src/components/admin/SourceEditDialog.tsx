'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { adminFailure } from '@/lib/adminFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useT } from '@/i18n/client';

interface EditedSource {
  id: string;
  name: string;
  contactName: string | null;
  contactEmail: string | null;
}

/** Correct a source in place: deleting and adding it again would drop its people, keys and logins. */
export function SourceEditDialog({ source, onClose, onSaved }: { source: EditedSource; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);
  const [name, setName] = useState(source.name);
  const [contactName, setContactName] = useState(source.contactName ?? '');
  const [contactEmail, setContactEmail] = useState(source.contactEmail ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await sendRequest(`/api/admin/sources/${source.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, contactName, contactEmail }),
      });
      if (!res.ok) {
        setError(adminFailure(res, await res.json().catch(() => ({})), t));
        return;
      }
      onClose();
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="source-edit-title"
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl bg-white p-6 dark:bg-gray-900"
      >
        <h2 id="source-edit-title" className="mb-4 text-lg font-bold text-gray-900 dark:text-gray-100">{t.sources.edit}</h2>
        <form onSubmit={save} className="space-y-4">
          <Input id="source-edit-name" label={t.sources.name} value={name} onChange={(e) => setName(e.target.value)} required />
          <Input id="source-edit-contact" label={t.sources.contactName} value={contactName} onChange={(e) => setContactName(e.target.value)} />
          <Input id="source-edit-email" label={t.sources.contactEmail} type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>{t.common.cancel}</Button>
            <Button type="submit" loading={saving}>{t.common.save}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
