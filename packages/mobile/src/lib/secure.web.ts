// Web build only (Expo web, for previews and screen captures against the Base fork): a browser has no OS keystore, so
// test-wallet keys live in this browser's localStorage. Fork test funds only; the phone apps use the OS keystore.
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
const ls = () => (typeof localStorage === "undefined" ? null : localStorage);
export async function getItemAsync(k: string): Promise<string | null> {
  return ls()?.getItem(k) ?? null;
}
export async function setItemAsync(k: string, v: string, _o?: unknown): Promise<void> {
  ls()?.setItem(k, v);
}
export async function deleteItemAsync(k: string, _o?: unknown): Promise<void> {
  ls()?.removeItem(k);
}
