import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { prepareEmail } from '@/services/emailService';
import { prisma as appPrisma } from '@/lib/prisma';

// An answer to one of our mails used to go to the sending mailbox, where nobody in
// the organization saw it. Prepared only, never sent.
const RUN = Date.now().toString(36);
const invitee = `answer-${RUN}@example.test`;
const member = uniqueEmail('answer-member');
const orgs: string[] = [];
const savedUser = process.env.SMTP_USER;

test.beforeAll(() => { process.env.SMTP_USER = 'noreply@example.test'; });
test.afterAll(async () => {
  if (savedUser === undefined) delete process.env.SMTP_USER;
  else process.env.SMTP_USER = savedUser;
  await cleanupByEmail(member);
  await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
  await prisma.$disconnect();
  await appPrisma.$disconnect();
});

const org = async (label: string, supportEmail: string | null) => {
  const { id } = await prisma.organization.create({ data: { name: `Answer ${label} ${RUN}`, slug: `answer-${label}-${RUN}`, supportEmail } });
  orgs.push(id);
  return id;
};
const answersTo = async (mail: Partial<Parameters<typeof prepareEmail>[0]>) => {
  const made = await prepareEmail({ to: invitee, subject: 'Hello', html: '<p>Hello</p>', category: 'invitation', ...mail });
  if (made.status !== 'READY') throw new Error(made.status);
  return made.prepared.message.replyTo;
};

test('an answer goes to the organization support address, unless the mail names its own', async () => {
  const withAddress = await org('with', `help-${RUN}@example.test`);
  const without = await org('without', null);
  const user = await seedUser(member, 'AnswerPass123', 'MENTEE', 'Answer Member', withAddress);

  expect(await answersTo({ orgId: withAddress })).toBe(`help-${RUN}@example.test`);
  expect(await answersTo({ to: member, userId: user.id }), 'the organization is read from the account').toBe(`help-${RUN}@example.test`);
  expect(await answersTo({ orgId: withAddress, replyTo: 'thread@example.test' })).toBe('thread@example.test');
  expect(await answersTo({ orgId: withAddress, category: 'message' }), 'a private message is not answered to the desk').toBeUndefined();
  expect(await answersTo({ orgId: withAddress, category: 'mentor-direct' })).toBeUndefined();
  // The installation may have a support address of its own; another tenant's never shows up.
  expect(await answersTo({ orgId: without })).not.toBe(`help-${RUN}@example.test`);
  expect(await answersTo({}), 'no organization, no address').toBeUndefined();
});
