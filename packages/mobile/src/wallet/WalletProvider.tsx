// The wallet: a test key for the Base fork, generated on this device (react-native-get-random-values is loaded first
// in index.js) and kept in expo-secure-store. The key is never displayed, logged or sent anywhere; only its address
// is shown, labelled "Test wallet · Base fork" everywhere. Privy (email or passkey) is listed but not integrated:
// it shows "Setup required: EXPO_PUBLIC_PRIVY_APP_ID".
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Address, LocalAccount } from "viem";

export const WALLET_LABEL = "Test wallet · Base fork";
const KEY = "noren.testkey.v1";

type Ctx = {
  ready: boolean;
  address: Address | null;
  /** The signing account (viem LocalAccount); null before onboarding. */
  account: LocalAccount | null;
  createTestWallet: () => Promise<void>;
  /** Forget the key on this device (funds on the fork stay at the address). */
  forget: () => Promise<void>;
};

const WalletContext = createContext<Ctx | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<LocalAccount | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((k) => {
        if (k && /^0x[0-9a-f]{64}$/i.test(k)) setAccount(privateKeyToAccount(k as `0x${string}`));
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const createTestWallet = useCallback(async () => {
    const existing = await SecureStore.getItemAsync(KEY);
    const k = existing && /^0x[0-9a-f]{64}$/i.test(existing) ? (existing as `0x${string}`) : generatePrivateKey();
    if (!existing) await SecureStore.setItemAsync(KEY, k, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    setAccount(privateKeyToAccount(k));
  }, []);

  const forget = useCallback(async () => {
    await SecureStore.deleteItemAsync(KEY);
    setAccount(null);
  }, []);

  const value = useMemo(() => ({ ready, account, address: account?.address ?? null, createTestWallet, forget }), [ready, account, createTestWallet, forget]);
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const c = useContext(WalletContext);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
}

/** A readable one-line error for a failed call or transaction. */
export function explainError(e: unknown): string {
  const any = e as { shortMessage?: string; message?: string; details?: string };
  const m = String(any?.shortMessage ?? any?.message ?? e);
  if (/Setup required/i.test(m)) return m.slice(m.search(/Setup required/i));
  if (/insufficient funds/i.test(m)) return "Not enough ETH on the Base fork for gas. Use the fork faucet in Settings.";
  if (/fetch failed|Network request failed|HTTP request failed/i.test(m)) return "Can't reach the Base fork RPC. Is pnpm dev:all running on the Mac?";
  // Noren's own guards, by selector (viem shows only the signature when the ABI in hand lacks the error)
  const KNOWN: Record<string, string> = {
    "0x91b46fd2": "The Chainlink price for this stock is too old to use, so Noren won't price it right now (StalePrice).",
    "0x032b3d00": "Base's sequencer is down; Noren won't use prices until it is back (SequencerDown).",
    "0x622e9a7f": "Base's sequencer just came back; prices are usable after a short grace period.",
    "0x26e4b25d": "The issuer has paused this stock's transfers (AssetPaused).",
    "0xef668c3d": "This wallet is blocked by the stock issuer's transfer policy (AccountBlocked).",
    "0x5c9b57b0": "No 1inch Aqua maker can fill this right now (NoMakerLiquidity).",
    "0x9e51da52": "USDC is off its peg on Chainlink; Noren pauses pricing (UsdcDepeg).",
    "0x4eef4d1e": "Noren doesn't support this asset (AssetNotSupported).",
  };
  const sel = /0x[0-9a-f]{8}\b/i.exec(m)?.[0]?.toLowerCase();
  if (sel && KNOWN[sel]) return KNOWN[sel];
  const custom = /reverted with the following reason:\s*([^\n]+)|Error: ([A-Za-z]+\([^)]*\))|error ([A-Z][A-Za-z]+)/.exec(m);
  if (custom) return `The contract refused: ${custom[1] ?? custom[2] ?? custom[3]}`;
  return m.split("\n")[0].slice(0, 220);
}
