import { randomBytes } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { checkRequisitionMatches, checkStageDeadlineReminders, mailMeterIdleForTests, resetMailTransportsForTests } from '@/services/emailService';
import { startFakeSmtp, type FakeSmtp } from './helpers/fakeSmtp';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { drainNotificationMail, holdNotificationMail } from './helpers/notificationMail';

// A name or a position is what somebody typed on their own profile. In a mail
// to another person it is text: markup in it must not become a link or an image
// under our sender address. The mails leave from this process, against a fake
// SMTP server, so the body is read as a mail client would get it.
const local = !process.env.BASE_URL;
const STAMP = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const LINK = '<a href="https://evil.example">';
const E = {
  mentor: uniqueEmail(`esc-mentor-${STAMP}`),
  mentee: uniqueEmail(`esc-mentee-${STAMP}`),
  company: uniqueEmail(`esc-company-${STAMP}`),
};
const ENV = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'MAIL_QUEUE_LANES'];
const saved: Record<string, string | undefined> = {};
const ids: Record<string, string> = {};
let smtp: FakeSmtp;
let orgId = '';
let companyId = '';

/** The decoded text/html part of the one mail this address got. */
function htmlTo(address: string): string {
  const mails = smtp.to(address);
  expect(mails).toHaveLength(1);
  const raw = mails[0].data;
  const part = raw.slice(raw.search(/content-type: text\/html/i));
  const [head, ...rest] = part.split('\r\n\r\n');
  const body = rest.join('\r\n\r\n').split('\r\n--')[0];
  if (/base64/i.test(head)) return Buffer.from(body, 'base64').toString('utf8');
  const bytes = body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
  return /quoted-printable/i.test(head) ? Buffer.from(bytes, 'latin1').toString('utf8') : body;
}

test.describe('scheduled mails print what people typed', () => {
  test.skip(!local, 'sends mail from this process against the local database and a fake SMTP server');

  test.beforeAll(async () => {
    smtp = await startFakeSmtp();
    for (const k of ENV) saved[k] = process.env[k];
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(smtp.port);
    process.env.SMTP_USER = 'escaping-e2e';
    process.env.SMTP_PASS = 'escaping-e2e';
    process.env.SMTP_FROM = 'noreply@example.test';
    process.env.NEXTAUTH_SECRET ||= 'e2e-escaping-secret';
    delete process.env.MAIL_QUEUE_LANES;
    resetMailTransportsForTests();

    orgId = (await prisma.organization.create({ data: { name: `Escaping ${STAMP}`, slug: `esc-${STAMP}`, vertical: 'INTERNSHIP' } })).id;
    ids.mentor = (await seedUser(E.mentor, 'x', 'MENTOR', `${LINK}Mentor</a>`, orgId)).id;
    ids.mentee = (await seedUser(E.mentee, 'x', 'MENTEE', `${LINK}Mia</a>`, orgId)).id;
    ids.company = (await seedUser(E.company, 'x', 'COMPANY', `${LINK}Buyer</a>`, orgId)).id;
    const position = `Tester ${STAMP}`;
    await prisma.user.update({
      where: { id: ids.mentee },
      data: {
        targetPosition: `${position} ${LINK}x</a>`,
        publicProfile: true,
        consents: { create: { type: 'TALENT_POOL_VISIBILITY', grantedAt: new Date() } },
      },
    });
    companyId = (
      await prisma.company.create({
        data: {
          name: `${LINK}Acme</a> ${STAMP}`,
          orgId,
          entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
          requisitions: { create: { orgId, title: position, status: 'OPEN', openings: 1, filled: 0, requiredSkills: [] } },
        },
      })
    ).id;
    await prisma.user.update({ where: { id: ids.company }, data: { companyId } });
    await prisma.mentorshipRelation.create({
      data: { orgId, mentorId: ids.mentor, menteeId: ids.mentee, stageDeadline: new Date(Date.now() - 3 * 86_400_000) },
    });
  });

  test.afterAll(async () => {
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    resetMailTransportsForTests();
    await mailMeterIdleForTests().catch(() => {});
    await prisma.companyNeedAlert.deleteMany({ where: { companyId } });
    await prisma.requisition.deleteMany({ where: { companyId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    for (const address of Object.values(E)) {
      await cleanupByEmail(address);
      await prisma.emailLog.deleteMany({ where: { to: address } });
    }
    await prisma.company.deleteMany({ where: { id: companyId } });
    await prisma.setting.deleteMany({ where: { orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await smtp.close();
    await prisma.$disconnect();
  });

  test('the open-position alert', async () => {
    await checkRequisitionMatches();
    await holdNotificationMail([ids.company]);
    await drainNotificationMail([ids.company]);
    const html = htmlTo(E.company);
    expect(html).toContain('Mia');
    expect(html).toContain('Acme');
    expect(html).not.toContain(LINK);
  });

  test('the overdue-stage reminder', async () => {
    await checkStageDeadlineReminders();
    await holdNotificationMail([ids.mentor]);
    await drainNotificationMail([ids.mentor]);
    const html = htmlTo(E.mentor);
    expect(html).toContain('Mia');
    expect(html).not.toContain(LINK);
  });
});
