/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { availableOf, nextDue, schedule, splitParts } from "./credit";

test("available never goes negative", () => {
  assert.equal(availableOf(100n, 30n, 10n), 80n);
  assert.equal(availableOf(100n, 130n, 0n), 0n);
});

test("Pay in 3 splits with the remainder on the last part", () => {
  assert.deepEqual(splitParts(100n, 3), [33n, 33n, 34n]);
  assert.deepEqual(splitParts(90_000_000n, 3), [30_000_000n, 30_000_000n, 30_000_000n]);
  assert.deepEqual(splitParts(5n, 0), []);
});

test("schedule marks parts paid in order and spreads due dates over the 30-day term", () => {
  const expiry = 30 * 86400 + 1000;
  const plan = schedule({ drawn: 90n, repaid: 35n, expiry }, 3);
  assert.deepEqual(plan.map((p) => p.paid), [true, false, false]);
  assert.deepEqual(plan.map((p) => p.due), [1000 + 10 * 86400, 1000 + 20 * 86400, 1000 + 30 * 86400]);
  assert.equal(nextDue(plan, 55n), 30n);
  assert.equal(nextDue(plan, 20n), 20n);
  assert.equal(nextDue([], 42n), 42n);
  assert.equal(nextDue(plan, 0n), 0n);
  assert.deepEqual(schedule({ drawn: 0n, repaid: 0n, expiry }, 3), []);
  assert.deepEqual(schedule({ drawn: 9n, repaid: 0n, expiry }, null), []);
});
