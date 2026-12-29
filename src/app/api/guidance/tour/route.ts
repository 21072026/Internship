import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { withTenantScope } from '@/lib/orgContext';
import { getServerDictionary } from '@/i18n/server';
import { tourById, type TourCopy } from '@/lib/tours';

// GET ?id=<tourId> — what one tour says, in the reader's language and words
// (vertical overlay, terminology). Asked for when a tour starts: a person sees a
// tour once, so its copy does not belong in the payload of every signed-in page.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const tour = tourById(new URL(request.url).searchParams.get('id') ?? '');
  if (!tour) return NextResponse.json({ error: 'Unknown tour' }, { status: 404 });
  return await withTenantScope(session, async () => {
    const { tours, ...labels } = (await getServerDictionary()).t.tourCopy;
    const steps = (tours as Record<string, { steps: TourCopy['steps'] }>)[tour.id].steps;
    return NextResponse.json({ labels, steps } satisfies TourCopy);
  });
}
