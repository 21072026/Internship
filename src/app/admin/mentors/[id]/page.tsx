'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { leadAddress } from '@/lib/leadContact';
import { realEmail } from '@/lib/leadEmail';
import Link from 'next/link';
import { RecordPager } from '@/components/ui/RecordPager';
import { Users, Star } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useStageLabel } from '@/lib/pipelineStagesClient';
import { RoleConvertButton } from '@/components/RoleConvertButton';
import { UserQuickActions } from '@/components/UserQuickActions';
import { useT } from '@/i18n/client';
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
  const cap = user.mentorCapacity;
  const atCapacity = cap != null && cap > 0 && active.length >= cap;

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
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">{user.fullName}</h1>
            <p className="text-gray-500 break-words">{user.email}{user.department ? ` · ${user.department}` : ''}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Badge variant={atCapacity ? 'warning' : 'info'} className="flex items-center gap-1">
              <Users className="h-3 w-3" />
              {active.length}{cap != null ? `/${cap}` : ''} {t.mentors.mentee}
            </Badge>
            {/* Message / view-as shortcuts, right where the profile is read (#51). */}
            <UserQuickActions userId={user.id} role={user.role} />
            {/* Convert right where the person is looked at (#1252). */}
            <May permission="user.role_convert"><RoleConvertButton userId={user.id} fullName={user.fullName} role={user.role} onDone={load} /></May>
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
                  </div>
                  <Badge variant="default" className="flex-shrink-0">{label(r.pipelineStatus)}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      {/* Answers to the org's own questions (#1803); nothing when none is asked. */}
      <div className="mt-6">
        {wholeOrg && <FormAnswersPanel userId={id} />}
      </div>
    </div>
  );
}
