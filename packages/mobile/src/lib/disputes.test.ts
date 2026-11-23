/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { canDispute, canSettle, claimOf, defaultRefund, MAX_DISPUTE_S, RESPOND_WINDOW_S, RULE_WINDOW_S, statusLabel } from "./disputes";
import { protectTimeline, type ProtectedPayment } from "../chain/protect";

test("claim is the whole payment, or the unused share once usage is published (NorenProtect.openDispute)", () => {
  assert.equal(claimOf(120_000_000n, 0, 0), 120_000_000n);
  assert.equal(claimOf(100_000_000n, 30, 100), 70_000_000n);
  assert.equal(claimOf(100n, 1, 3), 66n); // integer division, as in Solidity
  assert.equal(claimOf(100n, 3, 3), 0n);
});

test("settle only after the merchant's 48 h or the arbiter's 72 h (resolveByDefault)", () => {
  const d = { state: "Disputed" as const, disputedAt: 1000, contestedAt: 0 };
  assert.equal(canSettle(d, 1000 + RESPOND_WINDOW_S), false);
  assert.equal(canSettle(d, 1000 + RESPOND_WINDOW_S + 1), true);
  const c = { state: "Contested" as const, disputedAt: 1000, contestedAt: 5000 };
  assert.equal(canSettle(c, 5000 + RULE_WINDOW_S), false);
  assert.equal(canSettle(c, 5000 + RULE_WINDOW_S + 1), true);
  assert.equal(canSettle({ state: "Held", disputedAt: 0, contestedAt: 0 }, 1e12), false);
  assert.equal(MAX_DISPUTE_S, 5 * 86400);
});

test("dispute only while held and inside the window", () => {
  assert.equal(canDispute({ state: "Held", windowEnd: 100 }, 99), true);
  assert.equal(canDispute({ state: "Held", windowEnd: 100 }, 100), false);
  assert.equal(canDispute({ state: "Disputed", windowEnd: 100 }, 50), false);
});

test("a silent merchant pays the claim plus a penalty capped by its free bond (the SDK fork test: 120 → 132)", () => {
  assert.deepEqual(defaultRefund(120_000_000n, 1000, 1_000_000_000n), { refund: 132_000_000n, penalty: 12_000_000n });
  assert.deepEqual(defaultRefund(120_000_000n, 1000, 5_000_000n), { refund: 125_000_000n, penalty: 5_000_000n });
});

test("status labels", () => {
  assert.equal(statusLabel("Held", true).label, "Protected · merchant paid");
  assert.equal(statusLabel("Refunded", false).tone, "ok");
});

const base: ProtectedPayment = {
  id: "0x01", buyer: "0x0000000000000000000000000000000000000001", merchant: "0x0000000000000000000000000000000000000002",
  token: "0x0000000000000000000000000000000000000003", arbiter: "0x0000000000000000000000000000000000000004",
  amount: 120n, claim: 0n, paidAt: 100, windowEnd: 100 + 7 * 86400, disputedAt: 0, contestedAt: 0, usedUnits: 0, totalUnits: 0,
  penaltyBps: 1000, bonded: true, state: "Held", ref: "0x00", deadline: 100 + 7 * 86400,
};

test("timeline (ported protectTimeline) follows the payment's state", () => {
  assert.deepEqual(protectTimeline(base, 200).map((s) => s.key), ["paid", "window"]);
  const disputed = { ...base, state: "Disputed" as const, disputedAt: 500, claim: 120n };
  const t = protectTimeline(disputed, 600);
  assert.deepEqual(t.map((s) => s.key), ["paid", "dispute", "reply"]);
  assert.equal(t[2].at, 500 + RESPOND_WINDOW_S);
  assert.equal(t[2].due, true);
  const contested = { ...base, state: "Contested" as const, disputedAt: 500, contestedAt: 900 };
  assert.deepEqual(protectTimeline(contested, 1000).map((s) => s.key), ["paid", "dispute", "contest", "rule"]);
  const refunded = { ...base, state: "Refunded" as const, disputedAt: 500 };
  assert.deepEqual(protectTimeline(refunded, 500 + RESPOND_WINDOW_S + 5).map((s) => s.key), ["paid", "dispute", "reply", "refunded"]);
});
