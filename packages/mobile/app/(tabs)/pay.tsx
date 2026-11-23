import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, ErrorBlock, Field, Headline, IconWell, Screen, SectionTitle, Skeleton, Tag, Text, tap } from "../../src/ui/kit";
import { FEATURES, TAGLINE } from "../../src/lib/copy";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useMerchant } from "../../src/state/useMerchant";
import { claimKeyFrom, giftIdFrom, invoiceIdFrom, linkKeyFrom, linkKind, stockingIdFrom } from "../../src/lib/links";
import { bps, duration, short } from "../../src/lib/format";

const TOUR = [
  { id: "pay.link", title: "Paste or scan", body: "Any Noren checkout link opens here." },
  { id: "pay.scan", title: "Scan a QR", body: "Checkout, send and gift QR codes all work." },
  { id: "pay.ways", title: "Four ways to pay", body: "Every Noren checkout takes your stocks, USDC or credit, and can hide you from the shop." },
  { id: "pay.protected", title: "Every payment protected", body: "Merchants with Noren protection refund in days, or their bond does." },
];

const WAYS: { k: string; icon: keyof typeof Ionicons.glyphMap; title: string; sub: string }[] = [
  { k: "stock", icon: "trending-up-outline", title: "Pay with stocks", sub: "A Coinbase stock at the Chainlink price; the shop gets USDC" },
  { k: "usdc", icon: "logo-usd", title: "Pay with USDC", sub: "Straight to the shop on Base" },
  { k: "credit", icon: "layers-outline", title: "Pay on credit", sub: "From a line against your stocks, or in 3 parts" },
  { k: "private", icon: "eye-off-outline", title: "Pay privately", sub: "A zero-knowledge proof: the shop never learns who paid" },
];

export default function Pay() {
  const router = useRouter();
  const { cfg, cfgError, refresh } = useApp();
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const demo = cfg?.credit?.protectDemo ?? null;
  const m = useMerchant(demo?.merchant ?? null);
  useTour("pay", TOUR, !!cfg);

  function open(t: string) {
    const kind = linkKind(t);
    setErr(null);
    if (kind === "pay") return router.push({ pathname: "/invoice/[id]", params: { id: invoiceIdFrom(t)!, link: t.trim() } });
    if (kind === "claim") return router.push({ pathname: "/claim", params: { k: claimKeyFrom(t)! } });
    if (kind === "gift") return router.push({ pathname: "/gift/[id]", params: { id: giftIdFrom(t, "gift")!, k: linkKeyFrom(t) ?? "" } });
    if (kind === "stocking") return router.push({ pathname: "/stocking/[id]", params: { id: stockingIdFrom(t)! } });
    if (kind === "circle") return router.push({ pathname: "/circle/[id]", params: { id: giftIdFrom(t, "circle")!, k: linkKeyFrom(t) ?? "" } });
    setErr("That isn't a Noren link. A checkout link ends in #/pay/0x… (64 hex characters).");
  }

  return (
    <Screen title="Pay">
      {cfgError ? <ErrorBlock message={cfgError} onRetry={refresh} /> : null}
      <View style={{ marginBottom: 14 }}>
        <Headline parts={TAGLINE} size={24} />
      </View>
      <Spot id="pay.ways">
        <Card style={{ paddingVertical: 4, marginBottom: 12 }}>
          {WAYS.map((w, i) => (
            <View key={w.k} style={[s.way, i > 0 && s.wayLine]}>
              <IconWell icon={w.icon} tone={w.k === "private" ? "kaki" : "ai"} size={40} />
              <View style={{ flex: 1 }}>
                <Text weight="bold" size={15}>
                  {w.title}
                </Text>
                <Text size={13} color={color.dim}>
                  {w.sub}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      </Spot>
      <Spot id="pay.link">
        <Card style={{ gap: 12 }}>
          <Field
            label="Payment link"
            value={text}
            onChangeText={(t) => {
              setText(t);
              setErr(null);
            }}
            placeholder="https://…/#/pay/0x…"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => open(text)}
            style={{ fontFamily: "SpaceMono_400Regular", fontSize: 14 }}
          />
          {err ? (
            <Text size={13} color={color.bad}>
              {err}
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button
              title="Paste"
              kind="paper"
              icon="clipboard-outline"
              style={{ flex: 1 }}
              onPress={async () => {
                const t = (await Clipboard.getStringAsync().catch(() => "")) ?? "";
                setText(t);
                if (t) open(t);
              }}
            />
            <Button title="Open" style={{ flex: 1 }} disabled={!text.trim()} onPress={() => open(text)} />
          </View>
        </Card>
      </Spot>

      <Spot id="pay.scan">
        <Pressable
          onPress={() => {
            tap();
            router.push("/scan");
          }}
          accessibilityRole="button"
          accessibilityLabel="Scan a QR code"
          style={({ pressed }) => [s.scan, pressed && { opacity: 0.85 }]}
        >
          <View style={s.scanIcon}>
            <Ionicons name="scan" size={26} color="#fffdf8" />
          </View>
          <View style={{ flex: 1 }}>
            <Text weight="bold" size={17} color="#fffdf8">
              Scan a QR code
            </Text>
            <Text size={13} color="rgba(251,248,241,0.7)">
              Checkout · send · gift
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#fffdf8" />
        </Pressable>
      </Spot>

      <SectionTitle title={FEATURES.protect.title} />
      <Spot id="pay.protected">
        {!cfg ? (
          <Card>
            <Skeleton rows={2} />
          </Card>
        ) : !cfg.credit?.protect ? (
          <ErrorBlock message="Setup required: NorenProtect isn't in this server's config (pnpm dev:all on the base branch)" onRetry={refresh} />
        ) : !demo ? (
          <ErrorBlock message="Setup required: the fork has no demo merchant with protection terms (protectDemo in /config)" />
        ) : (
          <Pressable onPress={() => router.push({ pathname: "/protected", params: { merchant: demo.merchant } })} accessibilityRole="button">
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <IconWell icon="film-outline" tone="kaki" size={44} />
                <View style={{ flex: 1 }}>
                  <Text weight="bold" size={16}>
                    AI video app
                  </Text>
                  <Text size={12} mono color={color.faint}>
                    {short(demo.merchant, 8)}
                  </Text>
                </View>
                <Tag label="Test merchant · fork" tone="kaki" />
              </View>
              {m.error ? (
                <ErrorBlock message={m.error} />
              ) : (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <Tag label={m.terms ? `${duration(m.terms.windowSeconds)} to dispute` : "…"} tone="ai" />
                  <Tag label={m.terms ? `${bps(m.terms.penaltyBps)} penalty` : "…"} />
                  <Tag label={m.terms ? (m.terms.bondMode ? "Bond-backed" : "Escrow") : "…"} />
                  <Tag label={m.record ? `${m.record.payments} payments · ${m.record.disputes} disputes` : "…"} />
                </View>
              )}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Ionicons name="shield-checkmark" size={16} color={color.ok} />
                <Text size={14} weight="bold" color={color.ok} style={{ flex: 1 }}>
                  Protected · refundable in days
                </Text>
                <Ionicons name="chevron-forward" size={18} color={color.faint} />
              </View>
            </Card>
          </Pressable>
        )}
      </Spot>
    </Screen>
  );
}

const s = StyleSheet.create({
  way: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  wayLine: { borderTopWidth: 1, borderTopColor: color.hairline },
  scan: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: color.ai, borderRadius: radius.card, padding: 18, marginTop: 12, minHeight: 80 },
  scanIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(251,248,241,0.14)", alignItems: "center", justifyContent: "center" },
});
