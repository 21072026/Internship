'use client';

import { useCallback, useEffect, useState } from 'react';
import { Video } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { useLocale, useT } from '@/i18n/client';

interface Rating { minResponses: number; quality: { avgHelpfulness: number } | null }

/** How the mentor's own meetings are rated (#4370); what may be shown is decided in ownMeetingRating(). */
export function MeetingRatingCard() {
  const f = useT().mentorFeedback;
  const locale = useLocale();
  const [state, setState] = useState<LoadState>('loading');
  const [rating, setRating] = useState<Rating | null>(null);

  const load = useCallback(async () => {
    const r = await loadJson<Rating>('/api/mentor/meeting-feedback');
    if (r.state === 'ok') setRating(r.data);
    setState(r.state === 'failed' ? 'failed' : 'ready');
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (state === 'failed') return <Card className="mb-6"><LoadErrorLine onRetry={() => void load()} testId="meeting-rating-error" /></Card>;
  if (!rating) return null;
  const { quality, minResponses } = rating;
  return (
    <Card className="mb-6" data-testid="meeting-rating">
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-green-100">
          <Video className="h-6 w-6 text-green-600" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-gray-700 dark:text-gray-300">{f.meetingRating}</h2>
          {quality && (
            <p className="text-2xl font-bold text-gray-900 dark:text-gray-100" data-testid="meeting-rating-value">
              {new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).format(quality.avgHelpfulness)}/5
            </p>
          )}
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {(quality ? f.meetingRatingHint : f.meetingRatingTooFew).replace('{n}', String(minResponses))}
          </p>
        </div>
      </div>
    </Card>
  );
}
