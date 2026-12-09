// A 375 px audit of every Noren screen on the Base fork: each route is opened with a funded test wallet, screenshotted,
// and checked for horizontal overflow, page errors, console errors, and the error / Setup required text it shows.
// Needs `pnpm dev:all` and the web app on :5190.   node packages/web/e2e/audit-375.fork.e2e.mjs
// Writes SHOTS/audit-<route>.png and prints one JSON line per route. Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { launchBrowser } from "./browser.mjs";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WEB = process.env.NOREN_WEB ?? "http://localhost:5190/";
const SHOTS = process.env.SHOTS ?? fileURLToPath(new URL("../../../../../../shots/noren-web/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const ROUTES = ["#/", "#/app/home", "#/app/pay", "#/app/credit", "#/app/gifts", "#/app/gifts/new/pot", "#/app/disputes", "#/app/earn", "#/app/borrow", "#/app/swap", "#/app/bridge", "#/dashboard", "#/docs"];
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => { try { localStorage.setItem("noren.notUS.v1", "1"); localStorage.setItem("noren.wallet.mode", "test"); } catch {} });
const page = await ctx.newPage();
let errs = [];
page.on("pageerror", (e) => errs.push(`pageerror: ${e.message.slice(0, 160)}`));
page.on("console", (m) => { if (m.type() === "error") errs.push(`console: ${m.text().slice(0, 160)}`); });
try {
  // fund the test wallet once (fork faucet: stock, USDC and gas)
  await page.goto(WEB + "#/app/home"); await page.waitForTimeout(3000);
  const me = page.getByRole("button", { name: /0x/ }).first(); await me.waitFor({ timeout: 60000 }); await me.click();
  for (const n of [/Get test stock/, /Get test USDC/]) { await page.getByRole("button", { name: n }).first().click({ timeout: 30000 }).catch(() => {}); await page.waitForTimeout(7000); }
  await page.keyboard.press("Escape");
  for (const r of ROUTES) {
    errs = [];
    await page.goto(WEB + r); await page.reload(); await page.waitForTimeout(4500);
    await page.waitForFunction(() => !document.querySelector(".nk-skel, .skel"), null, { timeout: 30000 }).catch(() => {});
    const name = r.replace(/^#\/?/, "").replace(/\//g, "-") || "landing";
    await page.screenshot({ path: `${SHOTS}audit-${name}.png`, fullPage: true });
    const info = await page.evaluate(() => {
      const over = document.documentElement.scrollWidth - innerWidth;
      const wide = [...document.querySelectorAll("body *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1 && getComputedStyle(e).position !== "fixed"; }).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 30)}`);
      const shown = [...document.querySelectorAll(".nk-err, .err, [role=alert]")].map((e) => e.textContent.trim()).filter(Boolean).slice(0, 4);
      const setup = (document.body.innerText.match(/Setup required[^\n]{0,90}/g) ?? []).slice(0, 3);
      const small = [...document.querySelectorAll("button, a")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.height < 32 && getComputedStyle(e).visibility !== "hidden"; }).length;
      return { over, wide, shown, setup, smallTargets: small };
    });
    console.log(JSON.stringify({ route: r, ...info, errors: errs.slice(0, 4) }));
  }
} finally { await browser.close(); }
