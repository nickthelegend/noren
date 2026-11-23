// A Secret Santa circle, member by member: share the invite link, join (paying the budget unless the organiser pays),
// the organiser draws after joining closes (committed seed + blockhash), each Santa sees ONLY their own giftee and
// seals a pick (USDC or a stock; the salt stays on this phone for this wallet), then on reveal day everyone reveals
// and anyone unwraps: every pick is bought and lands with its giftee in one transaction (Delivered events).
// On the fork, Settings → Switch test wallet lets one phone play every member.
import React, { useEffect, useState } from "react";
import { ScrollView, Share, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import { Ionicons } from "@expo/vector-icons";
import type { Address, Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, IconWell, KV, Row, SectionTitle, SheetHeader, Skeleton, StateBlock, Tag, Text, TxHash, tap } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { UnwrapReveal } from "../../src/ui/Unwrap";
import { color, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useToast } from "../../src/ui/Toast";
import { useWallet, explainError } from "../../src/wallet/WalletProvider";
import {
  cancelCircle,
  circleSecrets,
  commitPick,
  deliveries,
  drawCircle,
  gifteeOf,
  joinCircle,
  myPick,
  readCircle,
  readMember,
  revealPick,
  setWantsUsdc,
  unwrapCircle,
  type Circle,
  type Delivery,
  type Member,
} from "../../src/chain/gifts";
import { STOCKS, USDC, decimalsOf, symOf } from "../../src/chain/onchain";
import { circleLink, claimKeyFrom } from "../../src/lib/links";
import { countdown, day, short, units, usdc } from "../../src/lib/format";
import { geoCountry } from "../../src/state/region";

const ZERO_HASH = `0x${"0".repeat(64)}`;
const PICKS: { sym: string; token: Address }[] = [{ sym: "USDC", token: USDC }, ...STOCKS.slice(0, 7).map((s) => ({ sym: s.sym, token: s.token }))];

export default function CircleScreen() {
  const { id, k } = useLocalSearchParams<{ id: string; k?: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc } = app;
  const { address, slot, nameOf, createTestWallet } = useWallet();
  const toast = useToast();
  const now = useChainNow();
  const cid = /^\d+$/.test(id ?? "") ? BigInt(id!) : null;
  const [c, setC] = useState<Circle | null>(null);
  const [m, setM] = useState<Member | null>(null);
  const [members, setMembers] = useState<Record<string, Member>>({});
  const [giftee, setGiftee] = useState<Address | null>(null);
  const [invite, setInvite] = useState<Hex | null>(claimKeyFrom(k ?? ""));
  const [sealed, setSealed] = useState<Address | null>(null);
  const [pick, setPick] = useState<Address>(USDC);
  const [got, setGot] = useState<Delivery[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const [reveal, setReveal] = useState<{ amount: string; sub: string; tx: Hex } | null>(null);
  const [us, setUs] = useState(false);

  const load = async (): Promise<Circle | null> => {
    if (!oc || cid === null) return null;
    try {
      const x = await readCircle(oc, cid);
      setC(x);
      setM(await readMember(oc, cid, oc.address));
      const all = await Promise.all(x.members.map(async (a) => [a.toLowerCase(), await readMember(oc, cid, a)] as const));
      setMembers(Object.fromEntries(all));
      setGiftee(x.state === "Drawn" || x.state === "Unwrapped" ? await gifteeOf(oc, cid, oc.address).catch(() => null) : null);
      setGot(x.state === "Unwrapped" ? await deliveries(oc, cid) : null);
      const sec = await circleSecrets(cid);
      if (sec.invite) setInvite((v) => v ?? sec.invite!);
      setSealed((await myPick(cid, oc.address))?.token ?? null);
      setErr(null);
      return x;
    } catch (e) {
      setErr(explainError(e));
      return null;
    }
  };
  useEffect(() => {
    setC(null);
    load();
  }, [oc, cid, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    geoCountry().then((g) => setUs(g === "US"));
  }, []);

  const run = async (label: string, f: () => Promise<Hex>, after?: (h: Hex) => Promise<void>) => {
    setBusy(label);
    try {
      const h = await f(); // resolves only on a success receipt
      setTx({ label, hash: h });
      app.refresh();
      await load();
      if (after) await after(h);
      else toast({ kind: "ok", text: `${label}: done`, tx: h });
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  };
  /** After a successful unwrap: what this wallet received, from the Delivered events. */
  const celebrate = async (h: Hex) => {
    if (!oc || cid === null) return;
    const d = await deliveries(oc, cid);
    setGot(d);
    const mine = d.find((x) => x.giftee.toLowerCase() === oc.address.toLowerCase());
    setReveal({
      amount: mine ? `${units(mine.amount, decimalsOf(mine.token), 4)} ${symOf(mine.token)}` : `${d.length} gifts`,
      sub: mine ? `from your Santa, ${nameOf(mine.santa) ?? short(mine.santa, 6)}` : "delivered to everyone in the circle",
      tx: h,
    });
  };

  const me = address?.toLowerCase() ?? "";
  const who = (a: string) => (a.toLowerCase() === me ? "You" : nameOf(a) ?? short(a, 6));
  const organiser = !!c && c.organiser.toLowerCase() === me;
  const link = c && invite ? circleLink(c.id, invite) : null;
  const n = c?.members.length ?? 0;
  const revealed = Object.values(members).filter((x) => x.picked).length;
  const hasSealed = !!m && m.pickHash !== ZERO_HASH;
  const canCancel = !!c && c.state === "Open" && ((now > c.joinUntil && n < 3) || now > c.revealAt + 7 * 86400);

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title={cid !== null ? `Secret Santa #${cid}` : "Secret Santa"} sub={`As test wallet ${slot} · Base fork`} onClose={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/gifts"))} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }}>
        {cid === null ? <ErrorBlock message="This circle link is incomplete." /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {!address ? (
          <Button title="Create test wallet to join" kind="kaki" onPress={() => createTestWallet().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
        ) : !c && !err ? (
          <Card>
            <Skeleton rows={4} />
          </Card>
        ) : c ? (
          <>
            <View style={[s.hero, shadow.float]}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
                <View style={{ gap: 4 }}>
                  <Tag label={c.state === "Open" ? "Joining" : c.state === "Drawn" ? (now < c.revealAt ? "Drawn · picking" : "Reveal day") : c.state === "Unwrapped" ? "Unwrapped" : c.state} tone="kaki" />
                  <Text weight="bold" size={34} color="#fbf8f1" mono>
                    ${usdc(c.budget)}
                  </Text>
                  <Text size={13} color="rgba(251,248,241,0.75)">
                    per gift · {n} member{n === 1 ? "" : "s"} · {c.organiserPays ? "organiser pays" : "each pays"}
                  </Text>
                </View>
                <Art name="santa-circle" size={84} />
              </View>
              <View style={s.steps}>
                <Step label="Join" at={c.joinUntil} now={now} done={c.state !== "Open" || now > c.joinUntil} />
                <Step label="Draw" done={c.state !== "Open"} />
                <Step label="Pick" at={c.revealAt} now={now} done={c.state === "Unwrapped" || (c.state === "Drawn" && now >= c.revealAt)} />
                <Step label="Unwrap" done={c.state === "Unwrapped"} />
              </View>
            </View>

            {organiser && link && c.state === "Open" ? (
              <Card style={{ alignItems: "center", gap: 12 }}>
                <View style={s.qr}>
                  <QRCode value={link} size={160} color={color.ai} backgroundColor="#fffdf8" />
                </View>
                <Text size={13} color={color.dim}>
                  Anyone with this link can join until {day(c.joinUntil)}.
                </Text>
                <View style={{ flexDirection: "row", gap: 10, alignSelf: "stretch" }}>
                  <Button title="Copy" kind="paper" icon="copy-outline" style={{ flex: 1 }} onPress={() => Clipboard.setStringAsync(link).then(() => toast({ kind: "ok", text: "Invite link copied" }))} />
                  <Button title="Share" kind="kaki" icon="share-outline" style={{ flex: 1 }} onPress={() => Share.share({ message: `Join our Secret Santa on Noren ($${usdc(c.budget)} each): ${link}` })} />
                </View>
              </Card>
            ) : null}

            {!m?.joined && c.state === "Open" ? (
              invite ? (
                <Button
                  title={c.organiserPays ? `Join as test wallet ${slot}` : `Join as test wallet ${slot} · pay ${usdc(c.budget)} USDC`}
                  kind="kaki"
                  icon="people-outline"
                  loading={busy === "Joined"}
                  disabled={!!busy || now > c.joinUntil}
                  hint="Joining has closed."
                  onPress={() => run("Joined", () => joinCircle(oc!, c, invite))}
                />
              ) : (
                <StateBlock tone="warn" icon="key-outline" title="No invite key" body="Open the full invite link you were sent." />
              )
            ) : null}

            {organiser && c.state === "Open" ? (
              <Button
                title={now <= c.joinUntil ? `Draw after joining closes (${countdown(c.joinUntil, now)})` : n < 3 ? "Needs 3 members to draw" : c.organiserPays ? `Draw names · fund ${usdc(c.budget * BigInt(n))} USDC` : "Draw names"}
                icon="shuffle-outline"
                loading={busy === "Drawn"}
                disabled={!!busy || now <= c.joinUntil || n < 3}
                onPress={() => run("Drawn", () => drawCircle(oc!, c))}
              />
            ) : null}

            {m?.joined && giftee ? (
              <View style={[s.santa, shadow.card]}>
                <IconWell icon="gift" tone="kaki" size={48} />
                <View style={{ flex: 1 }}>
                  <Text size={13} weight="bold" color={color.faint}>
                    You're Santa for
                  </Text>
                  <Text weight="bold" size={20}>
                    {nameOf(giftee) ?? short(giftee, 8)}
                  </Text>
                  {!nameOf(giftee) ? null : (
                    <Text size={12} mono color={color.faint}>
                      {short(giftee, 8)}
                    </Text>
                  )}
                </View>
              </View>
            ) : null}

            {m?.joined && c.state === "Drawn" && now < c.revealAt ? (
              hasSealed ? (
                <StateBlock icon="lock-closed-outline" title="Your pick is sealed" body={sealed ? `${symOf(sealed)} · hidden until reveal day (${day(c.revealAt)})` : `Hidden until reveal day (${day(c.revealAt)})`} />
              ) : (
                <Card style={{ gap: 12 }}>
                  <Text weight="bold" size={16}>
                    Seal your pick
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {PICKS.map((p) => (
                      <Chip key={p.sym} label={p.sym} active={pick === p.token} onPress={() => setPick(p.token)} icon={<Mark id={p.sym} size={22} />} />
                    ))}
                  </View>
                  <KV k="Budget it buys with" v={`${usdc(c.budget)} USDC`} />
                  <Button title={`Seal ${symOf(pick)}`} kind="kaki" icon="lock-closed-outline" loading={busy === "Sealed"} disabled={!!busy} onPress={() => run("Sealed", () => commitPick(oc!, c.id, pick))} />
                </Card>
              )
            ) : null}

            {c.state === "Drawn" && now >= c.revealAt ? (
              <Card style={{ gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Ionicons name="sparkles" size={20} color={color.kakiInk} />
                  <Text weight="bold" size={17} style={{ flex: 1 }}>
                    Unwrap together
                  </Text>
                  <Tag label={`${revealed} of ${n} revealed`} tone="ai" />
                </View>
                {m?.joined && hasSealed && !m.picked ? (
                  <Button title={sealed ? `Reveal my pick (${symOf(sealed)})` : "Reveal my pick"} kind="paper" icon="eye-outline" loading={busy === "Revealed"} disabled={!!busy || !sealed} hint="This phone doesn't hold this wallet's pick." onPress={() => run("Revealed", () => revealPick(oc!, c.id))} />
                ) : null}
                <Button title="Unwrap everyone's gifts" kind="kaki" icon="gift-outline" loading={busy === "Unwrapped"} disabled={!!busy} onPress={() => run("Unwrapped", () => unwrapCircle(oc!, c.id), celebrate)} />
                {revealed < n ? (
                  <Text size={12} color={color.faint}>
                    Picks not revealed arrive as USDC.
                  </Text>
                ) : null}
              </Card>
            ) : null}

            {c.state === "Drawn" && now < c.revealAt ? <Button title={`Unwrap in ${countdown(c.revealAt, now)}`} kind="paper" icon="time-outline" disabled onPress={() => {}} /> : null}

            {m?.joined && c.state !== "Unwrapped" ? (
              <Card>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}>
                  <View style={{ flex: 1 }}>
                    <Text weight="bold" size={15}>
                      Receive USDC instead
                    </Text>
                    <Text size={13} color={color.faint}>
                      {us ? "Required in the US" : "Whatever your Santa picks"}
                    </Text>
                  </View>
                  <Switch
                    value={m.wantsUsdc}
                    disabled={!!busy}
                    onValueChange={(v) => {
                      tap();
                      run("USDC preference", () => setWantsUsdc(oc!, c.id, v));
                    }}
                    trackColor={{ false: color.box2, true: color.ai }}
                    thumbColor="#fffdf8"
                    accessibilityLabel="Receive USDC instead"
                  />
                </View>
              </Card>
            ) : null}

            {canCancel ? <Button title="Cancel and refund" kind="paper" icon="close-circle-outline" loading={busy === "Cancelled"} disabled={!!busy} onPress={() => run("Cancelled", () => cancelCircle(oc!, c.id))} /> : null}
            {tx ? <TxHash hash={tx.hash} label={tx.label} /> : null}

            {got?.length ? (
              <>
                <SectionTitle title="Who got what" />
                <Card style={{ paddingVertical: 4 }}>
                  {got.map((d) => (
                    <Row
                      key={d.santa}
                      icon={<Mark id={symOf(d.token)} size={40} />}
                      title={`${who(d.giftee)} got ${units(d.amount, decimalsOf(d.token), 4)} ${symOf(d.token)}`}
                      meta={`from ${who(d.santa)} · tx ${short(d.tx, 6)}`}
                    />
                  ))}
                </Card>
              </>
            ) : null}

            <SectionTitle title="Members" />
            {!n ? (
              <StateBlock icon="people-outline" title="No members yet" />
            ) : (
              <Card style={{ paddingVertical: 4 }}>
                {c.members.map((a) => {
                  const x = members[a.toLowerCase()];
                  const status = c.state === "Open" ? "joined" : x?.picked ? "pick revealed" : x && x.pickHash !== ZERO_HASH ? "pick sealed" : c.state === "Drawn" ? "no pick yet" : "";
                  return (
                    <Row
                      key={a}
                      icon={<IconWell icon="person-outline" tone={a.toLowerCase() === me ? "kaki" : "ai"} />}
                      title={a.toLowerCase() === me ? `You · ${nameOf(a) ?? short(a, 6)}` : nameOf(a) ?? short(a, 6)}
                      meta={[a.toLowerCase() === c.organiser.toLowerCase() ? "Organiser" : null, status, x?.wantsUsdc ? "wants USDC" : null].filter(Boolean).join(" · ") || undefined}
                    />
                  );
                })}
              </Card>
            )}
          </>
        ) : null}
      </ScrollView>
      {reveal ? <UnwrapReveal title="Unwrapped" amount={reveal.amount} sub={reveal.sub} tx={reveal.tx} onDone={() => setReveal(null)} /> : null}
    </SafeAreaView>
  );
}

function Step({ label, at, now, done }: { label: string; at?: number; now?: number; done: boolean }) {
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <View style={[s.bar, done && { backgroundColor: color.kaki }]} />
      <Text size={12} weight="bold" color="#fbf8f1">
        {label}
      </Text>
      {at && now ? (
        <Text size={12} color="rgba(251,248,241,0.7)" numberOfLines={1}>
          {at > now ? countdown(at, now) : day(at)}
        </Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 4 },
  steps: { flexDirection: "row", gap: 8, marginTop: 16 },
  bar: { height: 4, borderRadius: 2, backgroundColor: "rgba(251,248,241,0.2)" },
  qr: { backgroundColor: "#fffdf8", padding: 12, borderRadius: radius.surface, borderWidth: 1, borderColor: color.hairline },
  santa: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: color.card, borderRadius: radius.card, padding: 18, borderWidth: 1.5, borderColor: color.kaki },
});
