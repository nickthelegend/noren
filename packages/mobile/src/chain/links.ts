/**
 * Send USDC by link on Base: a fresh one-time key is funded with the USDC plus a little ETH for gas, and the link
 * (noren://claim?k=…) carries that key. Whoever opens the link sweeps the USDC to their own wallet, signed by the
 * one-time key (so the claimer needs no gas). Whoever has the link can claim it; the sender can take it back the
 * same way while it is unclaimed. Links the sender made are kept in this device's secure storage.
 */
import { createWalletClient, erc20Abi, http, parseEther, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import * as SecureStore from "expo-secure-store";
import type { Onchain } from "./onchain";

/** ETH sent with each link so the claim pays its own gas (Base gas is a fraction of a cent; the rest stays with the key). */
export const LINK_GAS_WEI = parseEther("0.0005");
const STORE = "noren.sentlinks.v1";

export type SentLink = { key: Hex; address: Address; amount: string; at: number; tx: Hex };

export async function sentLinks(): Promise<SentLink[]> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(STORE)) ?? "[]");
  } catch {
    return [];
  }
}
async function saveLinks(l: SentLink[]) {
  await SecureStore.setItemAsync(STORE, JSON.stringify(l.slice(0, 10)), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

/** Creates and funds a link. The key is saved on this device before any funds move, so nothing can be stranded. */
export async function createLink(oc: Onchain, usdc: Address, amount: bigint): Promise<{ key: Hex; usdcTx: Hex; gasTx: Hex }> {
  const key = generatePrivateKey();
  const address = privateKeyToAccount(key).address;
  const pending: SentLink = { key, address, amount: amount.toString(), at: Math.floor(Date.now() / 1000), tx: "0x" };
  await saveLinks([pending, ...(await sentLinks())]);
  await oc.pub.simulateContract({ account: oc.wallet.account!, address: usdc, abi: erc20Abi, functionName: "transfer", args: [address, amount] });
  const usdcTx = await oc.wallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "transfer", args: [address, amount], chain: oc.chain, account: oc.wallet.account! });
  if ((await oc.pub.waitForTransactionReceipt({ hash: usdcTx })).status !== "success") throw new Error(`USDC transfer reverted: ${usdcTx}`);
  const gasTx = await oc.wallet.sendTransaction({ to: address, value: LINK_GAS_WEI, chain: oc.chain, account: oc.wallet.account! });
  if ((await oc.pub.waitForTransactionReceipt({ hash: gasTx })).status !== "success") throw new Error(`Gas transfer reverted: ${gasTx}`);
  await saveLinks((await sentLinks()).map((l) => (l.key === key ? { ...l, tx: usdcTx } : l)));
  return { key, usdcTx, gasTx };
}

/** What a link key still holds. */
export async function linkBalance(oc: Onchain, usdc: Address, key: Hex) {
  const address = privateKeyToAccount(key).address;
  const [amount, gas] = await Promise.all([oc.pub.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [address] }), oc.pub.getBalance({ address })]);
  return { address, amount, gas };
}

/** Sweeps the link's USDC to `to`, signed and paid for by the link's own key. */
export async function claimLink(oc: Onchain, usdc: Address, key: Hex, to: Address): Promise<{ hash: Hex; amount: bigint }> {
  const account = privateKeyToAccount(key);
  const { amount, gas } = await linkBalance(oc, usdc, key);
  if (amount === 0n) throw new Error("This link is empty: it was already claimed or taken back.");
  if (gas === 0n) throw new Error("This link has no ETH for its claim fee on Base.");
  const w = createWalletClient({ chain: oc.chain, transport: http(oc.chain.rpcUrls.default.http[0], { timeout: 45_000 }), account });
  await oc.pub.simulateContract({ account, address: usdc, abi: erc20Abi, functionName: "transfer", args: [to, amount] });
  const hash = await w.writeContract({ address: usdc, abi: erc20Abi, functionName: "transfer", args: [to, amount], chain: oc.chain, account });
  if ((await oc.pub.waitForTransactionReceipt({ hash })).status !== "success") throw new Error(`Claim reverted: ${hash}`);
  return { hash, amount };
}
