// End-to-end: a Secret Santa circle run by a real group on the Noren web app, against a fork of Base mainnet.
// Four separate browser profiles (four test wallets, each a key kept in its own browser) play four people:
//   Ana (organiser) creates the circle and shares the invite link; Ben, Cai and Dev open it, top up from the fork
//   faucet and join; the fork clock passes the join window; Ana draws; each member sees only their own giftee and seals
//   a pick (Dev asks for USDC instead); the fork clock passes reveal day; everyone reveals; Cai unwraps for everyone.
// Before that, Ana pays a real Aubelle order with NVDAc, so Noren's Aqua makers hold stock to sell (on a fresh fork
// they hold only USDC). Assertions read the page, which reads the chain: no mocks.
//
// Needs `pnpm dev:all` (fork on :8645, server on NOREN_API) and the web app on :5190 (VITE_NOREN_API to that server).
//   node packages/web/e2e/santa.fork.e2e.mjs
// Fork only: it moves the fork's clock twice by 5 minutes (the "5 min · fork test" join and reveal windows).
import { launchBrowser } from "./browser.mjs";
import assert from "node:assert/strict";

const WEB = process.env.NOREN_WEB ?? "http://localhost:5190/";
const RPC = process.env.NOREN_BASE_RPC ?? "http://127.0.0.1:8645";
const SHOP = process.env.NOREN_SHOP ?? "http://127.0.0.1:8780";
const rpc = async (method, params = []) => {
  const j = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
};
const forkClock = async (s) => { await rpc("evm_increaseTime", [s]); await rpc("evm_mine"); };
const t0 = Date.now();
const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${m}`);

if (Number(await rpc("eth_chainId")) !== 8453) throw new Error("Setup required: a Base mainnet fork on " + RPC);
const browser = await launchBrowser();

async function person(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("noren.notUS.v1", "1"); localStorage.setItem("noren.wallet.mode", "test"); } catch {} });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`${name} pageerror:`, e.message.slice(0, 160)));
  const p = {
    name, page,
    // A hash-only goto doesn't reload a page that's already open; reload so every read is fresh from the chain.
    go: async (hash) => { await page.goto(WEB + hash); await page.reload(); await page.waitForTimeout(2500); },
    click: async (n, timeout = 30000) => { await page.getByRole("button", { name: n }).first().click({ timeout }); },
    text: (t, timeout = 120000) => page.getByText(t).first().waitFor({ state: "visible", timeout }),
    loaded: () => page.waitForFunction(() => !document.querySelector(".nk-skel"), null, { timeout: 120000 }),
    address: async () => { await p.go("#/app/home"); const b = page.getByRole("button", { name: /0x/ }).first(); await b.waitFor({ timeout: 60000 }); return (await b.textContent()).trim(); },
  };
  return p;
}
const ana = await person("Ana");
let ben, cai, dev, group = [ana];

try {
  // ---- Ana gets a test wallet, test stock and USDC, and pays a shop with NVDAc (one browser open: the checkout is heavy)
  log(`Ana's test wallet: ${await ana.address()}`);
  await ana.page.getByRole("button", { name: /0x/ }).first().click();
  await ana.click(/Get test stock/); await ana.page.waitForTimeout(9000);
  await ana.click(/Get test USDC/); await ana.page.waitForTimeout(6000);
  await ana.page.keyboard.press("Escape");
  const order = await (await fetch(`${SHOP}/api/checkout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lines: [{ slug: "elodie-linen", size: "S", qty: 1 }] }) })).json();
  assert.ok(order.checkoutUrl, "Aubelle made a Noren invoice: " + JSON.stringify(order));
  await ana.go("#" + order.checkoutUrl.split("#")[1]);
  await ana.page.getByRole("tab", { name: /stocks/i }).first().click();
  await ana.page.getByRole("button", { name: /^Pay with [\d.]+ NVDA/ }).first().click({ timeout: 60000 });
  await ana.page.getByText(/Paid/).first().waitFor({ timeout: 120000 });
  log(`Ana paid Aubelle order ${order.orderId} with NVDAc: the Aqua makers now hold stock`);
  await ana.go("#/app/home");
  [ben, cai, dev] = await Promise.all(["Ben", "Cai", "Dev"].map(person));
  group = [ana, ben, cai, dev];
  for (const p of [ben, cai, dev]) log(`${p.name}'s test wallet (own browser): ${await p.address()}`);

  // ---- Ana creates the circle (each pays $20, fork-test 5-minute windows) and copies the invite link
  await ana.go("#/app/gifts/new/circle");
  await ana.page.getByRole("button", { name: "5 min · fork test", exact: true }).first().click();
  await ana.page.getByRole("button", { name: "+5 min · fork test", exact: true }).first().click();
  await ana.click("Create circle");
  await ana.text(/Secret Santa #\d+/);
  const invite = (await ana.page.locator(".nk-link").first().textContent()).trim();
  assert.match(invite, /#\/circle\/\d+\?k=0x[0-9a-f]{64}$/i, "the invite link carries the circle id and its one-time key");
  const circlePath = invite.split("#")[1].split("?")[0];
  log(`Ana created ${circlePath}; invite link shared`);
  await ana.click(/^Join · pay 20\.00 USDC/); await ana.text(/You're in\. Names are drawn/);
  log("Ana joined");

  // ---- Ben, Cai and Dev open the invite link in their own browsers, top up from the fork faucet, and join
  for (const p of [ben, cai, dev]) {
    await p.page.goto(invite); await p.page.waitForTimeout(3000);
    await p.text(/You're invited/);
    await p.click("Get test USDC (fork faucet)");
    await p.page.getByRole("button", { name: /^Join · pay 20\.00 USDC/ }).first().waitFor({ timeout: 60000 });
    await p.page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /^Join · pay 20\.00 USDC/.test(b.textContent ?? "") && !b.disabled), null, { timeout: 60000 });
    await p.click(/^Join · pay 20\.00 USDC/); await p.text(/You're in\. Names are drawn/);
    log(`${p.name} joined from the invite link`);
  }

  await ana.go("#" + circlePath); await ana.loaded();
  const heroLine = await ana.page.locator(".nk-ghero p").first().textContent();
  assert.match(heroLine, /· 4 members ·/, `four members joined on-chain (page says: ${heroLine})`);

  // ---- join window passes (fork clock +5 min); Ana draws names on Base
  await forkClock(301); log("fork clock +5 min: joining closed");
  await ana.go("#" + circlePath);
  await ana.page.getByRole("button", { name: /^Draw names/ }).first().waitFor({ timeout: 60000 });
  await ana.click(/^Draw names/); await ana.text("You're Santa for");
  log("Ana drew names");

  // ---- each member sees exactly one giftee (never themselves) and seals a pick; Dev asks for USDC
  const addr = {};
  for (const p of group) addr[p.name] = (await p.address()).toLowerCase();
  const giftees = {};
  for (const p of group) {
    await p.go("#" + circlePath); await p.loaded(); await p.text("You're Santa for");
    const who = (await p.page.locator(".nk-santa .mono").first().textContent()).trim().toLowerCase();
    giftees[p.name] = who;
    assert.notEqual(who.slice(0, 6), addr[p.name].slice(0, 6), `${p.name} isn't their own Santa`);
    if (p === dev) {
      await p.page.getByRole("switch", { name: "Receive USDC instead" }).first().click(); await p.text(/USDC preference saved/);
    }
    await p.page.getByRole("radio", { name: /NVDA/ }).first().click();
    await p.click(/^Seal NVDA/); await p.text(/Your pick is sealed/);
    log(`${p.name} is Santa for ${who} and sealed NVDA${p === dev ? " (asked for USDC)" : ""}`);
  }
  assert.equal(new Set(Object.values(giftees)).size, 4, "every member is someone's giftee exactly once (one cycle)");

  // ---- reveal day (fork clock +5 min): everyone reveals, Cai unwraps for the group
  await forkClock(301); log("fork clock +5 min: reveal day");
  for (const p of group) {
    await p.go("#" + circlePath); await p.loaded();
    await p.click(/^Reveal my pick \(NVDA\)/, 60000); await p.text(/^Revealed/);
    log(`${p.name} revealed`);
  }
  await cai.go("#" + circlePath); await cai.loaded();
  await cai.click("Unwrap everyone's gifts", 60000);
  await cai.page.locator(".nk-unwrap").waitFor({ timeout: 180000 });
  log(`Cai unwrapped: "${(await cai.page.locator(".nk-unwrap b").textContent()).trim()}"`);
  await cai.page.getByRole("button", { name: "Done" }).first().click();

  // ---- who got what: three NVDA gifts and USDC for Dev, each from the Santa the draw chose
  await ana.go("#" + circlePath); await ana.loaded(); await ana.text("Who got what");
  const rows = await ana.page.locator("section:has-text('Who got what') .nk-items li b").allTextContents();
  log("who got what:\n        " + rows.join("\n        "));
  assert.equal(rows.length, 4, "four deliveries");
  assert.equal(rows.filter((r) => / NVDA$/.test(r)).length, 3, "three members got NVDA stock");
  const devRow = rows.find((r) => / USDC$/.test(r));
  assert.ok(devRow, "Dev, who asked for USDC, got USDC");
  log("PASS: a four-person Secret Santa ran end to end on the web app (fork)");
} catch (e) {
  console.error("FAIL:", e.message);
  for (const p of group) await p.page.screenshot({ path: `santa-fail-${p.name}.png`, fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
