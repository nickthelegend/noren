/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { disputeDays, distancePercent, dividendPercent, fmtDays, fmtGain, interestEarned, marketLockState, median, stockingProgress } from "./gifts";

test("interest so far is giftValue minus principal, never negative", () => {
  assert.equal(interestEarned(25_001_234n, 25_000_000n), 1_234n);
  assert.equal(interestEarned(25_000_000n, 25_000_000n), 0n);
  assert.equal(interestEarned(24_999_999n, 25_000_000n), 0n);
});

test("dividends reinvested: multiplier now vs at the gift's block", () => {
  const e18 = 10n ** 18n;
  assert.equal(dividendPercent(e18, e18), 0);
  assert.equal(fmtGain(dividendPercent(e18, e18)), "+0.00% so far");
  assert.equal(dividendPercent((e18 * 10_025n) / 10_000n, e18), 0.25);
  assert.equal(dividendPercent(1_012_345n, 1_000_000n), 1.23); // floored to 2 dp
  assert.equal(dividendPercent(e18, 0n), 0);
  assert.equal(dividendPercent(e18 - 1n, e18), 0);
});

test("median and dispute days from Disputed → Refunded timestamps", () => {
  assert.equal(median([]), null);
  assert.equal(median([3]), 3);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  const d = disputeDays([
    { disputedAt: 0, refundedAt: 2 * 86400 },
    { disputedAt: 100, refundedAt: 100 + 86400 / 2 },
    { disputedAt: 10, refundedAt: null },
  ]);
  assert.deepEqual(d, [2, 0.5]);
  assert.equal(fmtDays(median(d)), "1.3 days");
  assert.equal(fmtDays(0.5), "12 h");
  assert.equal(fmtDays(null), "–");
});

test("market lock opens on a cross, never on a frozen feed", () => {
  const base = { price8: 500_00000000n, updatedAt: 1000, threshold8: 450_00000000n, above: true, maxAgeS: 3600 };
  assert.equal(marketLockState(base, 1500), "crossed");
  assert.equal(marketLockState({ ...base, threshold8: 600_00000000n }, 1500), "waiting");
  assert.equal(marketLockState(base, 1000 + 3601), "frozen");
  assert.equal(marketLockState({ ...base, price8: 0n }, 1500), "frozen");
  assert.equal(marketLockState({ ...base, above: false, threshold8: 400_00000000n }, 1500), "waiting");
  assert.equal(marketLockState({ ...base, above: false, threshold8: 500_00000000n }, 1500), "crossed");
  assert.equal(distancePercent(400_00000000n, 500_00000000n, true), 25);
  assert.equal(distancePercent(500_00000000n, 400_00000000n, false), 20);
  assert.equal(distancePercent(500_00000000n, 400_00000000n, true), 0);
});

test("stocking progress", () => {
  assert.equal(stockingProgress(50n, 200n), 25);
  assert.equal(stockingProgress(300n, 200n), 100);
  assert.equal(stockingProgress(1n, 0n), 0);
});
