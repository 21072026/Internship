'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useLocale, useT } from '@/i18n/client';
import { FORM_AUDIENCES, FORM_SURFACES, FORM_KEY_RE, liveVersion } from '@/lib/forms/definitionRule';
import { firstText, keyFrom } from '@/lib/technicalKey';
import { localized } from '@/components/forms/FormFieldInput';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { May } from '@/lib/adminTierClient';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { interpolate } from '@/lib/interpolate';

// The programme's admin-defined forms (#1802): one row per form key, its live
// and newest versions, and the way into the builder. The rules live in
// src/lib/forms/definitions.ts; this page only lists and creates.

interface FormRow {
  id: string;
  key: string;
  audience: string;
  surface: string;
  version: number;
  title: Record<string, string> | null;
  publishedAt: string | null;
  archivedAt: string | null;
  _count: { fields: number; responses: number };
}

export default function AdminFormsPage() {
  const t = useT();
  const F = t.formsAdmin;
  const locale = useLocale();
  const router = useRouter();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const [rows, setRows] = useState<FormRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [typedKey, setTypedKey] = useState<string | null>(null);
  const [audience, setAudience] = useState<string>('MENTEE');
  const [surface, setSurface] = useState<string>('REGISTRATION');
  // The form a new one starts as a copy of: its questions, texts and place.
  const [from, setFrom] = useState('');
  const [named, setNamed] = useState(false);
  const [title, setTitle] = useState({ en: '', tr: '', de: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The technical name follows the form's name until somebody types their own.
  const key = typedKey ?? keyFrom(firstText(title) || `${audience} ${surface}`, (rows ?? []).map((r) => r.key));
  const newItem = useNewItem(rows !== null && rows.length === 0);

  const load = useCallback(async () => {
    setFailed(false);
    const got = await loadJson<{ forms: FormRow[] }>('/api/admin/forms');
    if (got.state === 'ok') setRows(got.data.forms);
    else setFailed(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const titleBody = Object.fromEntries(Object.entries(title).filter(([, v]) => v.trim()));
      const res = await sendRequest('/api/admin/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, audience, surface, title: Object.keys(titleBody).length ? titleBody : null, fields: [], ...(from && { copyFrom: from }) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(F.errors[body.code as keyof typeof F.errors]?.replace('{key}', key) ?? F.errors.generic);
        return;
      }
      router.push(`/admin/forms/${body.form.id}`);
    } finally {
      setSaving(false);
    }
  };

  // Every version stops being asked; the answers stay (DELETE archives).
  const retire = async (row: FormRow) => {
    const name = localized(row.title, locale) || row.key;
    if (!(await confirm({ message: interpolate(F.retireConfirm, { name }), confirmLabel: F.retire, danger: true }))) return;
    const res = await write(`/api/admin/forms/${row.id}`, { method: 'DELETE' });
    if (res.ok) await load();
  };

  const byKey = new Map<string, FormRow[]>();
  for (const r of rows ?? []) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);

  const sources = [...byKey.values()].map((versions) => versions.reduce((a, b) => (b.version > a.version ? b : a))).filter((v) => v._count.fields > 0);

  const copiedTitle = (was: FormRow['title']) => {
    const of = (l: keyof typeof title) => (was?.[l] ? interpolate(t.common.copyOf, { name: was[l] }).slice(0, 500) : '');
    return { en: of('en'), tr: of('tr'), de: of('de') };
  };

  const startFrom = (id: string) => {
    setFrom(id);
    const source = sources.find((v) => v.id === id);
    if (!source) { if (!named) setTitle(copiedTitle(null)); return; }
    setAudience(source.audience);
    setSurface(source.surface);
    // A name somebody typed stays; the copied one goes with its form.
    if (!named) setTitle(copiedTitle(source.title));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{F.title}</h1>
        <p className="mt-1 text-gray-500">{F.subtitle}</p>
      </div>

      <May permission="content.write"><NewItemCard item={newItem} title={F.newForm}>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-3" data-testid="form-create">
          {sources.length > 0 && (
            <div className="sm:col-span-3 sm:max-w-md">
              <Select label={F.startFrom} hint={from ? F.startFromHint : undefined} value={from} onChange={(e) => startFrom(e.target.value)} options={[{ value: '', label: F.startEmpty }, ...sources.map((v) => ({ value: v.id, label: localized(v.title, locale) || v.key }))]} data-testid="form-create-from" />
            </div>
          )}
          {(['en', 'tr', 'de'] as const).map((l) => (
            <Input key={l} id={`form-create-title-${l}`} label={F.formTitle.replace('{locale}', l.toUpperCase())} value={title[l]} maxLength={500} onChange={(e) => { setNamed(true); setTitle((x) => ({ ...x, [l]: e.target.value })); }} />
          ))}
          <Select label={F.audience} value={audience} onChange={(e) => setAudience(e.target.value)} options={FORM_AUDIENCES.map((a) => ({ value: a, label: F.audiences[a] }))} />
          <Select label={F.surface} value={surface} onChange={(e) => setSurface(e.target.value)} options={FORM_SURFACES.map((s) => ({ value: s, label: F.surfaces[s] }))} data-testid="form-create-surface" />
          <details className="text-sm sm:col-span-3">
            <summary className="cursor-pointer text-gray-500" data-testid="form-create-technical">{t.common.technicalNames}</summary>
            <div className="mt-2 max-w-md"><Input id="form-create-key" label={F.key} hint={F.keyHint} value={key} onChange={(e) => setTypedKey(e.target.value.trim())} pattern={FORM_KEY_RE.source} data-testid="form-create-key" /></div>
          </details>
          {error && <p role="alert" className="text-sm text-red-600 sm:col-span-3">{error}</p>}
          <div className="sm:col-span-3"><Button type="submit" loading={saving} data-testid="form-create-submit">{F.create}</Button></div>
        </form>
      </NewItemCard></May>

      <Card>
        {failed ? <LoadErrorLine onRetry={() => void load()} /> : rows === null ? <SkeletonRows rows={3} /> : byKey.size === 0 ? (
          <p className="py-8 text-center text-gray-400">{F.none}</p>
        ) : (
          <ul className="divide-y divide-gray-100" data-testid="form-list">
            {[...byKey.entries()].map(([k, versions]) => {
              const newest = versions.reduce((a, b) => (b.version > a.version ? b : a));
              const live = liveVersion(versions);
              const retired = versions.every((v) => v.archivedAt);
              return (
                <li key={k} className="flex flex-wrap items-center gap-3 py-3" data-testid={`form-row-${k}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-gray-900 dark:text-gray-100">{localized(newest.title, locale) || k}</p>
                    <p className="text-sm text-gray-500">
                      <code>{k}</code> · {F.surfaces[newest.surface as keyof typeof F.surfaces] ?? newest.surface} · {F.audiences[newest.audience as keyof typeof F.audiences] ?? newest.audience} · {F.fields.replace('{n}', String(newest._count.fields))}
                    </p>
                  </div>
                  {live && <Badge variant="success">{F.live} {F.version.replace('{n}', String(live.version))}</Badge>}
                  {retired && <Badge variant="default" data-testid={`form-retired-${k}`}>{F.retired}</Badge>}
                  {!newest.publishedAt && !retired && <Badge variant="default">{F.draft} {F.version.replace('{n}', String(newest.version))}</Badge>}
                  {(live?.surface === 'PROFILE' || versions.some((v) => v._count.responses > 0)) && <Link href={`/admin/forms/${newest.id}/answers`} className="text-sm text-blue-600 hover:underline" data-testid={`form-answers-${k}`}>{F.answers}</Link>}
                  <Link href={`/admin/forms/${newest.id}`} className="text-sm text-blue-600 hover:underline" data-testid={`form-open-${k}`}>{F.open}</Link>
                  {newest._count.fields > 0 && <May permission="content.write"><button type="button" onClick={() => { startFrom(newest.id); newItem.setOpen(true); window.scrollTo({ top: 0 }); }} aria-label={`${t.common.makeCopy}: ${localized(newest.title, locale) || k}`} className="text-sm text-blue-600 hover:underline" data-testid={`form-copy-${k}`}>{t.common.makeCopy}</button></May>}
                  {!retired && <May permission="content.write"><button type="button" onClick={() => void retire(newest)} className="text-sm text-gray-500 hover:text-red-600" data-testid={`form-retire-${k}`}>{F.retire}</button></May>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
