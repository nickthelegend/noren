/**
 * Gifts (NorenGifts on Base), the same four kinds as the Noren phone app:
 *   Time-lock: a stock or USDC that opens on a date (USDC earns Aave V3 interest, a stock keeps its dividends);
 *   Market-lock: opens only when a stock reaches a price on the live Chainlink feed (a stale feed never opens it);
 *   Group stocking: friends chip in USDC, and on close the pot buys a stock for one person;
 *   Secret Santa: one invite link, a committed draw, sealed picks, everyone unwraps together;
 *   Group pot: friends chip in USDC, and every spend follows the pot's public rules (NorenPot; see PotsView.tsx).
 * Gift and circle links carry a one-time key (#/gift/<id>?k=…, #/circle/<id>?k=…); keys and pick salts stay in this
 * browser. The unwrap animation plays only after the real transaction lands.
 */
import { useCallback, useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { msgOf } from "../ui";
import { api } from "../api";
import { QR } from "../kit";
import { TxLink } from "../tx";
import { Mark } from "../logos";
import type { Wallet } from "./NorenApp";
import { Card, Empty, SetupCard, Skel, Spin, Toggle, shortHex } from "./kit";
import "./gifts.css";
import { NewPot, PotList, PotView, PotsSetup } from "./PotsView";
import { potsDeployed } from "./gifts/pots";
import { STOCKS, USDC, decimalsOf, symOf, type Onchain } from "./gifts/onchain";
import {
  chipIn, circleSecrets, claimGift, closeStocking, commitPick, createCircle, createStocking, deliveries, drawCircle, giftKey, giftMarketLock,
  giftMultipliers, giftStatus, giftTimeLock, giftsDeployed, gifteeOf, joinCircle, marketCondition, marketLockOf, myCircles, myGifts, myPick, myStockings,
  openGift, readCircle, readGift, readMember, readStocking, refundUnclaimed, revealPick, setStockingWantsUsdc, setWantsUsdc, stockingChips, stockingResult,
  unwrapCircle, type Circle, type Delivery, type Gift, type MarketLock, type Member, type Stocking,
} from "./gifts/chain";
import { dividendPercent, distancePercent, fmtGain, interestEarned } from "./gifts/logic";
import { countdown, day, units, usdc2, usdcFine, useChainNow, useGiftsOnchain } from "./gifts/useChain";

type View =
  | { k: "home" }
  | { k: "new"; kind: "timelock" | "market" | "circle" | "stocking" | "pot" }
  | { k: "pot"; address: Address }
  | { k: "gift"; id: bigint; key: Hex | null }
  | { k: "circle"; id: bigint; key: Hex | null }
  | { k: "stocking"; id: bigint };

const KEY = /[?&]k=(0x[0-9a-fA-F]{64})/;
export function viewFromHash(h = location.hash): View {
  const key = (KEY.exec(h)?.[1] as Hex | undefined) ?? null;
  let m = /^#\/(?:app\/gifts\/)?gift\/(\d+)/.exec(h); if (m) return { k: "gift", id: BigInt(m[1]), key };
  m = /^#\/(?:app\/gifts\/)?circle\/(\d+)/.exec(h); if (m) return { k: "circle", id: BigInt(m[1]), key };
  m = /^#\/(?:app\/gifts\/)?stocking\/(\d+)/.exec(h); if (m) return { k: "stocking", id: BigInt(m[1]) };
  m = /^#\/(?:app\/gifts\/)?pot\/(0x[0-9a-fA-F]{40})/.exec(h); if (m) return { k: "pot", address: m[1] as Address };
  m = /^#\/app\/gifts\/new\/(timelock|market|circle|stocking|pot)/.exec(h); if (m) return { k: "new", kind: m[1] as "timelock" };
  return { k: "home" };
}
const hashOf = (v: View) => v.k === "home" ? "#/app/gifts" : v.k === "new" ? `#/app/gifts/new/${v.kind}` : v.k === "pot" ? `#/app/gifts/pot/${v.address}` : v.k === "stocking" ? `#/app/gifts/stocking/${v.id}` : `#/app/gifts/${v.k}/${v.id}${v.key ? `?k=${v.key}` : ""}`;
const shareUrl = (path: string) => `${location.origin}${location.pathname}#/${path}`;
const ART = { timelock: "time-lock", market: "market-lock", circle: "santa-circle", stocking: "stocking", gift: "gift-box" } as const;
const Art = ({ n, alt }: { n: keyof typeof ART; alt: string }) => <img src={`/art/gifts/${ART[n]}.webp`} alt={alt} width={112} height={112} />;
const ZERO = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"0".repeat(64)}`;
const PICKS: { sym: string; token: Address }[] = [{ sym: "USDC", token: USDC }, ...STOCKS.slice(0, 7).map((s) => ({ sym: s.sym, token: s.token }))];

export function GiftsTab({ w }: { w: Wallet }) {
  const oc = useGiftsOnchain(w);
  const [view, setView] = useState<View>(() => viewFromHash());
  useEffect(() => { const on = () => setView(viewFromHash()); addEventListener("hashchange", on); return () => removeEventListener("hashchange", on); }, []);
  const go = useCallback((v: View) => { history.replaceState(null, "", hashOf(v)); setView(v); scrollTo({ top: 0 }); }, []);
  if (!giftsDeployed(oc as never)) return <div className="nk-col"><SetupCard title="Gifts aren't on this stack" text="NorenGifts isn't in the Noren server's /config (credit.gifts)." code="pnpm dev:all" /></div>;
  const back = <button className="nk-btn" onClick={() => go({ k: "home" })}>← All gifts</button>;
  return (
    <div className="nk-col">
      {view.k === "home" && <Home w={w} oc={oc} go={go} />}
      {view.k === "new" && view.kind === "pot" && <>{back}{potsDeployed(oc) ? <NewPot w={w} oc={oc} onMade={(address) => go({ k: "pot", address })} /> : <PotsSetup />}</>}
      {view.k === "pot" && <>{back}{potsDeployed(oc) ? <PotView key={view.address} w={w} oc={oc} address={view.address} /> : <PotsSetup />}</>}
      {view.k === "new" && view.kind !== "pot" && <>{back}{view.kind === "timelock" ? <NewTimeLock w={w} oc={oc} go={go} /> : view.kind === "market" ? <NewMarketLock w={w} oc={oc} go={go} /> : view.kind === "circle" ? <NewCircle w={w} oc={oc} go={go} /> : <NewStocking w={w} oc={oc} go={go} />}</>}
      {view.k === "gift" && <>{back}<GiftView key={String(view.id)} w={w} oc={oc} id={view.id} linkKey={view.key} /></>}
      {view.k === "circle" && <>{back}<CircleView key={String(view.id)} w={w} oc={oc} id={view.id} invite={view.key} /></>}
      {view.k === "stocking" && <>{back}<StockingView key={String(view.id)} w={w} oc={oc} id={view.id} /></>}
    </div>
  );
}

// ---------------------------------------------------------------- home

function Home({ w, oc, go }: { w: Wallet; oc: Onchain; go: (v: View) => void }) {
  const now = useChainNow(oc);
  const [g, setG] = useState<{ given: Gift[]; received: Gift[] } | null>(null);
  const [circles, setCircles] = useState<Circle[] | null>(null);
  const [stockings, setStockings] = useState<Stocking[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([myGifts(oc), myCircles(oc), myStockings(oc)]).then(([a, b, c]) => { setG(a); setCircles(b); setStockings(c); setErr(null); }).catch((e) => setErr(msgOf(e)));
  }, [oc, w.tick]);
  const empty = g && circles && stockings && !g.given.length && !g.received.length && !circles.length && !stockings.length;
  return (
    <>
      <div className="nk-gt" aria-label="Start a gift">
        <button className="ai" onClick={() => go({ k: "new", kind: "circle" })}><Art n="circle" alt="" /><b>Secret Santa</b><small>Start a circle</small></button>
        <button className="kaki" onClick={() => go({ k: "new", kind: "timelock" })}><Art n="timelock" alt="" /><b>Time-lock</b><small>Opens on a date</small></button>
        <button onClick={() => go({ k: "new", kind: "market" })}><Art n="market" alt="" /><b>Market-lock</b><small>Opens on a price</small></button>
        <button onClick={() => go({ k: "new", kind: "stocking" })}><Art n="stocking" alt="" /><b>Group stocking</b><small>Everyone chips in</small></button>
        <button style={{ gridColumn: "1 / -1", minHeight: 0 }} onClick={() => go({ k: "new", kind: "pot" })}><b>Group pot</b><small>Friends chip in; every spend follows rules everyone can read</small></button>
      </div>
      {err && <div className="nk-err" role="alert">{err}</div>}
      <PotList oc={oc} w={w} onOpen={(address) => go({ k: "pot", address })} />
      {!g || !circles || !stockings ? <Skel rows={3} /> : empty ? (
        <div className="nk-empty nk-empty-art"><img src="/art/gifts/empty-gifts.webp" alt="An open, empty gift box" width={144} height={144} /><b>No gifts yet</b><p>Give a stock that opens on a date or a price, start a Secret Santa, or open a stocking that friends chip into.</p></div>
      ) : (
        <>
          {g.received.length > 0 && <Card title="For you"><GiftList gifts={g.received} now={now} oc={oc} onOpen={(x) => go({ k: "gift", id: x.id, key: null })} /></Card>}
          {g.given.length > 0 && <Card title="You gave"><GiftList gifts={g.given} now={now} oc={oc} onOpen={(x) => go({ k: "gift", id: x.id, key: null })} /></Card>}
          {circles.length > 0 && (
            <Card title="Secret Santa">
              <ul className="nk-items">{circles.map((c) => <li key={String(c.id)}><Mark id="USDC" size={28} /><div><b>Secret Santa #{String(c.id)} · ${usdc2(c.budget)}</b><small>{c.state === "Open" ? `Joining · ${c.members.length} ${c.members.length === 1 ? "member" : "members"}` : c.state === "Drawn" ? (now < c.revealAt ? `Drawn · unwrap in ${countdown(c.revealAt, now)}` : "Reveal day") : `Unwrapped · ${c.members.length} ${c.members.length === 1 ? "member" : "members"}`}</small></div><button className="nk-btn" onClick={() => go({ k: "circle", id: c.id, key: null })}>Open</button></li>)}</ul>
            </Card>
          )}
          {stockings.length > 0 && (
            <Card title="Stockings">
              <ul className="nk-items">{stockings.map((k) => <li key={String(k.id)}><Mark id={symOf(k.token)} size={28} /><div><b>Stocking #{String(k.id)} · ${usdc2(k.total)}</b><small>{k.closed ? "Closed · delivered" : now < k.closesAt ? `Closes in ${countdown(k.closesAt, now)}` : "Ready to close"} · {k.chippers.length} chipped in</small></div><button className="nk-btn" onClick={() => go({ k: "stocking", id: k.id })}>Open</button></li>)}</ul>
            </Card>
          )}
        </>
      )}
    </>
  );
}

function GiftList({ gifts, now, oc, onOpen }: { gifts: Gift[]; now: number; oc: Onchain; onOpen: (g: Gift) => void }) {
  return (
    <ul className="nk-items">
      {gifts.map((g) => (
        <li key={String(g.id)}>
          <Mark id={symOf(g.token)} size={28} />
          <div><b>{units(g.value || g.amount, decimalsOf(g.token), 4)} {symOf(g.token)}</b><small>{giftStatus(g, now)}{!g.opened && !g.refunded && g.unlockAt > now ? ` · opens in ${countdown(g.unlockAt, now)}` : ""}<Earned oc={oc} g={g} /></small></div>
          <button className="nk-btn" onClick={() => onOpen(g)}>Open</button>
        </li>
      ))}
    </ul>
  );
}

/** What a waiting gift has earned, from the chain: Aave interest for USDC, the B20 dividend multiplier for a stock. */
function Earned({ oc, g, bare }: { oc: Onchain; g: Gift; bare?: boolean }) {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => {
    if (g.opened || g.refunded) return;
    if (g.token.toLowerCase() === USDC.toLowerCase()) { setT(`+${usdcFine(interestEarned(g.value, g.amount))} interest`); return; }
    giftMultipliers(oc, g).then((m) => setT(m ? (bare ? fmtGain(dividendPercent(m.now, m.atGift)) : `${fmtGain(dividendPercent(m.now, m.atGift))} in dividends`) : null)).catch(() => setT(null));
  }, [oc, g, bare]);
  return t ? (bare ? <>{t}</> : <> · {t}</>) : bare ? <>–</> : null;
}

// ---------------------------------------------------------------- forms

const OPENS = [{ k: "1 week", s: 7 * 86400 }, { k: "1 month", s: 30 * 86400 }, { k: "3 months", s: 90 * 86400 }, { k: "1 year", s: 365 * 86400 }];
const DEADLINES = [{ k: "1 month", s: 30 * 86400 }, { k: "3 months", s: 90 * 86400 }, { k: "1 year", s: 365 * 86400 }];
const isFork = (w: Wallet) => !/mainnet\.base|base\.org/.test(w.cfg.rpcUrl);

function AssetPick({ w, sym, setSym, label = "Gift" }: { w: Wallet; sym: string; setSym: (s: string) => void; label?: string }) {
  return (
    <div className="nk-chips" role="radiogroup" aria-label={label}>
      {["USDC", ...STOCKS.slice(0, 7).map((s) => s.sym)].map((s) => <button key={s} role="radio" aria-checked={sym === s} onClick={() => setSym(s)}><Mark id={s} size={20} />{s}</button>)}
      {w.hold && <span className="nk-fine" style={{ alignSelf: "center" }}>You hold {sym === "USDC" ? `${usdc2(w.hold.usdc)} USDC` : `${units(w.hold.stocks.find((x) => x.sym === sym)?.balance ?? 0n, 8)} ${sym}`}</span>}
    </div>
  );
}
const tokenOf = (sym: string) => (sym === "USDC" ? USDC : STOCKS.find((s) => s.sym === sym)!.token);
const parse = (t: string, dec: number) => (/^\d+(\.\d+)?$/.test(t) ? BigInt(Math.round(Number(t) * 10 ** Math.min(dec, 8))) * 10n ** BigInt(Math.max(0, dec - 8)) : 0n);
const balOf = (w: Wallet, sym: string) => (!w.hold ? null : sym === "USDC" ? w.hold.usdc : w.hold.stocks.find((x) => x.sym === sym)?.balance ?? 0n);

function Made({ w, title, amount, sub, url, hash, art }: { w: Wallet; title: string; amount: string; sub: string; url: string; hash: Hex; art: keyof typeof ART }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <section className="nk-ghero"><Art n={art} alt="" /><span className="nk-tag">{title}</span><b>{amount}</b><p>{sub}</p></section>
      <Card title="Share the link" sub="Whoever has this link can claim it. Unclaimed by the deadline, it comes back to you.">
        <div className="nk-pad">
          <div className="nk-qrwrap"><QR text={url} size={196} /></div>
          <p className="nk-link" style={{ marginTop: 10 }}>{url}</p>
          <button className="nk-cta" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true))}>{copied ? "Link copied" : "Copy link"}</button>
          <p className="nk-fine">Gift tx <TxLink hash={hash} cfg={w.cfg} /> · the link's key stays in this browser too.</p>
        </div>
      </Card>
    </>
  );
}

function NewTimeLock({ w, oc }: { w: Wallet; oc: Onchain; go: (v: View) => void }) {
  const now = useChainNow(oc);
  const [sym, setSym] = useState("USDC");
  const [amt, setAmt] = useState("");
  const [opens, setOpens] = useState(OPENS[1].s);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: bigint; key: Hex; hash: Hex; amount: bigint; unlockAt: number } | null>(null);
  const dec = decimalsOf(tokenOf(sym)), amount = parse(amt, dec), bal = balOf(w, sym);
  if (made) return <Made w={w} art="timelock" title="Gift ready" amount={`${units(made.amount, dec, 6)} ${sym}`} sub={`Opens ${day(made.unlockAt)} · ${sym === "USDC" ? "earns Aave interest while it waits" : "keeps its dividends"}`} url={shareUrl(`gift/${made.id}?k=${made.key}`)} hash={made.hash} />;
  const create = async () => {
    setBusy(true); setErr(null);
    try { const unlockAt = now + opens; const r = await giftTimeLock(oc, { token: tokenOf(sym), amount, unlockAt, claimBy: unlockAt + 30 * 86400 }); setMade({ ...r, amount, unlockAt }); w.refresh(); }
    catch (e) { setErr(msgOf(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Time-lock gift" sub="A stock or USDC that opens on a date. USDC earns Aave V3 interest on Base while it waits." pill={<span className="nk-pill">Base{isFork(w) ? " · fork" : ""}</span>}>
      <div className="nk-pad">
        <AssetPick w={w} sym={sym} setSym={setSym} />
        <div className="nk-box" style={{ marginTop: 12 }}><label htmlFor="tl-amt">Amount</label><div className="nk-row"><input id="tl-amt" inputMode="decimal" placeholder={sym === "USDC" ? "25.00" : "0.1"} value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="nk-unit"><Mark id={sym} size={22} />{sym}</span></div></div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Opens in</span>
        <div className="nk-chips">{OPENS.map((o) => <button key={o.k} aria-pressed={opens === o.s} onClick={() => setOpens(o.s)}>{o.k}</button>)}</div>
        <dl className="nk-rows"><dt>Opens</dt><dd>{day(now + opens)}</dd><dt>Claim by</dt><dd>{day(now + opens + 30 * 86400)}</dd><dt>While it waits</dt><dd>{sym === "USDC" ? "Earns Aave interest (variable)" : "Dividends reinvested by the stock"}</dd></dl>
        <button className="nk-cta kaki" disabled={!amount || busy || (bal !== null && amount > bal)} onClick={create}>{busy ? <><Spin /> Locking…</> : bal !== null && amount > bal ? `Not enough ${sym}` : amount ? `Lock ${units(amount, dec, 6)} ${sym}` : "Enter an amount"}</button>
        {err && <div className="nk-err" role="alert">{err}</div>}
      </div>
    </Card>
  );
}

function NewMarketLock({ w, oc }: { w: Wallet; oc: Onchain; go: (v: View) => void }) {
  const now = useChainNow(oc);
  const [sym, setSym] = useState("NVDA");
  const [watch, setWatch] = useState("NVDA");
  const [above, setAbove] = useState(true);
  const [amt, setAmt] = useState("");
  const [line, setLine] = useState("");
  const [deadline, setDeadline] = useState(DEADLINES[1].s);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: bigint; key: Hex; hash: Hex; amount: bigint; cond: string } | null>(null);
  const price8 = w.hold?.stocks.find((x) => x.sym === watch)?.price8 ?? null;
  useEffect(() => { if (price8 && !line) setLine(((Number(price8) / 1e8) * (above ? 1.1 : 0.9)).toFixed(2)); }, [price8]); // eslint-disable-line react-hooks/exhaustive-deps
  const dec = decimalsOf(tokenOf(sym)), amount = parse(amt, dec), bal = balOf(w, sym);
  const threshold8 = /^\d+(\.\d+)?$/.test(line) ? BigInt(Math.round(Number(line) * 1e8)) : 0n;
  const cond = `${watch} ${above ? "≥" : "≤"} $${Number(line || 0).toFixed(2)}`;
  if (made) return <Made w={w} art="market" title="Gift ready" amount={`${units(made.amount, dec, 6)} ${sym}`} sub={`Opens only when ${made.cond} on the Chainlink feed`} url={shareUrl(`gift/${made.id}?k=${made.key}`)} hash={made.hash} />;
  const create = async () => {
    setBusy(true); setErr(null);
    try { const r = await giftMarketLock(oc, { token: tokenOf(sym), amount, asset: tokenOf(watch), above, thresholdUsd8: threshold8, claimBy: now + deadline }); setMade({ ...r, amount, cond }); w.refresh(); }
    catch (e) { setErr(msgOf(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Market-lock gift" sub="Opens only when a stock reaches your price on the live Chainlink feed. A stale or paused feed never opens it." pill={<span className="nk-pill">Base{isFork(w) ? " · fork" : ""}</span>}>
      <div className="nk-pad">
        <AssetPick w={w} sym={sym} setSym={setSym} />
        <div className="nk-box" style={{ marginTop: 12 }}><label htmlFor="ml-amt">Amount</label><div className="nk-row"><input id="ml-amt" inputMode="decimal" placeholder={sym === "USDC" ? "25.00" : "0.1"} value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="nk-unit"><Mark id={sym} size={22} />{sym}</span></div></div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Opens when</span>
        <div className="nk-chips" role="radiogroup" aria-label="Stock to watch">{STOCKS.slice(0, 7).map((s) => <button key={s.sym} role="radio" aria-checked={watch === s.sym} onClick={() => { setWatch(s.sym); setLine(""); }}><Mark id={s.sym} size={20} />{s.sym}</button>)}</div>
        <div className="nk-chips"><button aria-pressed={above} onClick={() => { setAbove(true); setLine(""); }}>Rises to</button><button aria-pressed={!above} onClick={() => { setAbove(false); setLine(""); }}>Drops to</button></div>
        <div className="nk-box" style={{ marginTop: 12 }}><label htmlFor="ml-line">Price line (USD) <span>{watch} now ${price8 ? (Number(price8) / 1e8).toFixed(2) : "…"} (Chainlink)</span></label><div className="nk-row"><input id="ml-line" inputMode="decimal" value={line} onChange={(e) => setLine(e.target.value.replace(/[^0-9.]/g, ""))} /></div><div className="nk-sub"><span>{price8 && threshold8 ? `${distancePercent(price8, threshold8, above).toFixed(2)}% to go` : ""}</span><span>Frozen or paused feed: never opens</span></div></div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Back to you if unopened after</span>
        <div className="nk-chips">{DEADLINES.map((d) => <button key={d.k} aria-pressed={deadline === d.s} onClick={() => setDeadline(d.s)}>{d.k}</button>)}</div>
        <button className="nk-cta kaki" disabled={!amount || !threshold8 || busy || (bal !== null && amount > bal)} onClick={create}>{busy ? <><Spin /> Locking…</> : bal !== null && amount > bal ? `Not enough ${sym}` : amount ? `Lock ${units(amount, dec, 6)} ${sym} · ${cond}` : "Enter an amount"}</button>
        {err && <div className="nk-err" role="alert">{err}</div>}
      </div>
    </Card>
  );
}

function NewCircle({ w, oc, go }: { w: Wallet; oc: Onchain; go: (v: View) => void }) {
  const now = useChainNow(oc);
  const fork = isFork(w);
  const JOIN = [...(fork ? [{ k: "5 min · fork test", s: 300 }] : []), { k: "1 day", s: 86400 }, { k: "3 days", s: 3 * 86400 }, { k: "1 week", s: 7 * 86400 }];
  const REVEAL = [...(fork ? [{ k: "+5 min · fork test", s: 300 }] : []), { k: "+1 day", s: 86400 }, { k: "+3 days", s: 3 * 86400 }, { k: "+1 week", s: 7 * 86400 }];
  const [budget, setBudget] = useState("20");
  const [join, setJoin] = useState(JOIN[fork ? 2 : 1].s);
  const [reveal, setReveal] = useState(REVEAL[fork ? 2 : 1].s);
  const [orgPays, setOrgPays] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const b = parse(budget, 6);
  const create = async () => {
    setBusy(true); setErr(null);
    try { const r = await createCircle(oc, { budget: b, joinUntil: now + join, revealAt: now + join + reveal, organiserPays: orgPays }); w.refresh(); go({ k: "circle", id: r.id, key: r.invite }); }
    catch (e) { setErr(msgOf(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Secret Santa" sub="One invite link for the whole circle. The draw is fixed by a seed committed now; picks stay sealed until reveal day." pill={<span className="nk-pill">Base{fork ? " · fork" : ""}</span>}>
      <div className="nk-pad">
        <div className="nk-box"><label htmlFor="c-b">Budget per person</label><div className="nk-row"><input id="c-b" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="nk-unit"><Mark id="USDC" size={22} />USDC</span></div></div>
        <div style={{ marginTop: 10 }}><Toggle on={orgPays} onChange={setOrgPays} title="Organiser pays" hint="You fund every budget; members join free" label="Organiser pays" /></div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Joining closes in</span>
        <div className="nk-chips">{JOIN.map((o) => <button key={o.k} aria-pressed={join === o.s} onClick={() => setJoin(o.s)}>{o.k}</button>)}</div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Unwrap day</span>
        <div className="nk-chips">{REVEAL.map((o) => <button key={o.k} aria-pressed={reveal === o.s} onClick={() => setReveal(o.s)}>{o.k}</button>)}</div>
        <dl className="nk-rows"><dt>Joining closes</dt><dd>{day(now + join)}</dd><dt>Everyone unwraps</dt><dd>{day(now + join + reveal)}</dd><dt>Each member pays</dt><dd>{orgPays ? "nothing (you fund it)" : `${usdc2(b)} USDC`}</dd></dl>
        <button className="nk-cta kaki" disabled={!b || busy} onClick={create}>{busy ? <><Spin /> Creating…</> : "Create circle"}</button>
        {err && <div className="nk-err" role="alert">{err}</div>}
      </div>
    </Card>
  );
}

function NewStocking({ w, oc, go }: { w: Wallet; oc: Onchain; go: (v: View) => void }) {
  const now = useChainNow(oc);
  const fork = isFork(w);
  const CLOSES = [...(fork ? [{ k: "5 min · fork test", s: 300 }] : []), { k: "3 days", s: 3 * 86400 }, { k: "1 week", s: 7 * 86400 }, { k: "2 weeks", s: 14 * 86400 }];
  const [to, setTo] = useState("");
  const [buy, setBuy] = useState("NVDA");
  const [closes, setCloses] = useState(CLOSES[fork ? 2 : 1].s);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = /^0x[0-9a-fA-F]{40}$/.test(to.trim());
  const create = async () => {
    setBusy(true); setErr(null);
    try { const r = await createStocking(oc, { recipient: to.trim() as Address, token: tokenOf(buy), closesAt: now + closes }); w.refresh(); go({ k: "stocking", id: r.id }); }
    catch (e) { setErr(msgOf(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Group stocking" sub="Friends chip in USDC; when it closes, the pot buys a stock for one person." pill={<span className="nk-pill">Base{fork ? " · fork" : ""}</span>}>
      <div className="nk-pad">
        <div className="nk-box"><label htmlFor="s-to">For (Base address)</label><div className="nk-row"><input id="s-to" style={{ fontSize: 16, fontFamily: "var(--nk-mono)" }} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" /></div></div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>The pot buys</span>
        <AssetPick w={w} sym={buy} setSym={setBuy} label="The pot buys" />
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Closes in</span>
        <div className="nk-chips">{CLOSES.map((c) => <button key={c.k} aria-pressed={closes === c.s} onClick={() => setCloses(c.s)}>{c.k}</button>)}</div>
        <button className="nk-cta kaki" disabled={!ok || busy} onClick={create}>{busy ? <><Spin /> Opening…</> : ok ? "Open the stocking" : "Enter who it's for"}</button>
        {err && <div className="nk-err" role="alert">{err}</div>}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- details

function useRun(w: Wallet, reload: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ t: string; tx?: Hex; bad?: boolean } | null>(null);
  const run = async (label: string, f: () => Promise<Hex>, after?: (h: Hex) => Promise<void> | void) => {
    setBusy(label); setNote(null);
    try { const h = await f(); setNote({ t: label, tx: h }); w.refresh(); reload(); if (after) await after(h); } catch (e) { setNote({ t: msgOf(e), bad: true }); } finally { setBusy(null); }
  };
  const Note = () => (note ? note.bad ? <div className="nk-err" role="alert">{note.t}</div> : <div className="nk-note" role="status">{note.t} · <TxLink hash={note.tx} cfg={w.cfg} /></div> : null);
  return { busy, run, Note };
}

function Unwrap({ amount, sub, tx, w, onDone }: { amount: string; sub: string; tx: Hex; w: Wallet; onDone: () => void }) {
  return (
    <div className="nk-unwrap" role="dialog" aria-modal="true" aria-label="Unwrapped">
      <div><img src="/art/gifts/gift-box.webp" alt="A wrapped gift box opening" /><small>Unwrapped</small><b>{amount}</b><p>{sub}</p><p className="mono" style={{ fontSize: 12 }}>Tx <TxLink hash={tx} cfg={w.cfg} /></p><button className="nk-cta" onClick={onDone}>Done</button></div>
    </div>
  );
}

function GiftView({ w, oc, id, linkKey }: { w: Wallet; oc: Onchain; id: bigint; linkKey: Hex | null }) {
  const now = useChainNow(oc);
  const [g, setG] = useState<Gift | null>(null);
  const [lock, setLock] = useState<MarketLock | null>(null);
  const [cond, setCond] = useState<string | null>(null);
  const [key, setKey] = useState<Hex | null>(linkKey);
  const [err, setErr] = useState<string | null>(null);
  const [asUsdc, setAsUsdc] = useState(false);
  const [shown, setShown] = useState<{ amount: string; tx: Hex } | null>(null);
  const load = useCallback(() => {
    Promise.all([readGift(oc, id), marketLockOf(oc, id)]).then(async ([x, l]) => { setG(x); setLock(l); if (l) setCond(await marketCondition(oc, id)); if (!linkKey) setKey((await giftKey(id)) as Hex | null); setErr(null); }).catch((e) => setErr(msgOf(e)));
  }, [oc, id, linkKey]);
  useEffect(() => { load(); }, [load, w.tick]);
  const { busy, run, Note } = useRun(w, load);
  if (err) return <div className="nk-err" role="alert">{err}</div>;
  if (!g) return <Skel rows={3} />;
  const sym = symOf(g.token), dec = decimalsOf(g.token);
  const mine = g.recipient.toLowerCase() === oc.address.toLowerCase();
  const giver = g.giver.toLowerCase() === oc.address.toLowerCase();
  const unclaimed = g.recipient === ZERO;
  const isUsdc = g.token.toLowerCase() === USDC.toLowerCase();
  const openable = mine && !g.opened && !g.refunded && (lock ? cond === "met" : now >= g.unlockAt);
  const url = key ? shareUrl(`gift/${g.id}?k=${key}`) : null;
  // Taking a stock gift as USDC: at least the Chainlink value less 3% (the maker's spread), like the phone app.
  const price8 = w.hold?.stocks.find((x) => x.token.toLowerCase() === g.token.toLowerCase())?.price8 ?? null;
  const usdcFloor = price8 ? ((g.amount * price8) / 10n ** 10n * 97n) / 100n : 0n;
  return (
    <>
      <section className="nk-ghero">
        <Art n={lock ? "market" : "timelock"} alt="" />
        <span className="nk-tag">Gift #{String(g.id)} · {lock ? "market-lock" : "time-lock"}</span>
        <b>{units(g.value || g.amount, dec, 6)} {sym}</b>
        <p>{giftStatus(g, now)}{lock ? ` · opens when ${symOf(lock.asset)} ${lock.above ? "≥" : "≤"} $${(Number(lock.thresholdUsd8) / 1e8).toFixed(2)}` : ` · opens ${day(g.unlockAt)}`}</p>
        <div className="nk-split"><div><small>{isUsdc ? "Interest earned · variable" : "Dividends reinvested"}</small><span>{isUsdc ? `+${usdcFine(interestEarned(g.value, g.amount))} USDC` : <Earned oc={oc} g={g} bare />}</span></div><div><small>{lock ? "Market condition" : "Opens in"}</small><span>{lock ? (cond === "met" ? "Met" : cond === "frozen" ? "Feed frozen: can't open" : "Not met yet") : g.unlockAt > now ? countdown(g.unlockAt, now) : "now"}</span></div></div>
      </section>
      <Card title="Details">
        <div className="nk-pad">
          <dl className="nk-rows">
            <dt>From</dt><dd className="mono">{giver ? "You" : shortHex(g.giver, 6)}</dd>
            <dt>For</dt><dd>{unclaimed ? "whoever has the link" : mine ? "You" : shortHex(g.recipient, 6)}</dd>
            {!lock && <><dt>Opens</dt><dd>{day(g.unlockAt)}</dd></>}
            <dt>{lock ? "Deadline" : "Claim by"}</dt><dd>{day(g.claimBy)}</dd>
          </dl>
          {unclaimed && key && !giver && now <= g.claimBy && <button className="nk-cta kaki" disabled={!!busy} onClick={() => run("Claimed", () => claimGift(oc, g.id, key))}>{busy === "Claimed" ? <><Spin /> Claiming…</> : "Claim this gift"}</button>}
          {unclaimed && !key && !giver && <div className="nk-note">Open the full gift link you were sent: it carries the claim key.</div>}
          {openable && (
            <>
              {!isUsdc && <div style={{ marginTop: 10 }}><Toggle on={asUsdc} onChange={setAsUsdc} title="Take it as USDC" hint="The stock is sold to a 1inch Aqua maker at the Chainlink price" label="Take it as USDC" /></div>}
              <button className="nk-cta kaki" disabled={!!busy || (asUsdc && !usdcFloor)} onClick={() => run("Opened", () => openGift(oc, g.id, asUsdc, asUsdc ? usdcFloor : 0n), (h) => setShown({ amount: asUsdc ? "USDC" : `${units(g.value || g.amount, dec, 6)} ${sym}`, tx: h }))}>{busy === "Opened" ? <><Spin /> Opening…</> : "Open the gift"}</button>
            </>
          )}
          {giver && unclaimed && !g.refunded && (now > g.claimBy ? <button className="nk-cta soft" disabled={!!busy} onClick={() => run("Returned", () => refundUnclaimed(oc, g.id))}>Take it back</button> : <p className="nk-fine">Unclaimed by {day(g.claimBy)}, it returns to you.</p>)}
          <Note />
        </div>
      </Card>
      {giver && url && unclaimed && <Card title="Share the link" sub="Whoever has this link can claim it."><div className="nk-pad"><div className="nk-qrwrap"><QR text={url} size={180} /></div><p className="nk-link" style={{ marginTop: 10 }}>{url}</p></div></Card>}
      {shown && <Unwrap w={w} amount={shown.amount} sub="Your gift, opened on Base" tx={shown.tx} onDone={() => setShown(null)} />}
    </>
  );
}

function CircleView({ w, oc, id, invite: inviteParam }: { w: Wallet; oc: Onchain; id: bigint; invite: Hex | null }) {
  const now = useChainNow(oc);
  const [c, setC] = useState<Circle | null>(null);
  const [m, setM] = useState<Member | null>(null);
  const [members, setMembers] = useState<Record<string, Member>>({});
  const [giftee, setGiftee] = useState<Address | null>(null);
  const [invite, setInvite] = useState<Hex | null>(inviteParam);
  const [sealed, setSealed] = useState<Address | null>(null);
  const [pick, setPick] = useState<Address>(USDC);
  const [got, setGot] = useState<Delivery[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<{ amount: string; sub: string; tx: Hex } | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(async () => {
    try {
      const x = await readCircle(oc, id);
      setC(x);
      setM(await readMember(oc, id, oc.address));
      setMembers(Object.fromEntries(await Promise.all(x.members.map(async (a) => [a.toLowerCase(), await readMember(oc, id, a)] as const))));
      setGiftee(x.state === "Drawn" || x.state === "Unwrapped" ? await gifteeOf(oc, id, oc.address).catch(() => null) : null);
      setGot(x.state === "Unwrapped" ? await deliveries(oc, id) : null);
      const sec = await circleSecrets(id);
      if (sec.invite) setInvite((v) => v ?? (sec.invite as Hex));
      setSealed((await myPick(id, oc.address))?.token ?? null);
      setErr(null);
    } catch (e) { setErr(msgOf(e)); }
  }, [oc, id]);
  useEffect(() => { load(); }, [load, w.tick]);
  const { busy, run, Note } = useRun(w, load);
  const me = oc.address.toLowerCase();
  const who = (a: string) => (a.toLowerCase() === me ? "You" : shortHex(a, 6));
  if (err) return <div className="nk-err" role="alert">{err}</div>;
  if (!c) return <Skel rows={3} />;
  const n = c.members.length;
  const organiser = c.organiser.toLowerCase() === me;
  const revealed = Object.values(members).filter((x) => x.picked).length;
  const hasSealed = !!m && m.pickHash !== ZERO_HASH;
  const link = invite ? shareUrl(`circle/${c.id}?k=${invite}`) : null;
  const steps: [string, boolean, string][] = [["Join", true, day(c.joinUntil)], ["Draw", c.state !== "Open", ""], ["Pick", c.state === "Unwrapped" || (c.state === "Drawn" && now >= c.revealAt), day(c.revealAt)], ["Unwrap", c.state === "Unwrapped", ""]];
  const celebrate = async (h: Hex) => {
    const d = await deliveries(oc, id); setGot(d);
    const mine = d.find((x) => x.giftee.toLowerCase() === me);
    setShown({ amount: mine ? `${units(mine.amount, decimalsOf(mine.token), 4)} ${symOf(mine.token)}` : `${d.length} gifts`, sub: mine ? `from your Santa, ${who(mine.santa)}` : "delivered to everyone in the circle", tx: h });
  };
  return (
    <>
      <section className="nk-ghero">
        <Art n="circle" alt="" />
        <span className="nk-tag">{c.state === "Open" ? "Joining" : c.state === "Drawn" ? (now < c.revealAt ? "Drawn · picking" : "Reveal day") : "Unwrapped"}</span>
        <b>${usdc2(c.budget)}</b>
        <p>Secret Santa #{String(c.id)} · per gift · {n} {n === 1 ? "member" : "members"} · {c.organiserPays ? "organiser pays" : "each pays"}</p>
        <ol className="nk-steps4">{steps.map(([k, on, d]) => <li key={k} data-on={on}><i /><span>{k}</span>{d && <small style={{ display: "block", opacity: .7 }}>{d}</small>}</li>)}</ol>
      </section>
      {giftee && <div className="nk-santa"><img src="/art/gifts/gift-box.webp" alt="" /><div><small>You're Santa for</small><b>{who(giftee)}</b><span className="mono nk-fine" style={{ margin: 0 }}>{shortHex(giftee, 6)}</span></div></div>}
      <Card title="Your part">
        <div className="nk-pad">
          {c.state === "Open" && !m?.joined && (invite ? (
            <>
              <p className="nk-fine"><b>You're invited.</b> Join before {day(c.joinUntil)}; names are drawn on Base after that, and each member sees only the person they gift.</p>
              {!c.organiserPays && w.hold && w.hold.usdc < c.budget && isFork(w) && <button className="nk-cta soft" disabled={!!busy} onClick={() => run("Test USDC received", () => api.faucet(oc.address).then((r) => (r.usdcTx ?? (r.hashes ?? []).slice(-1)[0]) as Hex))}>Get test USDC (fork faucet)</button>}
              <button className="nk-cta kaki" disabled={!!busy || now > c.joinUntil || (!c.organiserPays && !!w.hold && w.hold.usdc < c.budget)} onClick={() => run("Joined", () => joinCircle(oc, c, invite))}>{busy === "Joined" ? <><Spin /> Joining…</> : now > c.joinUntil ? "Joining has closed" : !c.organiserPays && w.hold && w.hold.usdc < c.budget ? `You need ${usdc2(c.budget)} USDC to join` : c.organiserPays ? "Join the circle" : `Join · pay ${usdc2(c.budget)} USDC`}</button>
            </>
          ) : <div className="nk-note">Open the full invite link you were sent: it carries the invite key.</div>)}
          {c.state === "Open" && m?.joined && <p className="nk-fine">You're in. Names are drawn after joining closes ({now <= c.joinUntil ? `in ${countdown(c.joinUntil, now)}` : "now"}).</p>}
          {organiser && c.state === "Open" && <button className="nk-cta" disabled={!!busy || now <= c.joinUntil || n < 3} onClick={() => run("Drawn", () => drawCircle(oc, c))}>{busy === "Drawn" ? <><Spin /> Drawing…</> : now <= c.joinUntil ? `Draw after joining closes (${countdown(c.joinUntil, now)})` : n < 3 ? "Needs 3 members to draw" : c.organiserPays ? `Draw names · fund ${usdc2(c.budget * BigInt(n))} USDC` : "Draw names"}</button>}
          {m?.joined && c.state === "Drawn" && now < c.revealAt && (hasSealed ? <div className="nk-note">Your pick is sealed{sealed ? `: ${symOf(sealed)}` : ""} · hidden until {day(c.revealAt)}.</div> : (
            <>
              <span className="nk-tag">Seal your pick · the budget buys it on unwrap day</span>
              <div className="nk-chips" role="radiogroup" aria-label="Your pick">{PICKS.map((p) => <button key={p.sym} role="radio" aria-checked={pick === p.token} onClick={() => setPick(p.token)}><Mark id={p.sym} size={20} />{p.sym}</button>)}</div>
              <button className="nk-cta kaki" disabled={!!busy} onClick={() => run("Sealed", () => commitPick(oc, c.id, pick))}>{busy === "Sealed" ? <><Spin /> Sealing…</> : `Seal ${symOf(pick)}`}</button>
            </>
          ))}
          {c.state === "Drawn" && now < c.revealAt && <button className="nk-cta soft" disabled>Unwrap in {countdown(c.revealAt, now)}</button>}
          {c.state === "Drawn" && now >= c.revealAt && (
            <>
              <p className="nk-fine"><b>Unwrap together</b> · {revealed} of {n} revealed. Picks not revealed arrive as USDC.</p>
              {m?.joined && hasSealed && !m.picked && <button className="nk-cta soft" disabled={!!busy || !sealed} onClick={() => run("Revealed", () => revealPick(oc, c.id))}>{sealed ? `Reveal my pick (${symOf(sealed)})` : "This browser doesn't hold this wallet's pick"}</button>}
              <button className="nk-cta kaki" disabled={!!busy} onClick={() => run("Unwrapped", () => unwrapCircle(oc, c.id), celebrate)}>{busy === "Unwrapped" ? <><Spin /> Unwrapping…</> : "Unwrap everyone's gifts"}</button>
            </>
          )}
          {m?.joined && c.state !== "Unwrapped" && <div style={{ marginTop: 10 }}><Toggle on={m.wantsUsdc} onChange={(v) => run("USDC preference saved", () => setWantsUsdc(oc, c.id, v))} title="Receive USDC instead" hint="Whatever your Santa picks" label="Receive USDC instead" /></div>}
          <Note />
        </div>
      </Card>
      {c.state === "Open" && link && <Card title="Invite" sub={`Anyone with the link can join until ${day(c.joinUntil)}`}><div className="nk-pad"><div className="nk-qrwrap"><QR text={link} size={180} /></div><p className="nk-link" style={{ marginTop: 10 }}>{link}</p><button className="nk-cta soft" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? "Invite link copied" : "Copy invite link"}</button></div></Card>}
      {got && got.length > 0 && <Card title="Who got what"><ul className="nk-items">{got.map((d) => <li key={d.giftee}><Mark id={symOf(d.token)} size={28} /><div><b>{who(d.giftee)} got {units(d.amount, decimalsOf(d.token), 4)} {symOf(d.token)}</b><small>from {who(d.santa)} · <TxLink hash={d.tx} cfg={w.cfg} /></small></div></li>)}</ul></Card>}
      <Card title="Members">{!n ? <Empty title="No members yet" /> : <ul className="nk-items">{c.members.map((a) => { const x = members[a.toLowerCase()]; return <li key={a}><span className="nk-ava" aria-hidden /><div><b>{who(a)}{a.toLowerCase() === c.organiser.toLowerCase() ? " · organiser" : ""}</b><small>{x?.picked ? "pick revealed" : x && x.pickHash !== ZERO_HASH ? "pick sealed" : "joined"}{x?.wantsUsdc ? " · wants USDC" : ""}</small></div></li>; })}</ul>}</Card>
      {shown && <Unwrap w={w} amount={shown.amount} sub={shown.sub} tx={shown.tx} onDone={() => setShown(null)} />}
    </>
  );
}

function StockingView({ w, oc, id }: { w: Wallet; oc: Onchain; id: bigint }) {
  const now = useChainNow(oc);
  const [k, setK] = useState<Stocking | null>(null);
  const [chips, setChips] = useState<{ from: Address; amount: bigint; tx: Hex }[] | null>(null);
  const [result, setResult] = useState<{ token: Address; amount: bigint; total: bigint; tx: Hex } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [amt, setAmt] = useState("10");
  const [shown, setShown] = useState<{ amount: string; tx: Hex } | null>(null);
  const load = useCallback(() => {
    Promise.all([readStocking(oc, id), stockingChips(oc, id), stockingResult(oc, id)]).then(([a, b, r]) => { setK(a); setChips(b); setResult(r); setErr(null); }).catch((e) => setErr(msgOf(e)));
  }, [oc, id]);
  useEffect(() => { load(); }, [load, w.tick]);
  const { busy, run, Note } = useRun(w, load);
  const me = oc.address.toLowerCase();
  const who = (a: string) => (a.toLowerCase() === me ? "You" : shortHex(a, 6));
  const amount = parse(amt, 6);
  if (err) return <div className="nk-err" role="alert">{err}</div>;
  if (!k) return <Skel rows={3} />;
  const open = !k.closed && now < k.closesAt;
  const recipient = k.recipient.toLowerCase() === me;
  return (
    <>
      <section className="nk-ghero">
        <Art n="stocking" alt="" />
        <span className="nk-tag">For {who(k.recipient)} · stocking #{String(k.id)}</span>
        <b>${usdc2(k.total)}</b>
        <p>{k.chippers.length} chipped in · buys {symOf(k.token)}{k.wantsUsdc ? " (recipient asked for USDC)" : ""}</p>
        <div className="nk-split"><div><small>{k.closed ? "Closed" : "Closes"}</small><span>{k.closed ? "Delivered" : now < k.closesAt ? `in ${countdown(k.closesAt, now)}` : "ready"}</span></div><div><small>Pot</small><span>{k.total > 0n ? `${usdc2(k.total)} USDC` : "empty"}</span></div></div>
      </section>
      {result && <div className="nk-note">Delivered {units(result.amount, decimalsOf(result.token), 4)} {symOf(result.token)} from a ${usdc2(result.total)} pot · <TxLink hash={result.tx} cfg={w.cfg} /></div>}
      <Card title={open ? "Chip in" : k.closed ? "Delivered" : "Close and deliver"}>
        <div className="nk-pad">
          {open && (
            <>
              <div className="nk-chips">{["5", "10", "25"].map((v) => <button key={v} aria-pressed={amt === v} onClick={() => setAmt(v)}>${v}</button>)}</div>
              <div className="nk-box" style={{ marginTop: 10 }}><label htmlFor="ci">USDC <span>{w.hold ? `You hold ${usdc2(w.hold.usdc)}` : ""}</span></label><div className="nk-row"><input id="ci" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} /></div></div>
              <button className="nk-cta kaki" disabled={!amount || !!busy || (!!w.hold && amount > w.hold.usdc)} onClick={() => run("Chipped in", () => chipIn(oc, k.id, amount))}>{busy === "Chipped in" ? <><Spin /> Chipping in…</> : `Chip in $${usdc2(amount)}`}</button>
            </>
          )}
          {!k.closed && now >= k.closesAt && <button className="nk-cta kaki" disabled={!!busy} onClick={() => run("Delivered", () => closeStocking(oc, k.id), async (h) => { const r = await stockingResult(oc, k.id); setShown({ amount: r ? `${units(r.amount, decimalsOf(r.token), 4)} ${symOf(r.token)}` : "Delivered", tx: h }); })}>{busy === "Delivered" ? <><Spin /> Buying and delivering…</> : "Close and deliver"}</button>}
          {recipient && !k.closed && <div style={{ marginTop: 10 }}><Toggle on={k.wantsUsdc} onChange={(v) => run("Saved", () => setStockingWantsUsdc(oc, k.id, v))} title="Take it as USDC" hint="Instead of the stock" label="Take it as USDC" /></div>}
          {k.closed && <p className="nk-fine">This stocking is closed.</p>}
          <Note />
        </div>
      </Card>
      <Card title="Chipped in">{!chips ? <Skel rows={2} /> : !chips.length ? <Empty title="Nobody yet" text="Share this page's link; anyone can chip in." /> : <ul className="nk-items">{chips.map((x) => <li key={x.tx + x.from}><span className="nk-ava" aria-hidden /><div><b>{who(x.from)}</b><small><TxLink hash={x.tx} cfg={w.cfg} /></small></div><b className="mono">${usdc2(x.amount)}</b></li>)}</ul>}</Card>
      {shown && <Unwrap w={w} amount={shown.amount} sub={`to ${who(k.recipient)}`} tx={shown.tx} onDone={() => setShown(null)} />}
    </>
  );
}

