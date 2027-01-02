'use client';

import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { templateToHtml } from '@/lib/renderTemplate';
import { useLocale, useT } from '@/i18n/client';
import { intlLocaleFor } from '@/lib/intlLocale';
import { useLongList, useShortList } from '@/components/ui/ShortList';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useListState } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { matchesSearch } from '@/lib/searchText';
import { NoMatches } from '@/components/ui/NoMatches';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { loadJson } from '@/lib/loadJson';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useToast } from '@/components/ui/Toast';
import { sendRequest } from '@/lib/sendRequest';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { EditableFields, May } from '@/lib/adminTierClient';

// The mentoring agreement editor (#1790). Every save publishes a NEW version
// (the server numbers it); there is no edit control because there is no edit
// path — the API refuses PATCH. Acceptance at kickoff is #1792.

const LOCALES = ['en', 'tr', 'de'] as const;
type Loc = (typeof LOCALES)[number];

interface Version {
  version: string;
  effectiveFrom: string;
  acceptances: number;
  texts: { locale: string; isAuthoritative: boolean; body: string }[];
}
interface PairRow { relationId: string; mentorId: string; menteeId: string; mentorName: string; menteeName: string; mentorAcceptedAt: string | null; menteeAcceptedAt: string | null }

export default function AdminAgreementsPage() {
  const t = useT();
  const A = t.agreementsAdmin;
  const locale = useLocale();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const toast = useToast();
  const [reminding, setReminding] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [report, setReport] = useState<{ version: string | null; relations: PairRow[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const { values, set } = useListState({ show: 'all', search: '' });
  const show = knownValue(values.show, ['all', 'incomplete'] as const, 'all');
  const query = values.search.trim();
  const [bodies, setBodies] = useState<Record<Loc, string>>({ en: '', tr: '', de: '' });
  const [authoritative, setAuthoritative] = useState<Loc>('en');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const markSaved = useUnsavedChanges(report ? { bodies, authoritative, effectiveFrom } : null);

  const load = useCallback(async (keepText = false) => {
    setFailed(false);
    const got = await loadJson<{ versions: Version[]; report: { version: string | null; relations: PairRow[] } }>('/api/admin/agreements');
    if (got.state !== 'ok') { setFailed(true); return; }
    const body = got.data;
    setVersions(body.versions);
    setReport(body.report);
    // Something else on the page changed: what is being written stays.
    if (keepText) return;
    // The editor starts from the newest version's text, so a change is an edit of what is in force.
    const newest: Version | undefined = body.versions[0];
    if (newest) {
      const next = { en: '', tr: '', de: '' } as Record<Loc, string>;
      for (const tx of newest.texts) if ((LOCALES as readonly string[]).includes(tx.locale)) next[tx.locale as Loc] = tx.body;
      setBodies(next);
      const auth = newest.texts.find((x) => x.isAuthoritative)?.locale;
      if (auth && (LOCALES as readonly string[]).includes(auth)) setAuthoritative(auth as Loc);
    }
    markSaved();
  }, [markSaved]);
  useEffect(() => { load(); }, [load]);

  const fmt = (iso: string) => new Date(iso).toLocaleDateString(intlLocaleFor(locale), { year: 'numeric', month: 'short', day: 'numeric' });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    // The server refuses the same text again (`unchanged`): no question before that.
    const newest = versions[0]?.texts ?? [];
    const changed = effectiveFrom !== '' || LOCALES.some((l) => bodies[l].trim() !== (newest.find((x) => x.locale === l)?.body ?? '').trim())
      || newest.find((x) => x.isAuthoritative)?.locale !== authoritative;
    const accepted = report?.relations.filter((r) => r.mentorAcceptedAt || r.menteeAcceptedAt).length ?? 0;
    if (accepted > 0 && changed && !(await confirm({ message: A.resignQuestion.replace('{n}', String(accepted)), confirmLabel: A.newVersion }))) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await sendRequest('/api/admin/agreements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bodies, authoritativeLocale: authoritative, ...(effectiveFrom ? { effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`).toISOString() } : {}) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = body.code as keyof typeof A.errors;
        setMessage({ ok: false, text: A.errors[code] ?? A.errors.generic });
        return;
      }
      setMessage({ ok: true, text: A.saved.replace('{version}', body.version) });
      // The next version starts without a date; the texts come back with the reload.
      setEffectiveFrom('');
      markSaved();
      await load();
    } finally {
      setSaving(false);
    }
  };

  // Everybody whose own acceptance is missing, once, whatever the number of their pairings.
  const unsigned = new Set(report?.relations.flatMap((r) => [...(r.mentorAcceptedAt ? [] : [r.mentorId]), ...(r.menteeAcceptedAt ? [] : [r.menteeId])])).size;
  const remind = async () => {
    if (!(await confirm({ message: A.remindConfirm.replace('{n}', String(unsigned)), confirmLabel: A.remind }))) return;
    setReminding(true);
    try {
      const res = await write('/api/admin/agreements/remind', { method: 'POST' });
      if (!res.ok) return;
      const { reminded } = await res.json();
      toast(reminded ? A.reminded.replace('{n}', String(reminded)) : A.remindedNobody);
    } finally {
      setReminding(false);
    }
  };

  const withdraw = async (version: string) => {
    if (!(await confirm({ message: interpolate(A.withdrawConfirm, { version }), confirmLabel: A.withdraw, danger: true }))) return;
    const res = await write(`/api/admin/agreements/${encodeURIComponent(version)}`, { method: 'DELETE' });
    if (!res.ok) return;
    toast(interpolate(A.withdrawn, { version }));
    await load(true);
  };

  const versionList = useShortList(versions, 5, 'agreement-versions-all');

  const signed = report?.relations.filter((r) => r.mentorAcceptedAt && r.menteeAcceptedAt).length ?? 0;
  const pairs = report?.relations.filter((r) => (show === 'all' || !r.mentorAcceptedAt || !r.menteeAcceptedAt) && matchesSearch(query, [r.menteeName, r.mentorName])) ?? [];
  const pairList = useLongList(pairs, { testId: 'agreement-more' });
  useFilterAnnouncement(report && (show !== 'all' || query) ? resultCountMessage(t.a11y, pairs.length) : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{A.title}</h1>
        <p className="mt-1 text-gray-500">{A.subtitle}</p>
        {report?.version && <p className="mt-2 text-sm text-gray-600" data-testid="agreement-current">{A.current.replace('{version}', report.version)}</p>}
        </div>
        {report && report.relations.length > 0 && <ExportCsvLink dataset="agreements" qs={new URLSearchParams({ ...(show === 'incomplete' && { show }), ...(query && { search: query }) }).toString()} />}
      </div>

      <Card>
        <CardHeader><CardTitle>{A.pairings}</CardTitle></CardHeader>
        {failed ? <LoadErrorLine onRetry={() => void load()} /> : !report ? <SkeletonRows rows={3} /> : report.relations.length === 0 ? <p className="text-sm text-gray-400">{A.noPairings}</p> : (
          <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="agreement-summary">{A.signedCount.replace('{n}', String(signed)).replace('{total}', String(report.relations.length))}</p>
            <div className="flex flex-wrap items-end gap-2">
            {report.version && unsigned > 0 && <May permission="content.write"><Button type="button" variant="outline" loading={reminding} onClick={() => void remind()} data-testid="agreement-remind">{A.remind}</Button></May>}
            {(report.relations.length > 8 || query) && (
              <input type="search" value={values.search} onChange={(e) => set({ search: e.target.value })} aria-label={t.common.searchPerson} placeholder={t.common.searchPerson} data-testid="agreement-search" className="block w-full sm:w-56 rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-900" />
            )}
            <div className="w-full sm:w-56">
              <Select id="agreement-show" aria-label={A.show} value={show} onChange={(e) => set({ show: e.target.value })} options={[{ value: 'all', label: A.showAll }, { value: 'incomplete', label: A.showIncomplete }]} data-testid="agreement-show" />
            </div>
            </div>
          </div>
          {pairs.length === 0 && query ? <NoMatches onClear={() => set({ show: 'all', search: '' })} /> : pairs.length === 0 ? <p className="text-sm text-gray-500">{A.allSigned}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="agreement-report">
              <thead>
                <tr className="border-b border-gray-100 text-left text-gray-500">
                  <th className="py-2 pr-4">{A.menteeSide}</th>
                  <th className="py-2 pr-4">{A.mentorSide}</th>
                </tr>
              </thead>
              <tbody>
                {pairList.shown.map((r) => (
                  <tr key={r.relationId} className="border-b border-gray-50">
                    <td className="py-2 pr-4"><PersonHoverCard personId={r.menteeId} name={r.menteeName} role="MENTEE" /> · <span className={r.menteeAcceptedAt ? 'text-green-700' : 'text-gray-500'}>{r.menteeAcceptedAt ? `${A.accepted} ${fmt(r.menteeAcceptedAt)}` : A.notYet}</span></td>
                    <td className="py-2 pr-4"><PersonHoverCard personId={r.mentorId} name={r.mentorName} role="MENTOR" /> · <span className={r.mentorAcceptedAt ? 'text-green-700' : 'text-gray-500'}>{r.mentorAcceptedAt ? `${A.accepted} ${fmt(r.mentorAcceptedAt)}` : A.notYet}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pairList.more}
          </div>
          )}
          </>
        )}
      </Card>

      {/* The list above takes its height first; what stands below it would jump. */}
      {(report || failed) && <>
      <Card>
        <CardHeader><CardTitle>{A.versions} ({versions.length})</CardTitle></CardHeader>
        {!report ? <LoadErrorLine onRetry={() => void load()} /> : (
          <>
          <ul className="divide-y divide-gray-100" data-testid="agreement-versions">
            {versionList.shown.map((v) => (
              <li key={v.version} className="flex flex-wrap items-center gap-2 py-2 text-sm" data-testid={`agreement-version-${v.version}`}>
                <span className="font-medium text-gray-900 dark:text-gray-100">{A.version.replace('{version}', v.version)}</span>
                {/* The built-in template carries the epoch: in force from the start, no date to show. */}
                {new Date(v.effectiveFrom).getTime() > 0 && <span className="text-gray-500">{fmt(v.effectiveFrom)}</span>}
                {v.version === report.version && <Badge variant="success">{A.inForceBadge}</Badge>}
                {new Date(v.effectiveFrom) > new Date() && <Badge variant="warning">{A.plannedBadge}</Badge>}
                {v.texts.map((x) => <Badge key={x.locale} variant={x.isAuthoritative ? 'info' : 'default'}>{x.locale.toUpperCase()}{x.isAuthoritative ? ` · ${A.binding}` : ''}</Badge>)}
                <span className="text-gray-500">{A.acceptances.replace('{n}', String(v.acceptances))}</span>
                {new Date(v.effectiveFrom) > new Date() && <May permission="content.write"><Button type="button" size="sm" variant="ghost" onClick={() => void withdraw(v.version)} data-testid={`agreement-withdraw-${v.version}`}>{A.withdraw}</Button></May>}
                <details className="basis-full" data-testid={`agreement-text-${v.version}`}>
                  <summary className="cursor-pointer text-blue-600">{A.readText}</summary>
                  {v.texts.map((x) => (
                    <div key={x.locale} className="mt-3">
                      <p className="text-xs font-medium text-gray-500">{A.textFor.replace('{locale}', x.locale.toUpperCase())}</p>
                      {/* As both sides read it: the same renderer as their card. */}
                      <div lang={x.locale} className="prose prose-sm mt-1 max-h-96 max-w-none overflow-y-auto rounded-lg border border-gray-200 p-3 text-gray-700 dark:prose-invert dark:border-gray-700" tabIndex={0} dangerouslySetInnerHTML={{ __html: templateToHtml(x.body) }} />
                    </div>
                  ))}
                </details>
              </li>
            ))}
          </ul>
          {versionList.more}
          </>
        )}
      </Card>

      <Card>
        <CardHeader><CardTitle>{A.editTitle}</CardTitle></CardHeader>
        <form onSubmit={save} className="space-y-4" data-testid="agreement-form">
          <EditableFields permission="content.write" className="space-y-4">
          {LOCALES.map((l) => (
            <label key={l} className="block">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">{A.textFor.replace('{locale}', l.toUpperCase())}</span>
              <textarea
                data-testid={`agreement-body-${l}`}
                lang={l}
                value={bodies[l]}
                onChange={(e) => setBodies((b) => ({ ...b, [l]: e.target.value }))}
                rows={8}
                maxLength={20000}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </label>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label={A.authoritative} hint={A.authoritativeHint} value={authoritative} onChange={(e) => setAuthoritative(e.target.value as Loc)} options={LOCALES.map((l) => ({ value: l, label: l.toUpperCase() }))} data-testid="agreement-authoritative" />
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">{A.effectiveFrom}</span>
              <input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" data-testid="agreement-effective" />
            </label>
          </div>
          </EditableFields>
          {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-green-700' : 'text-sm text-red-600'} data-testid="agreement-message">{message.text}</p>}
          <May permission="content.write"><Button type="submit" loading={saving} disabled={!report} data-testid="agreement-save">{A.newVersion}</Button></May>
        </form>
      </Card>
      </>}
    </div>
  );
}
