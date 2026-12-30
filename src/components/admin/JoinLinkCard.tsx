'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useT } from '@/i18n/client';
import { copyToClipboard } from '@/lib/clipboard';
import { loadJson } from '@/lib/loadJson';
import { absoluteHere } from '@/lib/safeRedirect';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

type State = { link: { slug: string; on: boolean; approval: boolean; blocked: 'sso' | 'eligibility' | null } | null; canEdit: boolean };

/** The programme's sign-up link (docs/join-link.md). Renders nothing where an organization cannot have one. */
export function JoinLinkCard() {
  const J = useT().joinLink;
  const toast = useToast();
  const write = useAdminWrite();
  const [state, setState] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<State>('/api/admin/join-link');
    setFailed(got.state === 'failed');
    if (got.state === 'ok') setState(got.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (failed && !state) return <LoadErrorLine onRetry={() => void load()} testId="join-link-error" />;
  if (!state?.link) return null;
  const { slug, on, approval, blocked } = state.link;
  const url = absoluteHere(`/join/${slug}`);
  const open = on && !blocked;

  const save = async (settings: Record<string, string>) => {
    setBusy(true);
    try {
      const res = await write('/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
      if (res.ok) {
        await load();
        toast(J.saved, 'success');
      }
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!(await copyToClipboard(url))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadQr = async () => {
    try {
      const { default: QRCode } = await import('qrcode');
      const a = document.createElement('a');
      a.href = await QRCode.toDataURL(url, { margin: 4, width: 1024 });
      a.download = `qr-${slug}.png`;
      a.click();
    } catch {
      toast(J.qrFailed, 'error');
    }
  };

  return (
    <Card className="mb-6" id="join-link" data-testid="join-link-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Link2 className="h-5 w-5 text-blue-600" aria-hidden="true" />
          <CardTitle>{J.title}</CardTitle>
        </div>
      </CardHeader>
      <p className="max-w-3xl text-sm text-gray-600 dark:text-gray-400">{J.body}</p>
      {open ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            readOnly
            value={url}
            aria-label={J.title}
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 basis-64 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
            data-testid="join-link-url"
          />
          <Button type="button" size="sm" onClick={() => void copy()} data-testid="join-link-copy">{copied ? J.copied : J.copy}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void downloadQr()} data-testid="join-link-qr">{J.qr}</Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-gray-700 dark:text-gray-300" data-testid="join-link-closed">{blocked ? J[blocked] : J.off}</p>
      )}
      {!blocked && (state.canEdit ? (
        <div className="mt-4 space-y-3">
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={approval}
              disabled={busy}
              onChange={(e) => void save({ selfRegistration: e.target.checked ? 'manual' : 'auto' })}
              data-testid="join-link-approval"
            />
            <span>
              {J.approval}
              <span className="block text-xs text-gray-500 dark:text-gray-400">{J.approvalHint}</span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <Button type="button" size="sm" variant={on ? 'outline' : 'primary'} loading={busy} onClick={() => void save({ joinLink: on ? 'false' : 'true' })} data-testid="join-link-toggle">
              {on ? J.turnOff : J.turnOn}
            </Button>
            {on && <Link href="/admin/users" className="text-sm text-blue-600 hover:underline">{J.users}</Link>}
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-gray-500">{J.readOnly}</p>
      ))}
    </Card>
  );
}
