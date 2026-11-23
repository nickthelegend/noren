/**
 * "Raise your limit": the tasks that each raise this wallet's credit limit, with real state and the limit before and
 * after each one. Nothing here is a made-up number:
 * - NorenReputation (Base): points, milestones, tierTable (LTV 66/70/75/80%), the verified-human nullifier (a Coinbase
 *   Verified Account attestation uid); NorenBorrow.securedCapacityUsdc(me, ltv) prices this wallet's deposits at any tier's LTV, so "after"
 *   is the contract's own math at the tier the task unlocks (the same rule as NorenReputation.breakdownOf).
 * - The history underwriter's /score: the Pay-in-3 line it would sign now and with a verified Reclaim proof.
 * - The Noren server's /reclaim routes: whether Reclaim is configured, the QR request and the verified claim.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import qrcode from "qrcode-generator";
import { parseAbi, type Address, type Hex } from "viem";
import { SERVER } from "../api";
import { Copy, msgOf } from "../ui";
import { TxLink } from "../tx";
import { Mark } from "../logos";
import type { Underwriting } from "../credit-actions";
import type { Wallet } from "./NorenApp";
import { reputationAbi } from "./earn";
import { fmtUnits } from "./tokens";
import { SetupCard, Skel, Spin, pop } from "./kit";

const extraAbi = parseAbi([
  "function nullifierOf(address account) view returns (bytes32)",
  "function attestationsOf(address account) view returns (uint8 tier, uint256 kinds, uint8 count)",
  "function securedCapacityUsdc(address who, uint16 ltvBps) view returns (uint256)",
]);
/** Points a private attestation adds: MAX_KIND_POINTS (25) at the server's fixed weight of 10,000 bps for every kind. */
const POINTS_KIND = 25n, POINTS_ON_TIME = 10n, POINTS_LOAN = 25n;
const M_HUMAN = 1n, M_ON_TIME_3 = 1n << 3n, M_LOAN_1 = 1n << 4n, M_ATTESTED_REPAYMENT = 1n << 7n;
/** NorenReputation attestation kinds (KIND_*). */
const K = { verifiedHuman: 0, creditScore: 1, kyc: 2, balance: 3, identity: 4, onchainRepayment: 5 } as const;
const KIND_LABEL = ["Coinbase Verification", "credit score", "exchange KYC", "balance", "identity", "on-chain repayments"];
const hasKind = (kinds: bigint, k: number) => ((kinds >> BigInt(k)) & 1n) === 1n;

type TierRow = { ltvBps: number; minPoints: number; needsHuman: boolean; needsRepayment: boolean };
type Rep = { points: bigint; tier: number; ltvBps: number; human: boolean; nullifier: Hex; kinds: bigint; onTime: number; repaidLoans: number; milestones: bigint; tiers: TierRow[]; caps: bigint[]; starter: bigint; total: bigint; secured: bigint };

/** NorenReputation.breakdownOf's tier rule, applied to hypothetical points/milestones. */
function tierFor(r: Rep, points: bigint, human: boolean, milestones: bigint) {
  for (let t = 3; t > 0; t--) {
    const x = r.tiers[t];
    if (points < BigInt(x.minPoints)) continue;
    if (x.needsHuman && !human) continue;
    if (x.needsRepayment && (milestones & (M_LOAN_1 | M_ON_TIME_3 | M_ATTESTED_REPAYMENT)) === 0n) continue;
    return t;
  }
  return 0;
}
const limitAt = (r: Rep, tier: number, human: boolean) => r.caps[tier] + (human ? r.starter : 0n);

async function readRep(w: Wallet, rep: Address, borrow: Address): Promise<Rep> {
  const { pub } = w.oc.base();
  const me = w.oc.address;
  const [b, limit, starter, nullifier, att, ...tiers] = await Promise.all([
    pub.readContract({ address: rep, abi: reputationAbi, functionName: "breakdownOf", args: [me] }),
    pub.readContract({ address: rep, abi: reputationAbi, functionName: "creditLimitOf", args: [me] }),
    pub.readContract({ address: rep, abi: reputationAbi, functionName: "starterUsdc6" }),
    pub.readContract({ address: rep, abi: extraAbi, functionName: "nullifierOf", args: [me] }),
    pub.readContract({ address: rep, abi: extraAbi, functionName: "attestationsOf", args: [me] }).catch(() => [0, 0n, 0] as const),
    ...[0, 1, 2, 3].map((t) => pub.readContract({ address: rep, abi: reputationAbi, functionName: "tierTable", args: [t] })),
  ]) as [any, readonly [bigint, bigint, bigint], bigint, Hex, readonly [number, bigint, number], ...any[]];
  const rows: TierRow[] = tiers.map((t) => ({ ltvBps: Number(t.ltvBps), minPoints: Number(t.minPoints), needsHuman: t.needsHuman, needsRepayment: t.needsRepayment }));
  const caps = await Promise.all(rows.map((t) => pub.readContract({ address: borrow, abi: extraAbi, functionName: "securedCapacityUsdc", args: [me, t.ltvBps] })));
  return { points: b.points, tier: Number(b.tier), ltvBps: Number(b.ltvBps), human: b.verifiedHuman, nullifier, kinds: att[1], onTime: Number(b.onTime), repaidLoans: Number(b.repaidLoans), milestones: b.milestones, tiers: rows, caps, starter, total: limit[0], secured: limit[1] };
}

const usd = (v: bigint) => `$${fmtUnits(v, 6, 2)}`;
const ltv = (bps: number) => `${(bps / 100).toFixed(0)}%`;

export function RaiseLimit({ w, u, nonce, onVerified }: { w: Wallet; u: Underwriting | null; nonce: number; onVerified: () => void }) {
  const repAddr = w.oc.credit?.reputation as Address | undefined, borrow = w.oc.credit?.borrow as Address | undefined;
  const [r, setR] = useState<Rep | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!repAddr || !borrow) return;
    let on = true;
    readRep(w, repAddr, borrow).then((x) => on && (setR(x), setErr(null))).catch((e) => on && setErr(msgOf(e)));
    return () => { on = false; };
  }, [w.tick, nonce, repAddr, borrow]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!repAddr || !borrow) return <section className="nk-card" aria-label="Raise your limit"><div className="nk-card-h"><div><b>Raise your limit</b><p>Tasks that each raise your credit limit</p></div></div><div className="nk-pad"><SetupCard title="NorenReputation isn't deployed on this stack" text="The tasks read NorenReputation and NorenBorrow on the Base fork. Start everything with pnpm dev:all." code="pnpm dev:all" /></div></section>;

  // Coinbase Verification: a private attestation (kind 0, +25 points) that also makes the wallet a verified human.
  const human = r ? (() => { const pts = r.points + (r.human ? 0n : POINTS_KIND); const t = tierFor(r, pts, true, r.milestones | M_HUMAN); return { done: r.human, after: limitAt(r, t, true), tier: t }; })() : null;
  // Repay on time: three on-time Pay-in-3 installments (+10 each), a NorenBorrow loan repaid in full (+25), and the
  // attester's ONCHAIN_REPAYMENT attestation once it has read them (+25, the repayment milestone for 80%).
  const ontime = r ? (() => {
    const attested = hasKind(r.kinds, K.onchainRepayment);
    const add = (r.onTime >= 3 ? 0n : BigInt(3 - r.onTime) * POINTS_ON_TIME) + (r.repaidLoans >= 1 ? 0n : POINTS_LOAN) + (attested ? 0n : POINTS_KIND);
    const t = tierFor(r, r.points + add, r.human, r.milestones | M_ON_TIME_3 | M_LOAN_1 | M_ATTESTED_REPAYMENT);
    return { done: attested, eligible: r.onTime >= 3 || r.repaidLoans >= 1, add, after: limitAt(r, t, r.human), tier: t };
  })() : null;
  // One Reclaim proof: a private attestation of its kind (+25 points).
  const reclaimKinds = r ? [K.creditScore, K.kyc, K.balance, K.identity].filter((k) => hasKind(r.kinds, k)).length : 0;
  const reclaimAfter = r ? (() => { const t = tierFor(r, r.points + POINTS_KIND, r.human, r.milestones); return { tier: t, after: limitAt(r, t, r.human) }; })() : null;
  const lockAdd = r ? (100_000_000n * BigInt(r.ltvBps)) / 10_000n : 0n; // $100 of collateral at this tier's LTV (USD6)
  const done = r ? [human?.done, ontime?.done, reclaimKinds > 0, r.secured > 0n].filter(Boolean).length : 0;

  return (
    <section className="nk-card nk-raise" id="nk-raise" aria-label="Raise your limit">
      <div className="nk-card-h">
        <div><b>Raise your limit</b><p>Each task raises your credit limit. Limits are read live from NorenReputation and NorenBorrow; “after” is the contract's own math at the tier the task unlocks.</p></div>
        {r && <span className="nk-pill">{done} of 4 done</span>}
      </div>
      {err ? <div className="nk-pad"><div className="nk-err">{err}</div></div> : !r ? <div className="nk-pad"><Skel rows={4} /></div> : (
        <>
          <div className="nk-raise-now" aria-label="Your credit limit now">
            <div><small>Credit limit now</small><b>{usd(r.total)}</b></div>
            <div><small>Tier · LTV</small><b>{r.tier} · {ltv(r.ltvBps)}</b></div>
            <div><small>Points</small><b>{r.points.toString()}</b></div>
            <div><small>Verified</small><b>{r.human ? "Yes" : "–"}</b></div>
          </div>
          <ol className="nk-tasks">
            <Task id="coinbase" open={open} setOpen={setOpen} mark="BASE" done={!!human?.done}
              title="Verify with Coinbase" sub={human?.done ? `Verified human · ${hasKind(r.kinds, K.verifiedHuman) ? "private attestation on NorenReputation (proof type only)" : `attestation ${r.nullifier.slice(0, 10)}… in NorenReputation`}` : `+25 points as a private attestation, unlocks tier ${human?.tier} (${ltv(r.tiers[human!.tier].ltvBps)} LTV)`}
              before={usd(r.total)} after={human?.done ? null : usd(human!.after)} afterNote={human?.done ? undefined : `LTV ${ltv(r.ltvBps)} → ${ltv(r.tiers[human!.tier].ltvBps)}`} cta={human?.done ? undefined : "Verify"}>
              <p className="nk-fine" style={{ margin: "0 0 10px" }}>Coinbase Verifications are attestations on Base that this wallet belongs to a verified Coinbase account. Noren reads them on-chain and keeps only the attestation id. Verify at <a href="https://www.coinbase.com/onchain-verify" target="_blank" rel="noreferrer">coinbase.com/onchain-verify</a>, then check here. Not available to US users.</p>
              <CoinbaseVerify w={w} onDone={() => { onVerified(); w.refresh(); }} />
            </Task>
            <Task id="ontime" open={open} setOpen={setOpen} mark="BASE_STOCKS" done={!!ontime?.done}
              title="Repay on time" sub={ontime?.done ? `${r.onTime} on-time installments · ${r.repaidLoans} loans repaid · recorded on-chain as a private repayment attestation` : `${Math.min(r.onTime, 3)} of 3 on-time Pay-in-3 installments (+10 each) · ${Math.min(r.repaidLoans, 1)} of 1 loan repaid (+25) · then the attester records them (+25). Unlocks tier ${ontime?.tier} (${ltv(r.tiers[ontime?.tier ?? 0].ltvBps)} LTV)${!r.human ? "; with a Coinbase Verification it reaches the top tier" : ""}`}
              before={usd(r.total)} after={ontime?.done || ontime!.after === r.total ? null : usd(ontime!.after)} afterNote={ontime?.done || ontime!.after === r.total ? undefined : `LTV ${ltv(r.ltvBps)} → ${ltv(r.tiers[ontime!.tier].ltvBps)}`} cta={ontime?.done ? undefined : "How"}>
              <p className="nk-fine" style={{ margin: 0 }}>Choose <b>Pay in 3</b> at a Noren checkout and pay each installment by its due date (NorenCredit records it). A NorenBorrow loan repaid in full adds 25 points. Late payments cost 15 points, liquidations 60.{ontime && ontime.after === r.total && !ontime.done ? " At your current points this milestone alone doesn't move your tier yet; it is required for the top tier (80% LTV)." : ""}</p>
              {ontime?.eligible && !ontime.done ? <AttestRepayment w={w} onDone={onVerified} /> : <button type="button" className="nk-cta soft" onClick={() => { location.hash = "#/app/pay"; }}>Go to Pay</button>}
            </Task>
            <ReclaimTask w={w} u={u} open={open} setOpen={setOpen} ltvMove={reclaimAfter && r ? { before: usd(r.total), after: reclaimAfter.after > r.total ? usd(reclaimAfter.after) : null, note: `LTV ${ltv(r.ltvBps)} → ${ltv(r.tiers[reclaimAfter.tier].ltvBps)}`, kinds: reclaimKinds } : null} />
            <Task id="lock" open={open} setOpen={setOpen} mark="NVDA" done={r.secured > 0n}
              title="Lock collateral" sub={r.secured > 0n ? `Your deposits back ${usd(r.secured)} at ${ltv(r.ltvBps)} LTV` : `Deposit Coinbase stocks or ETH in Earn: each $100 adds ${usd(lockAdd)} at your ${ltv(r.ltvBps)} LTV`}
              before={usd(r.total)} after={`${usd(r.total + lockAdd)}`} afterNote={`per $100 locked at ${ltv(r.ltvBps)}`} cta="Deposit">
              <p className="nk-fine" style={{ margin: 0 }}>Limit = collateral value × your tier's LTV. Collateral stays yours and earns in a 1inch Aqua maker vault; NorenBorrow lends against it at your tier's LTV, priced by Chainlink.</p>
              <LockCalc r={r} />
              <button type="button" className="nk-cta soft" onClick={() => { location.hash = "#/app/earn"; }}>Go to Earn</button>
            </Task>
          </ol>
          <OnchainRecords w={w} nonce={nonce} />
        </>
      )}
    </section>
  );
}

/** Ask the attester to read this wallet's repayments on-chain and record a private ONCHAIN_REPAYMENT attestation. */
function AttestRepayment({ w, onDone }: { w: Wallet; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: ReactNode; bad?: boolean } | null>(null);
  const go = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`${SERVER}/reputation/attest-repayment`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: w.oc.address }) }).then((x) => x.json());
      if (r.status !== "recorded") throw new Error(r.reason ?? r.error ?? "not recorded");
      setMsg({ t: <>Recorded on-chain: proof type only, no personal data · <TxLink chain="base" hash={r.tx} n={4} /></> }); onDone(); w.refresh();
    } catch (e) { setMsg({ t: msgOf(e), bad: true }); } finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" className="nk-cta" disabled={busy} onClick={go}>{busy ? <><Spin /> Recording…</> : "Record my repayments on-chain"}</button>
      {msg && <p className={msg.bad ? "nk-err" : "nk-rc-chain"} role="status">{msg.t}</p>}
    </>
  );
}

/** Every private attestation recorded for this wallet: the kind and its tx, nothing else exists on-chain. */
function OnchainRecords({ w, nonce }: { w: Wallet; nonce: number }) {
  const [list, setList] = useState<{ kind: number; tx: string }[] | null>(null);
  useEffect(() => {
    let on = true;
    fetch(`${SERVER}/reputation/attestations?address=${w.oc.address}`).then((x) => x.json()).then((j) => on && setList(j.attestations ?? [])).catch(() => on && setList(null));
    return () => { on = false; };
  }, [w.oc.address, w.tick, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list?.length) return null;
  return (
    <ul className="nk-onchain" aria-label="Recorded on-chain">
      {list.map((a) => <li key={a.tx + a.kind}><span className="nk-check">✓</span><span><b>{KIND_LABEL[a.kind] ?? `kind ${a.kind}`}</b><small>Recorded on-chain: proof type only, no personal data</small></span><TxLink chain="base" hash={a.tx} n={4} /></li>)}
    </ul>
  );
}

/** "Lock $X more": the new limit at today's LTV and at the top tier, from the contract's own tier table. */
function LockCalc({ r }: { r: Rep }) {
  const [add, setAdd] = useState(500);
  const at = (bps: number) => (BigInt(add) * 1_000_000n * BigInt(bps)) / 10_000n;
  const top = r.tiers[r.tiers.length - 1].ltvBps;
  return (
    <div className="nk-lockcalc" aria-label="Lock more collateral">
      <div className="nk-band" role="group" aria-label="Collateral to add">{[100, 500, 1000, 5000].map((v) => <button key={v} type="button" aria-pressed={add === v} onClick={() => setAdd(v)}>+${v.toLocaleString("en-US")}</button>)}</div>
      <dl className="nk-rows">
        <dt>Limit now</dt><dd>{usd(r.total)}</dd>
        <dt>Lock ${add.toLocaleString("en-US")} more at {ltv(r.ltvBps)}</dt><dd className="ok">{usd(r.total + at(r.ltvBps))}</dd>
        {r.ltvBps < top && <><dt>Same, at the top tier ({ltv(top)})</dt><dd className="ok">{usd(r.caps[r.tiers.length - 1] + r.starter + at(top))}</dd></>}
      </dl>
    </div>
  );
}

function Task({ id, open, setOpen, mark, done, title, sub, before, after, afterNote, cta, children }: { id: string; open: string | null; setOpen: (v: string | null) => void; mark: string; done: boolean; title: string; sub: ReactNode; before: string; after: string | null; afterNote?: string; cta?: string; children?: ReactNode }) {
  const isOpen = open === id;
  return (
    <li className="nk-task" data-done={done} data-open={isOpen}>
      <div className="nk-task-row">
        <span className="nk-task-m"><Mark id={mark} size={30} />{done && <i aria-label="done">✓</i>}</span>
        <div className="nk-task-t"><b>{title}</b><small>{sub}</small></div>
        <div className="nk-task-l" aria-label={after ? `Limit ${before} to ${after}` : done ? "Done" : `Limit ${before}`}>
          {done ? <span className="nk-task-done">Done</span> : after ? <><s>{before}</s><b>{after}</b>{afterNote && <small>{afterNote}</small>}</> : <b>{before}</b>}
        </div>
        {children && (cta || done) && <button type="button" className="nk-task-go" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>{isOpen ? "Close" : done ? "Details" : cta}</button>}
      </div>
      <AnimatePresence initial={false}>
        {isOpen && <motion.div className="nk-task-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}><div>{children}</div></motion.div>}
      </AnimatePresence>
    </li>
  );
}

/* ------------------------------------------------------------------ Reclaim Protocol (zkTLS) */

type Group = "credit-score" | "kyc" | "balance" | "identity";
type Provider = { label: string; id: string; name: string; group: Group; points: number };
type Onchain = { status: "recorded"; tx: string; kind: number; commitment: string } | { status: "unavailable"; reason: string };
type Verified = { proofId: string; provider: { id: string; name: string; label: string; group: Group }; points: number; claim: { proved: boolean; statement: string; parameters: string[]; provedAt?: number }; verifiedAt: number; onchain?: Onchain };
type ReclaimStatus = { configured: boolean; missing: string[]; error?: string; providers: Provider[]; maxPoints: number; points: number; verified: Verified[] };
type ReclaimReq = { sessionId: string; requestUrl: string; statusUrl: string; provider: Provider; expiresAt: number };
const GROUPS: [Group, string][] = [["credit-score", "Credit score"], ["kyc", "Exchange KYC"], ["balance", "Balances"], ["identity", "Identity"]];
const GROUP_MARK: Record<Group, string> = { "credit-score": "CS", kyc: "KYC", balance: "BAL", identity: "ID" };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(`${SERVER}${path}`, init); } catch { throw new Error(`Setup required: can't reach the Noren server at ${SERVER} (pnpm dev:all)`); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 404 && !j.status) throw new Error("Setup required: this Noren server has no /reclaim routes (restart pnpm dev:all on the v4 branch)");
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}
const pctLtv = (ratioBps: number) => `${Math.round(1_000_000 / ratioBps)}%`;

/** "Recorded on-chain: proof type only, no personal data" with the fork tx, or why it isn't yet. */
function OnchainNote({ o }: { o?: Onchain }) {
  if (!o) return null;
  return o.status === "recorded"
    ? <small className="nk-rc-chain">Recorded on-chain: proof type only, no personal data · <TxLink chain="base" hash={o.tx} n={4} /></small>
    : <small className="nk-rc-chain off">Not on-chain yet: {o.reason}</small>;
}

function ReclaimTask({ w, u, open, setOpen, ltvMove }: { w: Wallet; u: Underwriting | null; open: string | null; setOpen: (v: string | null) => void; ltvMove: { before: string; after: string | null; note: string; kinds: number } | null }) {
  const [s, setS] = useState<ReclaimStatus | null>(null);
  const [e, setE] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [modal, setModal] = useState<Provider | null>(null);
  useEffect(() => { let on = true; api<ReclaimStatus>(`/reclaim/status?address=${w.oc.address}`).then((x) => on && (setS(x), setE(null))).catch((x) => on && setE(msgOf(x))); return () => { on = false; }; }, [w.oc.address, tick]);
  const b = u?.reclaim;
  const got = s?.verified ?? [];
  const max = s?.maxPoints ?? 20;
  const full = !!s && s.points >= max;
  // Each proof kind is a private attestation (+25 points) on NorenReputation, so it moves the stock LTV like the others.
  const before = ltvMove?.before ?? (u ? usd(u.limitUsdc) : "…");
  const after = full ? null : ltvMove?.after ?? null;
  const ltvNote = ltvMove?.note ?? "";
  void pctLtv;
  const sub = s && !s.configured ? `Setup required: ${s.missing.join(", ")}`
    : got.length ? `${got.length} proved · +${s!.points} of ${max} points on the history score: ${got.map((v) => v.claim.statement).join(", ")}`
    : `A credit score, exchange KYC, a balance or an identity, proved from the provider's own site with zkTLS. Each kind is a private on-chain attestation (+25 points); the history score also adds up to +${max}${b ? ` (${u?.score} → ${b.ifVerified.score} with a credit score)` : ""}`;
  return (
    <Task id="reclaim" open={open} setOpen={setOpen} mark="RECLAIM" done={full} title="Prove off-chain facts with Reclaim" sub={sub}
      before={before} after={after} afterNote={after ? ltvNote : undefined} cta="Prove">
      {e ? <div className="nk-err">{e}</div> : !s ? <Skel rows={2} /> : !s.configured ? (
        <SetupCard title={`Setup required: ${s.missing.join(", ")}`} text="Reclaim needs the app ID and secret from the Reclaim developer console in the Noren .env (provider IDs are public and already configured). Restart pnpm dev:all; docs/RECLAIM.md has the steps. No proof is faked in the meantime." code={s.missing.map((m) => `${m}=…`).join("\n")} />
      ) : (
        <>
          <p className="nk-fine" style={{ margin: "0 0 10px" }}>Each proof comes from a site you already log in to (zkTLS), on your phone. The Noren server verifies it with Reclaim's SDK, keeps only the provider, the proof ID and one coarse statement such as “credit score ≥ 700” (never names, dates of birth, exact scores or balances), and records the proof TYPE on NorenReputation behind a salted commitment, at one fixed public weight per kind. That raises your tier, and with it the LTV your stock lends at (66% → 80%).</p>
          <div className="nk-rc">
            {GROUPS.map(([g, title]) => (
              <div key={g} className="nk-rc-g" role="group" aria-label={title}>
                <small>{title} · +{s.providers.find((p) => p.group === g)?.points ?? 0} each</small>
                <div className="nk-rc-l">
                  {s.providers.filter((p) => p.group === g).map((p) => {
                    const v = got.find((x) => x.provider.label === p.label);
                    return (
                      <div key={p.label} className="nk-rc-w">
                        <button type="button" className="nk-rc-p" data-done={!!v} onClick={() => !v && setModal(p)} disabled={!!v} aria-label={v ? `${p.name}: proved, ${v.claim.statement}` : `Prove ${p.name}`}>
                          <span className="nk-rc-i" aria-hidden>{v ? "✓" : GROUP_MARK[g]}</span>
                          <span><b>{p.name}</b><small>{v ? v.claim.statement : `+${p.points} points`}</small></span>
                        </button>
                        {v && <OnchainNote o={v.onchain} />}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <AnimatePresence>{modal && <ReclaimModal w={w} provider={modal} onClose={() => setModal(null)} onDone={() => { setTick((t) => t + 1); w.refresh(); }} />}</AnimatePresence>
    </Task>
  );
}

function ReclaimModal({ w, provider, onClose, onDone }: { w: Wallet; provider: Provider; onClose: () => void; onDone: () => void }) {
  const [req, setReq] = useState<ReclaimReq | null>(null);
  const [state, setState] = useState<"starting" | "pending" | "verified" | "failed">("starting");
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Verified | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  useEffect(() => {
    let on = true;
    api<ReclaimReq>("/reclaim/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: w.oc.address, provider: provider.label }) })
      .then((r) => on && (setReq(r), setState("pending"))).catch((x) => on && (setErr(msgOf(x)), setState("failed")));
    return () => { on = false; };
  }, [w.oc.address, provider.label]);
  // Live: the Noren server polls Reclaim's status URL for this session; the modal polls the server every 3 s.
  useEffect(() => {
    if (!req || state !== "pending") return;
    let on = true;
    const t = setInterval(() => {
      api<{ status: "pending" | "verified" | "failed"; error?: string; verified?: Verified }>(`/reclaim/session/${req.sessionId}`).then((x) => {
        if (!on || x.status === "pending") return;
        setState(x.status); if (x.error) setErr(x.error); if (x.verified) setDone(x.verified); if (x.status === "verified") onDone();
      }).catch((x) => on && (setErr(msgOf(x)), setState("failed")));
    }, 3000);
    return () => { on = false; clearInterval(t); };
  }, [req, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const svg = useMemo(() => { if (!req) return ""; const q = qrcode(0, "L"); q.addData(req.requestUrl); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }, [req]);
  return (
    <motion.div className="nk-modal" role="dialog" aria-modal="true" aria-label={`Prove ${provider.name} with Reclaim`} onMouseDown={(e) => e.target === e.currentTarget && onClose()} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="nk-sheet nk-reclaim" {...pop}>
        <div className="nk-sheet-h"><b>Prove with Reclaim</b><button ref={closeRef} className="nk-x" onClick={onClose} aria-label="Close">×</button></div>
        <p className="nk-fine" style={{ margin: "0 0 14px" }}>Scan with your phone to prove your <b>{provider.name}</b>. Reclaim opens the provider's own site; Noren keeps one coarse statement and none of the values. +{provider.points} points.</p>
        {state === "starting" ? <div className="nk-reclaim-qr"><Spin /></div> : req && state === "pending" ? (
          <>
            <div className="nk-reclaim-qr" role="img" aria-label={`QR code for the Reclaim ${provider.name} proof request`} dangerouslySetInnerHTML={{ __html: svg }} />
            <p className="nk-reclaim-s" aria-live="polite"><Spin /> Waiting for the proof from your phone…</p>
            <div className="nk-reclaim-acts">
              <span className="nk-reclaim-copy"><Copy text={req.requestUrl} label="Copy link" /></span>
              <a className="nk-linkbtn" href={req.requestUrl} target="_blank" rel="noreferrer">Open on this phone</a>
            </div>
            <small className="nk-fine">Send the link to your phone if you can't scan. Reclaim session {req.sessionId} · expires {new Date(req.expiresAt * (req.expiresAt < 1e12 ? 1000 : 1)).toLocaleTimeString()}</small>
          </>
        ) : state === "verified" ? (
          <div className="nk-reclaim-ok" role="status"><b>Verified</b><p>The Noren server checked the proof with Reclaim's SDK{done ? ` and kept only “${done.claim.statement}”` : ""}. Your history score now counts it.</p>{done && <OnchainNote o={done.onchain} />}<button type="button" className="nk-cta" onClick={onClose}>Done</button></div>
        ) : (
          <div className="nk-err" role="alert">{err ?? "The proof was not verified."}</div>
        )}
      </motion.div>
    </motion.div>
  );
}

/** "Verify with Coinbase": the Noren server reads this wallet's Coinbase Verified Account attestation on Base (EAS) and,
 *  if it is valid and not US, records the verified-human milestone on NorenReputation. Every result is the server's. */
function CoinbaseVerify({ w, onDone }: { w: Wallet; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: ReactNode } | null>(null);
  const run = async () => {
    setBusy(true); setRes(null);
    try {
      const r = await fetch(`${SERVER}/reputation/coinbase-verified`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: w.oc.address }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setRes({ ok: true, text: <>Verified{j.verifyHumanTx ? <> (tx <TxLink chain="base" hash={j.verifyHumanTx} />)</> : null}. Your limit is updated.</> }); onDone(); }
      else setRes({ ok: false, text: j.error ?? j.reason ?? `HTTP ${r.status}` });
    } catch (e) { setRes({ ok: false, text: msgOf(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="nk-col" style={{ gap: 8 }}>
      <button type="button" className="nk-cta" disabled={busy} onClick={run}>{busy ? <><Spin /> Reading Coinbase Verifications on Base…</> : <><Mark id="BASE" size={16} /> Check my Coinbase Verification</>}</button>
      {res && <div className={res.ok ? "nk-ok" : "nk-err"} role="status">{res.text}</div>}
    </div>
  );
}
