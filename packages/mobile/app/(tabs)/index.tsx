import React, { useEffect, useState } from "react";
import { Image, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, ErrorBlock, Headline, IconButton, IconWell, Money, Row, Screen, SectionTitle, Skeleton, StateBlock, Tag, Text, tap } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { usePullRefresh } from "../../src/state/usePullRefresh";
import { readActivity, type Activity } from "../../src/chain/activity";
import { ago, countdown, short, units, usd8, usdc } from "../../src/lib/format";
import { availableOf } from "../../src/lib/credit";
import { statusLabel } from "../../src/lib/disputes";
import { TAGLINE } from "../../src/lib/copy";
import { STOCK_DECIMALS, symOf, decimalsOf } from "../../src/chain/onchain";
import { explainError, useWallet, walletLabel } from "../../src/wallet/WalletProvider";

const TOUR = [
  { id: "home.total", title: "One balance", body: "USDC, your Coinbase stocks at the Chainlink price, and the credit you can spend." },
  { id: "home.actions", title: "Pay, send, borrow, gift", body: "Pay any Noren merchant with stocks, USDC or credit, privately if you like. Every protected payment can be refunded in days." },
  { id: "home.credit", title: "Credit against stocks", body: "Lock a stock, get a USDC line, pay in 3." },
  { id: "home.settings", title: "Settings", body: "Your address, the fork faucet and the region check live here." },
];

export default function Home() {
  const router = useRouter();
  const app = useApp();
  const { slot } = useWallet();
  const { hold, holdError, cfg, cfgError, line, position, creditAvailable, protectedPayments, oc } = app;
  const pull = usePullRefresh(app.refresh);
  const [acts, setActs] = useState<Activity[] | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const now = useChainNow(5000);

  useEffect(() => {
    if (!oc || !cfg) return;
    let on = true;
    readActivity(oc.pub, cfg, oc.address, oc.stocksFrom)
      .then((a) => on && (setActs(a), setActErr(null)))
      .catch((e) => on && setActErr(explainError(e)));
    return () => {
      on = false;
    };
  }, [app.tick]); // eslint-disable-line react-hooks/exhaustive-deps

  useTour("home", TOUR, !!hold);

  const stocks6 = hold ? hold.stocks.reduce((s, x) => s + x.value8 / 100n, 0n) : null;
  const total = hold && stocks6 !== null && creditAvailable !== null ? hold.usdc + stocks6 + creditAvailable : null;
  const attention = (protectedPayments ?? []).filter((p) => p.state === "Disputed" || p.state === "Contested" || (p.state === "Held" && p.windowEnd > now));
  const held = hold?.stocks.filter((s) => s.balance > 0n) ?? [];
  const rest = hold?.stocks.filter((s) => s.balance === 0n) ?? [];

  const ACTIONS: { k: string; label: string; icon: keyof typeof Ionicons.glyphMap; on: () => void }[] = [
    { k: "pay", label: "Pay", icon: "scan-outline", on: () => router.push("/(tabs)/pay") },
    { k: "send", label: "Send", icon: "paper-plane-outline", on: () => router.push("/send") },
    { k: "credit", label: "Credit", icon: "layers-outline", on: () => router.push("/credit") },
    { k: "gift", label: "Gift", icon: "gift-outline", on: () => router.push("/(tabs)/gifts") },
  ];

  return (
    <Screen
      scrollProps={{ refreshControl: <RefreshControl {...pull} tintColor={color.ai} /> }}
      header={
        <View style={s.header}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Image source={require("../../assets/mark.png")} style={s.mark} accessibilityIgnoresInvertColors />
            <Text weight="black" size={22} color={color.ai} style={{ letterSpacing: -0.7 }}>
              Noren
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable onPress={() => router.push("/settings")} style={s.chip} accessibilityRole="button" accessibilityLabel={`${walletLabel(slot)}, ${oc?.address ?? ""}`}>
              <View style={s.dot} />
              <Text size={13} weight="bold" color={color.kakiInk}>
                W{slot}
              </Text>
              <Text size={13} mono color={color.dim}>
                {short(oc?.address, 4)}
              </Text>
            </Pressable>
            <Spot id="home.settings">
              <IconButton icon="settings-outline" label="Settings" onPress={() => router.push("/settings")} />
            </Spot>
          </View>
        </View>
      }
    >
      <View style={{ marginBottom: 14 }}>
        <Headline parts={TAGLINE} size={24} />
      </View>

      {cfgError ? <ErrorBlock message={cfgError} onRetry={app.refresh} /> : null}

      <Spot id="home.total">
        <View style={[s.hero, shadow.float]}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text size={13} weight="bold" color="rgba(251,248,241,0.72)">
              Total balance
            </Text>
            <View style={s.heroTag}>
              <Mark id="BASE" size={16} />
              <Text size={12} weight="bold" color="#fbf8f1">
                Base · fork
              </Text>
            </View>
          </View>
          <View style={{ minHeight: 60, justifyContent: "center", marginTop: 6 }}>
            {total !== null ? <Money value={Number(total) / 1e6} size={46} color="#fbf8f1" /> : holdError ? <Text color="#fbf8f1">–</Text> : <Skeleton rows={1} height={40} style={{ width: 200 }} />}
          </View>
          <View style={s.split}>
            <Split label="USDC" value={hold ? usdc(hold.usdc) : null} />
            <Split label="Stocks" value={stocks6 !== null ? usdc(stocks6) : null} />
            <Split label="Credit" value={creditAvailable !== null ? usdc(creditAvailable) : null} />
          </View>
        </View>
      </Spot>
      {holdError ? (
        <View style={{ marginTop: 12 }}>
          <ErrorBlock message={holdError} onRetry={app.refresh} />
        </View>
      ) : null}

      <Spot id="home.actions" style={s.actions}>
        {ACTIONS.map((a) => (
          <Pressable
            key={a.k}
            testID={`home-${a.k}`}
            onPress={() => {
              tap();
              a.on();
            }}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            style={({ pressed }) => [s.action, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <View style={[s.actionIcon, a.k === "pay" && { backgroundColor: color.kaki }]}>
              <Ionicons name={a.icon} size={22} color={a.k === "pay" ? "#fffdf8" : color.ai} />
            </View>
            <Text size={13} weight="bold">
              {a.label}
            </Text>
          </Pressable>
        ))}
      </Spot>

      {/* Credit line */}
      <Spot id="home.credit">
        <Pressable onPress={() => router.push("/credit")} accessibilityRole="button" accessibilityLabel="Credit line">
          <Card style={{ marginTop: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <IconWell icon="layers-outline" />
              <View style={{ flex: 1 }}>
                <Text weight="bold" size={16}>
                  {line ? "Credit line" : "Open a credit line"}
                </Text>
                <Text size={13} color={color.faint}>
                  {line ? `Expires ${new Date(line.expiry * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Against your Coinbase stocks"}
                </Text>
              </View>
              {line ? <Tag label={position?.live ? "Live" : "Syncing"} tone={position?.live ? "ok" : "kaki"} /> : <Ionicons name="chevron-forward" size={18} color={color.faint} />}
            </View>
            {app.linesError ? (
              <Text size={13} color={color.bad} style={{ marginTop: 10 }}>
                {app.linesError}
              </Text>
            ) : line ? (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
                <Mini k="Limit" v={usdc(line.limit)} />
                <Mini k="Available" v={usdc(availableOf(line.limit, line.drawn, line.repaid))} tone={color.ok} />
                <Mini k="Owed" v={usdc(line.drawn - line.repaid)} tone={line.drawn > line.repaid ? color.kakiInk : undefined} />
              </View>
            ) : null}
          </Card>
        </Pressable>
      </Spot>

      {attention.length ? (
        <>
          <SectionTitle title="Protected payments" action="Disputes" onAction={() => router.push("/(tabs)/disputes")} />
          <Card style={{ paddingVertical: 6 }}>
            {attention.slice(0, 3).map((p) => {
              const st = statusLabel(p.state, p.bonded);
              return (
                <Row
                  key={p.id}
                  onPress={() => router.push({ pathname: "/dispute/[id]", params: { id: p.id } })}
                  icon={<Mark id={symOf(p.token)} size={40} />}
                  title={st.label}
                  meta={p.deadline ? `${p.state === "Held" ? "Refundable for" : "Due in"} ${countdown(p.deadline, now)}` : undefined}
                  right={`${units(p.amount, decimalsOf(p.token), 4)} ${symOf(p.token)}`}
                  monoRight
                />
              );
            })}
          </Card>
        </>
      ) : null}

      <SectionTitle title="Coinbase stocks" />
      <Card style={{ paddingVertical: 6 }}>
        {!hold ? (
          <Skeleton rows={4} height={36} style={{ paddingVertical: 10 }} />
        ) : (
          [...held, ...rest].map((x) => (
            <Row
              key={x.sym}
              icon={<Mark id={x.sym} size={40} />}
              title={x.name}
              meta={`${x.sym}c · $${usd8(x.price8)}`}
              right={x.balance > 0n ? `$${usd8(x.value8)}` : "–"}
              rightMeta={x.balance > 0n ? `${units(x.balance, STOCK_DECIMALS, 4)} ${x.balance === 10n ** BigInt(STOCK_DECIMALS) ? "share" : "shares"}` : "none held"}
            />
          ))
        )}
      </Card>

      <SectionTitle title="Recent activity" />
      {actErr ? (
        <ErrorBlock message={actErr} />
      ) : !acts ? (
        <Card>
          <Skeleton rows={3} height={30} />
        </Card>
      ) : !acts.length ? (
        <StateBlock icon="time-outline" title="Nothing yet" body="Fork faucet in Settings, then pay a link." action="Settings" onAction={() => router.push("/settings")} />
      ) : (
        <Card style={{ paddingVertical: 6 }}>
          {acts.map((a) => (
            <Row
              key={a.id}
              icon={<IconWell icon={ICON[a.kind]} tone={a.sign === "+" ? "ok" : a.kind === "protect" ? "kaki" : "ai"} />}
              title={a.title}
              meta={`${ago(a.at)} · tx ${short(a.tx, 6)}`}
              right={`${a.sign}${a.amount}`}
              rightColor={a.sign === "+" ? color.ok : color.ink}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}

const ICON: Record<Activity["kind"], keyof typeof Ionicons.glyphMap> = {
  in: "arrow-down",
  out: "arrow-up",
  credit: "layers-outline",
  protect: "shield-checkmark-outline",
  pay: "bag-check-outline",
};

function Split({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text size={12} weight="bold" color="rgba(251,248,241,0.62)">
        {label}
      </Text>
      <Text size={15} weight="bold" mono color="#fbf8f1" numberOfLines={1} adjustsFontSizeToFit>
        {value ?? "…"}
      </Text>
    </View>
  );
}

function Mini({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <View style={s.mini}>
      <Text size={12} weight="bold" color={color.faint}>
        {k}
      </Text>
      <Text size={15} weight="bold" mono color={tone ?? color.ink} numberOfLines={1} adjustsFontSizeToFit>
        {v}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 52, marginBottom: 8 },
  mark: { width: 32, height: 32, borderRadius: 9 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: color.card, borderWidth: 1, borderColor: color.hairline, paddingHorizontal: 12, minHeight: 44, borderRadius: 22 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.kaki },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20 },
  heroTag: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: "rgba(251,248,241,0.12)" },
  split: { flexDirection: "row", gap: 12, marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: "rgba(251,248,241,0.14)" },
  actions: { flexDirection: "row", justifyContent: "space-between", marginTop: 16 },
  action: { alignItems: "center", gap: 6, flex: 1, minHeight: 76 },
  actionIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.card, borderWidth: 1, borderColor: color.hairline, alignItems: "center", justifyContent: "center" },
  mini: { flex: 1, backgroundColor: color.box, borderRadius: 14, padding: 12, minWidth: 0 },
});
