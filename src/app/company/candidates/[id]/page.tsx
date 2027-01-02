'use client';

import { RecordTitle } from '@/components/RecordTitle';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, FileText, ExternalLink, Star, Bookmark, ThumbsDown, Check, ShieldCheck, FolderGit2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useStageLabel } from '@/lib/pipelineStagesClient';
import { useT } from '@/i18n/client';
import { CompanyOutreachRequest } from '@/components/CompanyOutreachRequest';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { cvViewHref } from '@/lib/cvLink';
import { PageLoading } from '@/components/ui/Skeleton';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { MissingRecord } from '@/components/MissingRecord';
import { LoadErrorCard, LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useNumberFormat } from '@/lib/useNumberFormat';

type InterestStatus = 'INTERESTED' | 'SHORTLISTED' | 'PASS';
interface Interest { status: InterestStatus; note?: string | null }

interface Candidate {
  id: string;
  fullName: string;
  avatarUrl?: string | null;
  university?: string | null;
  department?: string | null;
  graduationYear?: number | null;
  city?: string | null;
  bio?: string | null;
  targetPosition?: string | null;
  skills: string[];
  skillLevels?: Record<string, number> | null;
  verifiedLevels?: Record<string, number>;
  cvUrl?: string | null;
  linkedinUrl?: string | null;
  githubUrl?: string | null;
  portfolioUrl?: string | null;
  pipelineStatus: string | null;
  mentorName: string | null;
}

interface VerifiedEvaluation {
  id: string;
  type: 'INTERIM' | 'FINAL';
  scores: Record<string, number> | null;
  comment?: string | null;
  createdAt: string;
  authorName: string;
}
interface VerifiedProject {
  id: string;
  name: string;
  description?: string | null;
  technologies: string[];
  repoUrl?: string | null;
  demoUrl?: string | null;
  status: string;
  tasksTotal: number;
  tasksDone: number;
}
interface Verified {
  evaluations: VerifiedEvaluation[];
  projects: VerifiedProject[];
}

// Read-only candidate detail for a COMPANY user (EPIC: company candidate
// detail). Authorized server-side by a mentorship relation to this company.
export default function CompanyCandidateDetailPage() {
  const t = useT();
  const nf = useNumberFormat();
  const label = useStageLabel();
  const { id } = useParams<{ id: string }>();
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [verified, setVerified] = useState<Verified | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [interest, setInterest] = useState<Interest | null>(null);
  const [interestState, setInterestState] = useState<LoadState>('loading');
  const [interestError, setInterestError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState<InterestStatus | null>(null);
  const [saved, setSaved] = useState(false);
  // Debounced note auto-save state (distinct from the status-change "saved").
  const [noteState, setNoteState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  // The last note value we persisted, so the auto-save effect only fires on a
  // genuine change (and never on the initial load).
  const savedNote = useRef('');

  const loadCandidate = useCallback(async () => {
    setLoading(true);
    const got = await loadJson<{ candidate: Candidate; verified?: Verified | null }>(`/api/company/candidates/${id}`);
    if (got.state === 'ok') {
      setCandidate(got.data.candidate);
      setVerified(got.data.verified ?? null);
    }
    setLoadFailed(got.state === 'failed');
    setLoading(false);
  }, [id]);
  // The status buttons and the note wait for the stored answer (#4208): a click
  // sends the note along, so an unread one would be replaced by an empty box.
  const loadInterest = useCallback(async () => {
    const got = await loadJson<{ interest?: Interest | null }>(`/api/company/interests?menteeId=${id}`);
    if (got.state === 'failed') { setInterestState('failed'); return; }
    const stored = got.state === 'ok' ? got.data.interest : null;
    if (stored) {
      savedNote.current = stored.note ?? '';
      setNote(stored.note ?? '');
      setInterest(stored);
    }
    setInterestState('ready');
  }, [id]);
  useEffect(() => { void loadCandidate(); }, [loadCandidate]);
  useEffect(() => { void loadInterest(); }, [loadInterest]);

  // POST the interest (create/update). The server only re-notifies the mentor
  // when the status actually changes, so note-only saves stay silent.
  const persist = useCallback(async (status: InterestStatus, noteVal: string): Promise<Interest | null> => {
    const res = await sendRequest('/api/company/interests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ menteeId: id, status, note: noteVal }),
    });
    if (!res.ok) {
      setInterestError(apiFailure(res, await res.json().catch(() => ({})), t));
      return null;
    }
    setInterestError('');
    const body = await res.json();
    savedNote.current = noteVal;
    setInterest(body.interest);
    return body.interest;
  }, [id, t]);

  const setStatus = async (status: InterestStatus) => {
    setSaving(status);
    setSaved(false);
    try {
      if (await persist(status, note)) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      }
    } finally {
      setSaving(null);
    }
  };

  // Auto-save the note after the user pauses typing. Requires an existing
  // status to attach to (the API needs one); before any status is picked, the
  // note is saved with the first status click instead. This fixes the case
  // where a status was chosen first and the note typed afterwards.
  useEffect(() => {
    if (!interest) return;
    if (note === savedNote.current) return;
    setNoteState('saving');
    const timer = setTimeout(async () => {
      const ok = await persist(interest.status, note);
      setNoteState(ok ? 'saved' : 'failed');
      if (ok) setTimeout(() => setNoteState('idle'), 2000);
    }, 800);
    return () => clearTimeout(timer);
  }, [note, interest, persist]);

  if (loading) return <PageLoading label={t.common.loading} />;
  if (loadFailed) return <LoadErrorCard onRetry={() => void loadCandidate()} testId="company-candidate-load-error" />;
  if (!candidate) return <MissingRecord backHref="/company" />;

  const links = [
    { label: 'LinkedIn', url: candidate.linkedinUrl },
    { label: 'GitHub', url: candidate.githubUrl },
    { label: t.profileForm.portfolio, url: candidate.portfolioUrl },
  ].filter((l) => l.url);

  return (
    <div>
      <Link href="/company" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline mb-4">
        <ArrowLeft className="h-4 w-4" /> {t.company.back}
      </Link>

      <Card>
        <div className="flex items-start gap-4 mb-4">
          {candidate.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={candidate.avatarUrl} alt={candidate.fullName} className="w-16 h-16 shrink-0 rounded-2xl object-cover border border-gray-200 dark:border-gray-700" />
          ) : (
            <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/40 rounded-2xl flex items-center justify-center flex-shrink-0">
              <span className="text-blue-700 dark:text-blue-300 font-bold text-2xl">{candidate.fullName?.[0] ?? '?'}</span>
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <RecordTitle name={candidate.fullName} />
              <h1 className="min-w-0 text-xl font-bold text-gray-900 dark:text-gray-100">{candidate.fullName}</h1>
              {candidate.pipelineStatus && <Badge variant="info">{label(candidate.pipelineStatus)}</Badge>}
            </div>
            {candidate.targetPosition && <p className="text-blue-600 dark:text-blue-400 text-sm font-medium mt-0.5">{candidate.targetPosition}</p>}
            {candidate.mentorName && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t.company.mentor}: {candidate.mentorName}</p>}
          </div>
        </div>

        {candidate.bio && <p className="text-sm text-gray-700 dark:text-gray-300 mb-4 whitespace-pre-line">{candidate.bio}</p>}

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm mb-4">
          {candidate.university && (
            <div>
              <dt className="text-gray-500 dark:text-gray-400">{t.profileForm.university}</dt>
              <dd className="text-gray-900 dark:text-gray-100">{candidate.university}</dd>
            </div>
          )}
          {candidate.department && (
            <div>
              <dt className="text-gray-500 dark:text-gray-400">{t.profileForm.department}</dt>
              <dd className="text-gray-900 dark:text-gray-100">{candidate.department}</dd>
            </div>
          )}
          {candidate.graduationYear && (
            <div>
              <dt className="text-gray-500 dark:text-gray-400">{t.profileForm.graduationYear}</dt>
              <dd className="text-gray-900 dark:text-gray-100">{candidate.graduationYear}</dd>
            </div>
          )}
          {candidate.city && (
            <div>
              <dt className="text-gray-500 dark:text-gray-400">{t.profileForm.city}</dt>
              <dd className="text-gray-900 dark:text-gray-100">{candidate.city}</dd>
            </div>
          )}
        </dl>

        {candidate.skills.length > 0 && (
          <div className="mb-4">
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-1.5">{t.profileForm.skills}</p>
            <div className="flex flex-wrap gap-1.5">
              {candidate.skills.map((s) => (
                <Badge
                  key={s}
                  variant={candidate.verifiedLevels?.[s] ? 'success' : 'info'}
                  className="text-xs"
                  title={candidate.verifiedLevels?.[s] ? t.skillConfirm.verifiedTitle : undefined}
                  data-testid={candidate.verifiedLevels?.[s] ? 'skill-verified' : undefined}
                >
                  {s}
                  {candidate.verifiedLevels?.[s]
                    ? ` · ${candidate.verifiedLevels[s]}/5 ✓`
                    : candidate.skillLevels?.[s] ? ` · ${candidate.skillLevels[s]}/5` : ''}
                </Badge>
              ))}
            </div>
          </div>
        )}

        {(candidate.cvUrl || links.length > 0) && <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
          {candidate.cvUrl && (
            <a href={cvViewHref(candidate.cvUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:underline">
              <FileText className="h-4 w-4" /> {t.cv.view}
            </a>
          )}
          {links.map((l) => (
            <a key={l.label} href={l.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-gray-600 dark:text-gray-300 hover:underline">
              <ExternalLink className="h-4 w-4" /> {l.label}
            </a>
          ))}
        </div>}
      </Card>

      {/* Ask to message the candidate (#1840) — mentor-gated, server-checked. */}
      <CompanyOutreachRequest menteeId={id} />

      {verified && (
        <Card className="mt-4" data-testid="verified-card">
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheck className="h-4 w-4 text-green-600 dark:text-green-400" />
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t.company.verifiedTitle}</p>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t.company.verifiedHint}</p>

          {verified.evaluations.length === 0 && verified.projects.length === 0 && (
            <p className="text-sm text-gray-400">{t.company.verifiedNone}</p>
          )}

          {verified.evaluations.length > 0 && (
            <div className="mb-4">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">{t.company.verifiedEvaluations}</p>
              <ul className="space-y-2">
                {verified.evaluations.map((e) => {
                  const scores = e.scores ? Object.entries(e.scores) : [];
                  const avg = scores.length ? scores.reduce((s, [, v]) => s + Number(v), 0) / scores.length : null;
                  return (
                    <li key={e.id} className="rounded-lg border border-gray-100 dark:border-gray-800 p-3 bg-green-50 dark:bg-green-900/10">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <Badge variant={e.type === 'FINAL' ? 'success' : 'info'} className="text-xs">
                          {e.type === 'FINAL' ? t.company.verifiedFinal : t.company.verifiedInterim}
                        </Badge>
                        {avg !== null && (
                          <span className="inline-flex items-center gap-0.5 text-xs text-amber-600 dark:text-amber-400">
                            <Star className="h-3.5 w-3.5 fill-current" /> {nf.score(avg)}/5
                          </span>
                        )}
                        <span className="text-xs text-gray-400">{t.company.verifiedBy.replace('{name}', e.authorName)}</span>
                      </div>
                      {e.comment && <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line">{e.comment}</p>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {verified.projects.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">{t.company.verifiedProjects}</p>
              <ul className="space-y-2">
                {verified.projects.map((p) => (
                  <li key={p.id} className="rounded-lg border border-gray-100 dark:border-gray-800 p-3">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <FolderGit2 className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                      <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{p.name}</span>
                      {p.tasksTotal > 0 && (
                        <span className="text-xs text-gray-400">
                          {t.company.verifiedTasks.replace('{done}', String(p.tasksDone)).replace('{total}', String(p.tasksTotal))}
                        </span>
                      )}
                    </div>
                    {p.description && <p className="text-sm text-gray-600 dark:text-gray-300 mb-1.5 whitespace-pre-line">{p.description}</p>}
                    {p.technologies.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-1.5">
                        {p.technologies.map((tech) => (
                          <Badge key={tech} variant="info" className="text-xs">{tech}</Badge>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      {p.repoUrl && (
                        <a href={p.repoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline">
                          <ExternalLink className="h-3.5 w-3.5" /> {p.repoUrl.includes('github') ? 'GitHub' : 'Repo'}
                        </a>
                      )}
                      {p.demoUrl && (
                        <a href={p.demoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline">
                          <ExternalLink className="h-3.5 w-3.5" /> Demo
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      <Card className="mt-4">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-1">{t.company.interestTitle}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t.company.interestHint}</p>

        {interestState === 'failed' && <LoadErrorLine onRetry={() => void loadInterest()} testId="company-interest-load-error" />}
        <div className="flex flex-wrap gap-2 mb-3">
          <Button
            type="button"
            variant={interest?.status === 'INTERESTED' ? 'primary' : 'outline'}
            size="sm"
            loading={saving === 'INTERESTED'}
            disabled={interestState !== 'ready'}
            onClick={() => setStatus('INTERESTED')}
          >
            <Star className="h-4 w-4 mr-1" /> {t.company.interested}
          </Button>
          <Button
            type="button"
            variant={interest?.status === 'SHORTLISTED' ? 'primary' : 'outline'}
            size="sm"
            loading={saving === 'SHORTLISTED'}
            disabled={interestState !== 'ready'}
            onClick={() => setStatus('SHORTLISTED')}
          >
            <Bookmark className="h-4 w-4 mr-1" /> {t.company.shortlisted}
          </Button>
          <Button
            type="button"
            variant={interest?.status === 'PASS' ? 'danger' : 'outline'}
            size="sm"
            loading={saving === 'PASS'}
            disabled={interestState !== 'ready'}
            onClick={() => setStatus('PASS')}
          >
            <ThumbsDown className="h-4 w-4 mr-1" /> {t.company.pass}
          </Button>
        </div>

        <Textarea
          value={note}
          disabled={interestState !== 'ready'}
          onChange={(e) => setNote(e.target.value)}
          aria-label={t.company.notePlaceholder}
          placeholder={t.company.notePlaceholder}
          rows={3}
          maxLength={TEXT_LIMITS.companyInterestNote}
          showCounter
          wrapperClassName="mb-2"
        />
        {interestError ? (
          <div role="alert" data-testid="company-interest-error" className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-red-600 dark:text-red-400">{interestError}</p>
            {noteState === 'failed' && interest && (
              <Button type="button" variant="outline" size="sm" onClick={() => void setStatus(interest.status)}>{t.errorBoundary.retry}</Button>
            )}
          </div>
        ) : saved ? (
          <p className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
            <Check className="h-3.5 w-3.5" /> {t.company.interestSaved}
          </p>
        ) : noteState === 'saving' ? (
          <p className="text-xs text-gray-400 flex items-center gap-1">{t.company.noteSaving}</p>
        ) : noteState === 'saved' ? (
          <p className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
            <Check className="h-3.5 w-3.5" /> {t.company.noteSaved}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
