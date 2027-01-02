import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { PDFDocument } from 'pdf-lib';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { programGate } from '@/lib/programWriteGate';
import { requireCapability } from '@/lib/capabilityGate';
import { issuedInProgram } from '@/lib/certificatesMissing';
import { logActivity } from '@/lib/activity';
import { downloadHeaders, pdfFilename } from '@/lib/download';

/** Files read at a time: the PDFs are rows of the database. */
const PER_READ = 20;

// GET — the certificates of a programme's completed pairings as ONE file, by
// name, to print for its closing event. Only what was already issued: writing
// them is POST /api/admin/mentorship/certificates. Nothing issued answers 404.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (session) {
    const capGate = await requireCapability(session.user.orgId, 'mentorship');
    if (capGate) return capGate;
  }
  const g = await programGate(request, session, id, 'program.read');
  if ('error' in g) return g.error;
  return await withTenantScope(g.session, async () => {
    const ids = await issuedInProgram(g.program.id, await tenantWhere(g.session));
    if (!ids.length) return NextResponse.json({ error: 'No certificate issued yet', code: 'no_certificates' }, { status: 404 });
    const out = await PDFDocument.create();
    for (let i = 0; i < ids.length; i += PER_READ) {
      const part = ids.slice(i, i + PER_READ);
      const docs = new Map((await prisma.document.findMany({ where: { id: { in: part } }, select: { id: true, data: true } })).map((d) => [d.id, d.data]));
      for (const docId of part) {
        const data = docs.get(docId);
        if (!data) continue;
        const source = await PDFDocument.load(data);
        for (const page of await out.copyPages(source, source.getPageIndices())) out.addPage(page);
      }
    }
    await logActivity({
      action: 'document.download',
      actorId: g.session.user.id,
      actorEmail: g.session.user.email ?? null,
      targetType: 'Program',
      targetId: g.program.id,
      detail: `${g.program.name} (${ids.length})`,
    });
    const bytes = await out.save();
    return new NextResponse(Buffer.from(bytes), {
      headers: downloadHeaders({ filename: pdfFilename(g.program.name), contentType: 'application/pdf', size: bytes.length }),
    });
  });
}
