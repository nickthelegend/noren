import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, ErrorBlock, IconWell, Row, Screen, SectionTitle, Skeleton, StateBlock, Tag, Text, tap } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { giftStatus, giftsDeployed, myCircles, myGifts, type Circle, type Gift } from "../../src/chain/gifts";
import { decimalsOf, symOf } from "../../src/chain/onchain";
import { day, units, usdc } from "../../src/lib/format";
import { explainError } from "../../src/wallet/WalletProvider";

const TOUR = [
  { id: "gifts.santa", title: "Secret Santa", body: "One link for the group. The draw is locked on-chain; everyone unwraps on reveal day." },
  { id: "gifts.timelock", title: "Time-lock gifts", body: "A stock or USDC that opens on a date. Unclaimed gifts come back to you." },
];

export default function Gifts() {
  const router = useRouter();
  const { oc, cfg, tick } = useApp();
  const deployed = giftsDeployed(oc);
  const [circles, setCircles] = useState<Circle[] | null>(null);
  const [gifts, setGifts] = useState<{ given: Gift[]; received: Gift[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useTour("gifts", TOUR, !!cfg);

  useEffect(() => {
    if (!oc || !deployed) return;
    let on = true;
    myCircles(oc)
      .then((c) => on && setCircles(c))
      .catch((e) => on && setErr(explainError(e)));
    myGifts(oc)
      .then((g) => on && setGifts(g))
      .catch((e) => on && setErr(explainError(e)));
    return () => {
      on = false;
    };
  }, [oc, deployed, tick]);

  const now = useChainNow(5000);
  return (
    <Screen title="Gifts">
      {cfg && !deployed ? <ErrorBlock message="Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)" /> : null}
      {err ? <ErrorBlock message={err} /> : null}

      <View style={s.tiles}>
        <Spot id="gifts.santa" style={{ flex: 1 }}>
          <Tile icon="people-outline" title="Secret Santa" sub="Start a circle" tone="ai" disabled={!deployed} onPress={() => router.push("/circle/new")} />
        </Spot>
        <Spot id="gifts.timelock" style={{ flex: 1 }}>
          <Tile icon="hourglass-outline" title="Time-lock" sub="Gift a stock" tone="kaki" disabled={!deployed} onPress={() => router.push("/gift/new")} />
        </Spot>
      </View>

      <SectionTitle title="Your circles" />
      {!deployed ? (
        <StateBlock icon="people-outline" title="No circles" body="Gifts open when NorenGifts is on this stack." />
      ) : !circles ? (
        <Card>
          <Skeleton rows={2} height={30} />
        </Card>
      ) : !circles.length ? (
        <StateBlock icon="people-outline" title="No circles yet" action="Start one" onAction={() => router.push("/circle/new")} />
      ) : (
        <Card style={{ paddingVertical: 6 }}>
          {circles.map((c) => (
            <Row
              key={String(c.id)}
              onPress={() => router.push({ pathname: "/circle/[id]", params: { id: String(c.id) } })}
              icon={<IconWell icon="people" />}
              title={`Secret Santa #${c.id}`}
              meta={`${c.members.length} members · reveal ${day(c.revealAt)}`}
              right={`$${usdc(c.budget)}`}
              rightMeta={c.state}
            />
          ))}
        </Card>
      )}

      {(["received", "given"] as const).map((k) => (
        <View key={k}>
          <SectionTitle title={k === "received" ? "Gifts for you" : "Gifts you sent"} />
          {!deployed ? (
            <StateBlock icon="gift-outline" title="No gifts" body="Gifts open when NorenGifts is on this stack." />
          ) : !gifts ? (
            <Card>
              <Skeleton rows={2} height={30} />
            </Card>
          ) : !gifts[k].length ? (
            <StateBlock icon="gift-outline" title={k === "received" ? "Nothing for you yet" : "No gifts yet"} action={k === "given" ? "Send one" : undefined} onAction={() => router.push("/gift/new")} />
          ) : (
            <Card style={{ paddingVertical: 6 }}>
              {gifts[k].map((g) => (
                <Row
                  key={String(g.id)}
                  onPress={() => router.push({ pathname: "/gift/[id]", params: { id: String(g.id) } })}
                  icon={<Mark id={symOf(g.token)} size={40} />}
                  title={`${units(g.value || g.amount, decimalsOf(g.token), 4)} ${symOf(g.token)}`}
                  meta={g.unlockAt > now ? `Opens ${day(g.unlockAt)}` : `Unlocked ${day(g.unlockAt)}`}
                  right={giftStatus(g, now)}
                  rightColor={g.opened ? color.ok : g.refunded ? color.dim : color.ai}
                />
              ))}
            </Card>
          )}
        </View>
      ))}
    </Screen>
  );
}

function Tile({ icon, title, sub, tone, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; tone: "ai" | "kaki"; onPress: () => void; disabled?: boolean }) {
  const bg = tone === "ai" ? color.ai : color.kaki;
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [s.tile, shadow.card, { backgroundColor: disabled ? color.box2 : bg }, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      <View style={s.tileIcon}>
        <Ionicons name={icon} size={22} color={disabled ? color.faint : "#fffdf8"} />
      </View>
      <View>
        <Text weight="bold" size={17} color={disabled ? color.faint : "#fffdf8"}>
          {title}
        </Text>
        <Text size={13} color={disabled ? color.faint : "rgba(251,248,241,0.75)"}>
          {sub}
        </Text>
      </View>
      {disabled ? <Tag label="Setup required" tone="kaki" /> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: "row", gap: 10, marginTop: 4 },
  tile: { borderRadius: radius.card, padding: 16, gap: 14, minHeight: 150, justifyContent: "space-between" },
  tileIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(251,248,241,0.16)", alignItems: "center", justifyContent: "center" },
});
