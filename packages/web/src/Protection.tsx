/**
 * Noren Merchant · Protection: the store's NorenProtect terms, refund bond and public record, read from Base, and the
 * two actions behind them (publish terms, stake bond), signed on the server by the store's merchant account, the
 * address buyers pay with protection. Recent protected payments to the store come from NorenProtect's Paid events.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, http, type Address, type Hex, type PublicClient } from "viem";
import { api, short, usdc, type Config } from "./api";
import { isFork, msgOf } from "./ui";
import { toast } from "./kit";
import { TxLink } from "./tx";
import { creditOf, USDC } from "./onchain";
import { norenProtectAbi } from "./app/gifts/abi";
import { protectBond, protectRecord, protectTerms, protectedPayment, type ProtectRecord, type ProtectTerms, type ProtectedPayment } from "./app/gifts/protect";
import { statusLabel } from "./app/gifts/disputes";

const WINDOWS = [{ k: "3 days", s: 3 * 86400 }, { k: "7 days", s: 7 * 86400 }, { k: "14 days", s: 14 * 86400 }, { k: "30 days", s: 30 * 86400 }];
const PENALTIES = [0, 500, 1000, 2000];
type Bond = { staked: bigint; locked: bigint; free: bigint; slashed: bigint };

export function Protection({ cfg, token }: { cfg: Config; token: string }) {
  const credit = creditOf(cfg) as (ReturnType<typeof creditOf> & { protect?: Address | null; umaArbiter?: Address | null; stocksFromBlock?: string }) | null;
  const protect = credit?.protect ?? null;
  const pub = useMemo(() => (credit?.stocksRpc ? (createPublicClient({ transport: http(credit.stocksRpc) }) as PublicClient) : null), [credit?.stocksRpc]);
  const [terms, setTerms] = useState<ProtectTerms | null | undefined>(undefined);
  const [record, setRecord] = useState<ProtectRecord | null>(null);
  const [bond, setBond] = useState<Bond | null>(null);
  const [acctUsdc, setAcctUsdc] = useState<bigint | null>(null);
  const [recent, setRecent] = useState<ProtectedPayment[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!pub || !protect) return;
    const from = BigInt(credit?.stocksFromBlock ?? cfg.deployment.deploymentBlock ?? 0);
    Promise.all([
      protectTerms(pub, protect, cfg.merchant),
      protectRecord(pub, protect, cfg.merchant),
      protectBond(pub, protect, cfg.merchant, USDC),
      pub.readContract({ address: USDC, abi: [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const, functionName: "balanceOf", args: [cfg.merchant] }),
      pub.getContractEvents({ address: protect, abi: norenProtectAbi, eventName: "Paid", args: { merchant: cfg.merchant }, fromBlock: from } as never).then((logs) => Promise.all([...new Set((logs as unknown as { args: { id: Hex } }[]).map((l) => l.args.id))].reverse().slice(0, 8).map((id) => protectedPayment(pub, protect, id)))),
    ]).then(([t, r, b, u, p]) => { setTerms(t); setRecord(r); setBond(b as Bond); setAcctUsdc(u as bigint); setRecent(p); setErr(null); }).catch((e) => setErr(msgOf(e)));
  }, [pub, protect, cfg.merchant, credit?.stocksFromBlock, cfg.deployment.deploymentBlock]);
  useEffect(() => { load(); }, [load]);

  // terms form
  const [arbiter, setArbiter] = useState("");
  const [win, setWin] = useState(7 * 86400);
  const [penalty, setPenalty] = useState(1000);
  const [bondMode, setBondMode] = useState(true);
  useEffect(() => { if (terms) { setArbiter(terms.arbiter); setWin(terms.windowSeconds); setPenalty(terms.penaltyBps); setBondMode(terms.bondMode); } else if (terms === null && credit?.umaArbiter) setArbiter(credit.umaArbiter); }, [terms, credit?.umaArbiter]);
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<Hex | null>(null);
  const [amount, setAmount] = useState("500");
  const amt = /^\d+(\.\d{0,6})?$/.test(amount) ? BigInt(Math.round(Number(amount) * 1e6)) : 0n;
  const run = async (k: string, f: () => Promise<Hex>, ok: string) => { setBusy(k); setTx(null); try { const h = await f(); setTx(h); toast(ok); load(); } catch (e) { toast(msgOf(e), "err"); } finally { setBusy(null); } };

  if (!protect || !pub) return (<><Head /><section className="sd-panel narrow"><h2>Setup required</h2><p className="sd-help">NorenProtect isn't in this server's /config (credit.protect). Start the stack with <code>pnpm dev:all</code>.</p></section></>);
  const uma = credit?.umaArbiter && arbiter.toLowerCase() === credit.umaArbiter.toLowerCase();
  return (
    <>
      <Head />
      {err && <div className="sd-err" role="alert">{err}</div>}
      <div className="sd-kpis">
        <div className="sd-kpi"><small>Status</small><b>{terms === undefined ? "…" : terms ? "Protected" : "Not set up"}</b><span>{terms ? `${Math.round(terms.windowSeconds / 86400)}-day window · ${terms.penaltyBps / 100}% penalty` : "Publish terms to offer protection"}</span></div>
        <div className="sd-kpi"><small>Refund bond</small><b>{bond ? `${usdc(bond.staked)} USDC` : "…"}</b><span>{bond ? `${usdc(bond.free)} free · ${usdc(bond.locked)} backing payments` : ""}</span></div>
        <div className="sd-kpi"><small>Disputes</small><b>{record ? record.disputes : "…"}</b><span>{record ? `${record.payments} protected payments · ${record.refundedByMerchant} refunded by you` : ""}</span></div>
        <div className="sd-kpi"><small>Lost</small><b className={record && record.lostByDefault + record.lostByRuling > 0 ? "bad" : ""}>{record ? record.lostByDefault + record.lostByRuling : "…"}</b><span>{bond ? `${usdc(bond.slashed)} USDC slashed from the bond` : ""}</span></div>
      </div>
      <div className="sd-two">
        <section className="sd-panel">
          <h2>Terms</h2>
          <p className="sd-help">Buyers see these at checkout. They apply to payments made after you publish them.</p>
          <label className="sd-label" htmlFor="arb">Arbiter (rules a contested dispute within 72 hours)</label>
          <input id="arb" className="sd-input mono" value={arbiter} placeholder="0x… a person, a multisig or an arbiter contract" onChange={(e) => setArbiter(e.target.value.trim())} />
          <p className="sd-help">{uma ? "UMA's Optimistic Oracle V3 on Base, through Noren's adapter: anyone asserts the fair refund with UMA's USDC bond, and an undisputed assertion rules." : credit?.umaArbiter ? <>Or use <button className="sd-linkbtn" onClick={() => setArbiter(credit.umaArbiter!)}>UMA's Optimistic Oracle</button> on Base.</> : "Any address except your own."}</p>
          <span className="sd-label">Dispute window</span>
          <div className="sd-seg">{WINDOWS.map((o) => <button key={o.k} aria-pressed={win === o.s} onClick={() => setWin(o.s)}>{o.k}</button>)}</div>
          <span className="sd-label">Penalty if you lose (paid to the buyer from your bond)</span>
          <div className="sd-seg">{PENALTIES.map((p) => <button key={p} aria-pressed={penalty === p} onClick={() => setPenalty(p)}>{p / 100}%</button>)}</div>
          <span className="sd-label">How you're paid</span>
          <div className="sd-seg"><button aria-pressed={bondMode} onClick={() => setBondMode(true)}>Now, against a bond</button><button aria-pressed={!bondMode} onClick={() => setBondMode(false)}>After the window (escrow)</button></div>
          <button className="sd-btn primary" style={{ marginTop: 16 }} disabled={!token || !!busy || !/^0x[0-9a-fA-F]{40}$/.test(arbiter)} onClick={() => run("terms", () => api.setProtectTerms(cfg.merchant, { arbiter, windowSeconds: win, penaltyBps: penalty, bondMode }, token).then((r) => r.tx), "Protection terms published on Base")}>{busy === "terms" ? "Publishing…" : terms ? "Update terms" : "Publish terms"}</button>
        </section>
        <section className="sd-panel">
          <h2>Refund bond</h2>
          <p className="sd-help">In bond mode you're paid at once and your bond backs each refund until its window closes. A lost dispute is paid from it.</p>
          <dl className="sd-dl">
            <dt>Staked</dt><dd className="mono">{bond ? usdc(bond.staked) : "…"} USDC</dd>
            <dt>Free</dt><dd className="mono">{bond ? usdc(bond.free) : "…"} USDC</dd>
            <dt>Backing open payments</dt><dd className="mono">{bond ? usdc(bond.locked) : "…"} USDC</dd>
            <dt>Slashed</dt><dd className="mono">{bond ? usdc(bond.slashed) : "…"} USDC</dd>
            <dt>Merchant account</dt><dd className="mono">{short(cfg.merchant, 8)} · {acctUsdc === null ? "…" : `${usdc(acctUsdc)} USDC`}</dd>
          </dl>
          <label className="sd-label" htmlFor="bond">Stake USDC</label>
          <div className="sd-row"><input id="bond" className="sd-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} /><button className="sd-btn primary" disabled={!token || !!busy || !amt} onClick={() => run("bond", () => api.stakeProtectBond(cfg.merchant, amt, token).then((r) => { setAmount(""); return r.tx; }), "Bond staked")}>{busy === "bond" ? "Staking…" : "Stake"}</button></div>
          {acctUsdc !== null && amt > acctUsdc && <p className="sd-help">The merchant account holds {usdc(acctUsdc)} USDC; send USDC to it first.{!isFork(cfg) ? "" : <> <button className="sd-linkbtn" onClick={() => run("faucet", () => api.faucet(cfg.merchant).then((r) => (r.usdcTx ?? r.hashes?.[r.hashes.length - 1] ?? null) as Hex), "Test USDC moved to the merchant account (fork faucet)")}>Get test USDC (fork)</button></>}</p>}
          {tx && <p className="sd-help">Last transaction: <TxLink hash={tx} cfg={cfg} /></p>}
        </section>
      </div>
      <section className="sd-panel">
        <h2>Recent protected payments</h2>
        {!recent ? <div className="sd-skel h60" /> : !recent.length ? <p className="sd-help">No protected payments yet. Once your terms are published, buyers who pay with protection appear here.</p> : (
          <table className="sd-table"><thead><tr><th>Amount</th><th>Status</th><th>Buyer</th><th>Payment</th></tr></thead>
            <tbody>{recent.map((p) => <tr key={p.id}><td className="mono">{usdc(p.amount)} USDC</td><td>{statusLabel(p.state, p.bonded).label}</td><td className="mono">{short(p.buyer, 6)}</td><td className="mono">{short(p.id, 8)}</td></tr>)}</tbody></table>
        )}
      </section>
      <section className="sd-panel narrow">
        <h2>Your public record</h2>
        <p className="sd-help">Anyone can read it on Base, and the Noren app shows it to buyers before they pay.</p>
        {record && <dl className="sd-dl"><dt>Protected payments</dt><dd>{record.payments}</dd><dt>Disputes</dt><dd>{record.disputes}</dd><dt>Refunded by you</dt><dd>{record.refundedByMerchant}</dd><dt>Lost by default (silent 48 h)</dt><dd>{record.lostByDefault}</dd><dt>Lost by ruling</dt><dd>{record.lostByRuling}</dd><dt>Won</dt><dd>{record.won}</dd><dt>Arbiter timeouts</dt><dd>{record.arbiterTimeouts}</dd></dl>}
      </section>
    </>
  );
}

function Head() {
  return (
    <div className="sd-head"><div><h1>Protection</h1><p>Offer refunds in days, not the ~100 of a card chargeback. Buyers dispute on-chain; you have 48 hours to answer.</p></div></div>
  );
}
