// Native messaging (#2775): the shapes of GET /api/conversations (the inbox,
// src/lib/inbox.ts on the server) and GET /api/messages?conversationId=, and
// the small rules the screens share. Dependency-free so `npm test` pins it.

export interface InboxThread {
  conversationId: string;
  type: 'DIRECT' | 'GROUP';
  name: string;
  otherId: string | null;
  last: { body: string; createdAt: string; senderId: string } | null;
  unread: number;
}

export interface Inbox {
  threads: InboxThread[];
  supportUnread: number;
}

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  altText?: string | null;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface ThreadMessage {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  attachments: Attachment[];
  reactions?: Reaction[];
}

export interface Thread {
  conversationId: string;
  type?: 'DIRECT' | 'GROUP';
  participants?: { id: string; fullName: string }[];
  projectName?: string | null;
  /** The sales team's room, which has no project to take a name from. */
  teamRoom?: boolean;
  canPost?: boolean;
  messages: ThreadMessage[];
  /** Older messages exist; `nextCursor` asks for them (`?before=`). */
  hasMore?: boolean;
  nextCursor?: string | null;
}

/** The server's own limit (src/app/api/messages/route.ts, `body` max 5000). */
export const MAX_BODY = 5000;

/** How often an open thread asks for new messages. Native push replaces this later. */
export const THREAD_POLL_MS = 5_000;

/** What the composer may send: trimmed, non-empty, within the server limit. */
export function sendableBody(input: string): string | null {
  const body = input.trim();
  if (!body || body.length > MAX_BODY) return null;
  return body;
}

/** The inbox row's second line: "You: …" for the viewer's own last message. */
export function previewLine(thread: InboxThread, me: string, you: string, empty: string): string {
  if (!thread.last) return empty;
  // A message that is only a file has no text of its own.
  const text = thread.last.body.replace(/\s+/g, ' ').trim() || '📎';
  return thread.last.senderId === me ? `${you}: ${text}` : text;
}

/**
 * The header of a thread opened without a name — from a link inside a web page
 * or a notification, not from the inbox row that knows it: the other person in
 * a 1:1, the project in a group room.
 */
export function threadTitle(thread: Pick<Thread, 'type' | 'participants' | 'projectName' | 'teamRoom'>, me: string, teamRoom = ''): string {
  if (thread.type === 'GROUP') return thread.teamRoom ? teamRoom : (thread.projectName ?? '');
  return thread.participants?.find((p) => p.id !== me)?.fullName ?? '';
}

/** Sender label inside a group room; a 1:1 thread needs none. */
export function senderName(thread: Pick<Thread, 'type' | 'participants'>, senderId: string): string | null {
  if (thread.type !== 'GROUP') return null;
  return thread.participants?.find((p) => p.id === senderId)?.fullName ?? null;
}

/** The reactions a message can carry — the server's REACTION_EMOJIS (src/app/api/messages/[id]/reactions/route.ts). */
export const REACTIONS = ['👍', '❤️', '😂', '😮', '🎉'] as const;

function before(a: ThreadMessage, b: ThreadMessage): boolean {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  return ta < tb || (ta === tb && a.id < b.id);
}

/**
 * Fold a freshly polled NEWEST page onto what is on screen (both oldest first)
 * — the web's mergeNewestPage (src/lib/messagePage.ts), which the unit test
 * holds this copy against. The fresh page wins where it covers a message, the
 * older pages the person scrolled back to stay, and when more than a page
 * arrived in between, the thread starts over rather than show a hole.
 */
export function mergeNewest(onScreen: ThreadMessage[], fresh: ThreadMessage[], freshHasMore: boolean): ThreadMessage[] {
  if (!freshHasMore || fresh.length === 0 || onScreen.length === 0) return fresh;
  const freshIds = new Set(fresh.map((m) => m.id));
  if (!onScreen.some((m) => freshIds.has(m.id))) return fresh;
  const older = onScreen.filter((m) => !freshIds.has(m.id) && before(m, fresh[0]));
  return [...older, ...fresh];
}

/** Put an older page (oldest first) in front, never listing a message twice. */
export function prependOlder(onScreen: ThreadMessage[], older: ThreadMessage[]): ThreadMessage[] {
  const have = new Set(onScreen.map((m) => m.id));
  return [...older.filter((m) => !have.has(m.id)), ...onScreen];
}

/**
 * Whether two versions of a thread differ in anything the screen shows: an
 * edit, a deletion or a reaction anywhere in it, not only at its end. An
 * unchanged poll must not re-render (and yank a reader who scrolled up).
 */
export function threadChanged(current: ThreadMessage[], next: ThreadMessage[]): boolean {
  if (current.length !== next.length) return true;
  const face = (m: ThreadMessage) =>
    JSON.stringify([m.id, m.body, m.deleted, m.editedAt, m.attachments.length, m.reactions ?? []]);
  return next.some((m, i) => face(m) !== face(current[i]));
}

export interface BodyPart {
  text: string;
  /** Set when the part is a web address. */
  url: string | null;
}

/** A message split into text and web addresses, so a meeting link can be tapped. */
export function bodyParts(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let end = 0;
  for (const m of body.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    // Punctuation after an address belongs to the sentence, not to the address;
    // a closing bracket only when it was not opened inside it.
    let url = m[0].replace(/[.,;:!?'"’”…]+$/, '');
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
    if (m.index > end) parts.push({ text: body.slice(end, m.index), url: null });
    parts.push({ text: url, url });
    end = m.index + url.length;
  }
  if (end < body.length) parts.push({ text: body.slice(end), url: null });
  return parts;
}

export function isImage(a: Pick<Attachment, 'contentType'>): boolean {
  return a.contentType.startsWith('image/');
}

/**
 * What the person has typed but not sent, per person and thread, so that a look
 * at another screen does not lose it. In memory only: a draft is private, and
 * nothing of it may outlive the app or be shown to the next person who signs in.
 */
const drafts = new Map<string, string>();
const draftKey = (userId: string, conversationId: string) => `${userId}:${conversationId}`;

export function readDraft(userId: string, conversationId: string): string {
  return drafts.get(draftKey(userId, conversationId)) ?? '';
}

export function keepDraft(userId: string, conversationId: string, text: string): void {
  if (text) drafts.set(draftKey(userId, conversationId), text);
  else drafts.delete(draftKey(userId, conversationId));
}

export function clearDrafts(): void {
  drafts.clear();
}
