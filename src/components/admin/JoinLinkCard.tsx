'use client';

import Link from 'next/link';
import { Link2 } from 'lucide-react';
import { ShareLinkRow } from '@/components/admin/ShareLinkRow';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useJoinLinkState } from '@/hooks/useJoinLinkState';
import { useT } from '@/i18n/client';
import { absoluteHere } from '@/lib/safeRedirect';

/** The programme's sign-up link (docs/join-link.md). Renders nothing where an organization cannot have one. */
export function JoinLinkCard() {
  const J = useT().joinLink;
  const { state, failed, busy, load, save } = useJoinLinkState();

  if (failed && !state) return <LoadErrorLine onRetry={() => void load()} testId="join-link-error" />;
  if (!state?.link) return null;
  const { slug, on, approval, blocked } = state.link;
  const open = on && !blocked;

  return (
    <Card className="mb-6" id="join-link" data-testid="join-link-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Link2 className="h-5 w-5 text-blue-600" aria-hidden="true" />
          <CardTitle>{J.title}</CardTitle>
        </div>
      </CardHeader>
      <p className="max-w-3xl text-sm text-gray-600 dark:text-gray-400">{J.body}</p>
      {open ? (
        <ShareLinkRow url={absoluteHere(`/join/${slug}`)} label={J.title} qrName={`qr-${slug}`} testId="join-link" />
      ) : (
        <p className="mt-3 text-sm text-gray-700 dark:text-gray-300" data-testid="join-link-closed">{blocked ? J[blocked] : J.off}</p>
      )}
      {!blocked && (state.canEdit ? (
        <div className="mt-4 space-y-3">
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={approval}
              disabled={busy}
              onChange={(e) => void save({ selfRegistration: e.target.checked ? 'manual' : 'auto' })}
              data-testid="join-link-approval"
            />
            <span>
              {J.approval}
              <span className="block text-xs text-gray-500 dark:text-gray-400">{J.approvalHint}</span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <Button type="button" size="sm" variant={on ? 'outline' : 'primary'} loading={busy} onClick={() => void save({ joinLink: on ? 'false' : 'true' })} data-testid="join-link-toggle">
              {on ? J.turnOff : J.turnOn}
            </Button>
            {on && <Link href="/admin/users" className="text-sm text-blue-600 hover:underline">{J.users}</Link>}
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-gray-500">{J.readOnly}</p>
      ))}
      <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
        {J.mentorHint}{' '}
        <Link href="/admin/mentor-applications" className="text-blue-600 hover:underline" data-testid="mentor-link-hint">{J.mentorCta}</Link>
      </p>
    </Card>
  );
}
