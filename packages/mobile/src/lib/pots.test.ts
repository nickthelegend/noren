// The group pot client's pure logic, shared by the Android app and the web app (src/chain/pots.ts): request memos,
// each member's share at close, and whether a request can still be approved.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isLive, memoOf, memoText, shareOf, type Pot, type PotProposal } from "../chain/pots";

const pot = (o: Partial<Pot> = {}): Pot => ({
  address: "0x0000000000000000000000000000000000000001", name: "Goa trip", rules: { approvalsNeeded: 2, smallSpendLimit: 20_000_000n, proposalTtl: 3 * 86400 },
  members: [], balance: 0n, totalContributed: 0n, totalSpent: 0n, mine: 0n, closed: false, balanceAtClose: 0n, claimed: false, proposals: [], ...o,
} as Pot);
const req = (o: Partial<PotProposal> = {}): PotProposal => ({ id: 0n, proposer: "0x0000000000000000000000000000000000000002", to: "0x0000000000000000000000000000000000000003", amount: 50_000_000n, createdAt: 1_000, approvals: 1, executed: false, memo: "Hotel", mine: false, close: false, ...o } as PotProposal);

test("a short reason is stored as text in the 32-byte memo and reads back as itself", () => {
  const m = memoOf("Hotel deposit");
  assert.equal(m.length, 66);
  assert.equal(memoText(m), "Hotel deposit");
  assert.equal(memoText(memoOf("  Taxi  ")), "Taxi");
  assert.equal(memoText(memoOf("Chai ☕")), "Chai ☕");
});

test("a reason over 32 bytes is stored as its hash and shown as #<start of the hash>", () => {
  const m = memoOf("A much longer reason than thirty-two bytes can hold");
  assert.equal(m.length, 66);
  assert.match(memoText(m), /^#[0-9a-f]{8}$/);
});

test("closing shares the money left in proportion to what each member put in", () => {
  assert.equal(shareOf(pot({ balanceAtClose: 380_000_000n, totalContributed: 400_000_000n, mine: 300_000_000n })), 285_000_000n);
  assert.equal(shareOf(pot({ balanceAtClose: 380_000_000n, totalContributed: 400_000_000n, mine: 100_000_000n })), 95_000_000n);
  assert.equal(shareOf(pot({ balanceAtClose: 380_000_000n, totalContributed: 400_000_000n, mine: 0n })), 0n);
  assert.equal(shareOf(pot({ balanceAtClose: 0n, totalContributed: 0n, mine: 0n })), 0n);
});

test("a request is live until it is paid, the pot closes, or its time runs out (inclusive)", () => {
  const ttl = 3 * 86400;
  assert.equal(isLive(pot(), req(), 1_000 + ttl), true);
  assert.equal(isLive(pot(), req(), 1_000 + ttl + 1), false);
  assert.equal(isLive(pot(), req({ executed: true }), 1_500), false);
  assert.equal(isLive(pot({ closed: true }), req(), 1_500), false);
});
