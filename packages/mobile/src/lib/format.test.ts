/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { bps, countdown, duration, keypadPress, parseAmount, short, units, usdc, usdcFine } from "./format";

test("usdc formats 6-decimal base units", () => {
  assert.equal(usdc(1_234_500_000n), "1,234.50");
  assert.equal(usdc("1"), "0.00");
  assert.equal(usdc(undefined), "–");
});

test("parseAmount converts decimals exactly and rejects bad input", () => {
  assert.equal(parseAmount("12.5", 6), 12_500_000n);
  assert.equal(parseAmount("0.00000001", 8), 1n);
  assert.equal(parseAmount(".5", 6), 500_000n);
  assert.equal(parseAmount("1.1234567", 6), null);
  assert.equal(parseAmount("abc", 6), null);
  assert.equal(parseAmount("", 6), null);
  assert.equal(parseAmount("1e3", 6), null);
});

test("keypad keeps one dot, two decimals, seven whole digits", () => {
  let t = "";
  for (const k of ["0", "5", ".", "2", "5", "9"]) t = keypadPress(t, k);
  assert.equal(t, "5.25");
  assert.equal(keypadPress("5.25", "."), "5.25");
  assert.equal(keypadPress("", "."), "0.");
  assert.equal(keypadPress("1234567", "8"), "1234567");
  assert.equal(keypadPress("5.2", "del"), "5.");
});

test("countdown reads like a deadline", () => {
  assert.equal(countdown(100, 200), "passed");
  assert.equal(countdown(48 * 3600, 0), "2 d 0 h");
  assert.equal(countdown(3 * 3600 + 12 * 60, 0), "3 h 12 min");
  assert.equal(countdown(45 * 60 + 30, 0), "45 min");
  assert.equal(countdown(30, 0), "under a minute");
});

test("short, units, bps, duration", () => {
  assert.equal(short("0x1234567890abcdef1234", 6), "0x1234…1234");
  assert.equal(units(150_000_000n, 8), "1.5");
  assert.equal(bps(1000), "10%");
  assert.equal(bps(1250), "12.5%");
  assert.equal(duration(7 * 86400), "7 days");
  assert.equal(duration(48 * 3600), "2 days");
  assert.equal(duration(3600), "1 hour");
});

test("interest earned so far keeps its small digits", () => {
  assert.equal(usdcFine(123n), "0.000123");
  assert.equal(usdcFine(100n), "0.0001");
  assert.equal(usdcFine(0n), "0.00");
  assert.equal(usdcFine(12_345_678n), "12.35");
});
