// Mirrors packages/mobile/src/lib/disputes.ts (keep the two in sync); the web app imports this copy.
// Pure buyer-protection math, mirroring NorenProtect.sol exactly (no network): the claim, when "Settle" is allowed,
// and what the buyer is waiting on. Used by the Disputes tab next to the chain reads in src/chain/protect.ts.

export const RESPOND_WINDOW_S = 48 * 3600;
export const RULE_WINDOW_S = 72 * 3600;
export type State = "None" | "Held" | "Disputed" | "Contested" | "Released" | "Refunded";

/** NorenProtect.openDispute: the whole payment, or its unused share when the merchant published usage. */
export function claimOf(amount: bigint, usedUnits: number, totalUnits: number): bigint {
  if (totalUnits === 0) return amount;
  return (amount * BigInt(totalUnits - usedUnits)) / BigInt(totalUnits);
}

/** NorenProtect.resolveByDefault succeeds only after the merchant's 48 h (Disputed) or the arbiter's 72 h (Contested). */
export function canSettle(p: { state: State; disputedAt: number; contestedAt: number }, now: number): boolean {
  if (p.state === "Disputed") return now > p.disputedAt + RESPOND_WINDOW_S;
  if (p.state === "Contested") return now > p.contestedAt + RULE_WINDOW_S;
  return false;
}

/** NorenProtect.openDispute succeeds only while Held and before the window ends. */
export const canDispute = (p: { state: State; windowEnd: number }, now: number) => p.state === "Held" && now < p.windowEnd;

/** The refund on a default by a silent merchant: claim + penalty (penaltyBps of the claim, capped by the free bond). */
export function defaultRefund(claim: bigint, penaltyBps: number, freeBond: bigint): { refund: bigint; penalty: bigint } {
  let penalty = (claim * BigInt(penaltyBps)) / 10_000n;
  if (penalty > freeBond) penalty = freeBond;
  return { refund: claim + penalty, penalty };
}

/** Longest time from opening a dispute to a final outcome: 48 h merchant + 72 h arbiter = 5 days. */
export const MAX_DISPUTE_S = RESPOND_WINDOW_S + RULE_WINDOW_S;

/** One plain status line per state, for lists. */
export function statusLabel(state: State, bonded: boolean): { label: string; tone: "ai" | "kaki" | "ok" | "bad" | "muted" } {
  switch (state) {
    case "Held":
      return { label: bonded ? "Protected · merchant paid" : "Protected · in escrow", tone: "ai" };
    case "Disputed":
      return { label: "Waiting for merchant", tone: "kaki" };
    case "Contested":
      return { label: "With the arbiter", tone: "kaki" };
    case "Refunded":
      return { label: "Refunded", tone: "ok" };
    case "Released":
      return { label: "Closed · merchant paid", tone: "muted" };
    default:
      return { label: "Unknown", tone: "muted" };
  }
}
