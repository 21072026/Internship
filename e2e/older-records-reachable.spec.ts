import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// Records past the first page of a list could not be reached and nothing said
// they exist (#4993): announcements, newsletter issues, the skill vocabulary.

const PASSWORD = 'OlderRecords123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('older announcements, newsletter issues and skills past the first hundred are reachable', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Older ${stamp}`, slug: `older-${stamp}` } });
  const mail = uniqueEmail('older');
  try {
    const admin = await seedUser(mail, PASSWORD, 'ADMIN', 'Older Admin', org.id);
    const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));
    const two = (n: number) => String(n).padStart(3, '0');
    await prisma.announcement.createMany({
      data: Array.from({ length: 23 }, (_, n) => ({ orgId: org.id, recipientCount: 0, text: `Broadcast ${two(n)}`, sentById: admin.id, status: 'SENT' as const, createdAt: at(n) })),
    });
    await prisma.newsletter.createMany({
      data: Array.from({ length: 21 }, (_, n) => ({ orgId: org.id, subject: `Issue ${two(n)}`, content: {}, audience: 'MENTEE' as const, createdById: admin.id, createdAt: at(n) })),
    });
    await prisma.skill.createMany({
      data: Array.from({ length: 130 }, (_, n) => ({ orgId: org.id, key: `olderskill${two(n)}`, labelEn: `Older skill ${two(n)}`, labelTr: `Older skill ${two(n)}`, labelDe: `Older skill ${two(n)}` })),
    });
    await signInAndSettle(page, mail, PASSWORD, '/admin');

    await page.goto('/admin/announcements');
    await expect(page.getByText('Broadcast 022')).toBeVisible();
    await expect(page.getByText('Broadcast 000')).toHaveCount(0);
    await expect(page.getByTestId('announcement-pager-range')).toHaveText('1–20 / 23');
    await page.getByTestId('announcement-pager').getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Broadcast 000')).toBeVisible();
    await expect(page).toHaveURL(/page=2/);

    await page.goto('/admin/newsletters?tab=issues&page=2');
    await expect(page.getByTestId('newsletter-history')).toContainText('Issue 000');

    await page.goto('/admin/skills');
    const more = page.getByTestId('skill-admin-more');
    await expect(more).toContainText('130');
    for (let shown = 25; shown < 130; shown += 25) {
      await expect(more).toContainText(String(shown));
      await more.click();
    }
    await expect(page.getByTestId('skill-admin-table')).toContainText('Older skill 129');
    await expect(more).toHaveCount(0);
    const names = await (await page.request.get('/api/admin/skills?view=names')).json();
    expect(names.skills).toHaveLength(130);
  } finally {
    await prisma.skill.deleteMany({ where: { orgId: org.id } });
    await prisma.newsletter.deleteMany({ where: { orgId: org.id } });
    await prisma.announcement.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(mail);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
