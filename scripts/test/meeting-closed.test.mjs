import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./ts-extensionless-resolve.mjs', import.meta.url);

const { meetingClosed, splitMeetings } = await import('../../src/lib/meetingClosed.ts');

const NOW = Date.parse('2027-01-10T12:00:00Z');
const row = (over = {}) => ({ status: 'SCHEDULED', endedAt: null, scheduledAt: new Date('2027-01-11T12:00:00Z'), durationMinutes: 30, ...over });

test('a coming meeting takes answers', () => assert.equal(meetingClosed(row(), NOW), null));
test('a running meeting still takes answers, until its own length is over', () => {
  assert.equal(meetingClosed(row({ scheduledAt: new Date('2027-01-10T11:45:00Z') }), NOW), null);
  assert.equal(meetingClosed(row({ scheduledAt: new Date('2027-01-10T11:30:00Z') }), NOW), 'ended');
  // No stored length reads as an hour.
  assert.equal(meetingClosed(row({ scheduledAt: new Date('2027-01-10T11:30:00Z'), durationMinutes: null }), NOW), null);
});
test('cancelled wins over ended', () => {
  assert.equal(meetingClosed(row({ status: 'CANCELLED', endedAt: new Date(NOW) }), NOW), 'cancelled');
  assert.equal(meetingClosed(row({ endedAt: new Date(NOW) }), NOW), 'ended');
});
test('a meeting without a time stays open until it is ended', () => {
  assert.equal(meetingClosed(row({ scheduledAt: null }), NOW), null);
  assert.equal(meetingClosed(row({ scheduledAt: null, endedAt: new Date(NOW) }), NOW), 'ended');
});

test('a list: coming ones soonest first, rooms without a time last, the rest newest first', () => {
  const m = (id, over) => ({ id, status: 'SCHEDULED', endedAt: null, durationMinutes: 30, ...over });
  const { open, past } = splitMeetings([
    m('later', { scheduledAt: '2027-01-20T10:00:00Z' }),
    m('room', { scheduledAt: null }),
    m('room-2', { scheduledAt: null }),
    m('off', { scheduledAt: '2027-01-15T10:00:00Z', status: 'CANCELLED' }),
    m('running', { scheduledAt: '2027-01-10T11:50:00Z' }),
    m('old', { scheduledAt: '2026-12-01T10:00:00Z' }),
    m('soon', { scheduledAt: '2027-01-11T10:00:00Z' }),
  ], NOW);
  assert.deepEqual(open.map((x) => x.id), ['running', 'soon', 'later', 'room', 'room-2']);
  assert.deepEqual(past.map((x) => x.id), ['off', 'old']);
});
