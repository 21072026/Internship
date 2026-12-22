import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// #4160: on a wide screen the conversation list stays beside the open thread; a
// narrower one neither shows it nor asks the server for it.
test('switching conversations from the list beside the thread', async ({ page }) => {
  const mentorEmail = uniqueEmail('rail-mentor');
  const menteeEmails = [uniqueEmail('rail-a'), uniqueEmail('rail-b')];
  const mentor = await seedUser(mentorEmail, 'Rail1234!', 'MENTOR', 'Rail Mentor');
  const ids: string[] = [];
  for (const [i, email] of menteeEmails.entries()) {
    const mentee = await seedUser(email, 'Rail1234!', 'MENTEE', `Rail Person ${i}`);
    ids.push(mentee.id);
    await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
  }
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAndSettle(page, mentorEmail, 'Rail1234!', '/mentor');
    await gotoSettled(page, `/messages?to=${ids[0]}`);
    await expect(page).toHaveURL(/\/messages\/c\//);
    const first = page.url();
    const rail = page.getByTestId('thread-rail');
    await expect(rail.getByRole('link', { name: /Rail Person 0/ })).toHaveAttribute('aria-current', 'page');

    // A message from the other person counts in the list, and is gone once opened.
    const other = rail.getByRole('link', { name: /Rail Person 1/ });
    const href = await other.getAttribute('href');
    await prisma.message.create({
      data: { conversationId: href!.split('/').pop()!, senderId: ids[1], body: 'Hello from the rail' },
    });
    await gotoSettled(page, first);
    await expect(other).toContainText('Hello from the rail');
    await expect(other).toContainText('1');
    await other.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(other).toHaveAttribute('aria-current', 'page');

    const calls: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/conversations') calls.push(r.url());
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSettled(page, first);
    await expect(page.getByTestId('messages-header-title')).toHaveText('Rail Person 0');
    await expect(rail).toHaveCount(0);
    expect(calls).toEqual([]);
  } finally {
    for (const email of [...menteeEmails, mentorEmail]) await cleanupByEmail(email);
  }
});
