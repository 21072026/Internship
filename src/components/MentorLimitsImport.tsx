'use client';

import { PersonCsvImport } from '@/components/PersonCsvImport';
import { useT } from '@/i18n/client';

// The mentor-limits import panel (#1808) on /admin/mentors.
export function MentorLimitsImport({ onApplied }: { onApplied: () => void }) {
  const L = useT().mentorLimitsImport;
  return (
    <PersonCsvImport
      labels={L}
      endpoint="/api/admin/mentors/limits/import"
      noColumn={{ code: 'no_limit_column', message: L.noLimitColumn }}
      placeholder={'email,mentorCapacity,selfMatchLimit,acceptingMentees,minNoticeMinutes,maxPerMonth\nada@example.com,6,3,yes,1440,8'}
      testId="mentor-limits-import"
      className="mt-6 max-w-4xl"
      onApplied={onApplied}
    />
  );
}
