/**
 * Offers a file made in the browser as a download.
 *
 * The address of the blob is released a minute later, not right after the click:
 * the click only starts the download, and a browser may read the blob after it
 * (Safari is the known one), so an address already released can end in a failed
 * download, of the 2FA recovery codes for example. FileSaver.js waits as well.
 */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
