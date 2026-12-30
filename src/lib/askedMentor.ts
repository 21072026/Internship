// The mentor a mentee picked with "request this mentor", kept until the request
// is sent. The form refuses a request before profile and CV are complete, and
// both are on another page: without this the way back forgets who was asked for.
// In this browser only, and only for the account that picked.
const KEY = 'asked-mentor';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function keepAskedMentor(userId: string, mentorId: string, now = Date.now()): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId, mentorId, at: now }));
  } catch {
    // Storage disabled: the choice lives as long as the address names it.
  }
}

export function askedMentor(userId: string, now = Date.now()): string {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { userId?: unknown; mentorId?: unknown; at?: unknown } | null;
    if (saved?.userId !== userId || typeof saved.mentorId !== 'string' || typeof saved.at !== 'number') return '';
    return now - saved.at <= MAX_AGE_MS ? saved.mentorId : '';
  } catch {
    return '';
  }
}

export function forgetAskedMentor(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // As above.
  }
}
