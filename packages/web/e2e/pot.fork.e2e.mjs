// End-to-end: a group pot run by three people on the Noren web app, against a fork of Base mainnet, at phone width.
// Three browser profiles (three test wallets, each key kept in its own browser): Ana makes a "Goa trip" pot for Ana,
// Ben, Cai and jesse.base.eth, added by Basename (2 of 4 approve a big spend, anyone may spend 20 USDC alone, requests live 3 days). Ana and Ben chip
// in; Ben spends 15 alone; Ana asks to spend 50, which waits until Cai approves; then Ana asks to close the pot, Ben
// approves, and Ana takes back her share. Every assertion reads the page, which reads the chain (NorenPot): no mocks.
// Screens go to SHOTS (default grokbot/shots/noren-web/pot-*.png).
//
// Needs `pnpm dev:all` (fork on :8645) and the web app on :5190.   node packages/web/e2e/pot.fork.e2e.mjs
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { launchBrowser } from "./browser.mjs";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WEB = process.env.NOREN_WEB ?? "http://localhost:5190/";
const RPC = process.env.NOREN_BASE_RPC ?? "http://127.0.0.1:8645";
const SHOTS = process.env.SHOTS ?? fileURLToPath(new URL("../../../../../../shots/noren-web/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const rpc = async (method, params = []) => {
  const j = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
};
const t0 = Date.now();
const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${m}`);
if (Number(await rpc("eth_chainId")) !== 8453) throw new Error("Setup required: a Base mainnet fork on " + RPC);
const browser = await launchBrowser();
const errors = [];

async function person(name) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { localStorage.setItem("noren.notUS.v1", "1"); localStorage.setItem("noren.wallet.mode", "test"); } catch {} });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { errors.push(`${name}: ${e.message}`); console.log(`${name} pageerror:`, e.message.slice(0, 160)); });
  const p = {
    name, page,
    go: async (hash) => { await page.goto(WEB + hash); await page.reload(); await page.waitForTimeout(2500); },
    click: async (n, timeout = 30000) => { await page.getByRole("button", { name: n }).first().click({ timeout }); },
    text: (t, timeout = 120000) => page.getByText(t).first().waitFor({ state: "visible", timeout }),
    shot: async (file) => { await page.waitForTimeout(400); await page.screenshot({ path: SHOTS + file, fullPage: true }); log(`shot ${file}`); },
    address: async () => { await p.go("#/app/home"); const b = page.getByRole("button", { name: /0x/ }).first(); await b.waitFor({ timeout: 60000 }); return (await b.textContent()).trim(); },
    usdc: async () => { await page.getByRole("button", { name: /0x/ }).first().click(); await p.click(/Get test USDC/); await page.waitForTimeout(6000); await page.keyboard.press("Escape"); },
    overflow: () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  };
  return p;
}
const [ana, ben, cai] = await Promise.all(["Ana", "Ben", "Cai"].map(person));
// The full address, as the wallet menu shows it ("Your address on Base").
const full = async (p) => { await p.page.getByRole("button", { name: /0x/ }).first().click(); const row = p.page.locator(".nk-menu-row", { hasText: "Your address on Base" }).locator("span").first(); await row.waitFor({ timeout: 30000 }); const a = (await row.textContent()).trim(); await p.page.keyboard.press("Escape"); return a; };

try {
  for (const p of [ana, ben, cai]) log(`${p.name}'s test wallet: ${await p.address()}`);
  // Base Account (passkey smart wallet) is announced to wallet pickers over EIP-6963.
  const announced = await ana.page.evaluate(() => new Promise((r) => { const names = []; const on = (e) => names.push(e.detail.info.name); addEventListener("eip6963:announceProvider", on); dispatchEvent(new Event("eip6963:requestProvider")); setTimeout(() => { removeEventListener("eip6963:announceProvider", on); r(names); }, 400); }));
  assert.ok(announced.includes("Base Account"), "Base Account is announced over EIP-6963: " + JSON.stringify(announced));
  log(`wallets announced over EIP-6963: ${announced.join(", ")}`);
  const [benAddr, caiAddr] = [await full(ben), await full(cai)];
  assert.match(benAddr ?? "", /^0x[0-9a-fA-F]{40}$/, "Ben's full address is shown in his wallet sheet");
  await ana.usdc(); await ben.usdc(); await cai.usdc(); // the fork faucet sends USDC and gas; Cai needs gas to approve
  log("Ana, Ben and Cai have test USDC and gas from the fork faucet");

  // ---- Ana makes the pot
  await ana.go("#/app/gifts");
  await ana.text("Group pot");
  await ana.shot("pot-01-gifts-home.png");
  await ana.click(/Group pot/);
  await ana.page.getByLabel("Name", { exact: true }).fill("Goa trip");
  await ana.page.getByLabel(/Friends/).fill(`${benAddr}\n${caiAddr}\njesse.base.eth`); // a friend by Basename
  await ana.click("2 of 4");
  await ana.page.getByLabel(/spend alone up to/).fill("20");
  await ana.click("3 days");
  await ana.shot("pot-02-new-pot.png");
  await ana.click("Create the pot");
  await ana.page.waitForURL(/#\/app\/gifts\/pot\/0x[0-9a-fA-F]{40}/, { timeout: 120000 });
  const potHash = "#" + ana.page.url().split("#")[1];
  await ana.text("2 of 4 members");
  await ana.text("jesse.base.eth"); // resolved on Base, shown by name
  log("jesse.base.eth joined by Basename and is shown by name");
  log(`Ana made the pot ${potHash}`);

  // ---- chip-ins
  await ana.page.getByLabel("USDC").first().fill("60");
  await ana.click("Chip in $60"); await ana.text(/Chipped in \$60/);
  await ben.go(potHash);
  await ben.page.getByLabel("USDC").first().fill("30");
  await ben.click("Chip in $30"); await ben.text(/Chipped in \$30/);
  log("Ana chipped in 60, Ben 30");

  // ---- a small spend alone, then a big one that waits for a second approval
  await ben.page.getByLabel(/Pay to/).fill(caiAddr);
  await ben.page.getByLabel("USDC").nth(1).fill("15");
  await ben.page.getByLabel("What for").fill("Airport snacks");
  await ben.click("Spend $15 now"); await ben.text(/Spent \$15/);
  log("Ben spent 15 alone (within the 20 USDC limit)");
  await ana.go(potHash);
  await ana.page.getByLabel(/Pay to/).fill(caiAddr);
  await ana.page.getByLabel("USDC").nth(1).fill("50");
  await ana.page.getByLabel("What for").fill("Hotel deposit");
  await ana.click("Ask to spend $50"); await ana.text(/Asked to spend \$50/);
  await ana.text(/1 of 2 approved/);
  await ana.shot("pot-03-request-waiting.png");
  log("Ana asked to spend 50: 1 of 2 approved");
  await cai.go(potHash);
  await cai.text("Hotel deposit");
  await cai.click("Approve"); await cai.text(/^Approved/);
  await cai.go(potHash);
  await cai.text(/Paid/);
  await cai.shot("pot-04-approved-paid.png");
  log("Cai approved: the 50 USDC went out");

  // ---- close and take back shares
  await ana.go(potHash);
  await ana.click("Ask to close the pot"); await ana.text(/Asked to close the pot/);
  await ben.go(potHash);
  await ben.text("Close the pot");
  await ben.click("Approve"); await ben.text(/^Approved/);
  await ana.go(potHash);
  await ana.text("Take back your share");
  await ana.shot("pot-05-closed-share.png");
  await ana.click(/^Take back \$/); await ana.text(/Took back your share/);
  log("closed by 2 of 4; Ana took back her share of the 25 USDC left");
  for (const p of [ana, ben, cai]) assert.ok((await p.overflow()) <= 0, `${p.name}: no horizontal overflow at 375 px`);
  assert.deepEqual(errors, [], "no page errors");
  log("PASS");
} finally {
  await browser.close();
}
