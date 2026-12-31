import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { defaultOrgId } from '@/lib/defaultOrg';
import { capSkills } from '@/lib/skills';
import { syncUserSkills } from '@/lib/skillsResolve';

/**
 * The application an approved mentor's account comes from: the newest APPROVED
 * one with this address in this organization (one filed without an organization
 * belongs to the default one). SERVER-ONLY.
 */
export async function approvedApplicationWhere(email: string, orgId: string | null): Promise<Prisma.MentorApplicationWhereInput> {
  const fallback = await defaultOrgId();
  const org = orgId ?? fallback;
  return {
    email: email.trim().toLowerCase(),
    status: 'APPROVED',
    ...(org === fallback ? { OR: [{ orgId: org }, { orgId: null }] } : { orgId: org }),
  };
}

/**
 * What an approval writes onto an account that already exists (skills and
 * capacity, never over what is there) for the account that is opened later
 * through the invitation. Motivation, experience, phone and LinkedIn stay on the
 * application: they were written to the people who decide, not for a profile.
 */
export async function carryMentorApplicationProfile(user: { id: string; email: string; orgId: string | null }): Promise<void> {
  const application = await prisma.mentorApplication.findFirst({
    where: await approvedApplicationWhere(user.email, user.orgId),
    orderBy: { decidedAt: 'desc' },
    select: { expertise: true, capacity: true },
  });
  if (!application) return;
  const skills = capSkills(application.expertise as string[] | null);
  await prisma.user.update({
    where: { id: user.id },
    data: { skills: skills as Prisma.InputJsonValue, mentorCapacity: application.capacity ?? undefined },
  });
  await syncUserSkills(user.id, user.orgId, skills);
}
