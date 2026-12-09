/**
 * Base Account (passkey smart wallet, @base-org/account) as one more wallet in the existing picker: the SDK's EIP-1193
 * provider is announced over EIP-6963, so "Base Account" appears next to any browser wallet and goes through the same
 * connect, chain and signing path (browser-wallet.ts). No key: the SDK only needs the app's name.
 * Gas sponsorship: when VITE_NOREN_PAYMASTER_URL is set (a CDP Paymaster URL for Base, ERC-7677), the SDK's
 * paymasterUrls sponsors the gas of Base Account transactions; until then PAYMASTER_URL is null (Setup required).
 * The passkey sign-in opens keys.coinbase.com in a popup, so it runs on Base mainnet in a real browser (Coinbase's
 * wallet can't reach a local fork).
 */
import { createBaseAccountSDK } from "@base-org/account";

export const BASE_ACCOUNT_RDNS = "app.noren.base-account";
const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
export const PAYMASTER_URL = env.VITE_NOREN_PAYMASTER_URL?.trim() || null;

type Eip1193 = { request: (a: { method: string; params?: unknown }) => Promise<unknown>; on?: (e: string, f: (...a: unknown[]) => void) => void; removeListener?: (e: string, f: (...a: unknown[]) => void) => void };
const ICON = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0000FF"/><rect x="9" y="9" width="14" height="14" rx="2" fill="#fff"/></svg>');

let started = false;
/** Announces Base Account on EIP-6963 (once). The SDK's provider is made on first use, not at page load. */
export function announceBaseAccount(target: Window | undefined = typeof window === "undefined" ? undefined : window) {
  if (!target || started) return;
  started = true;
  let inner: Eip1193 | null = null;
  const get = () => (inner ??= createBaseAccountSDK({
    appName: "Noren", appLogoUrl: `${location.origin}/favicon.png`, appChainIds: [8453],
    ...(PAYMASTER_URL ? { paymasterUrls: { 8453: PAYMASTER_URL } } : {}),
  }).getProvider() as unknown as Eip1193);
  const provider: Eip1193 = {
    request: (a) => get().request(a),
    on: (e, f) => get().on?.(e, f),
    removeListener: (e, f) => get().removeListener?.(e, f),
  };
  const detail = Object.freeze({ info: Object.freeze({ uuid: "6f6b1a2e-0b1e-4b8a-9c1e-8a8f1c0b5a01", name: "Base Account", icon: ICON, rdns: BASE_ACCOUNT_RDNS }), provider });
  const announce = () => target.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
  // Answer requests asynchronously, as wallet extensions do: a synchronous answer re-enters whoever asked.
  target.addEventListener("eip6963:requestProvider", () => setTimeout(announce, 0));
  announce();
}
