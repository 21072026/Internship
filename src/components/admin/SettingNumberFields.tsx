'use client';

import { Input } from '@/components/ui/Input';
import { useT } from '@/i18n/client';
import { isSettingNumber, type SettingNumber, type SettingNumberKey } from '@/lib/settingNumbers';

/** The settings of `SETTING_NUMBERS` that belong on one tab. */
export function SettingNumberFields({ fields, values, showErrors, onChange }: {
  fields: readonly (SettingNumber & { key: SettingNumberKey })[];
  values: Record<string, string>;
  showErrors: boolean;
  onChange: (key: SettingNumberKey, value: string) => void;
}) {
  const t = useT();
  return fields.map((field) => (
    <Input
      key={field.key}
      label={t.settings.numbers[field.key].label}
      hint={t.settings.numbers[field.key].hint}
      type="number"
      min={field.min}
      max={field.max}
      step={1}
      value={values[field.key] ?? ''}
      onChange={(e) => onChange(field.key, e.target.value)}
      error={showErrors && !isSettingNumber(field, (values[field.key] ?? '').trim())
        ? t.settings.numberRange.replace('{min}', String(field.min)).replace('{max}', String(field.max))
        : undefined}
      data-testid={`setting-${field.key}`}
    />
  ));
}
