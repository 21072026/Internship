// A photo from a phone is 3 to 12 MB and 4000 px wide; a profile picture is shown at
// 64. The browser makes it small before the upload instead of the route refusing it,
// and the copy carries none of the camera's data, the place it was taken included.
// Browser only. Whatever cannot be read or redrawn goes up as it is: the route answers.

/** What is drawn: the same shape with the longest side at most `side`. Never larger. */
export function fittedSize(width: number, height: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A browser that guards against fingerprinting returns noise from a canvas. */
function canvasIsHonest(): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.fillStyle = 'rgb(40, 120, 200)';
  ctx.fillRect(0, 0, 4, 4);
  const px = ctx.getImageData(0, 0, 4, 4).data;
  return [40, 120, 200].every((want, i) => Math.abs(px[i] - want) < 8 && Math.abs(px[i + 60] - want) < 8);
}

/**
 * The file to upload for a picture nobody needs larger than `side` pixels. With
 * `onlyAbove` a file up to that many bytes is left alone.
 */
export async function fitImage(file: File, { side, onlyAbove = 0 }: { side: number; onlyAbove?: number }): Promise<File> {
  // A small GIF may be moving; a canvas keeps one frame.
  if (!file.type.startsWith('image/') || file.size <= onlyAbove || (file.type === 'image/gif' && file.size < 2_000_000)) return file;
  const url = URL.createObjectURL(file);
  try {
    if (!canvasIsHonest()) return file;
    // An <img> turns the picture the way the camera was held, in every browser.
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = fittedSize(img.naturalWidth, img.naturalHeight, side);
    // PNG keeps a transparent background; a photo is a JPEG.
    const type = file.type === 'image/png' || file.type === 'image/webp' ? 'image/png' : 'image/jpeg';
    // A PNG that is small enough only grows when it is written again.
    if (type === 'image/png' && size.width === img.naturalWidth) return file;
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + (type === 'image/png' ? '.png' : '.jpg'), { type });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
