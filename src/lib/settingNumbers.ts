import type { SettingKey } from '@/lib/settings';

// Whole-number settings the form and PUT /api/admin/settings read from ONE list:
// the bounds are those the readers clamp to (src/lib/usageRule.ts,
// src/lib/hiringQueues.ts, src/lib/outreachRule.ts), so a saved number is the
// number in effect.
export interface SettingNumber {
  key: SettingKey;
  min: number;
  max: number;
  tab: 'pipeline' | 'sales';
  /** `usage`: only while a usage feed has written rows, nothing reads it before. */
  needs: 'usage' | 'hiring';
}

export const SETTING_NUMBERS = [
  { key: 'usageDropThresholdPct', min: 1, max: 100, tab: 'sales', needs: 'usage' },
  { key: 'trialActivationDays', min: 1, max: 90, tab: 'sales', needs: 'usage' },
  { key: 'freePlanTransactionQuota', min: 1, max: 1_000_000, tab: 'sales', needs: 'usage' },
  { key: 'hiringStallDays', min: 1, max: 365, tab: 'pipeline', needs: 'hiring' },
  { key: 'outreachMonthlyQuota', min: 0, max: 9999, tab: 'pipeline', needs: 'hiring' },
] as const satisfies readonly SettingNumber[];

export type SettingNumberKey = (typeof SETTING_NUMBERS)[number]['key'];

export function isSettingNumber({ min, max }: Pick<SettingNumber, 'min' | 'max'>, value: string): boolean {
  return /^\d{1,7}$/.test(value) && Number(value) >= min && Number(value) <= max;
}
