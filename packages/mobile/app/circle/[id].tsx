// A Secret Santa circle: share the invite link, members join (paying the budget unless the organiser pays), the
// organiser draws after joining closes (committed seed + blockhash), each Santa sees only their giftee and seals a
// pick, and on reveal day anyone unwraps: every pick is bought and lands with its giftee in one transaction.
import React, { useEffect, useState } from "react";
import { ScrollView, Share, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import type { Address, Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, IconWell, KV, Row, SectionTitle, SheetHeader, Skeleton, StateBlock, Tag, Text, TxHash, tap } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { color, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useToast } from "../../src/ui/Toast";
import { useWallet, explainError } from "../../src/wallet/WalletProvider";
import {
  cancelCircle,
  circleSecrets,
  commitPick,
  drawCircle,
  gifteeOf,
  joinCircle,
  readCircle,
  readMember,
  revealPick,
  setWantsUsdc,
  unwrapCircle,
  type Circle,
  type Member,
} from "../../src/chain/gifts";
import { STOCKS, USDC, symOf } from "../../src/chain/onchain";
import { circleLink, claimKeyFrom } from "../../src/lib/links";
import { countdown, day, short, usdc } from "../../src/lib/format";
import { geoCountry } from "../../src/state/region";

const ZERO = "0x0000000000000000000000000000000000000000";
const PICKS: { sym: string; token: Address }[] = [{ sym: "USDC", token: USDC }, ...STOCKS.slice(0, 7).map((s) => ({ sym: s.sym, token: s.token }))];

export default function CircleScreen() {
  const { id, k } = useLocalSearchParams<{ id: string; k?: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc } = app;
  const { address, createTestWallet } = useWallet();
  const toast = useToast();
  const cid = /^\d+$/.test(id ?? "") ? BigInt(id!) : null;
  const [c, setC] = useState<Circle | null>(null);
  const [m, setM] = useState<Member | null>(null);
  const [giftee, setGiftee] = useState<Address | null>(null);
  const [invite, setInvite] = useState<Hex | null>(claimKeyFrom(k ?? ""));
  const [myPick, setMyPick] = useState<Address | null>(null);
  const [pick, setPick] = useState<Address>(USDC);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const [us, setUs] = useState(false);
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));

  const load = async () => {
    if (!oc || cid === null) return;
    try {
      const x = await readCircle(oc, cid);
      setC(x);
      setM(await readMember(oc, cid, oc.address));
      setGiftee(x.state === "Drawn" || x.state === "Unwrapped" ? await gifteeOf(oc, cid, oc.address).catch(() => null) : null);
      const sec = await circleSecrets(cid);
      if (sec.invite) setInvite((v) => v ?? sec.invite!);
      setMyPick(sec.pick?.token ?? null);
      setErr(null);
    } catch (e) {
      setErr(explainError(e));
    }
  };
  useEffect(() => {
    load();
  }, [oc, cid, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    geoCountry().then((g) => setUs(g === "US"));
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const run = async (label: string, f: () => Promise<Hex>) => {
    setBusy(label);
    try {
      const h = await f();
      setTx({ label, hash: h });
      toast({ kind: "ok", text: `${label}: done`, tx: h });
      app.refresh();
      await load();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  };

  const me = address?.toLowerCase() ?? "";
  const organiser = !!c && c.organiser.toLowerCase() === me;
  const link = c && invite ? circleLink(c.id, invite) : null;
  const n = c?.members.length ?? 0;
  const canCancel = !!c && c.state === "Open" && ((now > c.joinUntil && n < 3) || now > c.revealAt + 7 * 86400);

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title={cid !== null ? `Secret Santa #${cid}` : "Secret Santa"} sub="Base · fork" onClose={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/gifts"))} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }}>
        {cid === null ? <ErrorBlock message="This circle link is incomplete." /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {!address ? (
          <Button title="Create test wallet to join" kind="kaki" onPress={() => createTestWallet().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
        ) : !c && !err ? (
          <Card>
            <Skeleton rows={3} />
          </Card>
        ) : c ? (
          <>
            <View style={[s.hero, shadow.float]}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Tag label={c.state === "Open" ? "Joining" : c.state === "Drawn" ? "Drawn" : c.state === "Unwrapped" ? "Unwrapped" : c.state} tone="kaki" />
                <Text size={13} weight="bold" color="rgba(251,248,241,0.75)">
                  {n} member{n === 1 ? "" : "s"}
                </Text>
              </View>
              <Text weight="bold" size={34} color="#fbf8f1" mono>
                ${usdc(c.budget)}
              </Text>
              <Text size={13} color="rgba(251,248,241,0.75)">
                per gift · {c.organiserPays ? "organiser pays" : "each member pays"}
              </Text>
              <View style={s.steps}>
                <Step label="Join" at={c.joinUntil} now={now} done={c.state !== "Open" || now > c.joinUntil} />
                <Step label="Draw" done={c.state !== "Open"} />
                <Step label="Unwrap" at={c.revealAt} now={now} done={c.state === "Unwrapped"} />
              </View>
            </View>

            {organiser && link && c.state === "Open" ? (
              <Card style={{ alignItems: "center", gap: 12 }}>
                <View style={s.qr}>
                  <QRCode value={link} size={168} color={color.ai} backgroundColor="#fffdf8" />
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
                  title={c.organiserPays ? "Join the circle" : `Join · pay ${usdc(c.budget)} USDC`}
                  kind="kaki"
                  icon="people-outline"
                  loading={busy === "Join"}
                  disabled={!!busy || now > c.joinUntil}
                  hint="Joining has closed."
                  onPress={() => run("Join", () => joinCircle(oc!, c, invite))}
                />
              ) : (
                <StateBlock tone="warn" icon="key-outline" title="No invite key" body="Open the full invite link you were sent." />
              )
            ) : null}

            {organiser && c.state === "Open" ? (
              <Button
                title={now <= c.joinUntil ? `Draw after joining closes (${countdown(c.joinUntil, now)})` : n < 3 ? "Needs 3 members to draw" : c.organiserPays ? `Draw · fund ${usdc(c.budget * BigInt(n))} USDC` : "Draw names"}
                icon="shuffle-outline"
                loading={busy === "Draw"}
                disabled={!!busy || now <= c.joinUntil || n < 3}
                onPress={() => run("Draw", () => drawCircle(oc!, c))}
              />
            ) : null}

            {m?.joined && giftee ? (
              <Card style={{ gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <IconWell icon="gift" tone="kaki" size={44} />
                  <View style={{ flex: 1 }}>
                    <Text size={13} weight="bold" color={color.faint}>
                      You're the Santa for
                    </Text>
                    <Text weight="bold" mono size={16}>
                      {short(giftee, 8)}
                    </Text>
                  </View>
                </View>
                {c.state === "Drawn" && m.pickHash === `0x${"0".repeat(64)}` ? (
                  <>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {PICKS.map((p) => (
                        <Chip key={p.sym} label={p.sym} active={pick === p.token} onPress={() => setPick(p.token)} icon={<Mark id={p.sym} size={22} />} />
                      ))}
                    </View>
                    <Button title={`Seal ${symOf(pick)} as my pick`} kind="kaki" icon="lock-closed-outline" loading={busy === "Seal"} disabled={!!busy || now >= c.revealAt} hint="Picks closed at reveal time." onPress={() => run("Seal", () => commitPick(oc!, c.id, pick))} />
                  </>
                ) : c.state === "Drawn" && !m.picked ? (
                  <Button
                    title={myPick ? `Reveal my pick (${symOf(myPick)})` : "Reveal my pick"}
                    kind="kaki"
                    icon="eye-outline"
                    loading={busy === "Reveal"}
                    disabled={!!busy || !myPick}
                    hint="This phone doesn't hold your pick's salt."
                    onPress={() => run("Reveal", () => revealPick(oc!, c.id))}
                  />
                ) : m.picked ? (
                  <KV k="Your pick" v={symOf(m.pick)} />
                ) : null}
              </Card>
            ) : null}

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

            {c.state === "Drawn" ? (
              <Button title={now < c.revealAt ? `Unwrap in ${countdown(c.revealAt, now)}` : "Unwrap everyone's gifts"} kind="kaki" icon="sparkles-outline" loading={busy === "Unwrap"} disabled={!!busy || now < c.revealAt} onPress={() => run("Unwrap", () => unwrapCircle(oc!, c.id))} />
            ) : null}
            {canCancel ? <Button title="Cancel and refund" kind="paper" icon="close-circle-outline" loading={busy === "Cancel"} disabled={!!busy} onPress={() => run("Cancel", () => cancelCircle(oc!, c.id))} /> : null}
            {tx ? <TxHash hash={tx.hash} label={tx.label} /> : null}

            <SectionTitle title="Members" />
            {!n ? (
              <StateBlock icon="people-outline" title="No members yet" />
            ) : (
              <Card style={{ paddingVertical: 4 }}>
                {c.members.map((a) => (
                  <Row key={a} icon={<IconWell icon="person-outline" tone={a.toLowerCase() === me ? "kaki" : "ai"} />} title={a.toLowerCase() === me ? "You" : short(a, 8)} meta={a.toLowerCase() === c.organiser.toLowerCase() ? "Organiser" : undefined} />
                ))}
              </Card>
            )}
            {c.organiser !== ZERO ? (
              <Text size={12} color={color.faint} mono>
                organiser {short(c.organiser, 8)}
              </Text>
            ) : null}
          </>
        ) : null}
      </ScrollView>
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
  steps: { flexDirection: "row", gap: 10, marginTop: 16 },
  bar: { height: 4, borderRadius: 2, backgroundColor: "rgba(251,248,241,0.2)" },
  qr: { backgroundColor: "#fffdf8", padding: 12, borderRadius: radius.surface, borderWidth: 1, borderColor: color.hairline },
});
