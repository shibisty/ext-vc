// A blob: URL for chrome.downloads lives as long as the document that created it.
// Revoke with a generous margin: a normal save reads the blob in seconds, but the user
// may keep the "Save as" dialog open for a long time.

const SHORT_MS = 2 * 60_000;
const LONG_MS = 60 * 60_000;

export function temporaryBlobUrl(blob: Blob, waitsForUser: boolean): string {
  const url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), waitsForUser ? LONG_MS : SHORT_MS);
  return url;
}
