import { prisma } from '@/lib/prisma';

/**
 * The scope a settings write names: the whole org (`programId` null) or one of
 * its programmes. Null when the programme is not this org's: another tenant's
 * programme reads as missing, never as forbidden.
 */
export async function settingsProgram(orgId: string, programId: string | null): Promise<{ programId: string | null } | null> {
  if (!programId) return { programId: null };
  const program = await prisma.cohort.findFirst({ where: { id: programId, orgId }, select: { id: true } });
  return program ? { programId: program.id } : null;
}
