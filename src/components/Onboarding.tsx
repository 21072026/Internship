import type { Session } from 'next-auth';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { logger } from '@/lib/logger';
import { onboardingState } from '@/lib/onboardingSteps';

/** The first-run checklist, read with the page. A failed read costs the card, never the dashboard. */
export async function Onboarding({ session }: { session: Session }) {
  const state = await onboardingState(session, { openOnly: true }).catch((error) => {
    logger.error('Onboarding checklist failed', { error });
    return null;
  });
  return state && state.steps.length > 0 ? <OnboardingChecklist {...state} /> : null;
}
