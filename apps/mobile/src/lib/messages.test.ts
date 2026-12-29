import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import {
  bodyParts, clearDrafts, keepDraft, MAX_BODY, mergeNewest, prependOlder, previewLine, REACTIONS, readDraft, sendableBody, senderName,
  threadChanged, threadTitle, type InboxThread, type ThreadMessage,
} from './messages.ts';

// The web module imports its neighbours the bundler's way, without `.ts`; the
// hook of the web's own unit tests resolves that, so the import comes after it.
register(new URL('../../../../scripts/test/ts-extensionless-resolve.mjs', import.meta.url));
const { mergeNewestPage, prependOlderPage } = await import('../../../../src/lib/messagePage.ts');

const msg = (id: string, body = 'x', deleted = false): ThreadMessage => ({
  id, senderId: 's', body, createdAt: '2026-10-06T00:00:00Z', editedAt: null, deleted, attachments: [],
});

test('the composer sends trimmed, non-empty bodies within the server limit', () => {
  assert.equal(sendableBody('  hi  '), 'hi');
  assert.equal(sendableBody('   '), null);
  assert.equal(sendableBody('a'.repeat(MAX_BODY)), 'a'.repeat(MAX_BODY));
  assert.equal(sendableBody('a'.repeat(MAX_BODY + 1)), null);
});

test('inbox preview names the viewer and flattens whitespace', () => {
  const th: InboxThread = { conversationId: 'c', type: 'DIRECT', name: 'A', otherId: 'o', unread: 0, last: { body: 'a\n\nb', createdAt: '', senderId: 'me' } };
  assert.equal(previewLine(th, 'me', 'You', '—'), 'You: a b');
  assert.equal(previewLine({ ...th, last: { ...th.last!, senderId: 'o' } }, 'me', 'You', '—'), 'a b');
  assert.equal(previewLine({ ...th, last: null }, 'me', 'You', '—'), '—');
});

test('sender names only in group rooms', () => {
  const participants = [{ id: 'u1', fullName: 'Ayşe' }];
  assert.equal(senderName({ type: 'GROUP', participants }, 'u1'), 'Ayşe');
  assert.equal(senderName({ type: 'DIRECT', participants }, 'u1'), null);
});

test('an unchanged poll does not re-render; a new, edited or deleted last message does', () => {
  assert.equal(threadChanged([msg('a'), msg('b')], [msg('a'), msg('b')]), false);
  assert.equal(threadChanged([msg('a')], [msg('a'), msg('b')]), true);
  assert.equal(threadChanged([msg('a', 'x')], [msg('a', 'y')]), true);
  assert.equal(threadChanged([msg('a')], [msg('a', '', true)]), true);
});

test('a thread opened from a link names itself', () => {
  const people = [
    { id: 'me', fullName: 'Me' },
    { id: 'o', fullName: 'Other Person' },
  ];
  assert.equal(threadTitle({ type: 'DIRECT', participants: people }, 'me'), 'Other Person');
  assert.equal(threadTitle({ type: 'GROUP', participants: people, projectName: 'Website' }, 'me'), 'Website');
  assert.equal(threadTitle({ type: 'GROUP', participants: people, projectName: null }, 'me'), '');
});

test('an edit or a reaction further up is a change too', () => {
  const thumbs = { ...msg('a'), reactions: [{ emoji: '👍', count: 1, mine: false }] };
  assert.equal(threadChanged([msg('a'), msg('b')], [msg('a', 'edited'), msg('b')]), true);
  assert.equal(threadChanged([msg('a'), msg('b')], [thumbs, msg('b')]), true);
  assert.equal(threadChanged([thumbs, msg('b')], [structuredClone(thumbs), msg('b')]), false);
});

const at = (n: number, body = 'x'): ThreadMessage => ({ ...msg(`m${n}`, body), createdAt: new Date(n * 1000).toISOString() });
const ids = (ms: ThreadMessage[]) => ms.map((m) => m.id).join(' ');

test('a poll keeps the older pages, takes the newest page as it is, and never leaves a hole', () => {
  const screen = [at(1), at(2), at(3), at(4)];
  // m3 was edited, m4 is gone, m5 is new.
  const merged = mergeNewest(screen, [at(3, 'edited'), at(5)], true);
  assert.equal(ids(merged), 'm1 m2 m3 m5');
  assert.equal(merged[2].body, 'edited');
  assert.equal(ids(mergeNewest(screen, [at(8), at(9)], true)), 'm8 m9');
  assert.equal(ids(mergeNewest(screen, [at(4)], false)), 'm4');
  assert.equal(ids(prependOlder([at(3), at(4)], [at(1), at(3)])), 'm1 m3 m4');
});

test('the page rules are the web thread\'s own', () => {
  const pages = [[], [at(1)], [at(1), at(2), at(3)], [at(3), at(5)], [at(8), at(9)]];
  for (const a of pages) {
    for (const b of pages) {
      assert.deepEqual(prependOlder(a, b), prependOlderPage(a, b));
      for (const more of [true, false]) assert.deepEqual(mergeNewest(a, b, more), mergeNewestPage(a, b, more));
    }
  }
  const route = readFileSync(new URL('../../../../src/app/api/messages/[id]/reactions/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes(`[${REACTIONS.map((r) => `'${r}'`).join(', ')}]`), 'the server\'s reaction set moved');
});

test('web addresses in a message can be tapped, without the sentence around them', () => {
  const urls = (body: string) => bodyParts(body).filter((p) => p.url).map((p) => p.url);
  assert.deepEqual(urls('Join https://meet.example/abc?x=1. See you!'), ['https://meet.example/abc?x=1']);
  assert.deepEqual(urls('(https://a.example/x), https://b.example/y_(z)'), ['https://a.example/x', 'https://b.example/y_(z)']);
  assert.deepEqual(urls('javascript:alert(1) and a.example'), []);
  for (const body of ['', 'plain', 'a https://a.example/x). b\nhttps://b.example', 'https://a.example']) {
    assert.equal(bodyParts(body).map((p) => p.text).join(''), body);
  }
});

test('a draft belongs to one person and one thread, and a sign-out forgets it', () => {
  keepDraft('u1', 'c1', 'half a sentence');
  assert.equal(readDraft('u1', 'c1'), 'half a sentence');
  assert.equal(readDraft('u2', 'c1'), '');
  assert.equal(readDraft('u1', 'c2'), '');
  keepDraft('u1', 'c1', '');
  assert.equal(readDraft('u1', 'c1'), '');
  keepDraft('u1', 'c1', 'x');
  clearDrafts();
  assert.equal(readDraft('u1', 'c1'), '');
});

test('the sales team room has a name of its own', () => {
  assert.equal(threadTitle({ type: 'GROUP', teamRoom: true, projectName: null }, 'me', 'Sales team'), 'Sales team');
});
