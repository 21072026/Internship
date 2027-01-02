'use client';

import { useRangePick, withRows } from '@/lib/rangePick';
import { NoMatches } from '@/components/ui/NoMatches';
import { useState, useEffect, useCallback } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Users, Pencil } from 'lucide-react';
import Link from 'next/link';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useLocale, useT } from '@/i18n/client';
import { AttributeFilter, useListAttributes } from '@/components/admin/AttributeFilter';
import { TagChips, type TagOption } from '@/components/TagFilter';
import { SavedViews } from '@/components/SavedViews';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { MentorLimitsImport } from '@/components/MentorLimitsImport';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { useListState, useListScroll, useListWalk } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { MENTOR_SHOW, MENTOR_SORTS, mentorStatus, mentorsListed } from '@/lib/mentorListRule';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { May, useMay } from '@/lib/adminTierClient';
import { MentorBulkBar } from '@/components/admin/MentorBulkBar';
import { MentorEditDialog } from '@/components/admin/MentorEditDialog';
import { HandoverLink, LeftoversList, WaitingLinks, useDeactivateQuestion } from '@/components/admin/MentorHandover';

interface MentorUser {
  id: string;
  fullName: string;
  email: string;
  department?: string;
  skills?: string[];
  mentorCapacity?: number | null;
  acceptingMentees?: boolean | null;
  isActive: boolean;
  _count: { mentorRelations: number };
  activeMentees?: number;
  quietMentees?: number;
  lateMentees?: number;
  tags?: { tag: TagOption }[];
  attributeValues?: { value: string; attribute: { key: string } }[];
}

export default function MentorsPage() {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const write = useAdminWrite();
  const mayDeactivate = useDeactivateQuestion();
  const [mentors, setMentors] = useState<MentorUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // In the address (docs/lists.md), so Back returns to the same rows.
  const { values, set } = useListState({ search: '', view: 'ACTIVE', show: '', attr: '', tag: '', sort: 'newest' });
  const { search, attr, tag } = values;
  const attributes = useListAttributes('USER');
  const show = knownValue(values.show, MENTOR_SHOW, '');
  const sort = knownValue(values.sort, MENTOR_SORTS, 'newest');
  const [editing, setEditing] = useState<MentorUser | null>(null);
  // Archived = deactivated (isActive=false). Default view hides them, mirroring
  // the Users admin page (#570).
  const statusView = values.view === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';
  useListScroll(!loading);
  const [ticked, setTicked] = useState<string[]>([]);
  const mayGive = useMay('relation.write') && statusView === 'ACTIVE';
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const got = await loadJson<{ users?: MentorUser[] }>('/api/users?role=MENTOR');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setMentors(got.data.users ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Archive (deactivate) or restore a mentor. Reuses the same endpoint + guard
  // as the Users admin page; an archived mentor cannot sign in and drops out of
  // the default view. Existing mentorship data is untouched.
  const toggleActive = async (m: MentorUser) => {
    if (m.isActive && !(await mayDeactivate(m))) return;
    setBusyId(m.id);
    try {
      const res = await write(`/api/users/${m.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !m.isActive }),
      });
      if (res.ok) {
        setMentors((prev) => prev.map((x) => (x.id === m.id ? { ...x, isActive: !m.isActive } : x)));
        const note = (m.isActive ? t.usersAdmin.deactivatedNote : t.usersAdmin.activatedNote).replace('{name}', m.fullName);
        toast(note, 'success', m.isActive ? { label: t.usersAdmin.undo, onClick: () => void toggleActive({ ...m, isActive: false }) } : undefined);
      }
    } finally {
      setBusyId(null);
    }
  };

  const showLabels = { ...t.mentors.status, no_expertise: t.mentors.noExpertise };
  const q = search.trim();
  // The labels some mentor carries; no second request for them.
  const tags = [...new Map(mentors.flatMap((m) => (m.tags ?? []).map((x) => [x.tag.id, x.tag] as const))).values()].sort((a, b) => a.name.localeCompare(b.name, locale));
  const archivedCount = mentors.filter((m) => !m.isActive).length;
  const shown = mentorsListed(mentors, { q, show, sort, active: statusView === 'ACTIVE', attr, tag }, locale);
  // Only what is on screen counts as ticked; one call takes a hundred.
  const listed = shown.slice(0, 100).map((m) => m.id);
  const selected = ticked.filter((id) => shown.some((m) => m.id === id));
  const pick = useRangePick(shown.map((m) => m.id), (rows, on) => setTicked(withRows(selected, rows, on)));
  const exportQuery = new URLSearchParams({
    ...(q ? { q } : {}), ...(show ? { show } : {}), ...(attr ? { attr } : {}), ...(tag ? { tag } : {}), ...(sort === 'newest' ? {} : { order: sort }), ...(statusView === 'ARCHIVED' ? { archived: '1' } : {}),
  }).toString();

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useListWalk(loading ? null : shown);
  useFilterAnnouncement(!loading && (q !== '' || show !== '' || attr !== '' || tag !== '') ? resultCountMessage(t.a11y, shown.length) : null);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.mentors.title}</h1>
          <p className="text-gray-500 mt-1">{t.mentors.subtitle}</p>
        </div>
        <ExportCsvLink dataset="mentors" qs={exportQuery} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
      <input
        type="search"
        data-testid="mentors-search"
        value={search}
        onChange={(e) => set({ search: e.target.value })}
        aria-label={t.mentors.searchPlaceholder}
        placeholder={t.mentors.searchPlaceholder}
        className="min-h-11 w-full sm:w-80 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
      />
      <select
        aria-label={t.mentors.show}
        data-testid="mentors-show"
        value={show}
        onChange={(e) => set({ show: e.target.value })}
        className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white sm:flex-none px-3 py-1.5 text-sm"
      >
        <option value="">{t.mentors.show}: {t.common.all}</option>
        {MENTOR_SHOW.filter((s) => s !== '').map((s) => <option key={s} value={s}>{showLabels[s]}</option>)}
      </select>
      <select
        aria-label={t.common.listSort.label}
        data-testid="mentors-sort"
        value={sort}
        onChange={(e) => set({ sort: e.target.value })}
        className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white sm:flex-none px-3 py-1.5 text-sm"
      >
        {MENTOR_SORTS.map((s) => <option key={s} value={s}>{s === 'most' || s === 'fewest' ? t.mentors.sort[s] : t.common.listSort[s]}</option>)}
      </select>
      {(tags.length > 0 || tag) && (
        <select
          aria-label={t.tags.filter}
          data-testid="mentors-tag"
          value={tags.some((x) => x.id === tag) ? tag : ''}
          onChange={(e) => set({ tag: e.target.value })}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white sm:flex-none px-3 py-1.5 text-sm"
        >
          <option value="">{t.tags.label}: {t.common.all}</option>
          {tags.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      )}
      <AttributeFilter of={attributes} value={attr} onChange={(next) => set({ attr: next })} className="w-full sm:w-56" />
      </div>
      <div className="mb-4">
        <SavedViews
          storageKey="mentors-views"
          surface="mentors"
          // The default order is no filter: a view saved before there was one still reads as open.
          current={{ search, statusView, show, attr, tag, sort: sort === 'newest' ? '' : sort }}
          onApply={(f) => set({ search: f.search || '', view: f.statusView === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE', show: f.show || '', attr: f.attr || '', tag: f.tag || '', sort: f.sort || 'newest' })}
        />
      </div>

      <div className="flex gap-2 mb-4">
        {(['ACTIVE', 'ARCHIVED'] as const).map((s) => (
          <button
            key={s}
            onClick={() => set({ view: s })}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              statusView === s
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            {s === 'ACTIVE' ? t.usersAdmin.viewActive : `${t.usersAdmin.viewArchived}${archivedCount ? ` (${archivedCount})` : ''}`}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t.mentors.title} ({shown.length})</CardTitle>
        </CardHeader>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : shown.length === 0 ? (
          mentors.length === 0 ? (
            <p className="text-center py-12 text-gray-400">{t.mentors.none}</p>
          ) : (
            <NoMatches
              onClear={search || show || attr || tag ? () => set({ search: '', show: '', attr: '', tag: '' }) : undefined}
              elsewhere={q ? (['ACTIVE', 'ARCHIVED'] as const).map((view) => ({
                key: view,
                label: view === 'ACTIVE' ? t.usersAdmin.viewActive : t.usersAdmin.viewArchived,
                count: mentorsListed(mentors, { q, show: '', sort, active: view === 'ACTIVE' }, locale).length,
                onOpen: () => set({ view, show: '', attr: '', tag: '' }),
              })) : []}
            />
          )
        ) : (
          <>
          {mayGive && <MentorBulkBar ids={listed} selected={selected} onSelect={setTicked} />}
          <div className="divide-y divide-gray-50 dark:divide-gray-800">
            {shown.map((m) => {
              const cap = m.mentorCapacity;
              const status = mentorStatus(m);
              return (
                // Phone: the identity block gets the full width and the actions wrap
                // below it. Side by side, the Turkish action labels ("Uzmanlığı
                // düzenle" + "Pasifleştir") left the name/email column ~18px wide,
                // so the mentor was unidentifiable and the expertise chips ran
                // under the buttons (#1305).
                <div key={m.id} className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3 py-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {mayGive && (
                      <input
                        type="checkbox"
                        className="mt-2.5"
                        aria-label={m.fullName}
                        data-testid={`mentor-tick-${m.id}`}
                        checked={selected.includes(m.id)}
                        disabled={!selected.includes(m.id) && selected.length >= 100}
                        onChange={pick(m.id)}
                      />
                    )}
                    <div className="w-9 h-9 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0">
                      <span className="text-green-700 font-semibold text-sm">{m.fullName?.[0] || 'M'}</span>
                    </div>
                    <div className="min-w-0">
                      <Link href={`/admin/mentors/${m.id}`} className="text-sm font-medium text-gray-900 dark:text-gray-100 hover:text-blue-600 truncate block">{m.fullName}</Link>
                      <p className="text-xs text-gray-500 truncate">
                        {m.email}
                        {m.department ? ` · ${m.department}` : ''}
                      </p>
                      {/* Expertise chips power the skill-match suggestions. */}
                      {m.skills && m.skills.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {m.skills.map((s) => (
                            <span key={s} className="inline-flex rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[11px]">
                              {s}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-amber-600">{t.mentors.noExpertise}</p>
                      )}
                      {!!m.tags?.length && <div className="mt-1.5"><TagChips tags={m.tags.map((x) => x.tag)} testId={`mentor-tags-${m.id}`} /></div>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:flex-nowrap sm:items-end sm:flex-shrink-0">
                    <Badge variant={cap != null && m._count.mentorRelations >= cap ? 'warning' : 'info'} className="flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {m._count.mentorRelations}{cap != null ? `/${cap}` : ''} {t.mentors.mentee}
                    </Badge>
                    {status === 'not_accepting' && m.isActive && (
                      <Badge variant="default" data-testid={`not-accepting-${m.id}`}>{t.mentors.status.not_accepting}</Badge>
                    )}
                    <HandoverLink person={m} />
                    {!m.isActive && <LeftoversList userId={m.id} />}
                    <WaitingLinks person={m} />
                    <div className="flex flex-wrap items-center gap-2">
                      <May permission="user.write"><Button variant="outline" size="sm" onClick={() => setEditing(m)}>
                        <Pencil className="h-3.5 w-3.5" />
                        {t.mentors.editExpertise}
                      </Button>
                      <Button
                        variant={m.isActive ? 'outline' : 'primary'}
                        size="sm"
                        loading={busyId === m.id}
                        onClick={() => toggleActive(m)}
                      >
                        {m.isActive ? t.usersAdmin.deactivate : t.usersAdmin.activate}
                      </Button></May>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          </>
        )}
      </Card>

      <May permission="user.write"><MentorLimitsImport onApplied={load} /></May>

      {editing && <MentorEditDialog mentor={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
}
