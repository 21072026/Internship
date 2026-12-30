import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { ALLOWED_DOC_MIME, MAX_DOC_BYTES } from '../../../../src/lib/documentFileRule.ts';
import { addFiles, downloadName, fileType, MAX_FILE_BYTES, MAX_FILES, multipart, safeFileName, SENDABLE_TYPES, type PickedFile } from './attachments.ts';

// download.ts imports its neighbour without `.ts`; see the hook's own header.
register(new URL('../../../../scripts/test/ts-extensionless-resolve.mjs', import.meta.url));
const { contentDisposition } = await import('../../../../src/lib/download.ts');

const file = (n: number, over: Partial<PickedFile> = {}): PickedFile => ({ uri: `file:///${n}`, name: `${n}.pdf`, type: 'application/pdf', size: 10, ...over });

test('the app offers exactly what the message route accepts', () => {
  assert.deepEqual(new Set(Object.keys(SENDABLE_TYPES)), ALLOWED_DOC_MIME);
  assert.equal(MAX_FILE_BYTES, MAX_DOC_BYTES);
});

test('a file the server would refuse is left out and the reason is said', () => {
  assert.deepEqual(addFiles([], [file(1), file(2, { type: 'image/heic' })]), { files: [file(1)], refused: 'type' });
  assert.equal(addFiles([], [file(1, { size: MAX_FILE_BYTES + 1 })]).refused, 'size');
  assert.equal(addFiles([], [file(1, { size: MAX_FILE_BYTES })]).refused, null);
  const many = addFiles([], Array.from({ length: MAX_FILES + 2 }, (_, i) => file(i)));
  assert.equal(many.files.length, MAX_FILES);
  assert.equal(many.refused, 'count');
});

test('picking the same file twice attaches it once', () => {
  assert.deepEqual(addFiles([file(1)], [file(1), file(2)]).files.map((f) => f.uri), ['file:///1', 'file:///2']);
});

test('the type comes from the picker, else from the name', () => {
  assert.equal(fileType('a.bin', 'image/jpg'), 'image/jpeg');
  assert.equal(fileType('CV.PDF', ''), 'application/pdf');
  assert.equal(fileType('cv.docx', 'application/octet-stream'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(fileType('x.exe', null), '');
});

test('the server reads the message, the file and its name as they were', async () => {
  const bytes = new Uint8Array([0, 13, 10, 45, 45, 255]);
  const { body, contentType } = multipart({ conversationId: 'c1', body: 'Grüße\nğ' }, [{ name: 'Özge CV "neu".pdf', type: 'application/pdf', bytes }]);
  const form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
  assert.equal(form.get('conversationId'), 'c1');
  assert.equal(form.get('body'), 'Grüße\nğ');
  const got = form.get('file') as File;
  assert.equal(got.name, 'Özge CV "neu".pdf');
  assert.equal(got.type, 'application/pdf');
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), bytes);
});

test('a stored name cannot leave the folder it is written to', () => {
  assert.equal(safeFileName('../../etc/passwd'), '_.._etc_passwd');
  assert.equal(safeFileName('Özge CV.pdf'), 'Özge CV.pdf');
  assert.equal(safeFileName('  '), 'file');
  const long = safeFileName(`${'a'.repeat(300)}.docx`);
  assert.equal(long.length, 100);
  assert.ok(long.endsWith('.docx'));
});

test('a download keeps the name the server gave it', () => {
  for (const name of ['Özge Işık CV.pdf', "Müller's (final).docx", 'plain.csv']) assert.equal(downloadName(contentDisposition(name), '/x'), name);
  assert.equal(downloadName('attachment; filename=report.csv', '/x'), 'report.csv');
  assert.equal(downloadName("attachment; filename=\"a.pdf\"; filename*=UTF-8''%E0%A4%A", '/x'), 'a.pdf');
  assert.equal(downloadName(null, '/api/exports/7/file.zip?t=1'), 'file.zip');
  assert.equal(downloadName(null, '/'), 'file');
});
