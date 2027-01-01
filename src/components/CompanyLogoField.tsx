'use client';

import { useRef, useState } from 'react';
import { Building2, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { fitImage } from '@/lib/fitImage';
import { apiFailure } from '@/lib/apiFailure';
import { shownLogoUrl } from '@/lib/logoUrl';
import { sendRequest } from '@/lib/sendRequest';

// Upload, replace or remove a company's logo (#4558). It saves itself: the form
// around it holds text fields and is sent on its own button.
export function CompanyLogoField({ companyId, initialLogoUrl }: { companyId: string; initialLogoUrl?: string | null }) {
  const t = useT();
  const c = t.companyLogo;
  const confirm = useConfirm();
  const [stored, setStored] = useState<string | null>(initialLogoUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const shown = shownLogoUrl(stored);

  async function send(init: RequestInit) {
    setBusy(true);
    setError('');
    try {
      const res = await sendRequest(`/api/companies/${companyId}/logo`, init);
      const body = await res.json().catch(() => null);
      if (!res.ok) setError(apiFailure(res, body, t));
      else setStored(body?.logoUrl ?? null);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function remove() {
    if (await confirm({ message: c.removeQuestion, confirmLabel: c.remove, danger: true })) await send({ method: 'DELETE' });
  }

  async function upload(file: File) {
    setBusy(true);
    const body = new FormData();
    body.append('file', await fitImage(file, { side: 800 }));
    await send({ method: 'POST', body });
  }

  return (
    <div data-testid="company-logo-field">
      <p className="mb-1.5 text-sm font-medium text-gray-700">{c.label}</p>
      <div className="flex items-center gap-4">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- an uploaded file, not a local asset
          <img src={shown} alt={c.label} className="h-16 w-16 flex-shrink-0 rounded-lg border border-gray-200 bg-white object-contain" data-testid="company-logo-image" />
        ) : (
          <span className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-lg border border-dashed border-gray-300 text-gray-400">
            <Building2 className="h-7 w-7" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label={c.upload}
              data-testid="company-logo-file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
              }}
            />
            <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => fileRef.current?.click()} data-testid="company-logo-upload">
              <Upload className="mr-1 h-4 w-4" aria-hidden="true" />
              {shown ? c.replace : c.upload}
            </Button>
            {stored && (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()} data-testid="company-logo-remove">
                <Trash2 className="mr-1 h-4 w-4" aria-hidden="true" />
                {c.remove}
              </Button>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500">{c.hint}</p>
        </div>
      </div>
      {stored && !shown && <p className="mt-2 text-xs text-amber-800" data-testid="company-logo-external">{c.external}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-600" data-testid="company-logo-error">{error}</p>}
    </div>
  );
}
