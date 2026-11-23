// Mirrors packages/mobile/src/lib/gifts.ts (keep the two in sync); the web app imports this copy.
// Pure gift math (no network): what a waiting gift has earned, the market-lock condition, group stocking progress,
// and dispute-speed statistics. Every input is a value read from the chain by src/chain.

/** USDC gifts sit in Aave: interest so far = NorenGifts.giftValue − the principal (never negative). */
export const interestEarned = (value: bigint, principal: bigint) => (value > principal ? value - principal : 0n);

/**
 * Stock gifts earn dividends through the B20 multiplier (cash dividends are reinvested by raising it): the gain since
 * the gift was made is multiplierNow / multiplierAtGift − 1, as a percentage with 2 decimals (floored).
 */
export function dividendPercent(multiplierNow: bigint, multiplierAtGift: bigint): number {
  if (multiplierAtGift <= 0n || multiplierNow <= multiplierAtGift) return 0;
  return Number(((multiplierNow - multiplierAtGift) * 10_000n) / multiplierAtGift) / 100;
}
export const fmtGain = (pct: number) => `+${pct.toFixed(2)}% so far`;

/** Median of a list (null when empty). */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** Days each dispute took, from its Disputed to its Refunded event timestamps (pairs with no refund are skipped). */
export function disputeDays(pairs: { disputedAt: number; refundedAt: number | null }[]): number[] {
  return pairs.filter((p) => p.refundedAt !== null && p.refundedAt >= p.disputedAt).map((p) => (p.refundedAt! - p.disputedAt) / 86400);
}
export const fmtDays = (d: number | null) => (d === null ? "–" : d < 1 ? `${Math.max(1, Math.round(d * 24))} h` : `${d.toFixed(1)} days`);

/**
 * Market-lock gift: opens when the stock's Chainlink price is at or past the threshold (above: price ≥ threshold;
 * below: price ≤ threshold), and never on a frozen feed (an answer older than maxAgeS, or no answer).
 */
export type MarketLock = { price8: bigint; updatedAt: number; threshold8: bigint; above: boolean; maxAgeS: number };
export function marketLockState(m: MarketLock, now: number): "crossed" | "waiting" | "frozen" {
  if (m.price8 <= 0n || m.updatedAt <= 0 || now - m.updatedAt > m.maxAgeS) return "frozen";
  const crossed = m.above ? m.price8 >= m.threshold8 : m.price8 <= m.threshold8;
  return crossed ? "crossed" : "waiting";
}
/** How far the price still has to move, in percent of today's price (0 once crossed). */
export function distancePercent(price8: bigint, threshold8: bigint, above: boolean): number {
  if (price8 <= 0n) return 0;
  const gap = above ? threshold8 - price8 : price8 - threshold8;
  return gap <= 0n ? 0 : Number((gap * 10_000n) / price8) / 100;
}

/** Group stocking: share of the target raised so far, 0–100 (no target: 0). */
export const stockingProgress = (raised: bigint, target: bigint) => (target <= 0n ? 0 : Math.min(100, Number((raised * 10_000n) / target) / 100));
