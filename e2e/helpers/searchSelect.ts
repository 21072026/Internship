import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Choose in a `<SearchSelect>`: a plain list while the choices are few, a field to
 * type in from 25 on. Which one a test meets depends on how much its database holds.
 */
export async function chooseOption(scope: Page | Locator, testId: string, option: { value: string; label: string }) {
  const field = scope.getByTestId(testId);
  // The options load after the page: wait for this one before deciding which form it is.
  const long = scope.getByTestId(`${testId}-input`);
  await expect(field.locator(`option[value="${option.value}"]`).or(long)).toHaveCount(1);
  if ((await long.count()) === 0) {
    await field.selectOption(option.value);
    return;
  }
  await long.click();
  await long.fill(option.label);
  await scope.getByTestId(`${testId}-option-${option.value}`).click();
}

/** That option is the chosen one, in either form. */
export async function expectChosen(scope: Page | Locator, testId: string, option: { value: string; label: string }) {
  const long = scope.getByTestId(`${testId}-input`);
  await expect(scope.getByTestId(testId).locator(`option[value="${option.value}"]`).or(long)).toHaveCount(1);
  if ((await long.count()) === 0) await expect(scope.getByTestId(testId)).toHaveValue(option.value);
  else await expect(long).toHaveValue(new RegExp(`^${option.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
}
