// The Noren server's NorenProtect index (GET /protect/summary | /merchants | /payments?buyer=): the Disputes screen
// reads it first so it never waits on cold chain reads. Amounts come back as decimal strings and become bigints here.
import type { Address } from "viem";
import { API as SERVER } from "../lib/config";
import type { ProtectedPayment } from "./protect";
import type { DisputeStats, ProtectedMerchant } from "./protectStats";

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${SERVER}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `${path}: HTTP ${r.status}`);
  return j as T;
}

export async function indexedDisputes(buyer: Address): Promise<{ stats: DisputeStats; mine: ProtectedPayment[]; merchants: ProtectedMerchant[] }> {
  const [s, m, p] = await Promise.all([
    get<{ open: number; refunded: number; refundedUsdc: string; pairs: DisputeStats["pairs"] }>("/protect/summary"),
    get<Array<Omit<ProtectedMerchant, "bond"> & { bond: Record<"staked" | "locked" | "free" | "slashed", string> }>>("/protect/merchants"),
    get<Array<Omit<ProtectedPayment, "amount" | "claim"> & { amount: string; claim: string }>>(`/protect/payments?buyer=${buyer}`),
  ]);
  return {
    stats: { open: s.open, refunded: s.refunded, refundedUsdc: BigInt(s.refundedUsdc), pairs: s.pairs },
    merchants: m.map((x) => ({ ...x, bond: { staked: BigInt(x.bond.staked), locked: BigInt(x.bond.locked), free: BigInt(x.bond.free), slashed: BigInt(x.bond.slashed) } })),
    mine: p.map((x) => ({ ...x, amount: BigInt(x.amount), claim: BigInt(x.claim) })),
  };
}
