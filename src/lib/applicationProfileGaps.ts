import { prisma } from '@/lib/prisma';
import { profileCompleteness, type ProfileFieldKey } from '@/lib/profileCompleteness';

/**
 * What a company would miss when it opens the profile behind a job application
 * (`GET /api/company/candidates/[id]`): the CV and the skills the role is matched
 * on. Shown as a hint on the apply form; applying never depends on it. Whether a
 * field is empty is the completeness meter's rule, not a second one.
 */
export type ProfileGap = Extract<ProfileFieldKey, 'cv' | 'skills'>;

export async function applicationProfileGaps(userId: string): Promise<ProfileGap[]> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { skills: true, cvUrl: true } });
  const { missing } = profileCompleteness(user);
  return missing.filter((key): key is ProfileGap => key === 'cv' || key === 'skills');
}
