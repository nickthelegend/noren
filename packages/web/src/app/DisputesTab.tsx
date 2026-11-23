/**
 * Disputes: every protected payment you made (NorenProtect on Base), its 48 h / 72 h timeline, a one-tap dispute
 * (only a hash of your evidence goes on-chain), settling by default once a window passes, and every protected
 * merchant's public terms, bond and record. The header totals are read from the chain for all buyers on this network.
 */
import { useCallback, useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { msgOf } from "../ui";
import { TxLink } from "../tx";
import { Mark } from "../logos";
import type { Wallet } from "./NorenApp";
import { Band, Card, Empty, Result, SetupCard, Skel, Spin, Track, shortHex } from "./kit";
import { USDC, decimalsOf, symOf } from "./gifts/onchain";
import { DISPUTE_REASONS, evidenceHash, openDispute, payProtected, protectTimeline, protectedPaymentsOf, resolveByDefault, type ProtectedPayment } from "./gifts/protect";
import { disputeStats, protectedMerchants, type DisputeStats, type ProtectedMerchant } from "./gifts/protectStats";
import { indexedDisputes } from "./gifts/protectIndex";
import { canDispute, canSettle, claimOf, statusLabel } from "./gifts/disputes";
import { disputeDays, fmtDays, median } from "./gifts/logic";
import { bps, countdown, duration, stamp, units, usdc2, useChainNow, useGiftsOnchain } from "./gifts/useChain";

const hashId = () => /^#\/app\/disputes\/(0x[0-9a-fA-F]{64})/.exec(location.hash)?.[1] as Hex | undefined;

export function DisputesTab({ w }: { w: Wallet }) {
  const oc = useGiftsOnchain(w);
  const protect = oc.credit?.protect as Address | null | undefined;
  const now = useChainNow(oc);
  const [view, setView] = useState<"mine" | "merchants">("mine");
  const [stats, setStats] = useState<DisputeStats | null>(null);
  const [mine, setMine] = useState<ProtectedPayment[] | null>(null);
  const [merchants, setMerchants] = useState<ProtectedMerchant[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Hex | null>(hashId() ?? null);

  // The server's index first (no cold chain reads); the chain itself right after this wallet's own transaction (the
  // index catches up within a few seconds) or when the server has no index.
  const fromChain = useCallback(() => Promise.all([disputeStats(oc.pub, protect!, USDC, oc.stocksFrom), protectedPaymentsOf(oc.pub, protect!, oc.address, oc.stocksFrom), protectedMerchants(oc.pub, protect!, USDC, oc.stocksFrom)])
    .then(([stats, mine, merchants]) => ({ stats, mine, merchants })), [oc, protect]);
  const load = useCallback((fresh = false) => {
    if (!protect) return;
    (fresh ? fromChain() : indexedDisputes(oc.address).catch(() => fromChain()))
      .then((r) => { setStats(r.stats); setMine(r.mine); setMerchants(r.merchants); setErr(null); })
      .catch((e) => setErr(msgOf(e)));
  }, [oc, protect, fromChain]);
  useEffect(() => { load(); }, [load, w.tick]);

  if (!protect) return <div className="nk-col"><SetupCard title="Buyer protection isn't on this stack" text="NorenProtect isn't in the Noren server's /config (credit.protect)." code="pnpm dev:all" /></div>;
  const med = stats ? median(disputeDays(stats.pairs)) : null;
  const sel = mine?.find((p) => p.id === open) ?? null;

  return (
    <div className="nk-col">
      <section className="nk-dhero" aria-label="Disputes on this network">
        <small className="nk-tag">NorenProtect · all buyers on {w.cfg.chainId === 8453 ? "Base" : "this chain"}</small>
        <div className="nk-dstats">
          <div><b>{stats ? fmtDays(med) : "…"}</b><span>Median dispute</span></div>
          <div><b>{stats ? stats.open : "…"}</b><span>Open now</span></div>
          <div><b>{stats ? `$${usdc2(stats.refundedUsdc)}` : "…"}</b><span>{stats ? `${stats.refunded} refunded to buyers` : "Refunded to buyers"}</span></div>
        </div>
        <div className="nk-vs"><span>Card dispute: about 100 days (a real bank's written estimate)</span><b>Noren: at most 5 days after you open one (48 h merchant + 72 h arbiter)</b></div>
      </section>
      {err && <div className="nk-err" role="alert">{err}</div>}
      <Band label="Show" value={view} options={["mine", "merchants"]} onChange={(v) => setView(v)} fmt={(v) => (v === "mine" ? "My payments" : "Merchants")} />

      {view === "mine" ? (
        !mine ? <Skel rows={3} /> : !mine.length ? (
          <div className="nk-empty nk-empty-art">
            <img src="/art/gifts/empty-disputes.webp" alt="A calm shield with a check mark" width={144} height={144} />
            <b>No protected payments yet</b>
            <p>Pay a merchant that offers Noren protection and it shows up here, refundable in days.</p>
            <button className="nk-btn ink" onClick={() => setView("merchants")}>See protected merchants</button>
          </div>
        ) : (
          <Card title="Protected payments" sub="Yours, read from Base">
            <ul className="nk-items">
              {mine.map((p) => {
                const st = statusLabel(p.state, p.bonded);
                return (
                  <li key={p.id} className={open === p.id ? "on" : ""}>
                    <Mark id={symOf(p.token)} size={28} />
                    <div><b>{units(p.amount, decimalsOf(p.token))} {symOf(p.token)} · {nameOf(p.merchant, w)}</b><small>{st.label}{p.deadline > now ? ` · ${p.state === "Held" ? "refundable for" : "due in"} ${countdown(p.deadline, now)}` : ""}</small></div>
                    <button className="nk-btn" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Close" : "Open"}</button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )
      ) : !merchants ? <Skel rows={3} /> : !merchants.length ? (
        <Empty title="No merchant has published protection terms" text="A merchant sets its dispute window, arbiter and penalty in Noren Merchant." />
      ) : merchants.map((m) => <MerchantCard key={m.merchant} m={m} w={w} protect={protect} onPaid={(id) => { setView("mine"); setOpen(id); load(true); }} />)}

      {view === "mine" && sel && <PaymentDetail key={sel.id} p={sel} w={w} protect={protect} now={now} onDone={() => load(true)} />}
    </div>
  );
}

const nameOf = (a: Address, w: Wallet) => {
  const demo = (w.oc.credit as { protectDemo?: { merchant: Address } | null } | null)?.protectDemo;
  return demo && demo.merchant.toLowerCase() === a.toLowerCase() ? "AI video app (test merchant)" : shortHex(a, 6);
};

function PaymentDetail({ p, w, protect, now, onDone }: { p: ProtectedPayment; w: Wallet; protect: Address; now: number; onDone: () => void }) {
  const oc = useGiftsOnchain(w);
  const [reason, setReason] = useState<number | null>(null);
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<{ t: string; tx?: Hex; bad?: boolean } | null>(null);
  const dec = decimalsOf(p.token), sym = symOf(p.token);
  // Before a dispute the contract's claim is 0; what the buyer could claim is the payment (pro rata for prepaid usage).
  // Only a dispute about unused prepaid credits (reason 2) is limited to the unused share (NorenProtect.openDispute).
  const claim = p.state === "Held" ? (reason === 2 ? claimOf(p.amount, p.usedUnits, p.totalUnits) : p.amount) : p.claim;
  const steps = protectTimeline(p, now);
  const mineToDispute = p.buyer.toLowerCase() === oc.address.toLowerCase() && canDispute(p, now);
  const run = async (label: string, f: () => Promise<Hex>) => {
    setBusy(label); setRes(null);
    try { const tx = await f(); setRes({ t: label, tx }); onDone(); w.refresh(); } catch (e) { setRes({ t: msgOf(e), bad: true }); } finally { setBusy(null); }
  };
  return (
    <Card title={`${units(p.amount, dec)} ${sym} to ${nameOf(p.merchant, w)}`} sub={`Paid ${stamp(p.paidAt)} · ${p.bonded ? "merchant paid now, bond locked" : "held in escrow"}`} pill={<span className={`nk-pill ${p.state === "Refunded" ? "ok" : p.state === "Disputed" || p.state === "Contested" ? "warn" : ""}`}>{statusLabel(p.state, p.bonded).label}</span>}>
      <div className="nk-pad">
        <Track steps={steps.map((s) => ({ k: s.label, on: s.done, d: s.at ? `${stamp(s.at)}${s.due && !s.done ? ` · in ${countdown(s.at, now)}` : ""}` : undefined }))} />
        <dl className="nk-rows">
          <dt>{p.state === "Held" ? "You could claim" : "Claim"}</dt><dd className="mono">{units(claim, dec)} {sym}</dd>
          <dt>Penalty if the merchant loses</dt><dd>{bps(p.penaltyBps)}</dd>
          <dt>Arbiter</dt><dd className="mono">{shortHex(p.arbiter, 6)}</dd>
          <dt>Payment id</dt><dd className="mono">{shortHex(p.id, 8)}</dd>
        </dl>
        {mineToDispute && (
          <div className="nk-box" style={{ marginTop: 12 }}>
            <span className="nk-l">Open a dispute</span>
            <div className="nk-chips" role="radiogroup" aria-label="Reason">
              {DISPUTE_REASONS.map((r, i) => <button key={r} role="radio" aria-checked={reason === i} onClick={() => setReason(i)}>{r}</button>)}
            </div>
            <textarea className="nk-textarea" aria-label="Evidence" placeholder="What happened (stays in this browser; only its hash goes on-chain)" value={evidence} onChange={(e) => setEvidence(e.target.value)} rows={3} />
            {evidence && <p className="nk-fine mono">on-chain: {shortHex(evidenceHash(evidence), 10)}</p>}
            <button className="nk-cta bad" disabled={reason === null || !!busy} onClick={() => run("Dispute opened", () => openDispute(oc.pub, oc.wallet, protect, p.id, reason!, evidence))}>
              {busy === "Dispute opened" ? <><Spin /> Opening the dispute…</> : reason === null ? "Pick a reason" : `Dispute · claim ${units(claim, dec)} ${sym}`}
            </button>
          </div>
        )}
        {canSettle(p, now) && (
          <button className="nk-cta kaki" disabled={!!busy} onClick={() => run("Settled", () => resolveByDefault(oc.pub, oc.wallet, protect, p.id))}>
            {busy === "Settled" ? <><Spin /> Settling…</> : p.state === "Disputed" ? "Settle: the merchant didn't answer" : "Settle: the arbiter didn't rule"}
          </button>
        )}
        {res && (res.bad ? <div className="nk-err" role="alert">{res.t}</div> : <div className="nk-note" role="status">{res.t} · <TxLink hash={res.tx} cfg={w.cfg} /></div>)}
      </div>
    </Card>
  );
}

function MerchantCard({ m, w, protect, onPaid }: { m: ProtectedMerchant; w: Wallet; protect: Address; onPaid: (id: Hex) => void }) {
  const oc = useGiftsOnchain(w);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ id?: Hex; tx?: Hex; err?: string } | null>(null);
  const r = m.record;
  const amt = /^\d+(\.\d{0,6})?$/.test(amount) ? BigInt(Math.round(Number(amount) * 1e6)) : 0n;
  const have = w.hold?.usdc ?? null;
  const pay = async () => {
    setBusy(true); setRes(null);
    try { const out = await payProtected(oc.pub, oc.wallet, protect, { merchant: m.merchant, token: USDC, amount: amt, ref: ("0x" + "0".repeat(64)) as Hex }); setRes(out); w.refresh(); onPaid(out.id); }
    catch (e) { setRes({ err: msgOf(e) }); } finally { setBusy(false); }
  };
  return (
    <Card title={nameOf(m.merchant, w)} sub={<span className="mono">{shortHex(m.merchant, 8)}</span>} pill={<span className="nk-pill ok">Protected</span>}>
      <div className="nk-pad">
        <dl className="nk-rows">
          <dt>Dispute window</dt><dd>{m.terms ? duration(m.terms.windowSeconds) : "–"}</dd>
          <dt>Merchant replies within</dt><dd>48 hours</dd>
          <dt>Arbiter rules within</dt><dd>72 hours</dd>
          <dt>Penalty if it loses</dt><dd>{m.terms ? bps(m.terms.penaltyBps) : "–"}</dd>
          <dt>Mode</dt><dd>{m.terms?.bondMode ? "Paid now, bond locked" : "Escrow"}</dd>
          <dt>Bond (USDC)</dt><dd className="mono">{usdc2(m.bond.staked)} staked · {usdc2(m.bond.free)} free · <span className={m.bond.slashed > 0n ? "bad" : ""}>{usdc2(m.bond.slashed)} slashed</span></dd>
          <dt>Record</dt><dd>{r.payments} payments · {r.disputes} disputes · {r.refundedByMerchant} refunded by it · {r.lostByDefault} lost by default · {r.lostByRuling} by ruling · {r.won} won</dd>
        </dl>
        <div className="nk-box" style={{ marginTop: 12 }}>
          <label htmlFor={`amt-${m.merchant}`}>Pay with protection <span>{have !== null ? `You hold ${usdc2(have)} USDC` : ""}</span></label>
          <div className="nk-row"><input id={`amt-${m.merchant}`} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="nk-unit"><Mark id="USDC" size={22} />USDC</span></div>
        </div>
        <button className="nk-cta kaki" disabled={!amt || busy || (have !== null && amt > have)} onClick={pay}>{busy ? <><Spin /> Paying…</> : have !== null && amt > have ? "Not enough USDC" : amt ? `Pay ${usdc2(amt)} USDC · protected` : "Enter an amount"}</button>
        {res?.err && <div className="nk-err" role="alert">{res.err}</div>}
        {res?.tx && <Result tone="good" tag="Paid, protected" title={`${usdc2(amt)} USDC to ${nameOf(m.merchant, w)}`} body="The merchant is paid now and its bond backs your refund. Open a dispute from My payments if nothing arrives." kv={[["Window", m.terms ? duration(m.terms.windowSeconds) : "–"], ["Payment", <span className="mono" key="id">{shortHex(res.id, 6)}</span>], ["Tx", <TxLink key="tx" hash={res.tx} cfg={w.cfg} />]]} />}
      </div>
    </Card>
  );
}
