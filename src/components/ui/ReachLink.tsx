'use client';

import { Copy } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { copyToClipboard } from '@/lib/clipboard';
import { telHref } from '@/lib/telHref';
import { useT } from '@/i18n/client';

/**
 * Somebody's e-mail address or phone number: writes or calls with one click, and a
 * button copies it. `link={false}` where the screen has buttons of its own that also
 * log the contact; then it is text with the copy button.
 */
export function ReachLink({ kind, value, link = true, testId }: { kind: 'email' | 'phone'; value: string; link?: boolean; testId?: string }) {
  const t = useT();
  const toast = useToast();
  const href = link ? (kind === 'email' ? `mailto:${value}` : telHref(value)) : undefined;
  return (
    <span className="inline-flex max-w-full items-center gap-1" data-private>
      {href ? (
        <a href={href} className="min-w-0 break-words text-blue-600 hover:underline dark:text-blue-400" data-testid={testId}>{value}</a>
      ) : (
        <span className="min-w-0 break-words" data-testid={testId}>{value}</span>
      )}
      <button
        type="button"
        onClick={async () => {
          if (await copyToClipboard(value)) toast(t.common.copied);
          else toast(t.common.copyFailed, 'error');
        }}
        aria-label={`${t.common.copy}: ${value}`}
        title={t.common.copy}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-700 print:hidden dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200"
      >
        <Copy className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}
