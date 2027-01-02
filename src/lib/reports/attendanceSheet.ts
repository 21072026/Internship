// Who signed up for a group session and who came, as a file: a proof of
// participation for a funder or the organization's own records. Pure.
import type { Dictionary } from '@/i18n/dictionaries';
import { csvTime } from '@/lib/csvCell';
import { intlLocaleFor } from '@/lib/intlLocale';
import { formatInTimeZone } from '@/lib/timezone';
import type { Sheet } from './render';

export interface AttendanceExport {
  event: { title: string; startsAt: string; timeZone: string };
  participants: { state: string; registeredAt: string; attendance: string | null; user: { fullName: string } }[];
}

export function attendanceSheet({ event, participants }: AttendanceExport, t: Dictionary, locale: string): Sheet {
  const g = t.groupEvents;
  const word = (words: Record<string, string>, code: string) => words[code] ?? code;
  return {
    name: event.title,
    columns: [g.form.title, g.fileStarts, g.fileName, g.fileRegistration, g.fileRegisteredAt, g.fileAttendance],
    rows: participants.map((p) => [
      event.title,
      // On the session's own clock: the file is shown to people who were there.
      formatInTimeZone(new Date(event.startsAt), event.timeZone, undefined, intlLocaleFor(locale)),
      p.user.fullName,
      word(g.state, p.state),
      csvTime(new Date(p.registeredAt)),
      p.attendance ? word(g.attendance, p.attendance) : '',
    ]),
  };
}
