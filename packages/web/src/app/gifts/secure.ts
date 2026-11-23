// Browser storage for gift link keys, circle seeds/invites and sealed-pick salts (the web counterpart of the phone's
// keystore). They never leave this browser; clearing site data loses them, as the Gifts screens warn.
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
const ls = () => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };
export async function getItemAsync(k: string): Promise<string | null> { return ls()?.getItem(k) ?? null; }
export async function setItemAsync(k: string, v: string, _o?: unknown): Promise<void> { ls()?.setItem(k, v); }
export async function deleteItemAsync(k: string, _o?: unknown): Promise<void> { ls()?.removeItem(k); }
