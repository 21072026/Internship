'use client';

import { useCallback, useRef, useState } from 'react';
import { MessageSquareQuote, X } from 'lucide-react';
import { useLocale, useT } from '@/i18n/client';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { matchesSearch } from '@/lib/searchText';
import { resolveMessageTemplateText, templatePreview, type MessageTemplateDto } from '@/lib/messageTemplates';

/**
 * Canned responses (#1871) beside a reply box: the message thread and the
 * support queue use the same pool. The caller places `panel` above its composer
 * and `toggle` below it, and puts the text it is handed into the box.
 *
 * The pool is fetched once, the first time somebody opens the picker — it is a
 * convenience most people never touch, and loading it with the page would put a
 * query on every open for nothing.
 */
export function useCannedReplies(onInsert: (text: string) => void) {
  const t = useT();
  const locale = useLocale();
  // `null` means "not fetched yet"; `[]` means "fetched, and empty".
  const [canned, setCanned] = useState<MessageTemplateDto[] | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [state, setState] = useState<LoadState>('loading');
  const askedRef = useRef(false);

  const load = useCallback(async () => {
    // Marked as asked before the answer, so a double-click cannot fire two loads.
    askedRef.current = true;
    setState('loading');
    const res = await loadJson<{ templates?: MessageTemplateDto[] }>('/api/message-templates');
    if (res.state === 'failed') { askedRef.current = false; setState('failed'); return; }
    setCanned(res.state === 'ok' ? (res.data.templates ?? []) : []);
    setState('ready');
  }, []);

  const insert = (tpl: MessageTemplateDto) => {
    // Resolved in the *writer's* locale: they are about to send this under their
    // own name, so they have to be able to read it (src/lib/messageTemplates.ts).
    onInsert(resolveMessageTemplateText(tpl, locale));
    setOpen(false);
    setQuery('');
    // Ranking only, and best-effort: a counter that missed a tick must never
    // cost anyone their reply, so the failure is swallowed.
    void fetch(`/api/message-templates/${tpl.id}/use`, { method: 'POST' }).catch(() => {});
    // Reflect the bump locally so the list keeps its most-used-first order
    // without a refetch.
    setCanned((prev) =>
      prev
        ? [...prev.map((c) => (c.id === tpl.id ? { ...c, useCount: c.useCount + 1 } : c))].sort(
            (a, b) => b.useCount - a.useCount
          )
        : prev
    );
  };

  const q = query.trim();
  const list = (canned ?? []).filter((tpl) => matchesSearch(q, [resolveMessageTemplateText(tpl, locale)]));
  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(q !== '' ? resultCountMessage(t.a11y, list.length) : null);

  const panel = open && (
    <div
      className="mb-2 rounded-lg border border-gray-200 bg-white p-2 dark:border-gray-700 dark:bg-gray-900"
      data-testid="canned-panel"
    >
      <div className="mb-2 flex items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t.messages.cannedSearch}
          placeholder={t.messages.cannedSearch}
          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
          data-testid="canned-search"
        />
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t.messages.cannedClose}
          className="shrink-0 text-gray-400 hover:text-gray-600"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {state === 'failed' ? (
        <LoadErrorLine onRetry={() => void load()} testId="canned-error" />
      ) : state === 'loading' ? (
        <p className="px-1 py-2 text-xs text-gray-400">{t.common.loading}</p>
      ) : list.length === 0 ? (
        <p className="px-1 py-2 text-xs text-gray-400" data-testid="canned-none">
          {t.messages.cannedNone}
        </p>
      ) : (
        <>
          <p className="mb-1.5 px-1 text-xs text-gray-400">{t.messages.cannedHint}</p>
          <ul className="max-h-52 overflow-y-auto">
            {list.map((tpl) => (
              <li key={tpl.id}>
                <button
                  type="button"
                  onClick={() => insert(tpl)}
                  title={resolveMessageTemplateText(tpl, locale)}
                  className="w-full rounded-md px-2 py-1.5 text-left text-xs text-gray-700 hover:bg-blue-50 dark:text-gray-200 dark:hover:bg-gray-800"
                  data-testid={`canned-template-${tpl.id}`}
                >
                  {templatePreview(resolveMessageTemplateText(tpl, locale))}
                  {tpl.personal && (
                    <span className="ml-1.5 text-gray-400">· {t.messages.cannedPersonal}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  const toggle = (
    <button
      type="button"
      onClick={() => { if (!open && !askedRef.current) void load(); setOpen(!open); }}
      aria-expanded={open}
      className="inline-flex shrink-0 items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700"
      data-testid="canned-toggle"
    >
      <MessageSquareQuote className="h-3.5 w-3.5" />
      {t.messages.canned}
    </button>
  );

  return { panel, toggle };
}

/** Appended, never replacing: what the writer already typed stays. */
export const withCannedText = (body: string, text: string) => (body ? `${body}\n\n${text}` : text);
