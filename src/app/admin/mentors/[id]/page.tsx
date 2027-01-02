'use client';

import { ReachLink } from '@/components/ui/ReachLink';
import { RecordTitle } from '@/components/RecordTitle';
import { LeftoversList } from '@/components/admin/MentorHandover';
import { RecordAttributesCard } from '@/components/admin/RecordAttributesCard';
import { TagEditor } from '@/components/TagEditor';
import type { TagOption } from '@/components/TagFilter';
import { PersonNotesPanel } from '@/components/admin/PersonNotesPanel';
import { RecordHistoryPanel } from '@/components/admin/RecordHistoryPanel';
import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { leadAddress } from '@/lib/leadContact';
import { realEmail } from '@/lib/leadEmail';
import Link from 'next/link';
import { RecordPager } from '@/components/ui/RecordPager';
import { Users, Star, Pencil } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useStageLabel } from '@/lib/pipelineStagesClient';
import { RoleConvertButton } from '@/components/RoleConvertButton';
import { UserQuickActions } from '@/components/UserQuickActions';
import { useLocale, useT } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { Button } from '@/components/ui/Button';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { FollowUpChip } from '@/components/FollowUpChip';
import { MentorEditDialog } from '@/components/admin/MentorEditDialog';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { FormAnswersPanel } from '@/components/forms/FormAnswersPanel';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { RecordMissing } from '@/components/ui/RecordMissing';
import { May, useWholeOrg } from '@/lib/adminTierClient';

interface MentorRelation {
  id: string;
  status: string;
  pipelineStatus: string;
  startDate: string;
  completedAt?: string | null;
  lifecycleState?: string | null;
  endReasonCode?: string | null;
  nextActionAt?: string | null;
  lastContactAt?: string | null;
  mentee: { id: string; fullName: string; email: string } & Parameters<typeof leadAddress>[0];
  company: { name: string } | null;
  evaluations: { scores: Record<string, number> }[];
}
interface MentorDetail {
  id: string;
  fullName: string;
  email: string;
  role: string;
  department?: string;
  skills: string[];
  mentorCapacity?: number | null;
  acceptingMentees?: boolean | null;
  isActive: boolean;
  tags?: { tag: TagOption }[];
  mentorRelations: MentorRelation[];
}

export default function AdminMentorDetailPage() {
  const id = useParams().id as string;
  const t = useT();
  const wholeOrg = useWholeOrg();
  const nf = useNumberFormat();
  const label = useStageLabel();
  const [user, setUser] = useState<MentorDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const locale = useLocale();

  const load = useCallback(async () => {
    const got = await loadJson<{ user?: MentorDetail }>(`/api/users/${id}`);
    setFailed(got.state === 'failed');
    if (got.state === 'ok') setUser(got.data.user ?? null);
    setLoading(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (loading) return <div className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</div>;
  if (failed) return <LoadErrorCard onRetry={() => void load()} />;
  if (!user) return <RecordMissing list="/admin/mentors" />;

  const relations = user.mentorRelations ?? [];
  const active = relations.filter((r) => r.status === 'ACTIVE');
  const earlier = relations.filter((r) => r.status !== 'ACTIVE');
  const cap = user.mentorCapacity;
  const atCapacity = cap != null && active.length >= cap;

  // Average of every numeric evaluation score across this mentor's relations.
  const scoreValues = relations
    .flatMap((r) => r.evaluations)
    .flatMap((e) => Object.values(e.scores ?? {}))
    .filter((v): v is number => typeof v === 'number' && !isNaN(v));
  const avg = scoreValues.length ? scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length : null;

  return (
    <div>
      <div className="mb-6">
        <RecordPager list="/admin/mentors" id={user.id} label={t.mentorDetail.back} />
        {/* Same header shape as the candidate profile: the identity column is
            the one allowed to give (min-w-0 + break-words), because the action
            column now holds four controls with long labels (#1305). */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <RecordTitle name={user.fullName} />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">{user.fullName}</h1>
            <p className="text-gray-500 break-words"><ReachLink kind="email" value={user.email} />{user.department ? ` · ${user.department}` : ''}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Badge variant={atCapacity ? 'warning' : 'info'} className="flex items-center gap-1">
              <Users className="h-3 w-3" />
              {active.length}{cap != null ? `/${cap}` : ''} {t.mentors.mentee}
            </Badge>
            {!user.isActive && <Badge variant="default">{t.usersAdmin.inactive}</Badge>}
            {user.isActive && user.acceptingMentees === false && <Badge variant="default" data-testid="mentor-not-accepting">{t.mentors.status.not_accepting}</Badge>}
            <May permission="user.write"><Button variant="outline" size="sm" onClick={() => setEditing(true)} data-testid="mentor-edit">
              <Pencil className="h-3.5 w-3.5" />
              {t.mentors.editExpertise}
            </Button></May>
            {/* Message / view-as shortcuts, right where the profile is read (#51). */}
            <UserQuickActions userId={user.id} role={user.role} account={{ email: user.email, isActive: user.isActive }}>
              {/* Convert right where the person is looked at (#1252). */}
              <May permission="user.role_convert"><div data-keep-open><RoleConvertButton userId={user.id} fullName={user.fullName} role={user.role} onDone={load} /></div></May>
            </UserQuickActions>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader><CardTitle>{t.mentorDetail.profile}</CardTitle></CardHeader>
          <div className="space-y-3">
            <div>
              <p className="text-xs text-gray-500 mb-1">{t.mentors.expertise}</p>
              {user.skills.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {user.skills.map((s) => <Badge key={s} variant="info" className="text-xs">{s}</Badge>)}
                </div>
              ) : (
                <p className="text-xs text-amber-600">{t.mentors.noExpertise}</p>
              )}
            </div>
            <div>
              <p className="text-xs text-gray-500">{t.mentors.capacity}</p>
              <p className="text-sm text-gray-900 dark:text-gray-100">{cap != null ? cap : t.mentors.unlimited}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 flex items-center gap-1"><Star className="h-3 w-3" /> {t.mentorDetail.avgRating}</p>
              <p className="text-sm text-gray-900 dark:text-gray-100">{avg != null ? `${nf.score(avg)} / 5` : t.mentorDetail.noRatings}</p>
            </div>
            <TagEditor userId={user.id} initial={(user.tags ?? []).map((x) => x.tag)} />
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>{t.mentorDetail.activeMentees} ({active.length})</CardTitle></CardHeader>
          {active.length === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">{t.mentorDetail.noMentees}</p>
          ) : (
            <div className="divide-y divide-gray-50 dark:divide-gray-800">
              {active.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link href={`/admin/candidates/${r.mentee.id}`} className="text-sm font-medium text-gray-900 dark:text-gray-100 hover:text-blue-600 truncate block">
                      {r.mentee.fullName}
                    </Link>
                    <p className="text-xs text-gray-500 truncate">
                      {[realEmail(r.mentee.email, leadAddress(r.mentee)), r.company?.name].filter(Boolean).join(' · ')}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500" data-testid={`mentee-contact-${r.mentee.id}`}>
                      <span>{t.listView.lastContact}: {r.lastContactAt ? <RelativeTime date={r.lastContactAt} /> : t.listView.neverContacted}</span>
                      <FollowUpChip at={r.nextActionAt} />
                    </p>
                  </div>
                  <Badge variant="default" className="flex-shrink-0">{label(r.pipelineStatus)}</Badge>
                </div>
              ))}
            </div>
          )}
          {earlier.length > 0 && (
            <details className="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800" data-testid="earlier-mentees">
              <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300">{t.mentorDetail.earlierMentees} ({earlier.length})</summary>
              <ul className="mt-2 divide-y divide-gray-50 dark:divide-gray-800">
                {earlier.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                    <Link href={`/admin/candidates/${r.mentee.id}`} className="min-w-0 truncate text-sm text-gray-900 hover:text-blue-600 dark:text-gray-100">{r.mentee.fullName}</Link>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                      {formatDate(r.startDate, locale)}{r.completedAt && ` – ${formatDate(r.completedAt, locale)}`}
                      <RelationLifecycleBadge relation={r} />
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
      </div>
      {editing && <MentorEditDialog mentor={user} onClose={() => setEditing(false)} onSaved={load} />}
      {/* Answers to the org's own questions (#1803); nothing when none is asked. */}
      <div className="mt-6 space-y-6">
        <RecordAttributesCard userId={id} />
        <PersonNotesPanel userId={id} />
        {wholeOrg && <FormAnswersPanel userId={id} />}
        {wholeOrg && <Card><LeftoversList userId={id} asCard /></Card>}
        <RecordHistoryPanel recordId={id} />
      </div>
    </div>
  );
}
