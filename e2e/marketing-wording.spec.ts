import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { asHost, MARKETING_HOST, signInViaApi } from './helpers/auth';
import { sweepRelationHealth } from '@/lib/jobs/relationHealthSweep';
import { notifyEvent } from '@/lib/notifications/router';
import { setChatClientsForTests } from '@/lib/chat/client';
import { sealBotToken } from '@/lib/chat/tokens';

// What a MARKETING organization is asked and told outside its own pages speaks
// its own product (#4624): a survey made from an instrument, a chat card, and no
// digest about a health score its admins cannot open.

const PW = 'MarketingWords123!';
const DAY = 24 * 60 * 60 * 1000;
const INTERNSHIP_WORD = /program|mentor|mentee|intern(ship)?\b|pairing|paired/i;

test.describe('a MARKETING organization is spoken to in its own words', () => {
  const stamp = `${Date.now()}`;
  const admin = uniqueEmail('mw-admin');
  const rep = uniqueEmail('mw-rep');
  const lead = uniqueEmail('mw-lead');
  let orgId = '';
  let repId = '';
  let adminId = '';

  test.beforeAll(async () => {
    process.env.CHAT_APPS_ENABLED = '1';
    process.env.NEXTAUTH_SECRET ||= 'unit-test-secret-not-for-production';
    orgId = (await prisma.organization.create({ data: { name: `Acme Sales ${stamp}`, slug: `mw-${stamp}`, vertical: 'MARKETING' } })).id;
    adminId = (await seedUser(admin, PW, 'ADMIN', `MW Admin ${stamp}`, orgId)).id;
    repId = (await seedUser(rep, PW, 'MENTOR', `MW Rep ${stamp}`, orgId)).id;
    const l = await seedUser(lead, PW, 'MENTEE', `MW Lead ${stamp}`, orgId);
    const relation = await prisma.mentorshipRelation.create({
      data: { orgId, mentorId: repId, menteeId: l.id, pipelineStatus: 'INTERVIEW_PENDING_250', startDate: new Date(Date.now() - 200 * DAY), stageDeadline: new Date(Date.now() - 5 * DAY) },
    });
    // Fine yesterday, so tonight's sweep sees it cross into AT_RISK.
    const midnight = new Date(new Date().setUTCHours(0, 0, 0, 0));
    await prisma.relationHealthSnapshot.create({
      data: { orgId, relationId: relation.id, takenOn: new Date(midnight.getTime() - DAY), score: 80, band: 'HEALTHY', reasons: [], rulesVersion: 1 },
    });
  });

  test.afterAll(async () => {
    setChatClientsForTests({});
    delete process.env.CHAT_APPS_ENABLED;
    await prisma.survey.deleteMany({ where: { orgId } });
    await prisma.chatWorkspace.deleteMany({ where: { orgId } });
    await prisma.notificationDelivery.deleteMany({ where: { userId: { in: [repId, adminId] } } });
    await prisma.relationHealthSnapshot.deleteMany({ where: { orgId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    for (const email of [admin, rep, lead]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  test('the instruments offered, and the survey made from one', async ({ page }) => {
    const api = page.request;
    await signInViaApi(api, admin, PW, { host: MARKETING_HOST });
    const headers = asHost(MARKETING_HOST);
    const { instruments } = await (await api.get('/api/admin/surveys', { headers })).json();
    expect(instruments.map((i: { key: string }) => i.key)).toEqual(['program_pre', 'program_mid', 'program_post', 'pulse', 'nps_only', 'post_meeting']);

    const refused = await api.post('/api/admin/surveys', { headers, data: { templateKey: 'outcome_destination' } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('unsupported_template');

    const made = await api.post('/api/admin/surveys', { headers, data: { templateKey: 'program_post', audience: 'MENTEE' } });
    expect(made.status()).toBe(201);
    const survey = await prisma.survey.findFirstOrThrow({ where: { orgId }, include: { questions: true } });
    for (const q of survey.questions) {
      for (const text of Object.values(q.labels as Record<string, string>)) expect(text).not.toMatch(INTERNSHIP_WORD);
    }
  });

  test('a chat card about a new lead', async () => {
    const ws = await prisma.chatWorkspace.create({
      data: { orgId, platform: 'SLACK', externalId: `TMW${stamp}`, name: 'Acme Slack', scope: 'chat:write,im:write', botTokenEnc: sealBotToken('xoxb-synthetic'), installedById: adminId },
    });
    await prisma.chatIdentity.create({ data: { orgId, workspaceId: ws.id, userId: repId, externalUserId: `UMW${stamp}`, verifiedAt: new Date() } });
    const posts: string[] = [];
    setChatClientsForTests({
      SLACK: {
        async postMessage({ text }) {
          posts.push(text);
          return { externalMessageId: 'ts-1' };
        },
        async updateMessage() {},
        async openDm() {
          return { id: 'D-1' };
        },
        async revoke() {
          return { revoked: true };
        },
        async listMembers() {
          return [];
        },
      },
    });
    await notifyEvent(repId, 'mentorship.matched.mentor', { name: 'Aylin', skills: '—', relationId: 'rel-1' }, { channels: ['chat'], dedupeKey: `mw-${stamp}` });
    expect(posts).toHaveLength(1);
    expect(posts[0].split('\n')[0]).toBe('Aylin (—) is now your lead. Say hello to get started.');
  });

  test('no digest about the health score of a module it does not have', async () => {
    const result = await sweepRelationHealth({ orgIds: [orgId] });
    expect(result).toMatchObject({ scored: 1, crossings: 1, mailed: 0 });
  });
});
