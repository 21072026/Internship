// A phone writes the place a photo was taken into the file. A profile picture can be
// public, and the place is often somebody's home: it is blanked in the bytes, which
// keep their length, so the "turn me upright" note beside it stays. JPEG only. Pure.

const GPS_IFD_POINTER = 0x8825;
/** Bytes per value of each TIFF field type, by its number. */
const TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

const ascii = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));

function blankGps(tiff: Uint8Array) {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const little = ascii(tiff, 0, 2) === 'II';
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  const ifd = u32(4);
  for (let i = 0; i < u16(ifd); i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) !== GPS_IFD_POINTER) continue;
    const gps = u32(entry + 8);
    const count = u16(gps);
    for (let k = 0; k < count; k++) {
      const field = gps + 2 + k * 12;
      const size = (TYPE_BYTES[u16(field + 2)] ?? 0) * u32(field + 4);
      // A longer value (the coordinates) lies elsewhere and is pointed to.
      if (size > 4) tiff.fill(0, u32(field + 8), u32(field + 8) + size);
      tiff.fill(0, field, field + 12);
    }
    view.setUint16(gps, 0, little);
  }
}

/** The same picture without the place it was taken; anything else comes back as it is. */
export function withoutLocation(data: Uint8Array): Uint8Array {
  if (data[0] !== 0xff || data[1] !== 0xd8) return data;
  const out = Uint8Array.from(data);
  let at = 2;
  // The header's segments; the picture itself starts at FFDA.
  while (at + 4 <= out.length && out[at] === 0xff && out[at + 1] !== 0xda) {
    const end = at + 2 + ((out[at + 2] << 8) | out[at + 3]);
    if (out[at + 1] === 0xe1) {
      const body = out.subarray(at + 4, end);
      if (ascii(body, 0, 4) === 'Exif') {
        // A damaged block is not readable to anyone else either.
        try { blankGps(body.subarray(6)); } catch { /* as far as it went */ }
      } else if (ascii(body, 0, 28) === 'http://ns.adobe.com/xap/1.0/') {
        body.fill(0x20, 29);
      }
    }
    at = end;
  }
  return out;
}
