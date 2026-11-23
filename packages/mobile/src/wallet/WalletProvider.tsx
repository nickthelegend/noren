// The wallet: test keys for the Base fork, generated on this device (react-native-get-random-values is loaded first
// in index.js) and kept in expo-secure-store. A key is never displayed, logged or sent anywhere; only its address is
// shown, labelled "Test wallet N · Base fork" everywhere. On the fork one phone can hold four test wallets (1–4, each
// its own SecureStore key) and switch between them, so a Secret Santa circle can be played member by member.
// Privy (email or passkey) is listed but not integrated: it shows "Setup required: EXPO_PUBLIC_PRIVY_APP_ID".
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Address, LocalAccount } from "viem";

export const SLOTS = [1, 2, 3, 4] as const;
export type Slot = (typeof SLOTS)[number];
export const walletLabel = (slot: Slot) => `Test wallet ${slot} · Base fork`;
/** Kept for screens that name the wallet kind before one exists. */
export const WALLET_LABEL = "Test wallet · Base fork";
// Slot 1 keeps the original key name, so the wallet made at onboarding stays test wallet 1.
const keyName = (slot: Slot) => (slot === 1 ? "noren.testkey.v1" : `noren.testkey.v1.${slot}`);
const ACTIVE = "noren.testslot.v1";
const ADDRESSES = "noren.testaddrs.v1"; // public addresses only, to label members "Test wallet N"

type Ctx = {
  ready: boolean;
  address: Address | null;
  /** The signing account (viem LocalAccount); null before onboarding. */
  account: LocalAccount | null;
  slot: Slot;
  /** Addresses of the test wallets this phone holds, by slot (no keys). */
  known: Partial<Record<Slot, Address>>;
  /** "Test wallet 3" for an address this phone holds, else null. */
  nameOf: (a: string | null | undefined) => string | null;
  createTestWallet: () => Promise<void>;
  /** Switch to test wallet `slot` (made on first use). Fork only; the caller checks. */
  switchTo: (slot: Slot) => Promise<void>;
  /** Forget the active key on this device (funds on the fork stay at the address). */
  forget: () => Promise<void>;
};

const WalletContext = createContext<Ctx | null>(null);
const valid = (k: string | null): k is `0x${string}` => !!k && /^0x[0-9a-f]{64}$/i.test(k);
const store = (name: string, v: string) => SecureStore.setItemAsync(name, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<LocalAccount | null>(null);
  const [slot, setSlot] = useState<Slot>(1);
  const [known, setKnown] = useState<Partial<Record<Slot, Address>>>({});

  const remember = useCallback(async (s: Slot, a: Address) => {
    const next = { ...JSON.parse((await SecureStore.getItemAsync(ADDRESSES).catch(() => null)) ?? "{}"), [s]: a };
    await store(ADDRESSES, JSON.stringify(next));
    setKnown(next);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const s = Number(await SecureStore.getItemAsync(ACTIVE)) as Slot;
        const active: Slot = SLOTS.includes(s) ? s : 1;
        setKnown(JSON.parse((await SecureStore.getItemAsync(ADDRESSES)) ?? "{}"));
        const k = await SecureStore.getItemAsync(keyName(active));
        if (valid(k)) {
          const acc = privateKeyToAccount(k);
          setSlot(active);
          setAccount(acc);
          await remember(active, acc.address);
        }
      } catch {
        // unreadable storage: onboarding makes a new wallet
      } finally {
        setReady(true);
      }
    })();
  }, [remember]);

  const load = useCallback(
    async (s: Slot) => {
      const existing = await SecureStore.getItemAsync(keyName(s));
      const k = valid(existing) ? existing : generatePrivateKey();
      if (!valid(existing)) await store(keyName(s), k);
      await store(ACTIVE, String(s));
      const acc = privateKeyToAccount(k);
      setSlot(s);
      setAccount(acc);
      await remember(s, acc.address);
    },
    [remember],
  );

  const createTestWallet = useCallback(() => load(slot), [load, slot]);
  const switchTo = useCallback((s: Slot) => load(s), [load]);

  const forget = useCallback(async () => {
    await SecureStore.deleteItemAsync(keyName(slot));
    setAccount(null);
  }, [slot]);

  const nameOf = useCallback(
    (a: string | null | undefined) => {
      if (!a) return null;
      const s = SLOTS.find((x) => known[x]?.toLowerCase() === a.toLowerCase());
      return s ? `Test wallet ${s}` : null;
    },
    [known],
  );

  const value = useMemo(
    () => ({ ready, account, address: account?.address ?? null, slot, known, nameOf, createTestWallet, switchTo, forget }),
    [ready, account, slot, known, nameOf, createTestWallet, switchTo, forget],
  );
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
    "0x0d3f7776": "Not yet: the price hasn't crossed this gift's line (NotYet).",
  };
  const sel = /0x[0-9a-f]{8}\b/i.exec(m)?.[0]?.toLowerCase();
  if (sel && KNOWN[sel]) return KNOWN[sel];
  if (/\bNotYet\b/.test(m)) return KNOWN["0x0d3f7776"];
  const custom = /reverted with the following reason:\s*([^\n]+)|Error: ([A-Za-z]+\([^)]*\))|error ([A-Z][A-Za-z]+)/.exec(m);
  if (custom) return `The contract refused: ${custom[1] ?? custom[2] ?? custom[3]}`;
  return m.split("\n")[0].slice(0, 220);
}
