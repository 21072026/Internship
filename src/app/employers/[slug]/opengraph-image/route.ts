import { renderCard } from '@/lib/ogCard';
import { employerOrgId, loadPublicEmployer } from '@/lib/employerPageStore';

// Share card of an employer's public page: name and industry, by the page's own
// rule. Any other slug gets the generic brand card, so the image never says
// whether a company exists (the project card's rule).
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const orgId = await employerOrgId(request.headers);
  const employer = orgId ? await loadPublicEmployer(orgId, (await params).slug) : null;
  return renderCard(employer && { title: employer.name, subtitle: employer.industry ?? undefined });
}
