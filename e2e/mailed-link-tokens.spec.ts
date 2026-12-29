import { test, expect } from '@playwright/test';
import { randomBytes } from 'crypto';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { createPasswordResetToken } from '../src/lib/passwordReset';
import { createEmailVerificationToken } from '../src/lib/emailVerification';

// A mailed link's token is stored as a digest: what is in the database (or in a
// backup of it) is not a link anybody can follow.

test.afterAll(async () => prisma.$disconnect());

test('a mailed link works, its stored value does not, and a link from before the change still does', { tag: '@smoke' }, async ({ request }) => {
  const email = uniqueEmail('mailed-token');
  const user = await seedUser(email, 'MailedPass123!', 'MENTOR', 'Mailed Token');
  const checks = async (token: string) => (await (await request.get(`/api/auth/reset?token=${encodeURIComponent(token)}`)).json()).valid;
  const verify = (token: string) => request.post('/api/auth/verify-email', { data: { token } });
  try {
    const reset = await createPasswordResetToken(user.id);
    const resetRow = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: user.id, used: false } });
    expect(resetRow.token).not.toContain(reset);
    expect(await checks(reset)).toBe(true);
    expect(await checks(resetRow.token)).toBe(false);
    const replay = await request.post('/api/auth/reset', { data: { token: resetRow.token, password: 'OtherPass123!' } });
    expect(replay.status()).toBe(400);
    const done = await request.post('/api/auth/reset', { data: { token: reset, password: 'OtherPass123!' } });
    expect(done.status(), await done.text()).toBe(200);
    expect(await checks(reset)).toBe(false);

    const confirm = await createEmailVerificationToken(user.id);
    const confirmRow = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: user.id, used: false } });
    expect(confirmRow.token).not.toContain(confirm);
    expect((await verify(confirmRow.token)).status()).toBe(400);
    expect((await verify(confirm)).status()).toBe(200);
    expect((await verify(confirm)).status()).toBe(400);

    // Rows written before tokens were digested hold the raw value; their links
    // stay valid until they expire (seven days at most).
    const legacy = randomBytes(32).toString('hex');
    await prisma.passwordResetToken.create({ data: { token: legacy, userId: user.id, expiresAt: new Date(Date.now() + 60_000) } });
    expect(await checks(legacy)).toBe(true);
  } finally {
    await cleanupByEmail(email);
  }
});
