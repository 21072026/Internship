'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { installFeedbackCollector } from '@/lib/feedbackCollector';
import type { ReplayConfig } from '@/lib/feedbackReplayRule';

// The feedback button is for people who are signed in, and its form, screenshot
// and recorder are the largest thing in the shell. A visitor does not download
// them any more. Not loaded (a deploy, a lost connection) means no button, never
// an error screen.
const FeedbackWidget = dynamic(() => import('@/components/FeedbackWidget').then((m) => m.FeedbackWidget).catch(() => () => null), { ssr: false });

export function FeedbackWidgetLoader({ replay }: { replay?: ReplayConfig }) {
  const { status } = useSession();

  // On mount, not on `authenticated`: the session resolves a beat after
  // hydration, and an error in that beat is often the one being reported.
  // The buffers stay in memory either way (feedbackCollector.ts).
  useEffect(() => {
    installFeedbackCollector();
  }, []);

  // Stays once it was there: the widget itself drops its recording on sign-out.
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (status === 'authenticated') setWanted(true);
  }, [status]);

  return wanted ? <FeedbackWidget replay={replay} /> : null;
}
