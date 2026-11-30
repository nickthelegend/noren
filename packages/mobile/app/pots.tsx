import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { formatUnits, isAddress, zeroAddress, type Address, type Hex } from "viem";
import { useApp } from "../src/state/AppProvider";
import { useChainNow } from "../src/state/useChainNow";
import { useWallet, explainError } from "../src/wallet/WalletProvider";
import { Button, Card, ErrorBlock, Field, KV, Row, Screen, SheetHeader, Skeleton, StateBlock, Text } from "../src/ui/kit";
import { useToast } from "../src/ui/Toast";
import { countdown, parseAmount, short } from "../src/lib/format";
import { isFork } from "../src/lib/config";
import type { Onchain } from "../src/chain/onchain";
import {
  approveSpend, chipIntoPot, claimShare, createPot, executeSpend, isLive, myPots, potName,
  potsDeployed, proposeClose, readPot, shareOf, spendFromPot, type Pot,
} from "../src/chain/pots";

const money = (v: bigint) => formatUnits(v, 6) + " USDC";
const gap = { gap: 12 };
type Mode = "list" | "create" | Address;

export default function GroupPots() {
  const router = useRouter();
  const { oc, cfg, cfgError, refresh } = useApp();
  const { ready, address } = useWallet();
  if (ready && !address) return <Redirect href="/onboarding" />;
  if (oc && isFork(cfg) && potsDeployed(oc)) return <PotWallet key={oc.address} oc={oc} />;
  const issue = cfgError || (cfg && !isFork(cfg) ? "Setup required: connect the mobile test wallet to a Base fork."
    : cfg && !cfg.credit?.pots ? "Setup required: this server needs a NorenPotFactory in /config (credit.pots)." : null);
  return <Screen header={<SheetHeader title="Group pots" onClose={() => router.back()} />}>
    {issue ? <ErrorBlock message={issue} onRetry={cfgError ? () => { void refresh(); } : undefined} /> : <Skeleton rows={2} />}
  </Screen>;
}

function PotWallet({ oc }: { oc: Onchain }) {
  const router = useRouter();
  const toast = useToast();
  const { tick } = useApp();
  const [mode, setMode] = useState<Mode>("list");
  const [pots, setPots] = useState<{ address: Address; name: string }[] | null>(null);
  const [pot, setPot] = useState<Pot | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const signing = useRef(false);
  function open(next: Mode) {
    setError("");
    setPot(null);
    setMode(next);
  }
  useEffect(() => {
    let active = true;
    async function read() {
      if (mode === "create") return;
      if (mode === "list") {
        const addresses = await myPots(oc);
        const list = await Promise.all(addresses.map(async (address) => ({ address, name: await potName(oc, address) })));
        if (active) setPots(list);
      } else {
        const current = await readPot(oc, mode);
        if (active) setPot(current);
      }
      if (active) setError("");
    }
    read().catch((e) => { if (active) setError(explainError(e)); });
    return () => { active = false; };
  }, [oc, mode, revision, tick]);

  async function transact(send: () => Promise<Hex>, label: string) {
    if (signing.current) return;
    signing.current = true;
    setBusy(true);
    try {
      const hash = await send();
      toast({ kind: "ok", text: label, tx: hash });
      setRevision((n) => n + 1);
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      signing.current = false;
      setBusy(false);
    }
  }
  const back = () => { if (!signing.current) mode === "list" ? router.back() : open("list"); };
  return <Screen header={<SheetHeader title={mode === "create" ? "Create a group pot" : pot?.name || "Group pots"} sub="Base fork · test funds" back onClose={back} />}>
    <View style={gap}>
      {error ? <ErrorBlock message={error} onRetry={() => setRevision((n) => n + 1)} /> : null}
      {mode === "list" ? <>
        <Button title="Create a pot" onPress={() => open("create")} />
        {!pots && !error ? <Skeleton rows={2} /> : null}
        {pots?.length === 0 ? <StateBlock icon="people-outline" title="No group pots yet" body="Create one with friends, or have a member include your Base address when they create theirs." /> : null}
        {pots?.map((p) => <Card key={p.address}><Row title={p.name || "Unnamed pot"} meta={short(p.address)} right="Open ›" onPress={() => open(p.address)} /></Card>)}
      </> : mode === "create" ? <NewPot self={oc.address} busy={busy} submit={(rules) => transact(async () => {
        const result = await createPot(oc, rules);
        open(result.pot);
        return result.hash;
      }, "Pot created")} /> : !error && pot ? <PotDetail key={pot.address} pot={pot} oc={oc} busy={busy} transact={transact} /> : !error ? <Skeleton rows={4} /> : null}
    </View>
  </Screen>;
}

function NewPot({ self, busy, submit }: {
  self: Address; busy: boolean; submit: (rules: Parameters<typeof createPot>[1]) => void;
}) {
  const [name, setName] = useState("");
  const [friends, setFriends] = useState("");
  const [threshold, setThreshold] = useState("2");
  const [limit, setLimit] = useState("0");
  const [days, setDays] = useState("7");
  const members = [self, ...friends.trim().split(/[\s,]+/).filter(Boolean)];
  const k = Number(threshold);
  const ttl = Number(days);
  const amount = parseAmount(limit, 6);
  const validMembers = members.length >= 2 && members.length <= 20 && members.every((a) => isAddress(a) && a !== zeroAddress)
    && new Set(members.map((a) => a.toLowerCase())).size === members.length;
  const valid = validMembers && name.trim() && Number.isInteger(k) && k >= 1 && k <= members.length
    && Number.isInteger(ttl) && ttl >= 1 && ttl <= 30 && amount !== null && amount < 2n ** 128n;
  return <Card style={gap}>
    <Text>Members and spending rules are fixed when you create the pot.</Text>
    <Field label="Pot name" value={name} maxLength={40} onChangeText={setName} />
    <Field label="Friends’ Base addresses (one per line)" multiline autoCapitalize="none" autoCorrect={false} value={friends} onChangeText={setFriends} />
    <Text size={13}>Your wallet is already included. Add up to 19 distinct friends.</Text>
    <Field label="Approvals to spend above the limit or close" keyboardType="number-pad" value={threshold} onChangeText={setThreshold} />
    <Field label="Single-member spend limit (USDC)" keyboardType="decimal-pad" value={limit} onChangeText={setLimit} />
    <Field label="Request lifetime (1–30 days)" keyboardType="number-pad" value={days} onChangeText={setDays} />
    <Button title="Create pot" loading={busy} disabled={!valid || busy}
      hint="Check the addresses, approval count, spending limit and lifetime."
      onPress={() => { if (valid) submit({ name: name.trim(), members: members as Address[], approvalsNeeded: k, smallSpendLimit: amount!, proposalTtl: ttl * 86400 }); }} />
  </Card>;
}

function PotDetail({ pot: p, oc, busy, transact }: {
  pot: Pot; oc: Onchain; busy: boolean; transact: (send: () => Promise<Hex>, label: string) => Promise<void>;
}) {
  const now = useChainNow();
  const [chip, setChip] = useState("");
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [reason, setReason] = useState("");
  const deposit = parseAmount(chip, 6);
  const spend = parseAmount(amount, 6);
  const to = recipient.trim();
  const alone = spend !== null && spend <= p.rules.smallSpendLimit;
  const spendReady = spend !== null && spend > 0n && spend < 2n ** 128n && isAddress(to) && to !== zeroAddress && (!alone || spend <= p.balance);
  return <>
    <Card style={gap}>
      <Text size={13}>{p.closed ? "Closed pot" : "Pot balance"}</Text>
      <Text size={30} weight="bold">{money(p.balance)}</Text>
      <KV k="Your contribution" v={money(p.mine)} />
      <KV k="Spend or close" v={p.rules.approvalsNeeded + " of " + p.members.length + " approvals"} />
      <KV k="Single-member limit" v={money(p.rules.smallSpendLimit)} />
      <KV k="Request lifetime" v={p.rules.proposalTtl / 3600 + " hours"} />
      <Text weight="bold">Members</Text>
      {p.members.map((a) => <Text key={a} mono selectable size={13}>{a}{a.toLowerCase() === oc.address.toLowerCase() ? " (you)" : ""}</Text>)}
    </Card>
    {p.closed ? <Card style={gap}>
      <KV k="Your closing share" v={money(shareOf(p))} />
      <Button title={p.claimed ? "Share claimed" : "Claim your share"} disabled={busy || p.claimed || shareOf(p) === 0n}
        onPress={() => transact(() => claimShare(oc, p.address), "Share claimed")} />
    </Card> : <>
      <Card style={gap}>
        <Field label="Chip in (USDC)" keyboardType="decimal-pad" value={chip} onChangeText={setChip} />
        <Button title="Chip in" disabled={busy || !deposit} onPress={() => transact(() => chipIntoPot(oc, p.address, deposit!), "Contribution confirmed")} />
      </Card>
      <Card style={gap}>
        <Field label="Pay to (Base address)" autoCapitalize="none" autoCorrect={false} value={recipient} onChangeText={setRecipient} />
        <Field label="Spend (USDC)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        <Field label="Public memo" value={reason} onChangeText={setReason} />
        <Button title={spend && (alone || (p.rules.approvalsNeeded === 1 && spend <= p.balance)) ? "Send " + money(spend) : "Request spend"}
          disabled={busy || !spendReady || !reason.trim()} onPress={() => transact(() => spendFromPot(oc, p.address, to as Address, spend!, reason), "Spend recorded")} />
      </Card>
    </>}
    {p.proposals.map((q) => {
      const live = isLive(p, q, now);
      const approved = q.approvals >= p.rules.approvalsNeeded;
      return <Card key={String(q.id)} style={gap}>
        <Text weight="bold">{q.close ? "Close the pot" : "Pay " + money(q.amount)}</Text>
        {!q.close ? <><Text selectable mono size={13}>{q.to}</Text><Text>{q.memo}</Text></> : null}
        <Text>{q.executed ? "Completed" : !live ? "Inactive" : q.approvals + " of " + p.rules.approvalsNeeded + " approvals · " + countdown(q.createdAt + p.rules.proposalTtl, now)}</Text>
        {live && !approved && !q.mine ? <Button title="Approve request" disabled={busy} onPress={() => transact(() => approveSpend(oc, p.address, q.id), "Approval confirmed")} /> : null}
        {live && approved ? <Button title="Execute approved request" disabled={busy || p.balance < q.amount} hint="Waiting for contributions." onPress={() => transact(() => executeSpend(oc, p.address, q.id), "Request executed")} /> : null}
      </Card>;
    })}
    {!p.closed ? <Button kind="ghost" title={p.rules.approvalsNeeded === 1 ? "Close pot and allow claims" : "Propose closing the pot"} disabled={busy}
      onPress={() => transact(() => proposeClose(oc, p.address), "Close vote recorded")} /> : null}
    {busy ? <Text accessibilityLiveRegion="polite">Waiting for confirmation…</Text> : null}
  </>;
}
