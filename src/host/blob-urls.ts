// blob:-URL для chrome.downloads живёт, пока жив документ, который его создал.
// Отзываем с запасом: обычное сохранение читает blob за секунды, а диалог
// «Сохранить как» пользователь может держать открытым долго.

const SHORT_MS = 2 * 60_000;
const LONG_MS = 60 * 60_000;

export function temporaryBlobUrl(blob: Blob, waitsForUser: boolean): string {
  const url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), waitsForUser ? LONG_MS : SHORT_MS);
  return url;
}
