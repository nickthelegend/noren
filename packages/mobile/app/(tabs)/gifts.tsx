import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, ErrorBlock, IconWell, Row, Screen, SectionTitle, Skeleton, StateBlock, Tag, Text, tap } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import type { ArtName } from "../../src/ui/art.data";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useGiftEarnings } from "../../src/state/useGiftEarnings";
import { useWallet } from "../../src/wallet/WalletProvider";
import { giftStatus, giftsDeployed, myCircles, myGifts, myStockings, type Circle, type Gift, type Stocking } from "../../src/chain/gifts";
import { decimalsOf, symOf, USDC } from "../../src/chain/onchain";
import { countdown, day, units, usdc, usdcFine } from "../../src/lib/format";
import { fmtGain } from "../../src/lib/gifts";
import { explainError } from "../../src/wallet/WalletProvider";

const TOUR = [
  { id: "gifts.santa", title: "Secret Santa", body: "One link for the group. The draw is locked on-chain; everyone unwraps on reveal day." },
  { id: "gifts.timelock", title: "Gifts that grow", body: "A stock or USDC that opens on a date or a price. USDC earns interest while it waits." },
];

export default function Gifts() {
  const router = useRouter();
  const { oc, cfg, tick } = useApp();
  const { nameOf } = useWallet();
  const deployed = giftsDeployed(oc);
  const [circles, setCircles] = useState<Circle[] | null>(null);
  const [gifts, setGifts] = useState<{ given: Gift[]; received: Gift[] } | null>(null);
  const [stockings, setStockings] = useState<Stocking[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = useChainNow(5000);
  useTour("gifts", TOUR, !!cfg);

  useEffect(() => {
    if (!oc || !deployed) return;
    let on = true;
    const fail = (e: unknown) => on && setErr(explainError(e));
    myCircles(oc).then((c) => on && setCircles(c)).catch(fail);
    myGifts(oc).then((g) => on && setGifts(g)).catch(fail);
    myStockings(oc).then((x) => on && setStockings(x)).catch(fail);
    return () => {
      on = false;
    };
  }, [oc, deployed, tick]);

  const nothing = deployed && gifts && circles && stockings && !gifts.given.length && !gifts.received.length && !circles.length && !stockings.length;

  return (
    <Screen title="Gifts">
      {cfg && !deployed ? <ErrorBlock message="Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)" /> : null}
      {err ? <ErrorBlock message={err} /> : null}

      <View style={s.tiles}>
        <Spot id="gifts.santa" style={s.tileWrap}>
          <Tile art="santa-circle" icon="people-outline" title="Secret Santa" sub="Start a circle" tone="ai" disabled={!deployed} onPress={() => router.push("/circle/new")} />
        </Spot>
        <Spot id="gifts.timelock" style={s.tileWrap}>
          <Tile art="time-lock" icon="hourglass-outline" title="Time-lock" sub="Opens on a date" tone="kaki" disabled={!deployed} onPress={() => router.push("/gift/new")} />
        </Spot>
        <View style={s.tileWrap}>
          <Tile art="market-lock" icon="trending-up-outline" title="Market-lock" sub="Opens on a price" tone="paper" disabled={!deployed} onPress={() => router.push("/gift/market")} />
        </View>
        <View style={s.tileWrap}>
          <Tile art="stocking" icon="people-circle-outline" title="Stocking" sub="Everyone chips in" tone="paper" disabled={!deployed} onPress={() => router.push("/stocking/new")} />
        </View>
      </View>

      <Card style={{ marginTop: 12 }}>
        <Row title="Group pots" meta="Pool USDC and approve spending together" right="Open ›"
          onPress={() => router.push("/pots")} />
      </Card>

      {nothing ? (
        <View style={{ alignItems: "center", marginTop: 20, gap: 8 }}>
          <Art name="empty-gifts" size={160} />
          <Text weight="bold" size={17}>
            No gifts yet
          </Text>
        </View>
      ) : null}

      {(["received", "given"] as const).map((k) =>
        !gifts || gifts[k].length ? (
          <View key={k}>
            <SectionTitle title={k === "received" ? "For you" : "You gave"} />
            {!deployed ? null : !gifts ? (
              <Card>
                <Skeleton rows={2} height={30} />
              </Card>
            ) : (
              <View style={{ gap: 10 }}>
                {gifts[k].map((g) => (
                  <GiftCard key={String(g.id)} g={g} now={now} from={k === "received" ? nameOf(g.giver) : null} onPress={() => router.push({ pathname: "/gift/[id]", params: { id: String(g.id) } })} />
                ))}
              </View>
            )}
          </View>
        ) : null,
      )}

      {circles?.length ? (
        <>
          <SectionTitle title="Secret Santa" />
          <Card style={{ paddingVertical: 6 }}>
            {circles.map((c) => (
              <Row
                key={String(c.id)}
                onPress={() => router.push({ pathname: "/circle/[id]", params: { id: String(c.id) } })}
                icon={<IconWell icon="people" />}
                title={`Secret Santa #${c.id}`}
                meta={c.state === "Unwrapped" ? `Unwrapped · ${c.members.length} ${c.members.length === 1 ? "member" : "members"}` : `${c.members.length} ${c.members.length === 1 ? "member" : "members"} · unwrap ${c.revealAt > now ? `in ${countdown(c.revealAt, now)}` : day(c.revealAt)}`}
                right={`$${usdc(c.budget)}`}
                rightMeta={c.state === "Open" ? "joining" : c.state.toLowerCase()}
              />
            ))}
          </Card>
        </>
      ) : null}

      {stockings?.length ? (
        <>
          <SectionTitle title="Stockings" />
          <Card style={{ paddingVertical: 6 }}>
            {stockings.map((x) => (
              <Row
                key={String(x.id)}
                onPress={() => router.push({ pathname: "/stocking/[id]", params: { id: String(x.id) } })}
                icon={<Mark id={symOf(x.token)} size={40} />}
                title={`Stocking for ${nameOf(x.recipient) ?? `${x.recipient.slice(0, 6)}…`}`}
                meta={x.closed ? "Closed" : `${x.chippers.length} chipped in · closes ${x.closesAt > now ? `in ${countdown(x.closesAt, now)}` : "now"}`}
                right={`$${usdc(x.total)}`}
              />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function GiftCard({ g, now, from, onPress }: { g: Gift; now: number; from: string | null; onPress: () => void }) {
  const { hold } = useApp();
  const { earnings, error: earningsError } = useGiftEarnings(g);
  const sym = symOf(g.token);
  const isStock = g.token.toLowerCase() !== USDC.toLowerCase();
  const u = g.opened || g.refunded ? g.amount : g.value || g.amount;
  const price8 = isStock ? hold?.stocks.find((x) => x.token.toLowerCase() === g.token.toLowerCase())?.price8 ?? null : null;
  const worth6 = isStock ? (price8 !== null ? (u * price8) / 10n ** 10n : null) : u;
  const waiting = !g.opened && !g.refunded;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.gift, shadow.card, pressed && { opacity: 0.85 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Mark id={sym} size={42} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text weight="bold" size={18} mono numberOfLines={1}>
            {units(u, decimalsOf(g.token), 4)} {sym}
          </Text>
          <Text size={13} color={color.faint} numberOfLines={1}>
            {worth6 !== null ? `$${usdc(worth6)} now` : "…"}
            {from ? ` · from ${from}` : ""}
          </Text>
        </View>
        <Tag label={giftStatus(g, now)} tone={g.opened ? "ok" : g.refunded ? "muted" : "ai"} />
      </View>
      {waiting ? (
        <View style={s.giftFoot}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
            <Ionicons name={isStock ? "trending-up" : "leaf-outline"} size={14} color={color.ok} />
            <Text size={13} weight="bold" color={color.ok} numberOfLines={1}>
              {earnings?.kind === "interest" ? `+${usdcFine(earnings.amount)} interest · variable` : earnings?.kind === "dividends" ? `${fmtGain(earnings.pct)} in dividends` : earningsError ? "Earnings unavailable" : "Reading earnings…"}
            </Text>
          </View>
          <Text size={13} weight="bold" color={color.kakiInk}>
            {g.unlockAt > now ? `opens in ${countdown(g.unlockAt, now)}` : g.unlockAt === 0 ? "on a price" : "ready"}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function Tile({ art, icon, title, sub, tone, onPress, disabled }: { art: ArtName; icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; tone: "ai" | "kaki" | "paper"; onPress: () => void; disabled?: boolean }) {
  const bg = disabled ? color.box2 : tone === "ai" ? color.ai : tone === "kaki" ? color.kaki : color.card;
  const fg = disabled ? color.faint : tone === "paper" ? color.ink : "#fffdf8";
  const subFg = disabled ? color.faint : tone === "paper" ? color.dim : "rgba(251,248,241,0.75)";
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${sub}`}
      accessibilityState={{ disabled: !!disabled }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [s.tile, shadow.card, { backgroundColor: bg }, tone === "paper" && !disabled && s.paper, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={[s.tileIcon, tone === "paper" && { backgroundColor: color.aiWash }]}>
          <Ionicons name={icon} size={20} color={disabled ? color.faint : tone === "paper" ? color.ai : "#fffdf8"} />
        </View>
        <Art name={art} size={56} style={{ marginTop: -6, marginRight: -6 }} />
      </View>
      <View>
        <Text weight="bold" size={16} color={fg} numberOfLines={1}>
          {title}
        </Text>
        <Text size={13} color={subFg} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  tileWrap: { width: "48.5%", flexGrow: 1 },
  tile: { borderRadius: radius.card, padding: 14, gap: 12, minHeight: 132, justifyContent: "space-between" },
  paper: { borderWidth: 1, borderColor: color.hairline },
  tileIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(251,248,241,0.16)", alignItems: "center", justifyContent: "center" },
  gift: { backgroundColor: color.card, borderRadius: radius.card, padding: 16, borderWidth: 1, borderColor: color.hairline, gap: 12 },
  giftFoot: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: color.hairline },
});
