// The slice of a wallet the Gifts and Disputes modules need (the same shape as packages/mobile/src/chain/onchain.ts),
// built from the web app's Onchain: one Base client for reads and the active signer for writes.
import type { Address, Chain, PublicClient, WalletClient } from "viem";
import type { Wallet } from "../NorenApp";
import { STOCKS, STOCK_DECIMALS, USDC, creditOf } from "../../onchain";

export { STOCKS, STOCK_DECIMALS, USDC };
export type Onchain = {
  pub: PublicClient;
  wallet: WalletClient;
  address: Address;
  chain: Chain;
  credit: (Record<string, unknown> & { gifts?: Address | null; protect?: Address | null; protectDemo?: { merchant: Address } | null }) | null;
  stocksFrom: bigint;
};
export function giftsOnchain(w: Wallet): Onchain {
  const b = w.oc.base();
  const credit = creditOf(w.cfg) as Onchain["credit"];
  const from = (credit?.stocksFromBlock as string | undefined) ?? w.cfg.deployment.deploymentBlock;
  return { pub: b.pub as PublicClient, wallet: b.wallet as WalletClient, address: w.oc.address, chain: b.chain, credit, stocksFrom: BigInt(from ?? 0) };
}
export const symOf = (token: string) =>
  token.toLowerCase() === USDC.toLowerCase() ? "USDC" : STOCKS.find((s) => s.token.toLowerCase() === token.toLowerCase())?.sym ?? `${token.slice(0, 6)}…`;
export const decimalsOf = (token: string) => (token.toLowerCase() === USDC.toLowerCase() ? 6 : STOCK_DECIMALS);
