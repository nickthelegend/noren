import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, ErrorBlock, Headline, Money, SheetHeader, Skeleton, StateBlock, Text } from "../src/ui/kit";
import { Receipt } from "../src/ui/Receipt";
import { color, gutter, radius, shadow } from "../src/ui/theme";
import { useApp } from "../src/state/AppProvider";
import { useWallet, explainError, walletLabel } from "../src/wallet/WalletProvider";
import { useToast } from "../src/ui/Toast";
import { claimKeyFrom } from "../src/lib/links";
import { short, usdc } from "../src/lib/format";
import { claimLink, linkBalance } from "../src/chain/links";

export default function Claim() {
  const { k } = useLocalSearchParams<{ k?: string }>();
  const router = useRouter();
  const { oc, cfg, cfgError, refresh } = useApp();
  const { address, createTestWallet, slot } = useWallet();
  const toast = useToast();
  const key = claimKeyFrom(k ?? "");
  const [left, setLeft] = useState<bigint | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ hash: string; amount: bigint } | null>(null);

  useEffect(() => {
    if (!key || !oc || !cfg) return;
    linkBalance(oc, cfg.deployment.usdc, key)
      .then((b) => setLeft(b.amount))
      .catch((e) => setErr(explainError(e)));
  }, [key, oc, cfg]);

  async function claim() {
    if (!key || !oc || !cfg) return;
    setBusy(true);
    try {
      const r = await claimLink(oc, cfg.deployment.usdc, key, oc.address);
      setDone({ hash: r.hash, amount: r.amount });
      refresh();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <SafeAreaView style={s.root} edges={["top", "bottom"]}>
        <Receipt
          headline={["It's ", "yours", "."]}
          amount={`${usdc(done.amount)} USDC`}
          rows={[
            { k: "To", v: short(address, 8), mono: true },
            { k: "Claim fee", v: "paid by the link" },
            { k: "Network", v: "Base · mainnet fork" },
          ]}
          txs={[{ label: "Claim", hash: done.hash }]}
        />
        <View style={{ padding: gutter }}>
          <Button title="Done" onPress={() => router.replace("/(tabs)")} />
        </View>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Claim" onClose={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      <View style={{ padding: gutter, flex: 1, gap: 14 }}>
        {!key ? (
          <ErrorBlock message="This claim link is incomplete: it has no 64-character key." />
        ) : cfgError ? (
          <ErrorBlock message={cfgError} onRetry={refresh} />
        ) : err ? (
          <ErrorBlock message={err} />
        ) : (
          <View style={[s.hero, shadow.float]}>
            <Text size={14} weight="bold" color="rgba(251,248,241,0.75)">
              Sent to you by link
            </Text>
            {left === undefined ? <Skeleton rows={1} height={44} style={{ width: 180, marginTop: 8 }} /> : left === null ? null : <Money value={Number(left) / 1e6} size={46} color="#fbf8f1" />}
            <Text size={13} color="rgba(251,248,241,0.75)">
              USDC on Base · fork
            </Text>
          </View>
        )}
        {left === 0n ? <StateBlock icon="checkmark-done-outline" title="Already claimed" body="This link was claimed or taken back." /> : null}
        {!address ? (
          <View style={{ gap: 10 }}>
            <Headline parts={["Claim into a ", "wallet", "."]} size={26} />
            <Text size={14} color={color.dim}>
              {walletLabel(slot)}: a key made on this phone.
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ padding: gutter }}>
        {!address ? (
          <Button title="Create test wallet" kind="kaki" onPress={() => createTestWallet().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
        ) : (
          <Button testID="claim" title={left ? `Claim ${usdc(left)} USDC` : "Claim"} kind="kaki" disabled={!left} loading={busy} onPress={claim} />
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 22, gap: 6 },
});
