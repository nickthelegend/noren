/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutUrl, circleLink, claimKeyFrom, claimLink, giftIdFrom, giftLink, invoiceIdFrom, linkKeyFrom, linkKind, webOriginFrom } from "./links";

const ID = "0x" + "ab".repeat(32);
const KEY = "0x" + "1f".repeat(32);

test("payment links: web hash route, app scheme, bare id", () => {
  assert.equal(invoiceIdFrom(`http://10.0.2.2:5190/#/pay/${ID}`), ID);
  assert.equal(invoiceIdFrom(`https://noren.example/#/pay/${ID.toUpperCase().replace("0X", "0x")}?m=usdc`), ID);
  assert.equal(invoiceIdFrom(`noren://pay/${ID}`), ID);
  assert.equal(invoiceIdFrom(ID), ID);
  assert.equal(invoiceIdFrom(`https://x/#/pay/${ID.slice(0, 40)}`), null);
  assert.equal(invoiceIdFrom("hello"), null);
});

test("web origin of a pasted link, and the checkout URL built from it", () => {
  assert.equal(webOriginFrom(`http://localhost:5190/#/pay/${ID}`), "http://localhost:5190");
  assert.equal(webOriginFrom(`https://noren.example/app/#/pay/${ID}`), "https://noren.example/app");
  assert.equal(webOriginFrom(ID), null);
  assert.equal(checkoutUrl("http://h:5190/", ID), `http://h:5190/#/pay/${ID}`);
});

test("send-by-link claim keys round-trip", () => {
  assert.equal(claimKeyFrom(claimLink(KEY as `0x${string}`)), KEY);
  assert.equal(claimKeyFrom("noren://claim?k=0x12"), null);
  assert.equal(linkKind(claimLink(KEY as `0x${string}`)), "claim");
});

test("gift and circle links carry id and key", () => {
  const g = giftLink(7n, KEY);
  assert.equal(giftIdFrom(g, "gift"), "7");
  assert.equal(linkKeyFrom(g), KEY);
  assert.equal(linkKind(g), "gift");
  const c = circleLink("12", KEY);
  assert.equal(giftIdFrom(c, "circle"), "12");
  assert.equal(giftIdFrom(c, "gift"), null);
  assert.equal(linkKind(c), "circle");
  assert.equal(linkKind(`https://x/#/pay/${ID}`), "pay");
  assert.equal(linkKind("noren://gift/abc"), null);
});

test("stocking links have no key and open the stocking screen", async () => {
  const { stockingLink, stockingIdFrom } = await import("./links");
  assert.equal(stockingIdFrom(stockingLink(4n)), "4");
  assert.equal(linkKind(stockingLink("4")), "stocking");
  assert.equal(stockingIdFrom("noren://stocking/x"), null);
});
