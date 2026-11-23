import React, { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, ErrorBlock, KV, Row, SectionTitle, SheetHeader, Tag, Text, TxHash, tap } from "../src/ui/kit";
import { short } from "../src/lib/format";
import { color, gutter } from "../src/ui/theme";
import { useApp } from "../src/state/AppProvider";
import { useWallet, explainError, walletLabel, SLOTS, type Slot } from "../src/wallet/WalletProvider";
import { useToast } from "../src/ui/Toast";
import { API, VERSION, WEB, api, isFork } from "../src/lib/config";
import { confirmedNotUS, geoCountry } from "../src/state/region";

export default function Settings() {
  const router = useRouter();
  const { cfg, cfgError, refresh, oc } = useApp();
  const { address, slot, known, switchTo } = useWallet();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [region, setRegion] = useState<{ country: string | null; confirmed: boolean } | null>(null);
  const [txs, setTxs] = useState<{ label: string; hash: string }[]>([]);
  const fork = isFork(cfg);

  useEffect(() => {
    Promise.all([geoCountry(), confirmedNotUS()]).then(([country, confirmed]) => setRegion({ country, confirmed }));
  }, []);

  async function faucet(kind: "usdc" | "stock") {
    if (!address) return;
    setBusy(kind);
    try {
      if (kind === "usdc") {
        const r = await api.faucet(address);
        setTxs((t) => [...t, ...(r.usdcTx ? [{ label: "USDC", hash: r.usdcTx }] : []), ...(r.gasTx ? [{ label: "Gas", hash: r.gasTx }] : [])]);
        toast({ kind: "ok", text: "Test USDC and gas moved from a real Base holder", tx: r.usdcTx });
      } else {
        const r = await api.stockFaucet(address);
        const hashes = Object.entries(r).filter(([, v]) => /^0x[0-9a-fA-F]{64}$/.test(String(v)));
        setTxs((t) => [...t, ...hashes.map(([k, v]) => ({ label: k, hash: String(v) }))]);
        toast({ kind: "ok", text: "Test stock moved to your wallet on the fork", tx: hashes[0]?.[1] });
      }
      refresh();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title="Settings" onClose={() => router.back()} back />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40 }}>
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text weight="bold" size={16}>
              Wallet
            </Text>
            <Tag label={walletLabel(slot)} tone="kaki" />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy address"
            onPress={async () => {
              if (!address) return;
              await Clipboard.setStringAsync(address);
              tap();
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
          >
            <Text mono size={14} style={{ flex: 1 }} selectable>
              {address}
            </Text>
            <Ionicons name={copied ? "checkmark" : "copy-outline"} size={18} color={copied ? color.ok : color.ai} />
          </Pressable>
        </Card>

        {fork ? (
          <>
            <SectionTitle title="Switch test wallet" />
            <Card style={{ paddingVertical: 4 }}>
              {SLOTS.map((n: Slot) => (
                <Pressable
                  key={n}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: n === slot }}
                  accessibilityLabel={walletLabel(n)}
                  disabled={!!busy}
                  onPress={async () => {
                    if (n === slot) return;
                    tap();
                    setBusy(`slot${n}`);
                    try {
                      await switchTo(n);
                      setTxs([]);
                      toast({ kind: "ok", text: `Now using ${walletLabel(n)}` });
                    } catch (e) {
                      toast({ kind: "error", text: explainError(e) });
                    } finally {
                      setBusy(null);
                    }
                  }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 }}
                >
                  <Ionicons name={n === slot ? "radio-button-on" : "radio-button-off"} size={22} color={n === slot ? color.ai : color.faint} />
                  <View style={{ flex: 1 }}>
                    <Text weight="bold" size={15}>
                      {walletLabel(n)}
                    </Text>
                    <Text size={12} mono color={color.faint}>
                      {known[n] ? short(known[n], 8) : busy === `slot${n}` ? "creating…" : "not created yet"}
                    </Text>
                  </View>
                  {n === slot ? <Tag label="Active" tone="ai" /> : null}
                </Pressable>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle title="Network" />
        <Card>
          <KV k="Network" v={fork ? "Base · mainnet fork" : cfg ? "Base" : "–"} />
          <KV k="Chain ID" v={cfg ? String(cfg.chainId) : "–"} mono />
          <KV k="Noren server" v={API.replace(/^https?:\/\//, "")} mono />
          <KV k="RPC" v={cfg ? cfg.rpcUrl.replace(/^https?:\/\//, "") : "–"} mono />
          {cfgError ? <ErrorBlock message={cfgError} onRetry={refresh} /> : null}
        </Card>

        {fork ? (
          <>
            <SectionTitle title="Fork faucet" />
            <Card style={{ gap: 10 }}>
              <Button title="Get test USDC and gas" kind="paper" icon="water-outline" loading={busy === "usdc"} disabled={!!busy || !oc} onPress={() => faucet("usdc")} />
              <Button title="Get test stock (NVDA)" kind="paper" icon="trending-up-outline" loading={busy === "stock"} disabled={!!busy || !oc} onPress={() => faucet("stock")} />
              {txs.map((t) => (
                <TxHash key={t.hash} hash={t.hash} label={t.label} />
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle title="Region" />
        <Card>
          <KV k="Detected country" v={region ? region.country ?? "not reported (local stack)" : "…"} />
          <KV k="Not a US person" v={region ? (region.confirmed ? "Confirmed on this device" : "Not confirmed") : "…"} tone={region?.confirmed ? color.ok : color.kakiInk} />
        </Card>

        <SectionTitle title="Help and legal" />
        <Card style={{ paddingVertical: 4 }}>
          <Row title="Help" meta="How paying, credit, refunds and gifts work" onPress={() => router.push("/help")} />
          <Row title="Terms of use" onPress={() => Linking.openURL(`${WEB}/#/legal/terms`)} />
          <Row title="Privacy notice" onPress={() => Linking.openURL(`${WEB}/#/legal/privacy`)} />
        </Card>

        <SectionTitle title="Links" />
        <Card style={{ paddingVertical: 4 }}>
          <Row title="Noren web app" meta={`${WEB}/#/app`} onPress={() => Linking.openURL(`${WEB}/#/app`)} />
          <Row title="Merchant dashboard" meta={`${WEB}/#/dashboard`} onPress={() => Linking.openURL(`${WEB}/#/dashboard`)} />
          <Row
            title="Replay the tours"
            onPress={async () => {
              const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith("noren.tour."));
              await AsyncStorage.multiRemove(keys);
              toast({ kind: "ok", text: "Tours will show again on each tab" });
            }}
          />
        </Card>

        <View style={{ alignItems: "center", marginTop: 24, gap: 4 }}>
          <Text size={13} color={color.faint}>
            Noren {VERSION} · MIT
          </Text>
          <Text size={12} color={color.faint}>
            Test mode: a local fork of Base mainnet. No real money moves.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
