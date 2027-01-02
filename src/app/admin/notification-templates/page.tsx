'use client';

import { useListState } from '@/lib/useListState';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { useT, useLocale } from '@/i18n/client';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { locales, type Locale, localeNames } from '@/i18n/config';
import type { EmailGroupId } from '@/lib/emailGroups';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { matchesSearch } from '@/lib/searchText';
import { useFormInView } from '@/lib/useFormInView';
import { sendRequest } from '@/lib/sendRequest';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useBasedSave } from '@/hooks/useBasedSave';

// The notification template editor (#1719, data #1718, docs/notification-templates.md).
//
// Every event whose mail can be edited, per language: a subject and a body,
// the merge tags the event carries, a live preview rendered by the SAME
// function that sends the real mail (POST …/preview → renderNotificationEmail),
// a test send to the admin's own address, and a reset to the shipped default.
// The preview is shown in a fully sandboxed iframe (no allow-* token) — the
// body is admin-written and was only ever trusted after the server sanitised it.

type LocaleState = {
  overridden: boolean;
  subject: string | null;
  body: string | null;
  defaultSubject: string;
  defaultBody: string;
  updatedAt: string | null;
  updatedBy: string | null;
  base?: string;
};
type EventRow = { key: string; unused: boolean; plain: boolean; tags: string[]; locales: Record<Locale, LocaleState> };
type Group = { group: EmailGroupId; events: EventRow[] };

export default function NotificationTemplatesPage() {
  const t = useT();
  const confirm = useConfirm();
  const saveBased = useBasedSave();
  const n = t.notificationTemplates;
  const uiLocale = useLocale();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { values: { q: filter }, set: setList } = useListState({ q: '' });
  const [selected, setSelected] = useState<string | null>(null);
  const [lang, setLang] = useState<Locale>(uiLocale);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const got = await loadJson<{ groups: Group[] }>('/api/admin/notification-templates');
    if (got.state !== 'ok') { setFailed(true); return; }
    setGroups(got.data.groups);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const editor = useFormInView(selected);
  const event = useMemo(() => groups?.flatMap((g) => g.events).find((e) => e.key === selected) ?? null, [groups, selected]);
  const state = event?.locales[lang] ?? null;

  // Load the editor fields whenever the event, the language or the stored copy
  // changes (a save or a reset reloads the list, and the fields follow it).
  useEffect(() => {
    if (!state) return;
    setSubject(state.subject ?? state.defaultSubject);
    setBody(state.body ?? state.defaultBody);
  }, [state]);
  const dirty = !!state && !busy && (subject !== (state.subject ?? state.defaultSubject) || body !== (state.body ?? state.defaultBody));
  useUnsavedChanges(dirty);
  // Another event or language replaces the fields: what was typed here goes with them.
  const leaveText = async () => !dirty || confirm({ message: t.common.unsavedDiscard, confirmLabel: t.common.unsavedDiscardAction, danger: true });
  // A status line belongs to the event and language it was about — not to the
  // list reload that follows a save, which must not wipe "Saved." again.
  useEffect(() => {
    setMessage(null);
  }, [selected, lang]);

  // Live preview, debounced; the server renders it with the real renderer.
  useEffect(() => {
    if (!event || event.unused) return;
    const id = setTimeout(async () => {
      const res = await fetch('/api/admin/notification-templates/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventKey: event.key, locale: lang, subject, body }),
      }).catch(() => null);
      if (res?.ok) setPreview(await res.json());
    }, 400);
    return () => clearTimeout(id);
  }, [event, lang, subject, body]);

  const reset = async () => {
    if (!(await confirm({ message: n.resetConfirm, confirmLabel: n.reset, danger: true }))) return;
    await write('DELETE');
  };

  const write = async (method: 'PUT' | 'DELETE') => {
    if (!event) return;
    setBusy(true);
    setMessage(null);
    try {
      const q = new URLSearchParams({ eventKey: event.key, locale: lang });
      const res =
        method === 'PUT'
          ? await saveBased('/api/admin/notification-templates', { eventKey: event.key, locale: lang, subject, body }, state?.base)
          : await sendRequest(`/api/admin/notification-templates?${q}`, { method: 'DELETE' });
      if (!res) return;
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setMessage(d?.code ? (n.refusals as Record<string, string>)[d.code] ?? n.failed : n.failed);
        return;
      }
      setMessage(method === 'PUT' ? n.saved : n.resetDone);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    if (!event) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await sendRequest('/api/admin/notification-templates/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventKey: event.key, locale: lang, subject, body }),
      });
      const d = await res.json().catch(() => null);
      setMessage(res.ok && d?.ok ? n.testSent : n.testFailed);
    } finally {
      setBusy(false);
    }
  };

  const insertTag = (tag: string) => {
    const el = bodyRef.current;
    const token = `{{${tag}}}`;
    if (!el) return setBody((b) => b + token);
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
  };

  const label = (e: EventRow) => e.locales[uiLocale]?.defaultSubject || e.key;
  // Matches the sentence on screen, the text it was changed to, and the group's name.
  const needle = filter.trim();
  const shownGroups = (groups ?? [])
    .map((g) => {
      const name = (t.emailGroups as Record<string, { name: string }>)[g.group]?.name ?? '';
      const hit = (text: string | null | undefined) => matchesSearch(needle, [text]);
      return { ...g, events: !needle || hit(name) ? g.events : g.events.filter((e) => hit(label(e)) || hit(e.locales[uiLocale]?.subject)) };
    })
    .filter((g) => g.events.length > 0);
  useFilterAnnouncement(groups && needle ? resultCountMessage(t.a11y, shownGroups.reduce((sum, g) => sum + g.events.length, 0)) : null);
  const anyOverride = (e: EventRow) => locales.some((l) => e.locales[l].overridden);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{n.title}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">{n.subtitle}</p>
      </div>

      {/* The list is longer than the editor: it scrolls by itself, so the chosen e-mail stays beside its name. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <CardHeader>
            <CardTitle>{n.events}</CardTitle>
          </CardHeader>
          {failed ? (
            <LoadErrorLine onRetry={() => void load()} />
          ) : !groups ? (
            <p className="text-sm text-gray-500">{n.loading}</p>
          ) : (
            <>
            <input
              type="search"
              value={filter}
              onChange={(e) => setList({ q: e.target.value })}
              placeholder={n.search}
              aria-label={n.search}
              data-testid="templates-search"
              className="mb-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800"
            />
            {shownGroups.length === 0 && <NoMatches onClear={() => setList({ q: '' })} />}
            {/* Scrolls on its own, so the editor stays in reach: beside it, or right below on a phone. */}
            <div className="max-h-[45vh] space-y-4 overflow-y-auto lg:max-h-[70vh]" data-testid="templates-list">
              {shownGroups.map((g) => (
                <div key={g.group}>
                  <h3 className="mb-1 text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">
                    {(t.emailGroups as Record<string, { name: string }>)[g.group]?.name ?? g.group}
                  </h3>
                  <ul className="space-y-1">
                    {g.events.map((e) => (
                      <li key={e.key}>
                        <button
                          type="button"
                          onClick={async () => { if (e.key === selected || await leaveText()) setSelected(e.key); }}
                          aria-pressed={selected === e.key}
                          data-testid={`template-event-${e.key}`}
                          className={`w-full rounded-lg px-2 py-1 text-left text-sm ${selected === e.key ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50 dark:hover:bg-gray-800'}`}
                        >
                          {label(e)}
                          {anyOverride(e) && (
                            <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">{n.customized}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            </>
          )}
        </Card>

        <div ref={editor} className="min-w-0 scroll-mt-20">
        <Card>
          {!event || !state ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{n.pickEvent}</p>
          ) : (
            <div className="space-y-4" data-testid="template-editor">
              <CardHeader>
                <CardTitle>{label(event)}</CardTitle>
                <CardDescription>
                  {state.overridden && state.updatedAt ? (
                    <span data-testid="template-overridden">
                      {fillTemplate(n.changedBy, {
                        who: state.updatedBy ?? n.someone,
                        when: <RelativeTime date={state.updatedAt} locale={uiLocale} />,
                      })}
                    </span>
                  ) : event.plain ? (
                    n.usingDefaultPlain
                  ) : (
                    n.usingDefault
                  )}
                </CardDescription>
              </CardHeader>
              <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label={n.language}>
                {locales.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={lang === l}
                    onClick={async () => { if (l === lang || await leaveText()) setLang(l); }}
                    data-testid={`template-lang-${l}`}
                    className={`rounded-lg border px-3 py-1 ${lang === l ? 'border-blue-600 bg-blue-50 text-blue-700 font-medium' : 'border-gray-300 text-gray-700'}`}
                  >
                    {localeNames[l]}
                    {event.locales[l].overridden ? ' •' : ''}
                  </button>
                ))}
              </div>
              {event.unused && (
                <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" data-testid="template-unused">
                  {n.unused}
                </p>
              )}
              <Input id="template-subject" label={n.subject} value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="template-subject" maxLength={255} readOnly={event.unused} disabled={busy} />
              <label htmlFor="template-body" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                {n.body}
              </label>
              <Textarea
                id="template-body"
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={8}
                readOnly={event.unused}
                // Closed while a save runs: the answer reloads the fields, so a word typed in between would vanish.
                disabled={busy}
                data-testid="template-body"
              />
              {!event.unused && (
              <div className="text-sm">
                <div className="mb-1 text-xs text-gray-500 dark:text-gray-400">{n.tags}</div>
                <div className="flex flex-wrap gap-1" data-testid="template-tags">
                  {event.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertTag(tag)}
                      disabled={busy}
                      className="rounded border border-gray-300 px-1.5 py-0.5 font-mono text-xs dark:border-gray-600"
                      data-testid={`template-tag-${tag}`}
                    >
                      {`{{${tag}}}`}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{n.htmlNote}</p>
              </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {!event.unused && (
                  <>
                <Button type="button" loading={busy} onClick={() => write('PUT')} data-testid="template-save">
                  {n.save}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={sendTest} data-testid="template-test">
                  {n.sendTest}
                </Button>
                  </>
                )}
                <Button type="button" variant="outline" disabled={busy || !state.overridden} onClick={reset} data-testid="template-reset">
                  {n.reset}
                </Button>
                {message && (
                  <span role="status" className="text-sm text-gray-600 dark:text-gray-300" data-testid="template-message">
                    {message}
                  </span>
                )}
              </div>
              <div>
                {!event.unused && <div className="mb-1 text-xs font-medium text-gray-500 dark:text-gray-400">{n.preview}</div>}
                {preview && !event.unused && (
                  <>
                    <p className="mb-2 text-sm" data-testid="template-preview-subject">
                      <span className="text-gray-500">{n.subject}: </span>
                      {preview.subject}
                    </p>
                    <iframe
                      title={n.preview}
                      srcDoc={preview.html}
                      // Fully sandboxed: no allow-* token, so the document has an
                      // opaque origin and runs no script, form or navigation.
                      sandbox=""
                      className="h-96 w-full rounded-lg border border-gray-200 bg-white dark:border-gray-700"
                      data-testid="template-preview"
                    />
                  </>
                )}
              </div>
            </div>
          )}
        </Card>
        </div>
      </div>
    </div>
  );
}
