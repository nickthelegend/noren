import { useEffect, useRef, useState } from "react";
import { createPublicClient, formatUnits, http } from "viem";
import { BASE_RPC, FEEDS } from "@noren/stocks/sdk";
import { feedAbi } from "@noren/core/pricing";
import { Icon } from "./ui";
import { Mark } from "./logos";
import { EXPLORER, HOSTED, MAINNET } from "./network";
import "./landing.css";

/* Every number on this page comes from TESTING.md (a local fork of Base mainnet, Nov 22 2026).
   Screens are real captures of this app. Art: ChatGPT (stills) and Google Gemini Veo (film), see README. */

/** Honest status of each piece. Flip a value here when its branch lands. */
type Status = "live" | "key" | "wip" | "quotes" | "testnet" | "local";
const STATUS: Record<Status, string> = { live: MAINNET ? "Live on Base" : "Runs on a Base mainnet fork", key: "Needs key", wip: "In progress", quotes: "Live quotes", testnet: "Live on testnets", local: "Local stack only" };
const Chip = ({ s }: { s: Status }) => <span className={`nx-chip ${s} mono`}><i />{STATUS[s]}</span>;

const CODE: Record<string, { file: string; lines: [string, string][] }> = {
  link: { file: "server.ts", lines: [
    ["c", "// Merchant side: create a payment link"],
    ["k", "import { createNoren } from \"@noren/core/merchant\";"],
    ["", ""],
    ["", "const noren = createNoren({ server, token, merchant });"],
    ["", "const { invoice } = await noren.invoices.create({"],
    ["", "  amount: 7_500_000n,        // 7.50 USDC (6 decimals)"],
    ["", "  description: \"Flat white\","],
    ["", "  expiresIn: 1800,"],
    ["", "});"],
    ["s", "// → send the customer to /pay/{invoice.invoiceId}"],
  ] },
  hook: { file: "webhook.ts", lines: [
    ["c", "// Signed webhooks, verified like you're used to"],
    ["k", "import { verifyWebhook } from \"@noren/core/merchant\";"],
    ["", ""],
    ["", "app.post(\"/noren\", async (req, res) => {"],
    ["", "  const event = await verifyWebhook("],
    ["", "    req.rawBody, req.headers[\"noren-signature\"], secret);"],
    ["", "  if (event.type === \"payment.succeeded\") fulfil(event.data);"],
    ["", "  res.sendStatus(200);"],
    ["", "});"],
    ["s", "// event.data has the invoice, the amount and the tx. Never a payer."],
  ] },
  pay: { file: "checkout.ts", lines: [
    ["c", "// Customer side, in the browser: prove, don't reveal"],
    ["k", "import { createCustomer } from \"@noren/core/customer\";"],
    ["", ""],
    ["", "const me = createCustomer({ deployment, rpcUrl, aspUrl, deriveAt });"],
    ["", "await me.shield(20_000_000n);           // once: USDC into the pool"],
    ["", "const proof = await me.proveInvoicePayment(invoice);"],
    ["s", "// 1.09–1.13 s in a browser (measured). The merchant relays it and pays the gas."],
  ] },
};

const SURFACES = [
  { k: "merchant", name: "Noren Merchant", href: "#/dashboard", cta: "Open Noren Merchant", img: "/art/surface-merchant.jpg", w: 1200, h: 750,
    line: "The merchant dashboard. Payments with the method used, payment links priced in 9 currencies by Chainlink, refunds, balances, signed webhooks, API keys and credit-line exposure.",
    cap: "Home: today against yesterday, USDC balance on Base, payment-method mix." },
  { k: "app", name: "Noren app", href: "#/app", cta: "Open the Noren app", img: "/art/surface-app.jpg", w: 500, h: 1040,
    line: "The customer's side. A private balance, Coinbase stocks at live Chainlink prices, a credit score from on-chain history and a USDC line on Base.",
    cap: "At 375 px: one balance across private and public USDC, Coinbase stocks and credit." },
  { k: "sdk", name: "Noren SDK", href: "#developers", cta: "Read the SDK", img: "/art/surface-checkout.jpg", w: 1200, h: 750,
    line: "Drop-in hosted checkout and a TypeScript merchant API. Create a link, send the customer to it, verify the signed webhook.",
    cap: "The hosted checkout the SDK links to, with the four ways to pay." },
];

const WAYS: { k: string; t: string; d: string; m: string; marks: string[] }[] = [
  { k: "stocks", t: "Pay with stocks", marks: ["NVDA", "TSLA", "AAPL"], d: "Spend any Coinbase tokenized stock the customer holds. Chainlink prices it, a 1inch Aqua maker buys exactly enough, and you get USDC in the same transaction.", m: "1.251646 NVDAc → 168.00 USDC" },
  { k: "usdc", t: "Pay with USDC", marks: ["USDC"], d: "A plain USDC transfer on Base, straight to your payout address, checked by the Noren server.", m: "Settles in one Base block" },
  { k: "credit", t: "Pay on credit", marks: ["BASE"], d: "Customers borrow against their stocks without selling, then pay now or in 3 parts. You are paid in full at checkout.", m: "66% of collateral to start" },
  { k: "private", t: "Pay privately", marks: ["KOHAKU"], d: "A zero-knowledge proof made in the customer's browser spends from a Kohaku privacy pool, so you are paid without ever learning who paid.", m: "Proof in 1.09–1.13 s" },
];

type Power = { k: string; t: string; s: Status[]; d: string; m?: string; art?: string; alt?: string; tone?: "dark" };
const POWERS: Power[] = [
  { k: "stocks", t: "Pay with stocks or crypto", s: ["live"],
    d: "Spend any Coinbase stock you hold (NVDA, TSLA, AAPL…) or ETH. A 1inch Aqua maker buys it at the Chainlink price and the merchant receives USDC.",
    m: "0.05979697 NVDAc at $129.82 → 7.50 USDC" },
  { k: "in3", t: "Pay in 3", s: [HOSTED ? "local" : "live"],
    d: "Pay later on your credit line, then repay in three parts in USDC before the line expires.",
    m: "Three equal parts, from your credit line" },
  { k: "earn", t: "Deposit stock, get credit", s: ["live"], art: "/art/render-earn.jpg", alt: "Stock and ether tokens float into a softly glowing glass vault", tone: "dark",
    d: "Deposit NVDA, TSLA, AAPL or ETH into Noren's 1inch Aqua pools instead of selling. Borrow up to 80% of their value. The fees they earn pay the loan back. $100 of NVDA borrows $66 today, up to $80 at the top tier. You get receipt shares; the vault is a 1inch Aqua maker: your deposit stays in it, its spread on real fills is your yield, and the same shares are collateral in Borrow. Withdraw any time." },
  { k: "borrow", t: "Borrow at a Chainlink price", s: ["live"],
    d: "Lock your Earn receipt shares and borrow USDC at your reputation LTV: 66% to start, then 70, 75 and 80% as a Coinbase Verification and on-time repayments raise your tier, with the health factor and liquidation price from Chainlink. Or lock Coinbase stocks for a USDC line on Base, opened by a CRE workflow.",
    m: "2 NVDAc locked = $246.67 collateral" },
  { k: "human", t: "Credit for real humans", s: ["live"], art: "/art/render-credit.jpg", alt: "A card made of light floats in front of a glowing orb", tone: "dark",
    d: "Verify with Coinbase: a Coinbase Verified Account attestation on Base makes your wallet a verified human, one per person, and raises your limit. Noren reads it on-chain and keeps only the attestation id. US-verified wallets are refused.",
    m: "Coinbase Verifications (EAS on Base)" },
  { k: "private", t: "Pay privately", s: ["live"], art: "/art/iso-privacy.jpg", alt: "A coin stack passes behind a noren curtain; only a receipt comes out the other side",
    d: "Pay from a Kohaku privacy pool. Your browser makes a zero-knowledge proof for exactly this invoice, and the shop gets paid without ever learning your address.",
    m: "Proof in the browser: 1.09–1.13 s" },
  { k: "bridge", t: "USDC on Base", s: ["wip"], art: "/art/iso-bridge.jpg", alt: "Two chain platforms joined by an arched bridge; one coin crosses",
    d: "Every payment settles as USDC on Base, stock payments included. Bring USDC from any exchange or wallet; a CCTP route into Base is next, not in this build.",
    m: "One chain: Base" },
];

/** Each integration's one job in Noren, in the order of the positioning: the stocks, their prices, shared liquidity, privacy, credit. */
const BUILT: { name: string; logos: string[]; use: string; s: Status; note?: string }[] = [
  { name: "Coinbase tokenized stocks", logos: ["BASE"], use: "The stocks people pay and borrow with: NVDAc, TSLAc, AAPLc and five more, Base's native B20 tokens (8 decimals, an issuer blocklist Noren checks before it moves them).", s: "live" },
  { name: "Chainlink Data Feeds", logos: ["CHAINLINK"], use: "Tokenized-equity feeds price every stock as the total-return value of one token, 24/5 with a closed-market haircut; ETH, USDC and eight fiat feeds price invoices on the chain they settle on.", s: "live" },
  { name: "1inch Aqua + SwapVM", logos: ["1INCH"], use: "Shared liquidity: the lender pool and the Earn vaults are Aqua makers, and funds stay in them. One balance backs loans, earns fees from stock payments and swaps, and runs partial Dutch-auction liquidations.", s: "live" },
  { name: "Kohaku privacy pools", logos: ["KOHAKU"], use: "Why the shop never sees who paid: the Ethereum Foundation's Kohaku SDK on 0xbow's Privacy Pools, with the proof made in the browser.", s: "live" },
  { name: "Coinbase Verifications", logos: ["BASE"], use: "Credit for real people: a Verified Account attestation (EAS on Base) is the verified-human milestone; a Verified Country of US is refused.", s: "live" },
  { name: "Uniswap v4 / Aerodrome", logos: ["UNISWAP"], use: "Swaps take Uniswap v4 on Base unless Noren's Aqua maker quotes better. Aerodrome holds the stock pools; Noren shows its quote next to the maker's for best execution.", s: "live" },
];

/** The real Base contracts Noren runs on, linked to Basescan (on Base mainnet; the dev stack forks this same state). */
const LIVE_STRIP: { t: string; d: string; href: string; marks: string[] }[] = [
  { t: "NVDAc, NVIDIA on Base", d: "Coinbase tokenized stock (B20)", href: `${EXPLORER}/token/0xb20000000000000000000078ee7ce2fE4908108C`, marks: ["NVDA", "BASE"] },
  { t: "Chainlink · Coinbase NVDA", d: "Tokenized-equity feed, 24/5", href: `${EXPLORER}/address/${FEEDS.NVDA}`, marks: ["CHAINLINK"] },
  { t: "1inch Aqua on Base", d: "The shared-liquidity registry Noren's makers use", href: `${EXPLORER}/address/0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a`, marks: ["1INCH"] },
  { t: "USDC on Base", d: "What every merchant receives", href: `${EXPLORER}/token/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, marks: ["USDC"] },
  { t: "Coinbase Verifications", d: "EAS attestations Noren reads", href: `${EXPLORER}/address/0x2c7eE1E5f416dfF40054c27A62f7B357C4E8619C`, marks: ["BASE"] },
];

const ONBOARD: [string, string][] = [
  ["Sign in and create your store", "Sign in with your wallet (Sign-In with Ethereum), name your store and choose where USDC lands on Base. Noren registers the store on-chain and gives you API keys."],
  ["Create a payment link", "Price it in USDC, or in EUR, GBP and six more currencies. Chainlink locks the USDC quote until the link expires. One SDK call does the same."],
  ["Get paid, then get the webhook", "USDC lands at your payout address and a signed payment.succeeded webhook arrives with the invoice, the amount and the tx. There's no payer field."],
];

const NUMBERS: { v: string; u?: string; l: string }[] = [
  { v: "1.09–1.13", u: "s", l: "to make the payment proof in a browser" },
  { v: "0", l: "payer addresses in the private payment tx" },
  { v: "5/5", l: "attacks reverted on-chain: stale root, tamper, outsider relay, expiry, replay" },
  { v: "1.0", u: "s", l: "for a new credit line against stock to become spendable" },
  { v: "8/8", l: "steps of the stocks + pay-later run, end to end, in 16 s" },
  { v: "53", l: "deployment checks passed in the November 29 Base fork rehearsal" },
];

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current; if (!root) return;
    const els = root.querySelectorAll<HTMLElement>("[data-reveal]");
    if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("in")); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return ref;
}

/** Plays a muted ambient film only while it is on screen, and never under reduced motion. */
function Film({ src, poster, label }: { src: string; poster: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current; if (!v) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: .25 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  return <video ref={ref} src={src} poster={poster} muted loop playsInline preload="metadata" aria-label={label} />;
}

/** A field of tiny noren marks that brightens toward a horizon, with a slow shimmer. Deterministic, cheap, pauses offscreen. */
function GlyphField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!; const ctx = c.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, raf = 0, visible = true, last = 0;
    const dpr = Math.min(devicePixelRatio || 1, 2), cell = 15;
    const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const resize = () => { const r = c.getBoundingClientRect(); w = r.width; h = r.height; c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw(performance.now()); };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell), time = reduce ? 0 : t / 1000;
      for (let j = 0; j < rows; j++) {
        const fy = j / rows;
        for (let i = 0; i < cols; i++) {
          const n = hash(i, j), cx = i / cols - .5;
          // vertical light: strongest near the horizon (bottom), shaped like a wide dome, rippled by a slow wave
          const dome = Math.max(0, 1 - (cx * cx) * 2.2 - Math.pow(1 - fy, 1.6) * 1.15);
          const wave = .55 + .45 * Math.sin(time * .8 + i * .21 + j * .13 + n * 6.28);
          // keep the copy legible: clear an ellipse behind the headline and paragraph
          const dx = cx / .3, dy = (fy - .5) / .26, hole = Math.min(1, Math.max(0, (dx * dx + dy * dy - .55) / .9));
          const a = dome * (n > .42 ? 1 : .25) * wave * hole;
          if (a < .04) continue;
          const x = i * cell + 4, y = j * cell + 4;
          ctx.fillStyle = `rgba(${150 + 90 * fy | 0}, ${185 + 60 * fy | 0}, 255, ${Math.min(1, a * 1.1)})`;
          ctx.fillRect(x, y, 1.6, 6); ctx.fillRect(x + 3, y, 1.6, 7); ctx.fillRect(x + 6, y, 1.6, 6);
        }
      }
    };
    const loop = (t: number) => { raf = requestAnimationFrame(loop); if (!visible || t - last < 50) return; last = t; draw(t); };
    resize(); addEventListener("resize", resize);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(c);
    if (!reduce) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", resize); io.disconnect(); };
  }, []);
  return <canvas ref={ref} className="lx-field" aria-hidden />;
}

const Tag = ({ children, dark }: { children: string; dark?: boolean }) => <span className={`lx-tag mono ${dark ? "dark" : ""}`}>■ {children}</span>;

/** The original feed is public even while Noren's own checkout runs on a fork. */
function StockReferencePrice() {
  const [round, setRound] = useState<{ price: string; time: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    const client = createPublicClient({ transport: http(BASE_RPC, { timeout: 8000, retryCount: 0 }) });
    const feed = { address: FEEDS.NVDA, abi: feedAbi } as const;
    Promise.all([
      client.readContract({ ...feed, functionName: "latestRoundData" }),
      client.readContract({ ...feed, functionName: "decimals" }),
    ]).then(([[id, answer, , updated, answeredInRound], decimals]) => {
      if (answer <= 0n || updated <= 0n || answeredInRound < id) throw new Error("Incomplete feed round");
      if (active) setRound({
        price: Number(formatUnits(answer, decimals)).toLocaleString("en-US", { style: "currency", currency: "USD" }),
        time: new Date(Number(updated) * 1000).toISOString(),
      });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);
  return <div className="lx-reference">
    <Mark id="NVDA" size={22} />
    <div aria-live="polite"><b>NVDAc · {round ? round.price : failed ? "Price unavailable" : "Reading price…"}</b>
      <small>{round ? <time dateTime={round.time}>Base mainnet feed · {round.time.slice(0, 10)} · {round.time.slice(11, 16)} UTC</time> : "Chainlink reference price on Base mainnet"}</small>
    </div>
    {failed ? <button type="button" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
      : <a href={`${EXPLORER}/address/${FEEDS.NVDA}`} target="_blank" rel="noreferrer">View feed ↗</a>}
  </div>;
}

export function Landing() {
  const [tab, setTab] = useState<keyof typeof CODE>("link");
  const ref = useReveal();
  return (
    <div className="lp" ref={ref}>
      <section className="lx-hero">
        <GlyphField />
        <div className="lx-hero-in">
          <div className="lx-pitch">
            <span className="lx-pill mono">Noren for merchants · Base</span>
            <h1>Accept stocks.<br /><em>Get paid in USDC.</em></h1>
            <p>Your customers can pay with Coinbase tokenized stocks or borrow against them at checkout. They can also pay privately with USDC.</p>
            <div className="lx-ctas">
              <a className="lx-btn light" href="#/dashboard/onboard">Start taking payments</a>
              <a className="lx-btn dark" href="#/app">Open the Noren app</a>
            </div>
          </div>
          <figure className="lx-demo">
            <video controls playsInline preload="none" poster="/demo/stock-checkout.jpg"
              aria-label="Watch a stock payment and a stock-backed credit line on a Base mainnet fork">
              <source src="/demo/stock-checkout.mp4" type="video/mp4" />
              <track kind="captions" src="/demo/stock-checkout.en.vtt" srcLang="en" label="English" />
            </video>
            <figcaption><a href="/demo/stock-checkout.mp4">Stock checkout and credit ↗</a><span>1:01 · Base fork · test funds</span></figcaption>
            <StockReferencePrice />
          </figure>
        </div>
        <div className="lx-horizon" aria-hidden />
      </section>

      {/* ---------------------------------------------------------------- the real Base contracts */}
      <section className="nx-live" aria-label="Built on real Base contracts">
        <div className="nx-live-in">
          <span className="nx-live-h mono"><i aria-hidden />Built on real Base contracts</span>
          <ul>
            {LIVE_STRIP.map((x) => (
              <li key={x.href}><a href={x.href} target="_blank" rel="noreferrer"><span className="nx-live-m" aria-hidden>{x.marks.map((m) => <Mark key={m} id={m} size={18} />)}</span><span><b>{x.t}</b><small>{x.d}</small></span><Icon.ext /></a></li>
            ))}
          </ul>
          <p className="mono">Every link opens Basescan. {MAINNET ? "Noren's own contracts and payments are on Base mainnet; see the README." : "The demo runs on a local fork of Base mainnet with this same state; see the README's \"Honest limits\"."}</p>
        </div>
      </section>

      {/* ---------------------------------------------------------------- four ways to pay, stocks first */}
      <section className="nx-sec nx-ways" id="ways" aria-label="Four ways to pay">
        <div className="nx-head" data-reveal>
          <Tag>Four ways to pay, one payout</Tag>
          <h2>Customers choose how they pay. <span>You always get USDC on Base.</span></h2>
        </div>
        <ol className="nx-ways-grid">
          {WAYS.map((x, i) => (
            <li key={x.k} className={x.k === "stocks" ? "lead" : ""} data-reveal style={{ transitionDelay: `${i * 70}ms` }}>
              <span className="nx-ways-m" aria-hidden>{x.marks.map((m) => <Mark key={m} id={m} size={26} />)}</span>
              <b>{x.t}</b>
              <p>{x.d}</p>
              <span className="nx-pw-m mono">{x.m}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------------------------------------------------------------- (a) what Noren is */}
      <section className="nx-one">
        <div className="nx-one-in">
          <div data-reveal><Tag dark>What Noren is</Tag></div>
          <h2 data-reveal>Payments for merchants, <em>stocks first.</em> <span>Liquidity from 1inch Aqua makers, Coinbase tokenized stocks and credit lines, all landing as USDC on Base.</span></h2>
          <figure className="nx-film" data-reveal>
            <Film src="/art/vault.mp4" poster="/art/vault-poster.jpg" label="Glossy coins drift behind a noren curtain; only a point of light reaches the vault" />
            <figcaption className="mono">The coins go behind the curtain. Only the payment comes out. <span>Film generated with Google Gemini (Veo); Gemini's mark is kept, bottom right.</span></figcaption>
          </figure>
        </div>
      </section>

      {/* ---------------------------------------------------------------- (b) three surfaces */}
      <section className="nx-sec nx-surf" id="surfaces">
        <div className="nx-head" data-reveal>
          <Tag>One product, three surfaces</Tag>
          <h2>One Noren. <span>A dashboard for the shop, an app for the customer, an SDK for the developer.</span></h2>
        </div>
        <div className="nx-surf-grid">
          {SURFACES.map((s, i) => (
            <article key={s.k} className={`nx-surf-card ${s.k}`} data-reveal style={{ transitionDelay: `${i * 80}ms` }}>
              <div className="nx-surf-copy">
                <span className="nx-num mono">0{i + 1}</span>
                <h3>{s.name}</h3>
                <p>{s.line}</p>
                <a className="nx-link mono" href={s.href}>{s.cta} <Icon.arrow /></a>
              </div>
              <figure className={`nx-shot ${s.k === "app" ? "phone" : "browser"}`}>
                {s.k !== "app" && <span className="nx-dots" aria-hidden><i /><i /><i /></span>}
                <img src={s.img} alt={`${s.name}: ${s.cap}`} width={s.w} height={s.h} loading="lazy" />
                <figcaption className="mono">{s.cap} Real capture on the local test chains.</figcaption>
              </figure>
            </article>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------------------------- (c) consumer powers */}
      <section className="nx-sec nx-powers" id="app">
        <div className="nx-head split" data-reveal>
          <div>
            <Tag>In the Noren app</Tag>
            <h2>Everything your stocks can do at the till. <span>Spend them, borrow against them, or pay without showing who you are.</span></h2>
          </div>
          <p>Pay privately and Pay later, privately hide you from the shop. Paying with USDC or stocks, Pay in 3 and borrowing come from your public wallets, and the app says so on every screen. Swaps are public.</p>
        </div>
        <div className="nx-bento">
          {POWERS.map((p, i) => (
            <article key={p.k} className={`nx-pw ${p.k} ${p.tone ?? ""}`} data-reveal style={{ transitionDelay: `${(i % 4) * 60}ms` }}>
              <div className="nx-pw-top">{p.s.map((s) => <Chip key={s} s={s} />)}</div>
              <h3>{p.t}</h3>
              <p>{p.d}</p>
              {p.m && <span className="nx-pw-m mono">{p.m}</span>}
              {p.k === "in3" && <ol className="nx-in3 mono" aria-label="Three equal parts">{["First", "Part 2", "Last"].map((x) => <li key={x}><span>{x}</span><b>⅓</b></li>)}</ol>}
              {p.art && <img className="nx-pw-art" src={p.art} alt={p.alt} width={900} height={900} loading="lazy" />}
            </article>
          ))}
        </div>
        <p className="nx-legend mono"><Chip s="live" /> runs end to end against the real contracts, on a fork of Base mainnet. <Chip s="quotes" /> real third-party quotes, not filled on a test chain. <Chip s="key" /> code ready, waiting for an API key. <Chip s="wip" /> being built now.</p>
      </section>

      {/* ---------------------------------------------------------------- features under every payment */}
      <section className="nx-sec nx-feat" id="protection" aria-label="Buyer protection and gifts">
        <div className="nx-head" data-reveal>
          <Tag>Protection and gifts</Tag>
          <h2>Two features your customers will notice. <span>Refunds in days when something goes wrong, and gifts that are real stock.</span></h2>
        </div>
        <div className="nx-feat-grid">
          <article className="nx-feat-card" data-reveal>
            <img src="/art/gifts/empty-disputes.webp" alt="A calm shield with a check mark" width={168} height={168} loading="lazy" />
            <Chip s="live" />
            <h3>Buyer protection</h3>
            <p>A protected payment waits in escrow, or you are paid at once against a refund bond you stake. A buyer opens a dispute in one tap; you have 48 hours to refund or answer, then your named arbiter has 72. Silence refunds the buyer, a lost dispute is paid from your bond, and your record is public. An arbiter can be UMA's Optimistic Oracle on Base.</p>
            <ul className="nx-feat-facts mono"><li><b>~100 days</b>a card chargeback (a real bank's written estimate)</li><li><b>≤ 5 days</b>a Noren dispute, start to refund or ruling</li></ul>
          </article>
          <article className="nx-feat-card" data-reveal style={{ transitionDelay: "90ms" }}>
            <img src="/art/gifts/santa-circle.webp" alt="Small wrapped gifts in a ring" width={168} height={168} loading="lazy" />
            <Chip s="live" />
            <h3>Gifts</h3>
            <p>Give a Coinbase stock or USDC that opens on a date, when a stock reaches a price on the Chainlink feed, or when a group stocking closes. USDC earns Aave interest while it waits. Secret Santa circles draw names on Base, keep every pick sealed, and buy each gift as real stock on unwrap day.</p>
            <ul className="nx-feat-facts mono"><li><b>4 kinds</b>time-lock · market-lock · group stocking · Secret Santa</li><li><b>Real stock</b>bought from 1inch Aqua makers at the Chainlink price</li></ul>
          </article>
        </div>
      </section>

      {/* ---------------------------------------------------------------- (d) built with */}
      <section className="nx-built" id="built-with">
        <div className="nx-built-in">
          <div className="nx-head" data-reveal>
            <Tag dark>Built with</Tag>
            <h2>One job each. <span>Coinbase stocks are what people pay with, Chainlink prices them, Aqua lets one balance back loans, fills and liquidations, Kohaku keeps the payer private, Coinbase Verifications keep credit human. Each labelled with what runs today.</span></h2>
          </div>
          <ul className="nx-built-list">
            {BUILT.map((b, i) => (
              <li key={b.name} data-reveal style={{ transitionDelay: `${i * 50}ms` }}>
                <b className="nx-built-name"><span className="nx-built-logos">{b.logos.map((l) => <Mark key={l} id={l} size={24} />)}</span>{b.name}</b>
                <p>{b.use}{b.note && <small className="mono">{b.note}</small>}</p>
                <Chip s={b.s} />
              </li>
            ))}
          </ul>
          <div className="nx-built-chains" aria-label="Chain and assets">
            <span><Mark id="BASE" size={24} /><b>Base</b><small><span className="nx-stock-row" aria-hidden>{["NVDA", "TSLA", "AAPL", "MSTR", "MSFT", "GOOGL", "AMZN", "META"].map((t) => <Mark key={t} id={t} size={16} />)}</span> Coinbase tokenized stocks ·<span className="nx-chunk"><Mark id="USDC" size={16} /> USDC checkout and credit lines</span></small></span>
          </div>
          <p className="nx-built-foot mono">One chain: Base. Logos belong to their owners and are shown only to name each integration; no endorsement is implied.</p>
        </div>
      </section>

      {/* ---------------------------------------------------------------- (e) merchant onboarding */}
      <section className="nx-sec nx-onb" id="merchants">
        <figure className="nx-onb-art" data-reveal><img src="/art/iso-merchant.jpg" alt="A laptop shows a merchant dashboard next to a card terminal printing a receipt" width={900} height={900} loading="lazy" /></figure>
        <div>
          <div className="nx-head" data-reveal>
            <Tag>For merchants</Tag>
            <h2>Take stocks, stablecoins and credit <em>in three steps.</em></h2>
          </div>
          <ol className="nx-steps">
            {ONBOARD.map(([t, d], i) => (
              <li key={t} data-reveal style={{ transitionDelay: `${i * 80}ms` }}><span className="mono">0{i + 1}</span><div><b>{t}</b><p>{d}</p></div></li>
            ))}
          </ol>
          <a className="lx-btn dark" href="#/dashboard/onboard">Set up your store</a>
        </div>
      </section>

      {/* ---------------------------------------------------------------- (f) SDK */}
      <section className="nx-dev" id="developers">
        <div className="nx-dev-in">
          <div className="nx-dev-copy" data-reveal>
            <Tag dark>Noren SDK</Tag>
            <h2>Get paid in <em>about ten lines.</em></h2>
            <p>A TypeScript SDK, a REST API and signed webhooks that feel familiar. Plain Solidity on 0xbow's Privacy Pools contracts, so it ports to any EVM chain with USDC. We start on Base.</p>
            <ul className="nx-endpoints mono">
              <li><b>POST</b> /merchants/:id/invoices</li>
              <li><b>GET</b> /invoices/:id</li>
              <li><b>POST</b> /invoices/:id/refund</li>
              <li><b>POST</b> /merchants/:id/webhooks</li>
              <li><b>GET</b> /merchants/:id/events</li>
            </ul>
          </div>
          <div className="nx-code" data-reveal>
            <div className="nx-code-tabs" role="tablist" aria-label="SDK examples">
              {(Object.keys(CODE) as (keyof typeof CODE)[]).map((k) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="mono">{k === "link" ? "Create a link" : k === "hook" ? "Webhooks" : "Customer pays"}</button>
              ))}
            </div>
            <div className="nx-code-file mono"><span>{CODE[tab].file}</span><span>TypeScript</span></div>
            <pre className="mono" key={tab} role="tabpanel">{CODE[tab].lines.map(([t, l], i) => <span key={i} className={`ln ${t}`}><i>{i + 1}</i>{l || " "}</span>)}</pre>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- (g) measured */}
      <section className="nx-sec nx-nums" id="numbers">
        <div className="nx-head" data-reveal>
          <Tag>Measured, not promised</Tag>
          <h2>The numbers from our last run. <span>Every one is in TESTING.md with the command that made it.</span></h2>
        </div>
        <div className="nx-num-grid" data-reveal>
          {NUMBERS.map((n) => <div key={n.l}><b>{n.v}{n.u && <em>{n.u}</em>}</b><span>{n.l}</span></div>)}
        </div>
        <p className="nx-note mono">Measured on a local fork of Base mainnet (chain 8453) with real Coinbase tokenized stocks and Chainlink feeds, Nov 22–29 2026. The commands are in TESTING.md.</p>
      </section>

      {/* ---------------------------------------------------------------- (h) cta */}
      <section className="nx-cta" data-reveal>
        <img src="/art/icon.jpg" alt="" width={640} height={640} loading="lazy" aria-hidden />
        <h2>Open your shop's <em>curtain.</em></h2>
        <p>Run every chain, contract and workflow locally in one command, then take a private payment in under a minute.</p>
        <pre className="mono">pnpm install{"\n"}pnpm dev:all{"\n"}pnpm --filter @noren/web dev</pre>
        <div className="lx-ctas"><a className="lx-btn light" href="#/dashboard">Open Noren Merchant</a><a className="lx-btn dark" href="#/app">Open the Noren app</a></div>
      </section>
    </div>
  );
}
