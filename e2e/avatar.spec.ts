import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { acceptConfirmDialog } from './helpers/confirm';
import { signInViaApi } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64'
);

test('a user can upload and remove a profile picture', async ({ page }) => {
  const email = uniqueEmail('avamentee');
  const user = await seedUser(email, 'AvatarPass123', 'MENTEE', 'Ava Tar');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'AvatarPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await page.goto('/account');
    const uploaded = page.waitForResponse((r) => r.url().endsWith('/api/avatar') && r.request().method() === 'POST');
    await page.locator('input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await uploaded;

    await expect.poll(async () => prisma.avatarFile.findUnique({ where: { userId: user.id } })).not.toBeNull();
    const u1 = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u1!.avatarUrl).toContain(`/api/avatar/${user.id}`);

    // Remove it.
    const removed = page.waitForResponse((r) => r.url().includes(`/api/avatar/${user.id}`) && r.request().method() === 'DELETE');
    await page.getByRole('button', { name: 'Remove' }).click();
    await acceptConfirmDialog(page);
    await removed;
    await expect.poll(async () => prisma.avatarFile.findUnique({ where: { userId: user.id } })).toBeNull();
  } finally {
    await cleanupByEmail(email);
  }
});

// A photo as a phone takes it: several MB, lying on its side with a note to turn it,
// and the place it was taken in its EXIF block.
test('a phone photo is made small, upright and without its EXIF data before the upload', async ({ page }) => {
  const email = uniqueEmail('avaphone');
  const user = await seedUser(email, 'AvatarPass123', 'MENTEE', 'Ava Phone');
  try {
    await signInViaApi(page.request, email, 'AvatarPass123');
    await page.goto('/account');
    const base64 = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 2400;
      canvas.height = 1800;
      const ctx = canvas.getContext('2d')!;
      const noise = ctx.createImageData(2400, 1800);
      for (let i = 0; i < noise.data.length; i++) noise.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
      ctx.putImageData(noise, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
    const plain = Buffer.from(base64, 'base64');
    // One TIFF entry: orientation 6, "turn a quarter to the right".
    const tiff = Buffer.from('4d4d002a000000080001011200030000000100060000' + '00000000', 'hex');
    const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff, Buffer.from('GPS 52.5200')]);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(body.length + 2);
    const photo = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, body, plain.subarray(2)]);
    expect(photo.length, 'larger than the route takes').toBeGreaterThan(2 * 1024 * 1024);

    await page.locator('input[type="file"]').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: photo });
    await expect.poll(async () => (await prisma.avatarFile.findUnique({ where: { userId: user.id } }))?.contentType).toBe('image/jpeg');
    const stored = await prisma.avatarFile.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stored.size).toBeLessThan(500_000);
    expect(Buffer.from(stored.data).includes('GPS 52.5200')).toBe(false);
    const shown = page.locator(`main img[src*="/api/avatar/${user.id}"]`).first();
    await expect.poll(() => shown.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([384, 512]);
  } finally {
    await cleanupByEmail(email);
  }
});
