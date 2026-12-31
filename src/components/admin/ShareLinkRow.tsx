'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { copyToClipboard } from '@/lib/clipboard';

/** A link an admin hands out: the address to select, copy, or download as a QR code. */
export function ShareLinkRow({ url, label, qrName, testId }: { url: string; label: string; qrName: string; testId: string }) {
  const J = useT().joinLink;
  const toast = useToast();
  const [copied, setCopied] = useState(false);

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
      a.download = `${qrName}.png`;
      a.click();
    } catch {
      toast(J.qrFailed, 'error');
    }
  };

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <input
        readOnly
        value={url}
        aria-label={label}
        onFocus={(e) => e.target.select()}
        className="min-w-0 flex-1 basis-64 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
        data-testid={`${testId}-url`}
      />
      <Button type="button" size="sm" onClick={() => void copy()} data-testid={`${testId}-copy`}>{copied ? J.copied : J.copy}</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => void downloadQr()} data-testid={`${testId}-qr`}>{J.qr}</Button>
    </div>
  );
}
