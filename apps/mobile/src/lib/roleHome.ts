// The web dashboard each role lands on — a copy of src/lib/roleHome.ts (the app
// cannot import the web's '@/…' paths). Pinned against the original by
// src/lib/roleHome.test.ts.
export function roleHome(role?: string | null): string {
  if (role === 'ADMIN') return '/admin';
  if (role === 'MENTOR') return '/mentor';
  if (role === 'COMPANY') return '/company';
  if (role === 'SOURCE') return '/source';
  // Named explicitly: a partner of the affiliate programme never lands on the portal.
  if (role === 'AFFILIATE') return '/affiliate';
  return '/portal';
}

/** The roles GET /api/meetings lists a person's own meetings for. An ADMIN gets everybody's, which is no "next meeting". */
export function hasMeetings(role: string | null | undefined): boolean {
  return role === 'MENTOR' || role === 'MENTEE';
}
