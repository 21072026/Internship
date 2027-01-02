import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { onboardingState } from '@/lib/onboardingSteps';

// GET — the caller's first-run checklist; the steps and their rules are src/lib/onboardingSteps.ts.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await onboardingState(session));
}
