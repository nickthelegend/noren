/**
 * Pots, inside Gifts: friends chip USDC into a pot, and every spend follows rules the pot shows and the chain enforces
 * (NorenPot). Built from the Gifts tab's own pieces (Card, nk-box, nk-chips, nk-items, nk-cta); no new styles.
 */
import { useCallback, useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { msgOf } from "../ui";
import { TxLink } from "../tx";
import { Mark } from "../logos";
import type { Wallet } from "./NorenApp";
import { Card, SetupCard, Skel, Spin, shortHex } from "./kit";
import type { Onchain } from "./gifts/onchain";
import { usdc2, useChainNow, countdown } from "./gifts/useChain";
import { basenameOf, isBasename, toAddress } from "../basenames";
import { approveSpend, chipIntoPot, claimShare, createPot, executeSpend, isLive, myPots, potsDeployed, proposeClose, readPot, shareOf, spendFromPot, type Pot } from "./gifts/pots";

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const toUnits = (s: string) => { const t = s.trim(); if (!/^\d+(\.\d{0,6})?$/.test(t)) return null; const [i, f = ""] = t.split("."); return BigInt(i) * 1_000_000n + BigInt((f + "000000").slice(0, 6)); };
/** A rule's length in plain words: "3 days", "1 day", "6 hours". */
const span = (s: number) => (s % 86400 === 0 ? `${s / 86400} ${s === 86400 ? "day" : "days"}` : s % 3600 === 0 ? `${s / 3600} ${s === 3600 ? "hour" : "hours"}` : `${Math.round(s / 60)} minutes`);
const isFork = (w: Wallet) => (w.cfg as { credit?: { network?: string } } | null)?.credit?.network === "base-fork";

export function PotsSetup() {
  return <SetupCard title="Pots aren't on this stack" text="NorenPotFactory isn't in the Noren server's /config (credit.pots)." code="pnpm dev:all" />;
}

/** The pots this wallet is a member of, for the Gifts home. */
export function PotList({ oc, w, onOpen }: { oc: Onchain; w: Wallet; onOpen: (a: Address) => void }) {
  const [pots, setPots] = useState<Pot[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!potsDeployed(oc)) { setPots([]); return; }
    myPots(oc).then((as) => Promise.all(as.slice(0, 10).map((a) => readPot(oc, a)))).then((p) => { setPots(p); setErr(null); }).catch((e) => setErr(msgOf(e)));
  }, [oc, w.tick]);
  if (err) return <div className="nk-err" role="alert">{err}</div>;
  if (!pots || !pots.length) return null;
  return (
    <Card title="Pots">
      <ul className="nk-items">{pots.map((p) => {
        const waiting = p.proposals.filter((x) => !x.executed && !p.closed).length;
        return <li key={p.address}><Mark id="USDC" size={28} /><div><b>{p.name} · ${usdc2(p.balance)}</b><small>{p.closed ? "Closed" : `${p.members.length} members · ${p.rules.approvalsNeeded} of ${p.members.length} approve${waiting ? ` · ${waiting} waiting` : ""}`}</small></div><button className="nk-btn" onClick={() => onOpen(p.address)}>Open</button></li>;
      })}</ul>
    </Card>
  );
}

export function NewPot({ w, oc, onMade }: { w: Wallet; oc: Onchain; onMade: (a: Address) => void }) {
  const fork = isFork(w);
  const TTL = [...(fork ? [{ k: "1 hour · fork test", s: 3600 }] : []), { k: "1 day", s: 86400 }, { k: "3 days", s: 3 * 86400 }, { k: "1 week", s: 7 * 86400 }];
  const [name, setName] = useState("");
  const [friends, setFriends] = useState("");
  const [k, setK] = useState(2);
  const [small, setSmall] = useState("20");
  const [ttl, setTtl] = useState(3 * 86400);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const others = friends.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  const bad = others.filter((a) => !ADDR.test(a) && !isBasename(a));
  const n = new Set([oc.address.toLowerCase(), ...others.map((a) => a.toLowerCase())]).size;
  const smallUnits = toUnits(small);
  const ok = name.trim().length > 0 && name.trim().length <= 40 && !bad.length && n >= 2 && k >= 1 && k <= n && smallUnits !== null;
  const create = async () => {
    setBusy(true); setErr(null);
    try {
      // name.base.eth entries resolve through Basenames on Base; every member must end up a distinct address.
      const resolved = await Promise.all(others.map((a) => toAddress(oc.pub as never, a)));
      const failed = resolved.find((r) => "error" in r);
      if (failed && "error" in failed) throw new Error(failed.error);
      const members = [...new Set([oc.address.toLowerCase(), ...resolved.map((r) => ("address" in r ? r.address.toLowerCase() : ""))])] as Address[];
      if (k > members.length) throw new Error(`Two entries are the same person: ${members.length} members, but ${k} approvals asked`);
      const r = await createPot(oc, { name: name.trim(), members, approvalsNeeded: k, smallSpendLimit: smallUnits!, proposalTtl: ttl }); w.refresh(); onMade(r.pot);
    }
    catch (e) { setErr(msgOf(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Group pot" sub="Friends chip in USDC. Every spend follows the rules below, and the chain enforces them: anyone can read them." pill={<span className="nk-pill">Base{fork ? " · fork" : ""}</span>}>
      <div className="nk-pad">
        <div className="nk-box"><label htmlFor="p-name">Name</label><div className="nk-row"><input id="p-name" style={{ fontSize: 16 }} placeholder="Goa trip" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></div></div>
        <div className="nk-box" style={{ marginTop: 10 }}><label htmlFor="p-friends">Friends (Base addresses or name.base.eth; you're in already)</label><div className="nk-row"><textarea id="p-friends" rows={3} style={{ fontSize: 15, fontFamily: "var(--nk-mono)", width: "100%", resize: "vertical", border: 0, background: "transparent", color: "inherit" }} placeholder={"0x…\njesse.base.eth"} value={friends} onChange={(e) => setFriends(e.target.value)} /></div></div>
        {bad.length > 0 && <div className="nk-err" role="alert">Not a Base address or name.base.eth: {bad[0].slice(0, 20)}{bad[0].length > 20 ? "…" : ""}</div>}
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>Approvals for a big spend · {n} {n === 1 ? "member" : "members"}</span>
        <div className="nk-chips">{Array.from({ length: Math.max(n, 2) }, (_, i) => i + 1).map((x) => <button key={x} aria-pressed={k === x} disabled={x > n} onClick={() => setK(x)}>{x} of {n}</button>)}</div>
        <div className="nk-box" style={{ marginTop: 14 }}><label htmlFor="p-small">One member may spend alone up to (USDC; 0 = always ask)</label><div className="nk-row"><input id="p-small" inputMode="decimal" style={{ fontSize: 16 }} value={small} onChange={(e) => setSmall(e.target.value)} /></div></div>
        <span className="nk-tag" style={{ display: "block", marginTop: 14 }}>A request stays open for</span>
        <div className="nk-chips">{TTL.map((c) => <button key={c.k} aria-pressed={ttl === c.s} onClick={() => setTtl(c.s)}>{c.k}</button>)}</div>
        <button className="nk-cta" disabled={!ok || busy} onClick={create}>{busy ? <><Spin /> Creating…</> : n < 2 ? "Add at least one friend" : ok ? "Create the pot" : "Check the details"}</button>
        {err && <div className="nk-err" role="alert">{err}</div>}
      </div>
    </Card>
  );
}

export function PotView({ w, oc, address }: { w: Wallet; oc: Onchain; address: Address }) {
  const now = useChainNow(oc);
  const [p, setP] = useState<Pot | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ t: string; tx?: Hex; bad?: boolean } | null>(null);
  const [amt, setAmt] = useState("");
  const [to, setTo] = useState("");
  const [spendAmt, setSpendAmt] = useState("");
  const [reason, setReason] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const load = useCallback(() => { readPot(oc, address).then((x) => { setP(x); setErr(null); }).catch((e) => setErr(msgOf(e))); }, [oc, address]);
  useEffect(() => {
    if (!p) return;
    Promise.all(p.members.map(async (m) => [m.toLowerCase(), await basenameOf(oc.pub as never, m).catch(() => null)] as const))
      .then((xs) => setNames(Object.fromEntries(xs.filter(([, n]) => !!n) as [string, string][])));
  }, [p?.address, p?.members.length, oc]);
  useEffect(load, [load, w.tick]);
  const run = async (label: string, f: () => Promise<Hex>) => {
    setBusy(label); setNote(null);
    try { const h = await f(); setNote({ t: label, tx: h }); w.refresh(); load(); } catch (e) { setNote({ t: msgOf(e), bad: true }); } finally { setBusy(null); }
  };
  if (err && !p) return <div className="nk-err" role="alert">{err}</div>;
  if (!p) return <Skel rows={4} />;
  const member = p.members.some((m) => m.toLowerCase() === oc.address.toLowerCase());
  const chip = toUnits(amt);
  const sp = toUnits(spendAmt);
  const spendOk = member && !p.closed && ADDR.test(to.trim()) && sp !== null && sp > 0n && reason.trim().length > 0;
  const alone = sp !== null && sp <= p.rules.smallSpendLimit;
  const Note = () => (note ? note.bad ? <div className="nk-err" role="alert">{note.t}</div> : <div className="nk-note" role="status">{note.t} · <TxLink hash={note.tx} cfg={w.cfg} /></div> : null);
  return (
    <>
      <section className="nk-ghero"><span className="nk-tag">{p.closed ? "Pot · closed" : "Pot"}</span><b>${usdc2(p.closed ? p.balanceAtClose : p.balance)}</b><p>{p.name} · {p.members.length} members · ${usdc2(p.totalContributed)} chipped in · ${usdc2(p.totalSpent)} spent</p></section>
      <Card title="The rules" sub="Fixed when the pot was made; the chain checks every spend against them.">
        <ul className="nk-items">
          <li><div><b>{p.rules.approvalsNeeded} of {p.members.length} members</b><small>approve a spend above the small-spend limit</small></div></li>
          <li><div><b>{p.rules.smallSpendLimit === 0n ? "No spending alone" : `Up to $${usdc2(p.rules.smallSpendLimit)} alone`}</b><small>{p.rules.smallSpendLimit === 0n ? "every spend needs approvals" : "any member may spend this much without asking"}</small></div></li>
          <li><div><b>Requests stay open {span(p.rules.proposalTtl)}</b><small>then they expire unapproved</small></div></li>
          <li><div><b>Closing takes {p.rules.approvalsNeeded} approvals too</b><small>then each member takes back their share of what's left, in proportion to what they put in</small></div></li>
        </ul>
      </Card>
      <Card title="Members">
        <ul className="nk-items">{p.members.map((m) => <li key={m}><Mark id="USDC" size={24} /><div><b className={names[m.toLowerCase()] ? undefined : "mono"}>{m.toLowerCase() === oc.address.toLowerCase() ? (names[m.toLowerCase()] ? `You · ${names[m.toLowerCase()]}` : "You") : names[m.toLowerCase()] ?? shortHex(m)}</b><small>{m.toLowerCase() === oc.address.toLowerCase() ? `put in $${usdc2(p.mine)}` : "member"}</small></div></li>)}</ul>
      </Card>
      {!member && <div className="nk-note" role="status">You're not a member of this pot, so you can read it but not chip in, spend or approve.</div>}
      {member && !p.closed && (
        <Card title="Chip in">
          <div className="nk-pad">
            <div className="nk-box"><label htmlFor="p-amt">USDC</label><div className="nk-row"><input id="p-amt" inputMode="decimal" style={{ fontSize: 16 }} placeholder="25" value={amt} onChange={(e) => setAmt(e.target.value)} /></div></div>
            <button className="nk-cta" disabled={!chip || busy !== null} onClick={() => run(`Chipped in $${amt}`, () => chipIntoPot(oc, p.address, chip!))}>{busy?.startsWith("Chipped") ? <><Spin /> Chipping in…</> : chip ? `Chip in $${amt}` : "Enter an amount"}</button>
          </div>
        </Card>
      )}
      {member && !p.closed && (
        <Card title="Spend from the pot" sub={alone ? "Within the small-spend limit: it goes out now." : `Above $${usdc2(p.rules.smallSpendLimit)}: it waits for ${p.rules.approvalsNeeded} approvals (yours counts).`}>
          <div className="nk-pad">
            <div className="nk-box"><label htmlFor="p-to">Pay to (Base address)</label><div className="nk-row"><input id="p-to" style={{ fontSize: 16, fontFamily: "var(--nk-mono)" }} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" /></div></div>
            <div className="nk-box" style={{ marginTop: 10 }}><label htmlFor="p-sp">USDC</label><div className="nk-row"><input id="p-sp" inputMode="decimal" style={{ fontSize: 16 }} placeholder="120" value={spendAmt} onChange={(e) => setSpendAmt(e.target.value)} /></div></div>
            <div className="nk-box" style={{ marginTop: 10 }}><label htmlFor="p-why">What for</label><div className="nk-row"><input id="p-why" style={{ fontSize: 16 }} placeholder="Hotel deposit" maxLength={64} value={reason} onChange={(e) => setReason(e.target.value)} /></div></div>
            <button className="nk-cta kaki" disabled={!spendOk || busy !== null} onClick={() => run(alone ? `Spent $${spendAmt}` : `Asked to spend $${spendAmt}`, () => spendFromPot(oc, p.address, to.trim() as Address, sp!, reason))}>{busy?.startsWith("Spent") || busy?.startsWith("Asked") ? <><Spin /> Sending…</> : !spendOk ? "Fill in who, how much and why" : alone ? `Spend $${spendAmt} now` : `Ask to spend $${spendAmt}`}</button>
          </div>
        </Card>
      )}
      <Card title="Requests" sub={p.proposals.length ? undefined : "No spends or requests yet."}>
        {p.proposals.length > 0 && <ul className="nk-items">{p.proposals.map((x) => {
          const live = isLive(p, x, now);
          const ready = live && x.approvals >= p.rules.approvalsNeeded;
          const status = x.executed ? (x.close ? "Closed the pot" : "Paid") : !live ? (p.closed ? "Pot closed" : "Expired") : ready ? "Approved · waiting for money" : `${x.approvals} of ${p.rules.approvalsNeeded} approved · ${countdown(x.createdAt + p.rules.proposalTtl, now)} left`;
          return (
            <li key={String(x.id)}><Mark id="USDC" size={24} /><div><b>{x.close ? "Close the pot" : `$${usdc2(x.amount)} · ${x.memo}`}</b><small>{status}{x.close ? "" : ` · to ${shortHex(x.to)}`}</small></div>
              {member && live && !x.mine && !ready && <button className="nk-btn" disabled={busy !== null} onClick={() => run("Approved", () => approveSpend(oc, p.address, x.id))}>{busy === "Approved" ? <Spin /> : "Approve"}</button>}
              {ready && !x.close && <button className="nk-btn" disabled={busy !== null || p.balance < x.amount} onClick={() => run("Sent", () => executeSpend(oc, p.address, x.id))}>{busy === "Sent" ? <Spin /> : "Send"}</button>}
            </li>
          );
        })}</ul>}
      </Card>
      {member && !p.closed && <button className="nk-btn" disabled={busy !== null} onClick={() => run("Asked to close the pot", () => proposeClose(oc, p.address))}>{busy === "Asked to close the pot" ? <Spin /> : "Ask to close the pot"}</button>}
      {member && p.closed && (
        <Card title="Take back your share">
          <div className="nk-pad">
            <p style={{ margin: 0 }}>{p.claimed ? "You took back your share." : `Your share of the $${usdc2(p.balanceAtClose)} left: $${usdc2(shareOf(p))} (you put in $${usdc2(p.mine)} of $${usdc2(p.totalContributed)}).`}</p>
            {!p.claimed && <button className="nk-cta" disabled={busy !== null} onClick={() => run("Took back your share", () => claimShare(oc, p.address))}>{busy === "Took back your share" ? <><Spin /> Sending…</> : `Take back $${usdc2(shareOf(p))}`}</button>}
          </div>
        </Card>
      )}
      <Note />
      <p className="nk-help mono" style={{ fontSize: 12 }}>Pot contract {shortHex(p.address)}</p>
    </>
  );
}
