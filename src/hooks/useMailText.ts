'use client';

import { useT } from '@/i18n/client';
import { groupForCategory, isEmailGroupId } from '@/lib/emailGroups';
import { interpolate } from '@/lib/interpolate';
import { mailReason } from '@/lib/mailReasonRule';

/** The words a mail log uses: a mail's kind as the notification settings name it, and why it did not go out. */
export function useMailText() {
  const t = useT();
  const kind = (category: string | null | undefined): string => {
    const group = groupForCategory(category);
    return group ? t.emailGroups[group].name : category?.replace(/^\(.*\)$/, '—') || '—';
  };
  const reason = (error: string | null | undefined): string | null => {
    const why = mailReason(error);
    if (!why) return null;
    const detail = isEmailGroupId(why.detail) ? t.emailGroups[why.detail].name : (why.detail ?? '');
    return interpolate(t.mailReasons[why.code], { detail });
  };
  return { kind, reason };
}
