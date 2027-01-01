import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { canAccessCv } from '@/lib/cvAccess';
import { resolveOrgId } from '@/lib/orgScope';
import { userInCallerOrg } from '@/lib/ownerOrg';
import { MAX_DOC_BYTES } from '@/lib/documentFileRule';
import { contentMatchesType, CONTENT_MISMATCH_ERROR } from '@/lib/fileType';

const ALLOWED = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

// POST (multipart) — upload/replace a CV. field "file", optional "targetUserId".
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
  const form = await request.formData().catch(() => new FormData());
  const file = form.get('file');
  const targetUserId = (form.get('targetUserId') as string) || session.user.id;

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }
  // Another org's user is 404, before the access check (#2542).
  if (!(await userInCallerOrg(targetUserId, resolveOrgId(session)))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (!(await canAccessCv(session.user, targetUserId))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json({ error: 'Only PDF or Word documents are allowed', code: 'file_type' }, { status: 400 });
  }
  if (file.size > MAX_DOC_BYTES) {
    return NextResponse.json({ error: 'File too large (max 10 MB)', code: 'file_too_large', maxMb: 10 }, { status: 400 });
  }

  const data = Buffer.from(await file.arrayBuffer());
  // `file.type` is a client-written multipart header; check the bytes too (#888).
  if (!contentMatchesType(data, file.type)) {
    return NextResponse.json({ error: CONTENT_MISMATCH_ERROR }, { status: 400 });
  }
  await prisma.cvFile.upsert({
    where: { userId: targetUserId },
    create: { userId: targetUserId, filename: file.name, contentType: file.type, size: file.size, data },
    update: { filename: file.name, contentType: file.type, size: file.size, data },
  });
  await prisma.user.update({ where: { id: targetUserId }, data: { cvUrl: `/api/cv/${targetUserId}` } });

  return NextResponse.json({ ok: true, filename: file.name });
  });
}
