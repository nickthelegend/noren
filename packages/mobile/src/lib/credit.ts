// Pure credit-line math, as in packages/web/src/credit-actions.ts and CreditPay.tsx (no network).

/** Spendable on a line: limit minus what is still owed (never negative). */
export const availableOf = (limit: bigint, drawn: bigint, repaid: bigint) => {
  const owed = drawn - repaid;
  return limit > owed ? limit - owed : 0n;
};

/** Pay in N: an amount in N parts, the last one taking the remainder. */
export function splitParts(amount: bigint, n: number): bigint[] {
  if (n <= 0) return [];
  const part = amount / BigInt(n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? amount - part * BigInt(n - 1) : part));
}

/**
 * The suggested repayment plan (credit-actions.ts schedule): what was drawn in N parts over the line's 30-day term,
 * each marked paid in order as repayments cover it. The contract itself only requires nothing owed at expiry.
 */
export function schedule(line: { drawn: bigint; repaid: bigint; expiry: number }, n: number | null): { due: number; amount: bigint; paid: boolean }[] {
  if (line.drawn === 0n || !n) return [];
  const span = 30 * 86400,
    start = line.expiry - span;
  let covered = line.repaid;
  return splitParts(line.drawn, n).map((amount, i) => {
    const paid = covered >= amount;
    covered = paid ? covered - amount : 0n;
    return { due: start + Math.round((span * (i + 1)) / n), amount, paid };
  });
}

/** The next amount to repay: the next unpaid part (capped by what is owed), or everything owed without a plan. */
export function nextDue(plan: { amount: bigint; paid: boolean }[], owed: bigint): bigint {
  if (owed <= 0n) return 0n;
  const next = plan.find((p) => !p.paid);
  return next ? (next.amount > owed ? owed : next.amount) : owed;
}
