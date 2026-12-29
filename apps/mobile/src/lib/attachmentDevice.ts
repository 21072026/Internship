import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { apiDownload, apiUpload } from './api';
import { downloadName, fileType, MAX_FILES, multipart, safeFileName, SENDABLE_TYPES, type PickedFile } from './attachments';

// The phone's half of chat attachments (#2775). Both pickers are the system's
// own: the app sees only what the person chose, so neither asks for a permission.

/** Photos from the library; an empty list when the person changed their mind. */
export async function pickPhotos(): Promise<PickedFile[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: MAX_FILES,
    // Re-encoded: an iPhone's HEIC becomes a JPEG the server takes, and a 12 MP
    // photo stays well under its limit.
    quality: 0.8,
    exif: false,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (res.canceled) return [];
  return res.assets.map((a, i) => {
    const name = a.fileName || a.uri.split('/').pop() || `photo-${i + 1}.jpg`;
    return { uri: a.uri, name, type: fileType(name, a.mimeType), size: a.fileSize ?? new File(a.uri).size ?? 0 };
  });
}

export async function pickDocuments(): Promise<PickedFile[]> {
  const res = await File.pickFileAsync({ mimeTypes: Object.keys(SENDABLE_TYPES), multipleFiles: true });
  if (res.canceled) return [];
  return res.result.map((f) => ({ uri: f.uri, name: f.name, type: fileType(f.name, f.type), size: f.size ?? 0 }));
}

export async function sendWithFiles(origin: string, conversationId: string, body: string, files: readonly PickedFile[]): Promise<void> {
  const parts = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, bytes: await new File(f.uri).bytes() })));
  const form = multipart({ conversationId, body }, parts);
  await apiUpload(origin, '/api/messages', form.body, form.contentType);
}

const folder = () => new Directory(Paths.cache, 'attachments');

/**
 * Opens a received file in the phone's own viewer. It is fetched with the app's
 * session, so the route's access check applies, and only the file being looked
 * at is kept on the phone. False when no app on the phone can show it.
 */
export async function openAttachment(origin: string, a: { id: string; filename: string; contentType: string }): Promise<boolean> {
  const { bytes } = await apiDownload(origin, `/api/messages/attachments/${encodeURIComponent(a.id)}`);
  return openBytes(bytes, a.filename, a.contentType);
}

/** The same for a page of the in-app web view that answered with a file (an offer letter, an export). */
export async function openDownload(origin: string, path: string): Promise<boolean> {
  const { bytes, contentType, disposition } = await apiDownload(origin, path);
  return openBytes(bytes, downloadName(disposition, path), contentType);
}

/** Shows bytes the app already has; also what a web page built itself (pageFiles.ts). */
export async function openBytes(bytes: Uint8Array, name: string, contentType: string): Promise<boolean> {
  clearAttachments();
  const dir = folder();
  dir.create({ intermediates: true });
  const file = new File(dir, safeFileName(name));
  file.create({ overwrite: true });
  file.write(bytes);
  const mimeType = contentType ? { mimeType: contentType } : {};
  if (!(await file.canPreview(mimeType))) return false;
  await file.preview({ title: name, ...mimeType });
  return true;
}

/** Also on sign-out: the next person on this phone finds nothing. */
export function clearAttachments(): void {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Cache: the phone clears it too.
  }
}
