import { expect, type Locator } from '@playwright/test';

/**
 * Click once the button has stopped moving. The cards above it are still filling
 * in, and a card that grows between mouse down and mouse up takes the button away
 * from under the pointer: the button has the focus and nobody clicked it.
 */
export async function clickAtRest(target: Locator) {
  let last = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await target.boundingBox());
    const still = now === last;
    last = now;
    return still;
  }, { intervals: [300] }).toBe(true);
  await target.click();
}
