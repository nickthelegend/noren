// Mirrors packages/mobile/src/chain/protectStats.ts (keep the two in sync); the web app imports this copy.
/**
 * NorenProtect across every buyer on this stack, read from events since `stocksFromBlock` (never block 0): disputes
 * open now, refunds (count and USDC), how long each took from Disputed to Refunded, and every merchant that has
 * published protection terms (TermsSet) with its record and bond.
 */
import type { Address, Hex, PublicClient } from "viem";
import { norenProtectAbi } from "./abi";
import { protectBond, protectRecord, protectTerms, type ProtectRecord, type ProtectTerms } from "./protect";

const PROTECT_STATES = ["None", "Held", "Disputed", "Contested", "Released", "Refunded"] as const;

const stamps = new Map<string, number>();
async function stamp(pub: PublicClient, block: bigint) {
  const k = String(block);
  if (!stamps.has(k)) stamps.set(k, Number((await pub.getBlock({ blockNumber: block })).timestamp));
  return stamps.get(k)!;
}

export type DisputeStats = {
  open: number;
  refunded: number;
  /** Refunds (claim + penalty) paid in USDC. */
  refundedUsdc: bigint;
  /** Disputed → Refunded timestamps per refunded dispute. */
  pairs: { disputedAt: number; refundedAt: number | null }[];
};

export async function disputeStats(pub: PublicClient, protect: Address, usdc: Address, fromBlock: bigint): Promise<DisputeStats> {
  const q = (eventName: "Disputed" | "Refunded") => pub.getContractEvents({ address: protect, abi: norenProtectAbi, eventName, fromBlock }) as Promise<any[]>;
  const [disputed, refunded] = await Promise.all([q("Disputed"), q("Refunded")]);
  const refundedById = new Map<string, any>(refunded.map((l) => [String(l.args.id).toLowerCase(), l]));
  const ids = [...new Set([...disputed.map((l) => String(l.args.id).toLowerCase()), ...refundedById.keys()])] as Hex[];
  const payments = await Promise.all(ids.map((id) => pub.readContract({ address: protect, abi: norenProtectAbi, functionName: "payment", args: [id] }) as Promise<any>));
  const state = new Map<string, string>(ids.map((id, i) => [id, PROTECT_STATES[Number(payments[i].state)]]));
  const token = new Map<string, string>(ids.map((id, i) => [id, String(payments[i].token).toLowerCase()]));
  let refundedUsdc = 0n;
  for (const l of refunded) if (token.get(String(l.args.id).toLowerCase()) === usdc.toLowerCase()) refundedUsdc += (l.args.refund as bigint) + (l.args.penalty as bigint);
  const pairs = await Promise.all(
    disputed.map(async (l) => {
      const r = refundedById.get(String(l.args.id).toLowerCase());
      return { disputedAt: await stamp(pub, l.blockNumber), refundedAt: r ? await stamp(pub, r.blockNumber) : null };
    }),
  );
  return { open: ids.filter((id) => state.get(id) === "Disputed" || state.get(id) === "Contested").length, refunded: refunded.length, refundedUsdc, pairs };
}

export type ProtectedMerchant = { merchant: Address; terms: ProtectTerms | null; record: ProtectRecord; bond: { staked: bigint; locked: bigint; free: bigint; slashed: bigint } };

/** Every merchant that published NorenProtect terms (TermsSet), with today's terms, record and USDC bond. */
export async function protectedMerchants(pub: PublicClient, protect: Address, usdc: Address, fromBlock: bigint): Promise<ProtectedMerchant[]> {
  const logs = (await pub.getContractEvents({ address: protect, abi: norenProtectAbi, eventName: "TermsSet", fromBlock })) as any[];
  const merchants = [...new Set(logs.map((l) => String(l.args.merchant)))] as Address[];
  return Promise.all(
    merchants.map(async (merchant) => {
      const [terms, record, bond] = await Promise.all([protectTerms(pub, protect, merchant), protectRecord(pub, protect, merchant), protectBond(pub, protect, merchant, usdc)]);
      return { merchant, terms, record, bond };
    }),
  );
}
