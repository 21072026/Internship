'use client';

import { Link2 } from 'lucide-react';
import { ShareLinkRow } from '@/components/admin/ShareLinkRow';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useJoinLinkState } from '@/hooks/useJoinLinkState';
import { useT } from '@/i18n/client';
import { absoluteHere } from '@/lib/safeRedirect';

/** The programme's mentor application link (docs/join-link.md). Renders nothing where an organization cannot have one. */
export function MentorLinkCard() {
  const J = useT().joinLink;
  const { state, failed, busy, load, save } = useJoinLinkState();

  if (failed && !state) return <LoadErrorLine onRetry={() => void load()} testId="mentor-link-error" />;
  if (!state?.link) return null;
  const { slug, mentorOn } = state.link;

  return (
    <Card className="mb-6" id="mentor-link" data-testid="mentor-link-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Link2 className="h-5 w-5 text-blue-600" aria-hidden="true" />
          <CardTitle>{J.mentorTitle}</CardTitle>
        </div>
      </CardHeader>
      <p className="max-w-3xl text-sm text-gray-600 dark:text-gray-400">{J.mentorBody}</p>
      {mentorOn ? (
        <ShareLinkRow url={absoluteHere(`/join/${slug}/mentor`)} label={J.mentorTitle} qrName={`qr-${slug}-mentor`} testId="mentor-link" />
      ) : (
        <p className="mt-3 text-sm text-gray-700 dark:text-gray-300" data-testid="mentor-link-closed">{J.mentorOff}</p>
      )}
      {state.canEdit ? (
        <Button
          type="button"
          size="sm"
          className="mt-4"
          variant={mentorOn ? 'outline' : 'primary'}
          loading={busy}
          onClick={() => void save({ mentorLink: mentorOn ? 'false' : 'true' })}
          data-testid="mentor-link-toggle"
        >
          {mentorOn ? J.turnOff : J.turnOn}
        </Button>
      ) : (
        <p className="mt-3 text-xs text-gray-500">{J.readOnly}</p>
      )}
    </Card>
  );
}
