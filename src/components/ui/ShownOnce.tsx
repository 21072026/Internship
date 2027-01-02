'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { copyToClipboard } from '@/lib/clipboard';
import { useT } from '@/i18n/client';

/** A secret the server shows one time: what it is, the value, and a button that copies it whole. */
export function ShownOnce({ label, value, children, testId, boxRef }: {
  label: string;
  value: string;
  children?: React.ReactNode;
  testId?: string;
  boxRef?: React.Ref<HTMLDivElement>;
}) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => setState('idle'), [value]);

  return (
    <div ref={boxRef} role="status" data-testid={testId} className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
      <p>{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 basis-48 break-all" data-private>{value}</code>
        {/* It cannot be read again, so "copied" is said only when it is. */}
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid={testId ? `${testId}-copy` : undefined}
          onClick={async () => setState((await copyToClipboard(value)) ? 'copied' : 'failed')}
        >
          {state === 'copied' ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {state === 'copied' ? t.common.copied : t.common.copy}
        </Button>
      </div>
      {state === 'failed' && <p className="mt-1 text-red-700">{t.common.copyFailed}</p>}
      {children}
    </div>
  );
}
