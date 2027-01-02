'use client';

import { useEffect, useState } from 'react';
import { useT, useLocale } from '@/i18n/client';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { usePanelData } from '@/lib/usePanelData';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { matchesSearch } from '@/lib/searchText';
import { interpolate } from '@/lib/interpolate';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { attributeFilterValue, attributeLabel } from '@/lib/orgAttributesRule';
import { AUDIENCE_ROLES, type Audience } from '@/lib/announcementAudience';

type Option = { id: string; name: string };
type Options = { cohorts: Option[]; companies: Option[]; tags: Option[]; attributes: { key: string; labelEn: string; labelTr: string; labelDe: string; options: string[] }[]; stages: { key: string; label: string }[] };
type ListKey = 'cohortIds' | 'stages' | 'companyIds' | 'tagIds' | 'attributes';

/** A list longer than this gets a filter box, and draws this many rows at a time. */
const FILTER_FROM = 10;
const DRAWN = 50;

// One list of choices. Every choice is reachable by typing, and what is ticked
// stands first, so a filter never hides who the mail goes to.
function ChoiceList({ name, title, items, picked, onToggle }: {
  name: ListKey;
  title: string;
  items: { id: string; label: string }[];
  picked: readonly string[];
  onToggle: (id: string) => void;
}) {
  const t = useT();
  const a = t.announcements;
  const [q, setQ] = useState('');
  // Ticking a row must not move it: only what was ticked when the filter last changed is on top.
  const [onTop, setOnTop] = useState(picked);
  const top = items.filter((o) => onTop.includes(o.id));
  const rest = items.filter((o) => !onTop.includes(o.id) && (!q.trim() || matchesSearch(q, [o.label])));
  useFilterAnnouncement(q.trim() ? resultCountMessage(t.a11y, rest.length) : null);
  if (items.length === 0) return null;
  const shown = [...top, ...rest.slice(0, DRAWN)];
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">
        {title}
        {picked.length > 0 && ` (${picked.length})`}
      </legend>
      {items.length > FILTER_FROM && (
        <input
          type="search"
          value={q}
          onChange={(e) => { setQ(e.target.value); setOnTop(picked); }}
          // Enter in here would send the announcement form around it.
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          placeholder={a.audienceFilter}
          aria-label={`${title}: ${a.audienceFilter}`}
          className="mb-1 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-900"
          data-testid={`audience-filter-${name}`}
        />
      )}
      <div className="max-h-32 space-y-0.5 overflow-y-auto rounded border border-gray-200 p-1.5 dark:border-gray-700" data-testid={`audience-${name}`}>
        {shown.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" className="h-6 w-6 shrink-0" checked={picked.includes(o.id)} onChange={() => onToggle(o.id)} />
            <span className="truncate">{o.label}</span>
          </label>
        ))}
        {q.trim() !== '' && rest.length === 0 && (
          <p className="px-1 py-0.5 text-xs text-gray-500 dark:text-gray-400">{t.a11y.noResultsShown}</p>
        )}
        {rest.length > DRAWN && (
          <p className="px-1 py-0.5 text-xs text-gray-500 dark:text-gray-400" data-testid={`audience-more-${name}`}>
            {interpolate(a.audienceMore, { n: String(rest.length - DRAWN) })}
          </p>
        )}
      </div>
    </fieldset>
  );
}

// The announcement composer's audience picker (#1721). It edits CRITERIA —
// the server resolves who matches, at send time — and shows how many people
// they reach right now through the same functions the send uses
// (POST /api/admin/announcements/estimate).
export function AnnouncementAudiencePicker({ value, onChange }: { value: Audience; onChange: (next: Audience) => void }) {
  const t = useT();
  const a = t.announcements;
  const locale = useLocale();
  // Without the lists nobody could narrow the audience, and it would go to everyone unnoticed.
  const { data: options, failed: optionsFailed, reload: reloadOptions } = usePanelData<Options>(`/api/admin/announcements/estimate?locale=${locale}`);
  const [estimate, setEstimate] = useState<{ recipients: number; emailable: number } | null>(null);

  const [estimateFailed, setEstimateFailed] = useState(false);
  const beginEstimate = useLatestRequest();

  useEffect(() => {
    const isLatest = beginEstimate();
    const id = setTimeout(() => {
      fetch('/api/admin/announcements/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience: value }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        // Never the number of the audience picked before this one.
        .then((d) => {
          if (!isLatest()) return;
          setEstimate(d);
          setEstimateFailed(!d);
        });
    }, 300);
    return () => clearTimeout(id);
  }, [value, beginEstimate]);

  const toggle = <K extends keyof Audience>(key: K, item: string) => {
    const current = (value[key] ?? []) as string[];
    const next = current.includes(item) ? current.filter((x) => x !== item) : [...current, item];
    const out = { ...value, [key]: next } as Audience;
    if (next.length === 0) delete out[key];
    onChange(out);
  };

  const list = (key: ListKey, title: string, items: { id: string; label: string }[]) => (
    <ChoiceList name={key} title={title} items={items} picked={(value[key] ?? []) as string[]} onToggle={(id) => toggle(key, id)} />
  );

  const roleLabels = t.documentRequirements.roles as Record<string, string>;

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="announcement-audience">
      <div className="text-sm font-medium text-gray-700 dark:text-gray-200">{a.audienceTitle}</div>
      <p className="text-xs text-gray-500 dark:text-gray-400">{a.audienceHint}</p>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">{a.audienceRoles}</legend>
        {/* 24px boxes: side by side, the browser's 13px checkbox sat 6px from its
            neighbour — under the WCAG 2.5.8 target size at phone width. */}
        <div className="flex flex-wrap gap-3">
          {AUDIENCE_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-1.5 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" className="h-6 w-6 shrink-0" checked={(value.roles ?? []).includes(r)} onChange={() => toggle('roles', r)} data-testid={`audience-role-${r}`} />
              {roleLabels[r] ?? r}
            </label>
          ))}
        </div>
      </fieldset>
      {optionsFailed && <LoadErrorLine onRetry={reloadOptions} testId="audience-options-error" />}
      {options && (
        <div className="grid gap-3 sm:grid-cols-2">
          {list('cohortIds', a.audienceCohorts, options.cohorts.map((o) => ({ id: o.id, label: o.name })))}
          {list('stages', a.audienceStages, options.stages.map((s) => ({ id: s.key, label: s.label })))}
          {list('companyIds', a.audienceCompanies, options.companies.map((o) => ({ id: o.id, label: o.name })))}
          {list('tagIds', a.audienceTags, options.tags.map((o) => ({ id: o.id, label: o.name })))}
          {list('attributes', t.recordAttributes.title, options.attributes.flatMap((f) => f.options.map((o) => ({ id: attributeFilterValue(f.key, o), label: `${attributeLabel(f, locale)}: ${o}` }))))}
        </div>
      )}
      <p className="text-sm text-gray-700 dark:text-gray-200" role="status" data-testid="audience-estimate">
        {Object.keys(value).length === 0 ? `${a.audienceEveryone}. ` : ''}
        {estimate ? fillTemplate(a.audienceEstimate, { n: String(estimate.recipients), m: String(estimate.emailable) }) : estimateFailed ? a.audienceEstimateFailed : null}
      </p>
    </div>
  );
}
