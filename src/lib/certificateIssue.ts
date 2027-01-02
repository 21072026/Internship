import type { DocumentType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { emit } from '@/lib/events/emit';
import { getOrgBranding } from '@/lib/orgBranding';
import { pdfFilename } from '@/lib/download';
import { certificateTitle, type CertificateVariant, type CertLocale } from '@/lib/certificateTemplates';
import { generateCertificatePdf } from '@/lib/certificatePdf';
import { logActivity } from '@/lib/activity';
import { notifyEvent } from '@/lib/notifications/router';

// Writing one certificate or reference letter (#813): the PDF, the mentee's
// Document, the log, the event and the notice. The single form and the bulk
// action both issue through here; who may, and for which pairing, is the
// route's to decide before it calls.

const META_SELECT = {
  id: true, ownerId: true, uploaderId: true, type: true, title: true,
  filename: true, contentType: true, size: true, version: true, isTemplate: true, createdAt: true,
} as const;

export async function issueCertificate(input: {
  relation: { orgId: string | null; menteeId: string; mentee: { fullName: string }; mentor: { fullName: string } };
  variant: CertificateVariant;
  locale: CertLocale;
  body: string;
  signatureName?: string;
  signatureTitle?: string;
  actor: { id: string; email?: string | null; orgId?: string | null };
}) {
  const { relation, variant, locale, body, signatureName, signatureTitle, actor } = input;
  // The issuer printed on the certificate is the RELATION's tenant, not the
  // generating user's home org: a super admin acting inside another tenant
  // must not stamp their own org's name on that tenant's certificate. It is
  // also the org the mentee's portal card reads back (PortalCertificateCard),
  // so the PDF and the LinkedIn organizationName agree.
  const branding = await getOrgBranding(relation.orgId ?? actor.orgId);
  const title = certificateTitle(variant, locale);
  const pdfBytes = await generateCertificatePdf({
    title,
    bodyMarkdown: body,
    branding,
    signatureName: signatureName || relation.mentor.fullName,
    signatureTitle: signatureTitle || '',
    generatedAt: new Date(),
    locale,
  });

  const prior = await prisma.document.findFirst({
    where: { ownerId: relation.menteeId, type: 'CERTIFICATE' as DocumentType },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  const version = (prior?.version ?? 0) + 1;

  const docTitle = `${title} — ${relation.mentee.fullName}`;
  const doc = await prisma.document.create({
    data: {
      ownerId: relation.menteeId,
      uploaderId: actor.id,
      type: 'CERTIFICATE',
      title: docTitle,
      filename: pdfFilename(docTitle),
      contentType: 'application/pdf',
      size: pdfBytes.length,
      version,
      data: pdfBytes,
    },
    select: META_SELECT,
  });

  await logActivity({
    action: 'document.certificate_generate',
    actorId: actor.id,
    actorEmail: actor.email ?? null,
    targetType: 'document',
    targetId: doc.id,
    detail: docTitle,
  });
  // The second writer of a Document (#1998): a generated certificate.
  await emit(
    'document.uploaded',
    { documentId: doc.id, ownerId: relation.menteeId, type: 'CERTIFICATE', requirementId: null, version, generated: true },
    { actor: { id: actor.id, type: 'user' } },
  );

  // The mentee learns it is ready (#1410) — under their own 'mentorship'
  // preference, linked to the portal card that downloads it. Only for the
  // certificate: that card (PortalCertificateCard) shows the CERTIFICATE
  // variant alone, so a reference letter would point at nothing. No text or
  // title travels — the title is in the generator's locale, not the reader's.
  if (variant === 'CERTIFICATE') {
    await notifyEvent(relation.menteeId, 'certificate.issued', {}, { orgId: relation.orgId, dedupeKey: `certificate:${doc.id}` });
  }
  return doc;
}
