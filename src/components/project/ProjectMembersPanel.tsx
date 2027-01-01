'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { useT, useLocale } from '@/i18n/client';
import { durationSince, formatDateTime } from '@/lib/relativeTime';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { apiFailure } from '@/lib/apiFailure';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { sendRequest } from '@/lib/sendRequest';
import { recordChanged } from '@/lib/recordChange';
import { useConfirm } from '@/components/ui/ConfirmProvider';

// Managing who is on the project (#617/#618/#51).
//
// This used to live in a panel that expanded inside the project *card* on the
// list screen, which meant a project had two half-views: the card (roster,
// members, a flat task checklist) and the detail page (team, goals, meeting).
// The list is a list now; everything about one project happens here.

interface Member {
  role: 'OWNER' | 'MENTOR' | 'MENTEE';
  functionalRole: 'DEVELOPER' | 'TESTER' | 'MARKETING' | null;
  addedAt?: string;
  openGoals?: number;
  user: { id: string; fullName: string; role: string };
}

export function ProjectMembersPanel({
  projectId,
  myId,
  viewerRole,
  isPublic = false,
}: {
  projectId: string;
  myId: string;
  /**
   * The viewer's account role. It only picks where the add pickers are filled
   * from (#2272): an ADMIN reads `/api/users`, which applies the admin tier's
   * program scope; everyone else reads the project's own candidate list, which
   * is exactly the set the member POST accepts from them — for a MENTEE owner,
   * their own mentor(s) and those mentors' other mentees. The server decides;
   * this never widens anything.
   */
  viewerRole: string;
  /**
   * Whether the project is on the public showcase — which decides whether the
   * "approve a join request" advice is actionable at all. Join requests are
   * only accepted on public projects (`code: 'not_public'`), and a
   * mentee-created project starts private and can only be published by an
   * admin, so telling that owner to wait for join requests described a flow
   * that could never happen (#2270).
   */
  isPublic?: boolean;
}) {
  const t = useT();
  const confirm = useConfirm();
  const router = useRouter();
  const locale = useLocale();
  const [members, setMembers] = useState<Member[]>([]);
  const [mentors, setMentors] = useState<{ id: string; fullName: string }[]>([]);
  const [mentees, setMentees] = useState<{ id: string; fullName: string }[]>([]);
  const [addUserId, setAddUserId] = useState('');
  const [addRole, setAddRole] = useState<'OWNER' | 'MENTOR'>('MENTOR');
  const [addMenteeId, setAddMenteeId] = useState('');
  const [addFunc, setAddFunc] = useState<'DEVELOPER' | 'TESTER' | 'MARKETING'>('DEVELOPER');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [peopleFailed, setPeopleFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<{ members?: Member[] }>(`/api/projects/${projectId}/members`);
    if (got.state === 'ok') setMembers(got.data.members ?? []);
    setLoadFailed(got.state === 'failed');
    setLoading(false);
  }, [projectId]);

  useEffect(() => { load(); }, [load]);
  const loadPeople = useCallback(async () => {
    if (viewerRole === 'ADMIN') {
      const got = await loadJson<{ users?: { id: string; fullName: string; role: string }[] }>('/api/users?view=picker');
      if (got.state === 'ok') {
        const users = got.data.users ?? [];
        setMentors(users.filter((u) => u.role === 'MENTOR' || u.role === 'ADMIN'));
        setMentees(users.filter((u) => u.role === 'MENTEE'));
      }
      setPeopleFailed(got.state === 'failed');
      return;
    }
    const got = await loadJson<{ candidates?: { id: string; fullName: string; seats: string[] }[] }>(`/api/projects/${projectId}/members/candidates`);
    if (got.state === 'ok') {
      const people = got.data.candidates ?? [];
      setMentors(people.filter((u) => u.seats.includes('MENTOR')));
      setMentees(people.filter((u) => u.seats.includes('MENTEE')));
    }
    setPeopleFailed(got.state === 'failed');
  }, [viewerRole, projectId]);
  useEffect(() => { void loadPeople(); }, [loadPeople]);

  const call = async (method: 'POST' | 'DELETE', body: Record<string, unknown>) => {
    setError('');
    const res = await sendRequest(`/api/projects/${projectId}/members`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.code === 'last_owner' ? t.projects.lastOwnerError : apiFailure(res, d, t));
      return false;
    }
    await load();
    // The team list and its goals stand on the same page.
    recordChanged();
    router.refresh();
    return true;
  };

  const remove = async (m: Member) => {
    const question = t.projects.confirmRemoveMember.replace('{name}', m.user.fullName);
    const goals = m.openGoals ? ` ${t.projects.openGoalsReturn.replace('{n}', String(m.openGoals))}` : '';
    if (await confirm({ message: question + goals, confirmLabel: t.projects.removeMember, danger: true })) await call('DELETE', { userId: m.user.id });
  };

  // Transfer = make the target an OWNER, then step down yourself.
  const transferTo = async () => {
    if (!addUserId) return;
    if (await call('POST', { userId: addUserId, role: 'OWNER' })) {
      await call('DELETE', { userId: myId });
    }
  };

  if (loading) return null;
  const iAmOwner = members.some((m) => m.user.id === myId && m.role === 'OWNER');

  return (
    <div data-testid="members-panel">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <UserPlus className="h-4 w-4 text-gray-400" /> {t.projects.manageOwners}
      </h2>
      {error && <p role="alert" className="mb-2 text-xs text-red-600">{error}</p>}

      {loadFailed && <LoadErrorLine onRetry={() => void load()} testId="project-members-load-error" />}
      <div className="mb-3 space-y-1" data-testid="owners-members">
        {members.map((m) => (
          <div key={m.user.id} className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={m.role === 'OWNER' ? 'info' : m.role === 'MENTEE' ? 'purple' : 'default'} className="text-xs">
              {m.role === 'OWNER' ? t.projects.roleOwner : m.role === 'MENTEE' ? t.projects.roleMentee : t.projects.roleMentorMember}
            </Badge>
            {m.role === 'MENTEE' && m.functionalRole && (
              <Badge variant="default" className="text-xs">
                {(t.projects.functionalRoles as Record<string, string>)[m.functionalRole]}
              </Badge>
            )}
            <span className="min-w-0 flex-1 text-gray-800 dark:text-gray-200">
              <PersonHoverCard personId={m.user.id} name={m.user.fullName} role={m.user.role} />
              {m.addedAt && (() => {
                const { count, unit } = durationSince(m.addedAt);
                const noun = count === 1 ? t.membership[unit] : t.membership[`${unit}s` as 'days' | 'months' | 'years'];
                // Already a distance ("for 3 months"), so it only gains the exact
                // moment on hover; a "… ago" RelativeTime would not fit the sentence.
                return (
                  <span className="ml-1.5 text-xs text-gray-400" title={formatDateTime(m.addedAt, locale)}>
                    · {t.membership.inProjectFor.replace('{d}', `${count} ${noun}`)}
                  </span>
                );
              })()}
            </span>
            <button
              type="button"
              onClick={() => void remove(m)}
              aria-label={`${t.projects.removeMember}: ${m.user.fullName}`}
              data-testid={`member-remove-${m.user.id}`}
              className="-m-1 p-1.5 text-gray-400 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      <>
        {/* Owners & mentors. Stacked on a phone: three controls side by side leave
            the select ~60px wide and unreadable. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="w-full min-w-0 sm:w-56">
            <SearchSelect
              label={t.projects.manageOwners}
              hideLabel
              small
              testId="member-picker"
              value={addUserId}
              onChange={setAddUserId}
              options={[{ value: '', label: '—' }, ...mentors.filter((m) => !members.some((x) => x.user.id === m.id)).map((m) => ({ value: m.id, label: m.fullName }))]}
            />
          </div>
          <select aria-label={t.projects.memberRole}
            data-testid="member-role-picker"
            value={addRole}
            onChange={(e) => setAddRole(e.target.value as 'OWNER' | 'MENTOR')}
            className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-auto"
          >
            <option value="MENTOR">{t.projects.roleMentorMember}</option>
            <option value="OWNER">{t.projects.roleOwner}</option>
          </select>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={!addUserId} onClick={() => call('POST', { userId: addUserId, role: addRole }).then((ok) => { if (ok) setAddUserId(''); })} data-testid="member-add">
              {t.projects.add}
            </Button>
            {iAmOwner && (
              <Button type="button" size="sm" variant="secondary" disabled={!addUserId} onClick={transferTo} data-testid="member-transfer">
                {t.projects.transfer}
              </Button>
            )}
          </div>
        </div>

        {/* Mentee members with a functional (job) role (#51). */}
        <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800">
          <p className="mb-2 text-xs font-medium text-gray-500 dark:text-gray-400">{t.projects.addMenteeMember}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="w-full min-w-0 sm:w-56">
              <SearchSelect
                label={t.projects.addMenteeMember}
                hideLabel
                small
                testId="mentee-picker"
                value={addMenteeId}
                onChange={setAddMenteeId}
                options={[{ value: '', label: '—' }, ...mentees.filter((m) => !members.some((x) => x.user.id === m.id)).map((m) => ({ value: m.id, label: m.fullName }))]}
              />
            </div>
            <select aria-label={t.projects.memberRole}
              value={addFunc}
              onChange={(e) => setAddFunc(e.target.value as 'DEVELOPER' | 'TESTER' | 'MARKETING')}
              data-testid="functional-role-picker"
              className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-auto"
            >
              {(['DEVELOPER', 'TESTER', 'MARKETING'] as const).map((fr) => (
                <option key={fr} value={fr}>{(t.projects.functionalRoles as Record<string, string>)[fr]}</option>
              ))}
            </select>
            <Button type="button" size="sm" variant="outline" disabled={!addMenteeId} onClick={() => call('POST', { userId: addMenteeId, role: 'MENTEE', functionalRole: addFunc }).then((ok) => { if (ok) setAddMenteeId(''); })} data-testid="mentee-add">
              {t.projects.add}
            </Button>
          </div>
          {peopleFailed && <div className="mt-2"><LoadErrorLine onRetry={loadPeople} testId="project-people-load-error" /></div>}
          {mentees.length === 0 && !peopleFailed && <p className="mt-1.5 text-xs text-gray-400">{t.projects.noMenteesToAdd}</p>}
        </div>
        {/* A mentee owner's pickers hold only the people they are connected to
            through their mentorship; anyone else still arrives by a join
            request (public projects) or an admin. */}
        {viewerRole === 'MENTEE' && (
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400" data-testid="members-add-hint">
            {isPublic ? t.projects.ownerInviteViaJoinRequests : t.projects.ownerInviteAskAdmin}
          </p>
        )}
      </>
    </div>
  );
}
