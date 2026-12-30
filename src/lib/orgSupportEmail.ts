import { prisma } from '@/lib/prisma';
import { resolveSettingRaw } from '@/lib/settingsResolver';

/**
 * The address an organization's people can write to for help, or null.
 *
 * Two places hold one: the white-label form (`Organization.supportEmail`, a
 * paid feature) and the `supportEmail` setting every admin can fill in. The
 * branded one wins. Every reader asks here, so neither field is a dead end.
 */
export async function orgSupportEmail(orgId: string | null | undefined): Promise<string | null> {
  if (!orgId) return null;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { supportEmail: true } });
  return org?.supportEmail?.trim() || (await resolveSettingRaw('supportEmail', { orgId })).trim() || null;
}
