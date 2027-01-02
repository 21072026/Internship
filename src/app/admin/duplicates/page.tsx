'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useT } from '@/i18n/client';
import { Badge } from '@/components/ui/Badge';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { DuplicateQueue, type QueueKind } from './DuplicateQueue';

// Records that look like one: people (#841) and companies (#4352).

interface PersonRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  university: string | null;
  createdAt: string;
  isActive: boolean;
}

interface PersonPreview {
  id: string;
  hasLogin: boolean;
  /** Kept, this record would take over the other one's login. */
  takesLogin: boolean;
  relations: { mentor: string; active: boolean; stage: string }[];
  counts: Record<string, number>;
}

interface CompanyRecord {
  id: string;
  name: string;
  country: string | null;
  vatId: string | null;
  websiteUrl: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  createdAt: string;
}

interface CompanyPreview {
  id: string;
  logins: number;
  /** The company objected to advertising. */
  objected: boolean;
  counts: Record<string, number>;
}

const muted = 'text-xs text-gray-500 dark:text-gray-400';
const recordBox = 'min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 p-3';
const recordLink = 'min-w-0 break-words font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-300 hover:underline';

function CreatedLine({ at }: { at: string }) {
  const t = useT();
  return (
    <p className={muted}>
      {t.duplicates.createdAt}: <RelativeTime date={at} />
    </p>
  );
}

function CountsLine({ counts, labels }: { counts: Record<string, number>; labels: Record<string, string> }) {
  const shown = Object.entries(counts).filter(([, n]) => n > 0);
  return <p className={muted}>{shown.map(([key, n]) => `${labels[key] ?? key}: ${n}`).join(' · ')}</p>;
}

function PersonSummary({ record }: { record: PersonRecord }) {
  const t = useT();
  return (
    <div className={recordBox}>
      <div className="flex items-start justify-between gap-2">
        <Link href={`/admin/candidates/${record.id}`} className={recordLink}>
          {record.fullName}
        </Link>
        <Badge variant={record.isActive ? 'success' : 'danger'}>{record.isActive ? t.candidates.activeTab : t.candidates.inactive}</Badge>
      </div>
      <div className="mt-2 space-y-1 text-sm text-gray-600 dark:text-gray-300">
        <p className="truncate">{record.email}</p>
        {record.university && <p className="break-words">🎓 {record.university}</p>}
        {record.phone && <p>📞 {record.phone}</p>}
        <CreatedLine at={record.createdAt} />
      </div>
    </div>
  );
}

function PersonRelated({ preview }: { preview: PersonPreview }) {
  const t = useT();
  const d = t.duplicates;
  return (
    <>
      {preview.relations.length === 0 && <p>{d.noRelations}</p>}
      {preview.relations.map((rel, i) => (
        <p key={i} className="break-words">
          {rel.mentor} · {rel.stage} · {rel.active ? d.activeRelation : d.closedRelation}
        </p>
      ))}
      <CountsLine counts={preview.counts} labels={d.counts} />
      {!preview.hasLogin && <p className={muted}>{d.noLogin}</p>}
    </>
  );
}

function PersonNotes({ kept }: { kept: PersonPreview }) {
  const t = useT();
  if (!kept.takesLogin) return null;
  return <p className="text-sm text-gray-700 dark:text-gray-300" data-testid="merge-takes-login">{t.duplicates.takesLogin}</p>;
}

function CompanySummary({ record }: { record: CompanyRecord }) {
  const t = useT();
  return (
    <div className={recordBox}>
      <Link href={`/admin/companies/${record.id}`} className={recordLink}>
        {record.name}
      </Link>
      <div className="mt-2 space-y-1 break-words text-sm text-gray-600 dark:text-gray-300">
        {(record.contactName || record.contactEmail) && <p>{[record.contactName, record.contactEmail].filter(Boolean).join(' · ')}</p>}
        {record.contactPhone && <p>📞 {record.contactPhone}</p>}
        {record.websiteUrl && <p>{record.websiteUrl}</p>}
        {(record.country || record.vatId) && (
          <p>{[record.country, record.vatId && `${t.duplicates.company.vatId} ${record.vatId}`].filter(Boolean).join(' · ')}</p>
        )}
        <CreatedLine at={record.createdAt} />
      </div>
    </div>
  );
}

function CompanyRelated({ preview }: { preview: CompanyPreview }) {
  const t = useT();
  const c = t.duplicates.company;
  const nothing = preview.logins === 0 && Object.values(preview.counts).every((n) => n === 0);
  return nothing ? <p>{c.nothingLinked}</p> : <CountsLine counts={{ ...preview.counts, logins: preview.logins }} labels={c.counts} />;
}

function CompanyNotes({ kept, absorbed }: { kept: CompanyPreview; absorbed: CompanyPreview }) {
  const t = useT();
  const c = t.duplicates.company;
  return (
    <div className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
      {absorbed.logins > 0 && <p data-testid="merge-moves-logins">{c.movesLogins.replace('{count}', String(absorbed.logins))}</p>}
      {(kept.objected || absorbed.objected) && <p data-testid="merge-objected">{c.objected}</p>}
    </div>
  );
}

const TABS = ['people', 'companies'] as const;

export default function DuplicatesPage() {
  const t = useT();
  const d = t.duplicates;
  const [tab, selectTab] = useUrlTab(TABS);

  const people = useMemo<QueueKind<PersonRecord, PersonPreview>>(
    () => ({
      kind: 'USER',
      api: '/api/admin/duplicates',
      copy: d,
      strong: ['email', 'phone'],
      nameOf: (r) => r.fullName,
      Summary: PersonSummary,
      Related: PersonRelated,
      Notes: PersonNotes,
    }),
    [d],
  );
  const companies = useMemo<QueueKind<CompanyRecord, CompanyPreview>>(
    () => ({
      kind: 'COMPANY',
      api: '/api/admin/duplicates/companies',
      copy: d.company,
      strong: ['vatId', 'externalId', 'email', 'phone'],
      nameOf: (r) => r.name,
      Summary: CompanySummary,
      Related: CompanyRelated,
      Notes: CompanyNotes,
    }),
    [d],
  );

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold text-gray-900 dark:text-gray-100">{d.title}</h1>
      <TabStrip
        variant="segment"
        label={d.title}
        tabs={[
          { key: 'people', label: t.nav.candidates },
          { key: 'companies', label: t.nav.companies },
        ]}
        active={tab}
        onSelect={selectTab}
        idPrefix="duplicates-tab"
        className="mb-6"
      />
      {/* Keyed: each tab starts with its own list, filter and messages. */}
      {tab === 'people' ? <DuplicateQueue key="people" kind={people} /> : <DuplicateQueue key="companies" kind={companies} />}
    </div>
  );
}
