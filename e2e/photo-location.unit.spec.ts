import { test, expect } from '@playwright/test';
import { withoutLocation } from '../src/lib/photoLocation';

/** A JPEG header with an EXIF block: orientation 6 and a latitude of 52/1 31/1 12/1. */
function photo(little: boolean) {
  const tiff = Buffer.alloc(100);
  const u16 = (v: number, at: number) => (little ? tiff.writeUInt16LE(v, at) : tiff.writeUInt16BE(v, at));
  const u32 = (v: number, at: number) => (little ? tiff.writeUInt32LE(v, at) : tiff.writeUInt32BE(v, at));
  const field = (at: number, tag: number, type: number, count: number) => { u16(tag, at); u16(type, at + 2); u32(count, at + 4); };
  tiff.write(little ? 'II' : 'MM', 0);
  u16(42, 2); u32(8, 4); u16(2, 8);
  field(10, 0x0112, 3, 1); u16(6, 18);
  field(22, 0x8825, 4, 1); u32(40, 30);
  u16(2, 40);
  field(42, 1, 2, 2); tiff.write('N', 50);
  field(54, 2, 5, 3); u32(70, 62);
  [52, 1, 31, 1, 12, 1].forEach((v, i) => u32(v, 70 + i * 4));
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
  const xmp = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x exif:GPSLatitude="52,31.2N"/>');
  const segment = (body: Buffer) => { const head = Buffer.from([0xff, 0xe1, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]); };
  return { file: Buffer.concat([Buffer.from([0xff, 0xd8]), segment(exif), segment(xmp), Buffer.from([0xff, 0xda, 0, 2, 52, 31, 12, 0xff, 0xd9])]), tiffAt: 2 + 4 + 6 };
}

for (const little of [true, false]) {
  test(`the place leaves the photo, its turn and its pixels stay (${little ? 'II' : 'MM'})`, () => {
    const { file, tiffAt } = photo(little);
    const before = Buffer.from(file);
    const out = Buffer.from(withoutLocation(file));
    expect(file.equals(before), 'the stored bytes are not changed in place').toBe(true);
    expect(out.length).toBe(file.length);
    expect(out.subarray(tiffAt + 40, tiffAt + 94).every((b) => b === 0)).toBe(true);
    expect(out.includes('GPSLatitude')).toBe(false);
    expect(out.subarray(tiffAt, tiffAt + 40).equals(file.subarray(tiffAt, tiffAt + 40)), 'orientation and the rest of the block').toBe(true);
    expect(out.subarray(-9).equals(file.subarray(-9)), 'the picture').toBe(true);
  });
}

test('a damaged block, a cut file and a PNG do not throw', () => {
  const { file } = photo(true);
  for (let cut = 0; cut < file.length; cut += 3) expect(() => withoutLocation(file.subarray(0, cut))).not.toThrow();
  const wild = Buffer.from(file);
  wild.fill(0xff, 20, 60);
  expect(() => withoutLocation(wild)).not.toThrow();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  expect(withoutLocation(png)).toBe(png);
});
