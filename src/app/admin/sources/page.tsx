'use client';

import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Pencil, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { SaveMessage, type SaveResult } from '@/components/ui/SaveMessage';
import { Button } from '@/components/ui/Button';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { matchesSearch } from '@/lib/searchText';
import { adminFailure } from '@/lib/adminFailure';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { sendRequest } from '@/lib/sendRequest';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DeleteImpactLines, useDeleteImpact } from '@/components/DeleteImpact';
import { interpolate } from '@/lib/interpolate';
import { useListState } from '@/lib/useListState';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { SourceEditDialog } from '@/components/admin/SourceEditDialog';
import { May, useMay } from '@/lib/adminTierClient';

interface Source {
  id: string;
  name: string;
  contactName: string | null;
  contactEmail: string | null;
  logins: { id: string; fullName: string; email: string; isActive: boolean }[];
  mentees: number;
  hired: number;
  conversion: number;
}

export default function AdminSourcesPage() {
  const t = useT();
  const write = useAdminWrite();
  const mayWrite = useMay('user.write');
  const nf = useNumberFormat();
  const [sources, setSources] = useState<Source[]>([]);
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const newItem = useNewItem(!loading && !failed && sources.length === 0);
  const newLogin = useNewItem(false);
  const [error, setError] = useState<string | null>(null);
  const { values: { search, sort: order }, set } = useListState({ search: '', sort: '' });

  const load = useCallback(async () => {
    const got = await loadJson<{ sources?: Source[] }>('/api/admin/sources');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setSources(got.data.sources ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const [loginSourceId, setLoginSourceId] = useState('');
  const [loginName, setLoginName] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginMsg, setLoginMsg] = useState<SaveResult | null>(null);

  const addLogin = (source: Source) => {
    setLoginSourceId(source.id);
    setLoginName(source.contactName ?? '');
    setLoginEmail(source.contactEmail ?? '');
    setLoginMsg(null);
    newLogin.setOpen(true);
  };

  const createLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginSourceId || !loginEmail.trim()) return;
    setSaving(true); setLoginMsg(null);
    try {
      const res = await sendRequest('/api/admin/source-users', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: loginSourceId, email: loginEmail, fullName: loginName || loginEmail }),
      });
      const data = await res.json().catch(() => ({}));
      // A created account whose set-password email never sent is unreachable —
      // say so instead of reporting plain success (#987).
      setLoginMsg(
        res.ok
          ? { ok: data.emailSent !== false, text: data.emailSent === false ? t.sources.loginCreatedNoEmail : t.sources.loginCreated }
          : { ok: false, text: adminFailure(res, data, t) }
      );
      if (res.ok) { setLoginEmail(''); setLoginName(''); await load(); }
    } finally {
      setSaving(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await sendRequest('/api/admin/sources', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, contactName, contactEmail }),
      });
      // The new one is never left behind the search that is open.
      if (res.ok) { setName(''); setContactName(''); setContactEmail(''); set({ search: '' }); await load(); }
      else setError(adminFailure(res, await res.json().catch(() => ({})), t));
    } finally {
      setSaving(false);
    }
  };

  const [editing, setEditing] = useState<Source | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Source | null>(null);
  const impact = useDeleteImpact();

  const remove = (source: Source) => {
    setPendingDelete(source);
    void impact.ask(`/api/admin/sources/${source.id}/delete-impact`);
  };

  const confirmRemove = async () => {
    if (!pendingDelete || saving) return;
    setSaving(true);
    try {
      const res = await write(`/api/admin/sources/${pendingDelete.id}`, { method: 'DELETE' });
      if (res.ok) await load();
    } finally {
      setSaving(false);
      setPendingDelete(null);
    }
  };

  const q = search.trim();
  const filtered = sources.filter((s) => matchesSearch(q, [s.name, s.contactName, s.contactEmail, ...s.logins.flatMap((l) => [l.fullName, l.email])]));
  const { rows: ordered, sort } = useTableSort(filtered, { name: (s) => s.name, mentees: (s) => s.mentees, hired: (s) => s.hired, conversion: (s) => s.conversion }, [order, (next) => set({ sort: next })]);

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && q !== '' ? resultCountMessage(t.a11y, filtered.length) : null);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.sources.title}</h1>
        <p className="text-gray-500 mt-1">{t.sources.subtitle}</p>
      </div>

      <May permission="user.write"><NewItemCard item={newItem} title={t.sources.newSource} className="mb-6 max-w-2xl">
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[160px]"><Input id="name" label={t.sources.name} value={name} onChange={(e) => setName(e.target.value)} required /></div>
          <div className="flex-1 min-w-[140px]"><Input id="contact-name" label={t.sources.contactName} value={contactName} onChange={(e) => setContactName(e.target.value)} /></div>
          <div className="flex-1 min-w-[160px]"><Input label={t.sources.contactEmail} type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} /></div>
          <Button type="submit" loading={saving}>{t.sources.create}</Button>
        </form>
      </NewItemCard></May>
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      {!loading && sources.length > 0 && (
        <div className="flex items-center mb-4">
          <input
            type="search"
            data-testid="source-search"
            value={search}
            onChange={(e) => set({ search: e.target.value })}
            aria-label={t.sources.searchPlaceholder}
            placeholder={t.sources.searchPlaceholder}
            className="w-full sm:w-64 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>{t.sources.title} ({filtered.length})</CardTitle></CardHeader>
        {loading ? (
          <SkeletonRows rows={5} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : sources.length === 0 ? (
          <p className="text-center py-10 text-gray-400">{t.sources.none}</p>
        ) : filtered.length === 0 ? (
          <NoMatches onClear={() => set({ search: '' })} />
        ) : (
          <div className="overflow-x-auto">
            <table role="table" className="stack-table sticky-actions w-full text-sm">
              <thead role="rowgroup">
                <tr role="row" className="text-left text-gray-500 border-b border-gray-100">
                  <SortTh sort={sort} by="name" role="columnheader" className="py-2 pr-4">{t.sources.name}</SortTh>
                  <th role="columnheader" className="py-2 pr-4">{t.sources.contact}</th>
                  <th role="columnheader" className="py-2 pr-4">{t.sources.logins}</th>
                  <SortTh sort={sort} by="mentees" role="columnheader" className="py-2 pr-4">{t.sources.mentees}</SortTh>
                  <SortTh sort={sort} by="hired" role="columnheader" className="py-2 pr-4">{t.sources.hired}</SortTh>
                  <SortTh sort={sort} by="conversion" role="columnheader" className="py-2 pr-4">{t.sources.conversion}</SortTh>
                  <td role="cell" className="py-2" />
                </tr>
              </thead>
              <tbody role="rowgroup">
                {ordered.map((s) => (
                  <tr role="row" key={s.id} data-testid={`source-row-${s.id}`} className="border-b border-gray-50">
                    <td role="cell" className="py-2 pr-4 font-medium text-gray-900">{s.name}</td>
                    <td role="cell" data-label={t.sources.contact} className="py-2 pr-4 text-gray-500">
                      {s.contactName || s.contactEmail ? (
                        <span>{s.contactName}{s.contactName && s.contactEmail ? ' · ' : ''}{s.contactEmail}</span>
                      ) : '—'}
                    </td>
                    <td role="cell" data-label={t.sources.logins} className="py-2 pr-4" data-testid={`source-logins-${s.id}`}>
                      <ul className="space-y-0.5">
                        {s.logins.map((l) => (
                          <li key={l.id}>
                            <Link href={`/admin/users?search=${encodeURIComponent(l.email)}${l.isActive ? '' : '&view=ARCHIVED'}`} className="text-blue-600 hover:underline">{l.fullName}</Link>
                            {!l.isActive && <span className="text-xs text-gray-500"> · {t.common.accountOff}</span>}
                          </li>
                        ))}
                      </ul>
                      {s.logins.length === 0 && (mayWrite ? <button type="button" onClick={() => addLogin(s)} className="text-blue-600 hover:underline" data-testid={`source-add-login-${s.id}`}>{t.sources.createLogin}</button> : '—')}
                    </td>
                    <td role="cell" data-label={t.sources.mentees} className="py-2 pr-4">
                      {s.mentees > 0 ? (
                        <Link href={`/admin/candidates?source=${s.id}`} className="font-medium text-blue-600 hover:underline" data-testid={`source-mentees-${s.id}`}>{s.mentees}</Link>
                      ) : s.mentees}
                    </td>
                    <td role="cell" data-label={t.sources.hired} className="py-2 pr-4">{s.hired}</td>
                    <td role="cell" data-label={t.sources.conversion} className="py-2 pr-4">{nf.rate(s.conversion)}</td>
                    <td role="cell" className="py-2 text-right">
                      <May permission="user.write"><div className="inline-flex items-center gap-3"><button
                        onClick={() => setEditing(s)}
                        aria-label={`${t.common.edit}: ${s.name}`}
                        title={`${t.common.edit}: ${s.name}`}
                        data-testid={`source-edit-${s.id}`}
                        className="p-1 text-gray-400 hover:text-blue-600 transition-colors"
                      >
                        <Pencil className="h-4 w-4" />
                      </button><button
                        onClick={() => remove(s)}
                        disabled={saving}
                        aria-label={`${t.common.delete}: ${s.name}`}
                        title={`${t.common.delete}: ${s.name}`}
                        data-testid={`source-delete-${s.id}`}
                        className="p-1 text-gray-400 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button></div></May>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <May permission="user.write"><NewItemCard item={newLogin} name="source-login" title={t.sources.addLogin} className="mt-6 max-w-2xl">
        <p className="text-sm text-gray-500 mb-3">{t.sources.addLoginHint}</p>
        <form onSubmit={createLogin} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[160px]">
            <label htmlFor="source-login-source" className="block text-sm font-medium text-gray-700 mb-1.5">{t.sources.name}</label>
            <select id="source-login-source" value={loginSourceId} onChange={(e) => setLoginSourceId(e.target.value)} required className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm">
              <option value="">—</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-[140px]"><Input id="source-login-name" label={t.sources.contactName} maxLength={TEXT_LIMITS.userFullName} value={loginName} onChange={(e) => setLoginName(e.target.value)} /></div>
          <div className="flex-1 min-w-[160px]"><Input id="source-login-email" label={t.sources.contactEmail} type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} required /></div>
          <Button type="submit" loading={saving}>{t.sources.createLogin}</Button>
        </form>
        <SaveMessage result={loginMsg} testId="source-login-message" />
      </NewItemCard></May>
      {editing && <SourceEditDialog source={editing} onClose={() => setEditing(null)} onSaved={() => void load()} />}
      <ConfirmDialog
        open={pendingDelete !== null}
        message={
          pendingDelete ? (
            <>
              <p>{interpolate(t.sources.removeConfirm, { name: pendingDelete.name })}</p>
              <DeleteImpactLines impact={impact} testId="source-delete" labels={{ users: t.sources.people }} />
            </>
          ) : (
            ''
          )
        }
        cancelLabel={t.common.cancel}
        confirmLabel={t.common.delete}
        variant="danger"
        loading={saving}
        onConfirm={confirmRemove}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
