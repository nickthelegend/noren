// Where the app finds Noren: the merchant server's GET /config (packages/server), which publishes the Base fork's RPC,
// the deployment and the stock/credit/protect contracts. Nothing here has a hard-coded contract address.
import { Platform } from "react-native";
import type { Address, Hex } from "viem";

/** The Noren server. On the Android emulator 10.0.2.2 is the Mac's loopback, where `pnpm dev:all` listens. */
export const API = (process.env.EXPO_PUBLIC_NOREN_API?.trim() || (Platform.OS === "android" ? "http://10.0.2.2:8794" : "http://127.0.0.1:8794")).replace(/\/+$/, "");
/** Overrides the RPC from /config (for a phone on the LAN, or a tunnel). */
export const RPC_OVERRIDE = process.env.EXPO_PUBLIC_NOREN_RPC?.trim() || null;
/** The Noren web app (checkout "Pay privately", the app, Noren Merchant). */
export const WEB = (process.env.EXPO_PUBLIC_NOREN_WEB?.trim() || (Platform.OS === "android" ? "http://10.0.2.2:5190" : "http://127.0.0.1:5190")).replace(/\/+$/, "");
export const PRIVY_APP_ID = process.env.EXPO_PUBLIC_PRIVY_APP_ID?.trim() || null;
export const VERSION = "0.1.0";

export type ProtectDemo = { merchant: Address; arbiter: Address; windowSeconds: number; penaltyBps: number; bondUsdc: number; bondTx?: string };
export type CreditCfg = {
  stocksRpc: string | null;
  gateway: Address | null;
  creditLine: Address | null;
  creditContract?: Address;
  creditLens?: Address | null;
  reputation?: Address | null;
  stockOracle?: Address;
  underwriterUrl?: string;
  stocksFromBlock?: string;
  creditFromBlock?: string;
  stocksChainId?: number;
  network?: string;
  protect?: Address | null;
  protectDemo?: ProtectDemo | null;
  /** NorenGifts (Secret Santa circles, time-lock gifts), when deployed. */
  gifts?: Address | null;
  pots?: Address | null;
  [k: string]: unknown;
};
export type Config = {
  chainId: number;
  rpcUrl: string;
  merchant: Address;
  hosted?: boolean;
  deployment: { chainId: number; deploymentBlock: string; usdc: Address; entrypoint: Address; pool: Address; checkout: Address; [k: string]: unknown };
  credit: CreditCfg | null;
};

/** On Android, 127.0.0.1 / localhost in a server-published URL is the emulator itself: point it at the Mac. */
export function reachable(url: string, os: string = Platform.OS): string {
  return os === "android" ? url.replace(/\/\/(127\.0\.0\.1|localhost)(?=[:/]|$)/, "//10.0.2.2") : url;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new Error(`Setup required: can't reach the Noren server at ${API}. Start it on the Mac with pnpm dev:all (or set EXPO_PUBLIC_NOREN_API).`);
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { error: text.slice(0, 200) };
  }
  if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status} from ${path}`);
  return body as T;
}

export async function loadConfig(): Promise<Config> {
  const c = await call<Config>("/config");
  const rpcUrl = RPC_OVERRIDE ?? reachable(c.rpcUrl);
  const credit = c.credit
    ? {
        ...c.credit,
        stocksRpc: c.credit.stocksRpc ? RPC_OVERRIDE ?? reachable(c.credit.stocksRpc) : null,
        underwriterUrl: c.credit.underwriterUrl ? reachable(c.credit.underwriterUrl) : undefined,
      }
    : null;
  return { ...c, rpcUrl, credit };
}

export type InvoiceView = {
  invoice: { invoiceId: Hex; merchant: Address; amount: string; expiry: string };
  status: "draft" | "open" | "paid" | "refunded" | "expired" | string;
  description?: string;
  merchantName?: string | null;
  paymentTx?: string;
  method?: "private" | "credit" | "stocks" | "usdc";
  paidAt?: number | string;
};

export const api = {
  invoice: (id: string) => call<InvoiceView>(`/invoices/${id}`),
  mirrorOnGateway: (id: string) =>
    call<{ gateway: Address; merchant: Address; invoiceId: Hex; amountUsdc: string; expiry: string }>(`/invoices/${id}/stocks`, { method: "POST" }),
  payUsdc: (id: string, txHash: Hex) => call<InvoiceView>(`/invoices/${id}/pay-usdc`, { method: "POST", body: JSON.stringify({ txHash }) }),
  faucet: (address: string) => call<{ gasTx?: string; usdcTx?: string }>("/dev/faucet", { method: "POST", body: JSON.stringify({ address }) }),
  stockFaucet: (address: string) => call<Record<string, string>>("/dev/stock-faucet", { method: "POST", body: JSON.stringify({ address }) }),
  geo: () => call<{ country: string | null }>("/geo"),
  profile: (merchant: string) => call<{ merchant: string; name: string | null }>(`/merchants/${merchant}/profile`),
};

/** Is this server a local fork (dev endpoints on)? /config from a dev server has no `hosted` flag. */
export const isFork = (c: Config | null) => !!c && !c.hosted && (c.credit?.network === "base-fork" || /10\.0\.2\.2|127\.0\.0\.1|localhost/.test(c.rpcUrl));
