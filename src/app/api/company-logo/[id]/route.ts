import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// GET — a company's uploaded logo (#4558). Public, like the partner page's
// pictures: the employer page that shows it is public, and a logo is what a
// company prints on its door. The id (a cuid that only those who may read the
// company receive) is the whole key; an upload never reuses one, hence immutable.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const logo = await prisma.companyLogo.findUnique({ where: { id }, select: { contentType: true, data: true } });
  if (!logo) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return new NextResponse(Buffer.from(logo.data), {
    headers: {
      'Content-Type': logo.contentType,
      // Type-checked on upload; nosniff + inline keep the bytes from being read as anything else.
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
