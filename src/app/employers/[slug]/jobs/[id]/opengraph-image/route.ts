import { renderCard } from '@/lib/ogCard';
import { employerOrgId, loadPublicRole } from '@/lib/employerPageStore';

// Share card of an open role: title, company, place and skills, by the page's
// own rule. A filled, closed or private role gets the generic brand card.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const orgId = await employerOrgId(request.headers);
  const role = orgId ? await loadPublicRole(orgId, slug, id) : null;
  if (!role) return renderCard(null);
  return renderCard({
    title: role.title,
    subtitle: [role.employer.name, role.city, role.workMode].filter(Boolean).join(' · '),
    chips: role.skills,
  });
}
