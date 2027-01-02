'use client';

import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import Link from 'next/link';
import { fieldErrorText } from '@/lib/fieldErrorText';
import { useState, useEffect, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import { Send, Mail, Copy, Check, CheckCircle2, Circle } from 'lucide-react';
import { useT, useLocale } from '@/i18n/client';
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { parseGateBody, type GateInfo } from '@/lib/upgradePrompt';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { formatMentorAvailability } from '@/lib/mentorAvailabilityLabel';
import type { MentorAvailability } from '@/lib/mentorAvailability';
import { copyToClipboard } from '@/lib/clipboard';
import { locales } from '@/i18n/config';
import { useVertical } from '@/lib/verticalClient';
import { verticalHasCapability } from '@/lib/verticals';
import { PersonPicker, type PickedPerson } from '@/components/ui/PersonPicker';
import { adminFailure } from '@/lib/adminFailure';
import { ShownError, shownMessage } from '@/lib/apiFailure';
import { useShortList } from '@/components/ui/ShortList';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useOptions } from '@/lib/useOptions';
import { OptionsError } from '@/components/ui/OptionsError';
import { loadJson } from '@/lib/loadJson';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { JoinLinkCard } from '@/components/admin/JoinLinkCard';

const inviteSchema = z.object({
  // Optional since #670: an empty address mints a shareable link instead of
  // sending mail. Anything typed still has to be a real address.
  email: z.union([z.string().email('email'), z.literal('')]).optional(),
  label: z.string().max(120, 'tooLong').optional(),
  role: z.enum(['MENTOR', 'MENTEE', 'ADMIN']),
  // Which language the invitation email is written in (#1720). The invitee has
  // no account and therefore no stored preference, so this is the one thing only
  // the inviter can supply; it defaults to their own UI language below.
  locale: z.enum(locales),
  // Optional counterpart + project: with these set, registering through the link
  // creates the mentorship and the project membership straight away (#51).
  mentorId: z.string().optional(),
  menteeId: z.string().optional(),
  projectId: z.string().optional(),
});

type InviteData = z.infer<typeof inviteSchema>;


type Invite = { id: string; email: string | null; label: string | null; role: string; used: boolean; createdAt: string; expiresAt: string; openedAt: string | null; registeredAt: string | null; verifiedAt: string | null; registerUrl: string | null };

export default function InvitePage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const hasProjects = verticalHasCapability(useVertical(), 'projects');
  // From the dictionary, not literals (#2558): the same labels the users list
  // shows, so a vertical overlay can name MENTOR a rep and MENTEE a lead.
  const roleOptions = [
    { value: 'MENTEE', label: t.roleNames.mentee },
    { value: 'MENTOR', label: t.roleNames.mentor },
    { value: 'ADMIN', label: t.roleNames.admin },
  ];
  const locale = useLocale();
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  // The address of somebody on the list who only lacks the sign-in link.
  const [needsAccess, setNeedsAccess] = useState('');
  // The admin-seat quota (#1752) renders the upgrade prompt, not a sentence.
  const [gate, setGate] = useState<GateInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  // Persistent list from the server (survives refresh), plus any freshly-minted
  // register links (the GET list omits tokens for security).
  const [invites, setInvites] = useState<Invite[]>([]);
  const [failed, setFailed] = useState(false);
  // The rest is one click away here, the whole history on the board.
  const recent = useShortList(invites, 5, 'invites-show-all');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    const got = await loadJson<{ invitations?: Invite[] }>('/api/invite');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setInvites(got.data.invitations ?? []);
  }, []);
  useEffect(() => { loadInvites(); }, [loadInvites]);

  const statusOf = (i: { used: boolean; expiresAt: string }) =>
    i.used ? 'accepted' : new Date(i.expiresAt) < new Date() ? 'expired' : 'pending';

  const resend = async (id: string) => {
    setBusyId(id);
    try {
      const res = await write(`/api/invite/${id}`, { method: 'POST' });
      if (res.ok) {
        const d = await res.json();
        if (d.registerUrl) setLinks((p) => ({ ...p, [id]: d.registerUrl }));
        toast(d.emailSent ? t.invite.resent : t.invite.resentNoEmail);
        await loadInvites();
      }
    } finally {
      setBusyId(null);
    }
  };

  const cancelInvite = async (id: string) => {
    if (!(await confirm({ message: t.invite.cancelQuestion, confirmLabel: t.invite.cancelConfirm, danger: true }))) return;
    setBusyId(id);
    try {
      const res = await write(`/api/invite/${id}`, { method: 'DELETE' });
      if (res.ok) await loadInvites();
    } finally {
      setBusyId(null);
    }
  };

    const copyLink = async (url: string) => {
     const didCopy = await copyToClipboard(url);

     if (!didCopy) return;

      setCopied(url);
      setTimeout(() => setCopied(null), 1500);
    };

  // Pickers for the auto-connect fields. The mentor picker carries
  // capacity/availability (#942) so the admin can see load before pre-linking
  // a mentor to a MENTEE invite; the mentee picker only ever needs a name.
  const [mentors, setMentors] = useState<
    { id: string; fullName: string; mentorCapacity: number | null; activeMenteeCount: number; availability: MentorAvailability }[]
  >([]);
  // The mentee to pre-link is searched on the server (#1437); this is the pick.
  const [pickedMentee, setPickedMentee] = useState<PickedPerson | null>(null);
  // Without the list the field would offer nobody, as if there were no mentors.
  const [mentorsFailed, setMentorsFailed] = useState(false);
  const [mentorsAttempt, setMentorsAttempt] = useState(0);
  useEffect(() => {
    // Mentors only (#1437) — the mentee side is a server-side search.
    fetch('/api/users?view=mentorAvailability&roles=ADMIN,MENTOR')
      .then((r) => { if (!r.ok) throw new Error('load'); setMentorsFailed(false); return r.json(); })
      .then((d) => {
        const users = (d.users ?? []) as {
          id: string;
          fullName: string;
          role: string;
          mentorCapacity: number | null;
          activeMenteeCount: number;
          availability: MentorAvailability;
        }[];
        setMentors(
          users
            .filter((u) => u.role === 'MENTOR' || u.role === 'ADMIN')
            .map((u) => ({
              id: u.id,
              fullName: u.fullName,
              mentorCapacity: u.mentorCapacity,
              activeMenteeCount: u.activeMenteeCount,
              availability: u.availability,
            }))
        );
      })
      .catch(() => setMentorsFailed(true));
  }, [mentorsAttempt]);
  // Projects are an internship module: a vertical without it (MARKETING) has
  // no project to add anyone to, so the field and its fetch are skipped.
  const projectOptions = useOptions<{ id: string; name: string }>(hasProjects ? '/api/projects' : null, 'projects');

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<InviteData>({
    resolver: zodResolver(inviteSchema),
    // The admin's own UI language is the default: a Turkish program is run from
    // a Turkish console, and its invitees read Turkish (#1720).
    defaultValues: { role: 'MENTEE', locale },
  });

  // `?role=MENTOR` preselects the role — the first-run panel's "invite your
  // mentors" step links here (#1751). Read once after mount rather than through
  // useSearchParams, which would need a Suspense boundary around the page.
  useEffect(() => {
    const role = new URLSearchParams(window.location.search).get('role');
    if (role === 'MENTOR' || role === 'MENTEE') setValue('role', role);
  }, [setValue]);

  const watchedRole = watch('role');

  // Does the actual POST — called either directly (available mentor, or no
  // mentor picked at all) or after the confirmation dialog is accepted
  // (at_capacity/not_accepting). The response's `warnings` (#942) are
  // accepted defensively and otherwise ignored: the confirmation already
  // happened client-side before this ran, so a second dialog off the same
  // warning would just be a duplicate.
  const sendInvite = async (data: InviteData) => {
    setLoading(true);
    setError('');
    setNeedsAccess('');
    setGate(null);
    setSuccess('');

    try {
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          // Empty select → no counterpart, rather than an empty string the API
          // would have to interpret.
          mentorId: data.mentorId || undefined,
          menteeId: data.menteeId || undefined,
          projectId: data.projectId || undefined,
          email: data.email || undefined,
          label: data.label || undefined,
        }),
      });

      const body = await res.json();

      if (!res.ok) {
        // #419: pre-linking a mentee who already has an active mentor is
        // refused here, at the form, rather than silently at registration.
        // Keyed on `code`, so it stays right when the route gains other 409s.
        if (body.code === 'already_mentored') {
          setError(t.assignMentor.alreadyAssigned);
          return;
        }
        if (body.code === 'needs_access') {
          setNeedsAccess(data.email ?? '');
          return;
        }
        const wall = parseGateBody(body);
        if (wall) {
          setGate(wall);
          return;
        }
        throw new ShownError(adminFailure(res, body, t));
      }

      setSuccess(
        body.emailSent
          ? `${t.invite.emailedTo} ${data.email}`
          : data.email
            ? t.invite.createdNoEmail
            : t.invite.createdLinkOnly
      );
      if (body.invitationId && body.registerUrl) setLinks((p) => ({ ...p, [body.invitationId]: body.registerUrl }));
      await loadInvites();
      reset({ role: 'MENTEE', locale });
      setPickedMentee(null);
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setLoading(false);
    }
  };

  // Held for confirmation (#942) when a MENTEE invite pre-links a mentor
  // whose server-reported availability.status is at_capacity/not_accepting —
  // read straight off the `mentors` list already fetched from
  // /api/users?view=mentorAvailability, never recomputed here.
  const [pendingInvite, setPendingInvite] = useState<{ data: InviteData; status: 'at_capacity' | 'not_accepting' } | null>(null);

  // Gate before sendInvite: only interrupts with a dialog when the invite
  // pre-links a mentor (role MENTEE + mentorId chosen) whose availability is
  // at_capacity/not_accepting. Everything else — no mentor picked, or one
  // that's available — goes straight through, same as before #942.
  const onSubmit = handleSubmit((data) => {
    if (data.role === 'MENTEE' && data.mentorId) {
      const status = mentors.find((m) => m.id === data.mentorId)?.availability?.status;
      if (status === 'at_capacity' || status === 'not_accepting') {
        setPendingInvite({ data, status });
        return;
      }
    }
    sendInvite(data);
  });

  const confirmInvite = () => {
    if (!pendingInvite) return;
    const { data } = pendingInvite;
    setPendingInvite(null);
    sendInvite(data);
  };

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.invite.title}</h1>
          <p className="text-gray-500 mt-1">{t.invite.subtitle}</p>
        </div>
        {/* Bulk invitations (#2070) — a whole roster in one paste. */}
        <Link
          href="/admin/invite/bulk"
          data-testid="bulk-invite-link"
          className="text-sm text-blue-600 hover:text-blue-700 dark:text-blue-400"
        >
          {t.bulkInvite.entryLink}
        </Link>
      </div>

      <JoinLinkCard />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-blue-600" />
              <CardTitle>{t.invite.newInvitation}</CardTitle>
            </div>
          </CardHeader>

          {success && (
            <div role="status" className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
              ✓ {success}
            </div>
          )}
          {error && (
            <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
              {error}
            </div>
          )}
          {needsAccess && (
            <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" data-testid="invite-needs-access">
              {t.invite.needsAccess}{' '}
              <Link href={`/admin/candidates?noAccess=1&search=${encodeURIComponent(needsAccess)}`} className="font-medium underline">{t.invite.needsAccessCta}</Link>
            </div>
          )}
          {gate && <UpgradePrompt gate={gate} viewer="admin" className="mb-4" />}

          <form onSubmit={onSubmit} className="space-y-4">
            {/* Email-less invitations (#670): leaving this empty produces a link
                to hand over in person — the invitee may not have an address on
                file, or the sender simply may not know it. */}
            <EmailInput
              label={t.invite.emailAddressOptional}
              placeholder="user@example.com"
              hint={t.invite.emailOptionalHint}
              data-testid="invite-email"
              {...register('email')}
              error={fieldErrorText(errors.email?.message, t.common.fieldErrors)}
            />
            <Input
              label={t.invite.labelField}
              placeholder={t.invite.labelPlaceholder}
              hint={t.invite.labelHint}
              data-testid="invite-label"
              {...register('label')}
              error={fieldErrorText(errors.label?.message, t.common.fieldErrors)}
            />
            <Select
              label={t.invite.languageField}
              hint={t.invite.languageHint}
              data-testid="invite-locale"
              options={locales.map((l) => ({ value: l, label: t.accountChrome.languages[l] }))}
              {...register('locale')}
              error={fieldErrorText(errors.locale?.message, t.common.fieldErrors)}
            />
            <Select
              label={t.invite.role}
              required
              options={roleOptions}
              {...register('role')}
              error={fieldErrorText(errors.role?.message, t.common.fieldErrors)}
            />
            {/* "Click the link and you are connected" (#51): the same behaviour a
                mentor's own invite has, now available to an admin for either side. */}
            {watchedRole === 'MENTEE' && (
              <SearchSelect
                label={t.invite.connectMentor}
                // Full or paused mentors stay in the list and stay selectable
                // (#942) — the capacity/status suffix is advisory only, never
                // a filter or a disable.
                options={[
                  { value: '', label: '—' },
                  ...mentors.map((m) => ({
                    value: m.id,
                    label: `${m.fullName} · ${formatMentorAvailability(m, t.mentorAvailability)}`,
                  })),
                ]}
                value={watch('mentorId') ?? ''}
                onChange={(id) => setValue('mentorId', id, { shouldDirty: true })}
                testId="invite-connect-mentor"
              />
            )}
            {watchedRole === 'MENTEE' && mentorsFailed && (
              <LoadErrorLine onRetry={() => setMentorsAttempt((n) => n + 1)} testId="invite-mentors-error" />
            )}
            {watchedRole === 'MENTOR' && (
              <PersonPicker
                label={t.invite.connectMentee}
                testId="invite-connect-mentee"
                roles={['MENTEE']}
                value={watch('menteeId') ?? ''}
                selectedName={pickedMentee?.fullName}
                onChange={(m) => {
                  setPickedMentee(m);
                  setValue('menteeId', m?.id ?? '');
                }}
              />
            )}
            {watchedRole !== 'ADMIN' && hasProjects && (
              <SearchSelect
                label={t.invite.addToProject}
                options={[{ value: '', label: '—' }, ...projectOptions.items.map((p) => ({ value: p.id, label: p.name }))]}
                value={watch('projectId') ?? ''}
                onChange={(id) => setValue('projectId', id, { shouldDirty: true })}
                testId="invite-project"
              />
            )}
            {watchedRole !== 'ADMIN' && <OptionsError of={[projectOptions]} testId="invite-projects-error" />}
            {watchedRole !== 'ADMIN' && <p className="-mt-2 text-xs text-gray-500">{t.invite.connectHint}</p>}
            <Button type="submit" className="w-full" loading={loading}>
              <Send className="h-4 w-4" />
              {t.invite.send}
            </Button>
          </form>

          <p className="mt-4 text-xs text-gray-500">
            {t.invite.companyHint}{' '}
            <Link href="/admin/companies" className="text-blue-600 underline font-medium">
              {t.invite.companyHintLink}
            </Link>
          </p>

          <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl">
            <p className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">{t.invite.howItWorks}</p>
            <ol className="text-sm text-blue-700 dark:text-blue-300 space-y-1 list-decimal list-inside">
              <li>{t.invite.step1}</li>
              <li>{t.invite.stepLinkOnly}</li>
              <li>{t.invite.step2}</li>
              <li>{t.invite.step3}</li>
              <li>{t.invite.step4}</li>
            </ol>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t.invite.recentInvitations}</CardTitle>
          </CardHeader>
          {/* The full history, its filters and the bulk actions live on the
              board (#2071); this card stays because it is the only place a
              freshly-minted link is ever shown — the GET deliberately omits
              tokens, so a link not copied here cannot be recovered. */}
          <p className="mb-4 text-xs text-gray-500">
            {t.invite.boardHint}{' '}
            <Link href="/admin/invitations" className="text-blue-600 underline font-medium" data-testid="invite-open-board">
              {t.invite.openBoard}
            </Link>
          </p>
          {failed ? (
            <LoadErrorLine onRetry={() => void loadInvites()} />
          ) : invites.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">
              {t.invite.noneSent}
            </p>
          ) : (
            <div className="space-y-3">
              {recent.shown.map((invite) => {
                const status = statusOf(invite);
                // The freshly-minted link from this session's POST, else the one
                // the list itself carries for our own still-usable email-less
                // invitations (#670) — those have no other way back.
                const link = links[invite.id] ?? invite.registerUrl;
                // Lifecycle steps in order, each with the moment it was reached.
                const steps: { key: string; label: string; at: string | null }[] = [
                  { key: 'sent', label: t.invite.lifecycle.sent, at: invite.createdAt },
                  { key: 'opened', label: t.invite.lifecycle.opened, at: invite.openedAt },
                  { key: 'registered', label: t.invite.lifecycle.registered, at: invite.registeredAt },
                  { key: 'verified', label: t.invite.lifecycle.verified, at: invite.verifiedAt },
                ];
                return (
                <div key={invite.id} data-testid={`invite-${invite.id}`} className="py-3 border-b border-gray-50 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">
                        {invite.email ?? invite.label ?? t.invite.linkInvitation}
                      </p>
                      <p className="text-xs text-gray-400 truncate">
                        {invite.email && invite.label ? `${invite.label} · ` : ''}
                        <RelativeTime date={invite.createdAt} /> · {(t.invite.status as Record<string, string>)[status]}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <RoleBadge role={invite.role} />
                      <Badge variant={status === 'accepted' ? 'success' : status === 'expired' ? 'warning' : 'default'}>
                        {(t.invite.status as Record<string, string>)[status]}
                      </Badge>
                    </div>
                  </div>
                  <ol className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                    {steps.map((s) => (
                      <li key={s.key} className="flex items-center gap-1.5 text-xs">
                        {s.at ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-600 flex-shrink-0" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />
                        )}
                        <span className={s.at ? 'text-gray-700 font-medium' : 'text-gray-400'}>{s.label}</span>
                        {s.at && <span className="text-gray-400">· <RelativeTime date={s.at} /></span>}
                      </li>
                    ))}
                  </ol>
                  {!invite.used && (
                    <div className="mt-2 flex items-center gap-3 text-xs">
                      <button type="button" disabled={busyId === invite.id} onClick={() => resend(invite.id)} className="text-blue-600 hover:text-blue-800 font-medium">
                        {invite.email ? t.invite.resend : t.invite.extend}
                      </button>
                      <button type="button" disabled={busyId === invite.id} onClick={() => cancelInvite(invite.id)} className="text-gray-400 hover:text-red-600">
                        {t.invite.cancel}
                      </button>
                    </div>
                  )}
                  {link && (
                    <div className="mt-2 flex items-center gap-2">
                      <input readOnly aria-label={t.invite.linkField} value={link} className="flex-1 min-w-0 text-xs bg-gray-50 border border-gray-200 rounded px-2 py-1.5 text-gray-600" />
                      <button type="button" onClick={() => copyLink(link)} className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 flex-shrink-0">
                        {copied === link ? (<><Check className="h-3.5 w-3.5" /> {t.invite.copied}</>) : (<><Copy className="h-3.5 w-3.5" /> {t.invite.copy}</>)}
                      </button>
                    </div>
                  )}
                </div>
                );
              })}
              {recent.more}
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={pendingInvite !== null}
        message={pendingInvite?.status === 'at_capacity' ? t.assignMentor.confirmAtCapacity : t.assignMentor.confirmNotAccepting}
        cancelLabel={t.common.cancel}
        confirmLabel={t.assignMentor.confirmAnyway}
        loading={loading}
        onConfirm={confirmInvite}
        onCancel={() => setPendingInvite(null)}
      />
    </div>
  );
}
