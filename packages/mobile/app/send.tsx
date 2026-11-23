import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import { Button, Card, ErrorBlock, Row, SectionTitle, SheetHeader, StateBlock, Text, TxHash, tap } from "../src/ui/kit";
import { color, font, gutter, radius } from "../src/ui/theme";
import { useApp } from "../src/state/AppProvider";
import { useToast } from "../src/ui/Toast";
import { explainError } from "../src/wallet/WalletProvider";
import { claimLink as claimUrl } from "../src/lib/links";
import { ago, keypadPress, parseAmount, usdc } from "../src/lib/format";
import { claimLink, createLink, linkBalance, sentLinks, type SentLink } from "../src/chain/links";
import type { Hex } from "viem";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];

export default function Send() {
  const router = useRouter();
  const { oc, cfg, hold, refresh } = useApp();
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [made, setMade] = useState<{ url: string; amount: bigint; usdcTx: Hex; gasTx: Hex } | null>(null);
  const [links, setLinks] = useState<(SentLink & { left: bigint | null })[] | null>(null);
  const amount = parseAmount(text || "0", 6) ?? 0n;
  const bal = hold?.usdc ?? null;
  const over = bal !== null && amount > bal;

  async function loadLinks() {
    const l = await sentLinks();
    if (!oc || !cfg) return setLinks(l.map((x) => ({ ...x, left: null })));
    setLinks(await Promise.all(l.map(async (x) => ({ ...x, left: await linkBalance(oc, cfg.deployment.usdc, x.key).then((b) => b.amount).catch(() => null) }))));
  }
  useEffect(() => {
    loadLinks();
  }, [oc]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    if (!oc || !cfg || !amount) return;
    setBusy("create");
    try {
      const r = await createLink(oc, cfg.deployment.usdc, amount);
      setMade({ url: claimUrl(r.key), amount, usdcTx: r.usdcTx, gasTx: r.gasTx });
      refresh();
      loadLinks();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
      loadLinks();
    } finally {
      setBusy(null);
    }
  }

  async function takeBack(l: SentLink) {
    if (!oc || !cfg) return;
    setBusy(l.key);
    try {
      const r = await claimLink(oc, cfg.deployment.usdc, l.key, oc.address);
      toast({ kind: "ok", text: `Took back ${usdc(r.amount)} USDC`, tx: r.hash });
      refresh();
      loadLinks();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  }

  if (made) {
    return (
      <SafeAreaView style={s.root} edges={["top", "bottom"]}>
        <SheetHeader title="Send by link" onClose={() => router.back()} />
        <ScrollView contentContainerStyle={{ padding: gutter, alignItems: "center", gap: 14 }}>
          <Text weight="bold" size={44} style={{ marginTop: 4 }}>
            ${usdc(made.amount)}
          </Text>
          <View style={s.qr}>
            <QRCode value={made.url} size={200} color={color.ai} backgroundColor="#fffdf8" />
          </View>
          <StateBlock tone="warn" icon="key-outline" title="Whoever has this link can claim it" body="Share it only with the person it's for." />
          <Card style={{ alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text size={13} mono color={color.dim} numberOfLines={1} style={{ flex: 1 }}>
              {made.url.slice(0, 26)}…
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy link"
              onPress={async () => {
                await Clipboard.setStringAsync(made.url);
                toast({ kind: "ok", text: "Link copied" });
              }}
              style={s.copy}
            >
              <Ionicons name="copy-outline" size={18} color="#fffdf8" />
            </Pressable>
          </Card>
          <View style={{ alignSelf: "stretch", gap: 8 }}>
            <TxHash hash={made.usdcTx} label="USDC" />
            <TxHash hash={made.gasTx} label="Gas" />
          </View>
        </ScrollView>
        <View style={{ padding: gutter }}>
          <Button title="Share link" kind="kaki" icon="share-outline" onPress={() => Share.share({ message: `I sent you $${usdc(made.amount)} USDC with Noren. Open to claim: ${made.url}` })} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Send by link" sub="USDC · Base fork" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        {!cfg || !oc ? <ErrorBlock message="Setup required: the Noren server isn't reachable yet (pnpm dev:all)" onRetry={refresh} /> : null}
        <View style={{ alignItems: "center", paddingVertical: 20 }}>
          <Text style={{ fontFamily: font.bold, fontSize: 60, letterSpacing: -2.4, color: over ? color.bad : text ? color.ink : color.faint }} maxFontSizeMultiplier={1.1} adjustsFontSizeToFit numberOfLines={1}>
            ${text || "0"}
          </Text>
          <Text size={13} color={color.faint}>
            {bal === null ? "Balance loading…" : `Available ${usdc(bal)} USDC`}
          </Text>
        </View>
        <View style={s.pad}>
          {KEYS.map((k) => (
            <Pressable
              key={k}
              testID={`key-${k}`}
              accessibilityRole="button"
              accessibilityLabel={k === "del" ? "Delete" : k === "." ? "Decimal point" : k}
              onPress={() => {
                tap();
                setText((t) => keypadPress(t, k));
              }}
              style={({ pressed }) => [s.key, pressed && { backgroundColor: color.box2 }]}
            >
              {k === "del" ? <Ionicons name="backspace-outline" size={22} color={color.ai} /> : <Text weight="bold" size={24}>{k}</Text>}
            </Pressable>
          ))}
        </View>
        <Button
          testID="create-link"
          title={amount ? `Create a $${usdc(amount)} link` : "Create link"}
          disabled={!oc || !amount || over}
          hint={over ? `That's more than your ${usdc(bal)} USDC.` : "Type an amount."}
          loading={busy === "create"}
          onPress={create}
        />

        {links?.length ? (
          <>
            <SectionTitle title="Links from this phone" />
            <Card style={{ paddingVertical: 4 }}>
              {links.map((l) => (
                <Row
                  key={l.key}
                  title={`$${usdc(BigInt(l.amount))} link`}
                  meta={`${ago(l.at)} · ${l.left === null ? "…" : l.left > 0n ? "unclaimed" : "claimed"}`}
                  right={l.left && l.left > 0n ? (busy === l.key ? "…" : "Take back") : undefined}
                  rightColor={color.kakiInk}
                  onPress={l.left && l.left > 0n && !busy ? () => takeBack(l) : undefined}
                />
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  pad: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  key: { width: "31.8%", height: 56, borderRadius: radius.field, backgroundColor: color.card, borderWidth: 1, borderColor: color.hairline, alignItems: "center", justifyContent: "center" },
  qr: { backgroundColor: "#fffdf8", padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: color.hairline },
  copy: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.ai, alignItems: "center", justifyContent: "center" },
});
