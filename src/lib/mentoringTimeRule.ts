import { meetingDurationMinutes } from './meetingDuration.ts';

// How much time each mentor gave, from what the app knows took place. Pure; the
// queries are src/lib/mentoringTime.ts.

export interface TimeEntry {
  mentorId: string;
  kind: 'meeting' | 'session' | 'logged';
  durationMinutes?: number | null;
  /** One sitting with several mentees is stored once per mentee; they share this. */
  sitting?: string | null;
}

export interface MentorTime {
  meetings: number;
  sessions: number;
  /** Meetings typed into the log by hand: that they took place is known, how long is not. */
  logged: number;
  /** With one decimal. */
  hours: number;
}

export function mentoringTime(entries: readonly TimeEntry[]): Map<string, MentorTime> {
  const minutes = new Map<string, number>();
  const out = new Map<string, MentorTime>();
  const counted = new Set<string>();
  for (const e of entries) {
    if (e.sitting) {
      const key = `${e.mentorId}:${e.sitting}`;
      if (counted.has(key)) continue;
      counted.add(key);
    }
    const row = out.get(e.mentorId) ?? { meetings: 0, sessions: 0, logged: 0, hours: 0 };
    if (e.kind === 'logged') row.logged += 1;
    else {
      row[e.kind === 'session' ? 'sessions' : 'meetings'] += 1;
      const sum = (minutes.get(e.mentorId) ?? 0) + meetingDurationMinutes(e);
      minutes.set(e.mentorId, sum);
      row.hours = Math.round(sum / 6) / 10;
    }
    out.set(e.mentorId, row);
  }
  return out;
}
