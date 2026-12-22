'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useT } from '@/i18n/client';

/**
 * The enrolment step of two-factor sign-in, shared by the account page and the
 * /security-setup gate (#4206): scan the code, or open the app on this device,
 * or type the key. The QR is drawn in the browser; the secret is sent nowhere.
 */
export function TwoFactorEnrolment({
  secret,
  otpauth,
  code,
  onCodeChange,
  onConfirm,
  busy,
}: {
  secret: string;
  otpauth: string;
  code: string;
  onCodeChange: (code: string) => void;
  onConfirm: () => void;
  busy: boolean;
}) {
  const t = useT();
  const a = t.account;
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    // Loaded here, not with the page: few visits ever enrol. Without it the key
    // below still works, so a failure needs no message.
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(otpauth, { margin: 2, width: 200 }))
      .then((url) => { if (current) setQr(url); })
      .catch(() => {});
    return () => { current = false; };
  }, [otpauth]);

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (code) onConfirm();
      }}
    >
      <p className="text-sm text-gray-600 dark:text-gray-300">{a.twoFactorScan}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img src={qr} alt={a.twoFactorQrAlt} width={200} height={200} className="rounded-lg border border-gray-200" data-testid="two-factor-qr" />}
      <a href={otpauth} className="inline-block text-sm text-blue-600 hover:underline" data-testid="two-factor-app-link">
        {a.twoFactorOpenApp}
      </a>
      <div>
        <p className="text-xs text-gray-500">{a.twoFactorManual}</p>
        <code className="mt-1 block break-all rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800" data-testid="two-factor-secret">
          {secret}
        </code>
      </div>
      <Input
        label={a.twoFactorCode}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="123456"
        value={code}
        onChange={(e) => onCodeChange(e.target.value)}
      />
      <Button type="submit" loading={busy} disabled={!code}>{a.twoFactorConfirm}</Button>
    </form>
  );
}
