// The erasure-coverage guard (#2098): every free-text column needs a decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ERASURE_FILES,
  NAMED_DECISIONS,
  cascadingModels,
  check,
  checkCascades,
  namedColumns,
  textColumns,
} from '../check-erasure-coverage.mjs';

const schema = `
model Note {
  id    String @id
  // body String @db.Text  ← a comment, not a column
  body  String  @db.Text
  extra String? @db.LongText
  name  String
}
`;

test('finds Text columns and skips comments and plain strings', () => {
  assert.deepEqual(textColumns(schema), ['Note.body', 'Note.extra']);
});

test('an undecided column fails, a decided one passes', () => {
  const src = 'prisma.note.updateMany({ data: { body: "" } })';
  const decided = new Map([['Note.body', 'ERASED'], ['Note.extra', 'config, not a person']]);
  assert.deepEqual(check(schema, src, decided).errors, []);
  const missing = check(schema, src, new Map([['Note.body', 'ERASED']])).errors;
  assert.equal(missing.length, 1);
  assert.match(missing[0], /^Note\.extra: a column that may hold a person, with no erasure decision/);
});

test('ERASED is checked against the erasure source', () => {
  const decided = new Map([['Note.body', 'ERASED'], ['Note.extra', 'ERASED']]);
  const errors = check(schema, 'prisma.note.updateMany({ data: { body: "" } })', decided).errors;
  assert.deepEqual(errors.map((e) => e.split(':')[0]), ['Note.extra']);
  // A deleteMany of the model reaches every column on it.
  assert.deepEqual(check(schema, 'prisma.note.deleteMany({})', decided).errors, []);
});

test('a stale entry fails', () => {
  const decided = new Map([['Note.body', 'x'], ['Note.extra', 'x'], ['Gone.text', 'x']]);
  assert.match(check(schema, '', decided).errors[0], /^Gone\.text: listed here but not such a column/);
});

const people = `
model User {
  id String @id
}
model Guest {
  id     String @id
  email  String
  noteId String?
  seats  Int
}
model Device {
  id     String @id
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  userId String
}
model Order {
  id    String @id
  buyer User?  @relation(fields: [buyerId], references: [id], onDelete: SetNull)
}
`;

test('a short column whose name says it holds a person needs a decision (#4572)', () => {
  assert.deepEqual(namedColumns(people), ['Guest.email']);
  assert.match(check(people, '', new Map(), namedColumns(people)).errors[0], /^Guest\.email: .*no erasure decision/);
});

test('a table that cascades from User is emptied by anonymise, or explained (#4572)', () => {
  assert.deepEqual(cascadingModels(people), ['Device']);
  assert.match(checkCascades(people, '', new Map()).errors[0], /^Device: cascades from User/);
  assert.deepEqual(checkCascades(people, 'prisma.device.deleteMany({})', new Map()).errors, []);
  assert.deepEqual(checkCascades(people, '', new Map([['Device', 'why']])).errors, []);
  // Reaching it on the hard-delete path only is the bug, not the fix.
  const hardOnly = 'export async function hardDeleteUser() {\n  prisma.device.deleteMany({});\n}\nconst rest = 1;';
  assert.equal(checkCascades(people, hardOnly, new Map()).errors.length, 1);
  // Both kinds of stale entry fail.
  assert.equal(checkCascades(people, 'prisma.device.deleteMany({})', new Map([['Device', 'why']])).errors.length, 1);
  assert.match(checkCascades(people, 'prisma.device.update', new Map([['Order', 'why']])).errors[0], /^Order: .*stale/);
});

test('the real schema is fully decided', () => {
  const schemaFile = readFileSync('prisma/schema.prisma', 'utf8');
  const src = ERASURE_FILES.map((f) => readFileSync(f, 'utf8')).join('\n');
  assert.deepEqual(check(schemaFile, src).errors, []);
  assert.deepEqual(check(schemaFile, src, NAMED_DECISIONS, namedColumns(schemaFile)).errors, []);
  assert.deepEqual(checkCascades(schemaFile, src).errors, []);
});
