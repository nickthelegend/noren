import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, ErrorBlock, Field, IconWell, Screen, SectionTitle, Skeleton, Tag, Text, tap } from "../../src/ui/kit";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useMerchant } from "../../src/state/useMerchant";
import { claimKeyFrom, giftIdFrom, invoiceIdFrom, linkKeyFrom, linkKind, stockingIdFrom } from "../../src/lib/links";
import { bps, duration, short } from "../../src/lib/format";

const TOUR = [
  { id: "pay.link", title: "Paste or scan", body: "Any Noren checkout link opens here." },
  { id: "pay.scan", title: "Scan a QR", body: "Checkout, send and gift QR codes all work." },
  { id: "pay.protected", title: "Protected merchants", body: "Pay a merchant with Noren buyer protection: refundable in days." },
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

      <SectionTitle title="Protected merchants" />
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
                    Demo AI video app · Base fork
                  </Text>
                  <Text size={12} mono color={color.faint}>
                    {short(demo.merchant, 8)}
                  </Text>
                </View>
                <Tag label="Demo merchant" tone="kaki" />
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
  scan: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: color.ai, borderRadius: radius.card, padding: 18, marginTop: 12, minHeight: 80 },
  scanIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(251,248,241,0.14)", alignItems: "center", justifyContent: "center" },
});
