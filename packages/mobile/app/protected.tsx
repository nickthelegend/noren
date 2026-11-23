// Pay with protection: pay a merchant that has NorenProtect terms (the fork's demo merchant) with USDC or NVDA,
// after seeing its terms and public record. The payment waits in escrow, or goes to the merchant at once against its
// locked bond; a dispute settles in at most 5 days.
import React, { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { keccak256, toHex, type Address, type Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, Field, KV, Row, SectionTitle, SheetHeader, Skeleton, Tag, Text } from "../src/ui/kit";
import { Mark } from "../src/ui/Logo";
import { Receipt } from "../src/ui/Receipt";
import { color, gutter } from "../src/ui/theme";
import { useApp } from "../src/state/AppProvider";
import { useMerchant } from "../src/state/useMerchant";
import { useToast } from "../src/ui/Toast";
import { bps, duration, parseAmount, short, units, usdc } from "../src/lib/format";
import { STOCKS, STOCK_DECIMALS } from "../src/chain/onchain";
import { payProtected, protectBond } from "../src/chain/protect";
import { explainError } from "../src/wallet/WalletProvider";
import { api, isFork } from "../src/lib/config";

const NVDA = STOCKS[0];

export default function Protected() {
  const { merchant } = useLocalSearchParams<{ merchant: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc, cfg, hold } = app;
  const toast = useToast();
  const m = useMerchant((merchant as Address) ?? null);
  const demo = cfg?.credit?.protectDemo?.merchant?.toLowerCase() === merchant?.toLowerCase();
  const [tokenSym, setTokenSym] = useState<"USDC" | "NVDA">("USDC");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [freeBond, setFreeBond] = useState<bigint | null>(null);
  const [done, setDone] = useState<{ id: Hex; tx: Hex; amount: string; bonded: boolean } | null>(null);
  const token = tokenSym === "USDC" ? cfg?.deployment.usdc : NVDA.token;
  const dec = tokenSym === "USDC" ? 6 : STOCK_DECIMALS;
  const amount = parseAmount(text || "", dec);
  const bal = tokenSym === "USDC" ? hold?.usdc ?? null : hold?.stocks.find((x) => x.sym === "NVDA")?.balance ?? null;
  const enough = amount !== null && amount > 0n && bal !== null && bal >= amount;

  useEffect(() => {
    if (!oc || !m.protect || !token || !merchant) return;
    protectBond(oc.pub, m.protect, merchant as Address, token)
      .then((b) => setFreeBond(b.free))
      .catch(() => setFreeBond(null));
  }, [oc, m.protect, token, merchant, app.tick]);

  async function pay() {
    if (!oc || !m.protect || !token || !amount) return;
    setBusy("pay");
    try {
      const ref = keccak256(toHex(`noren-mobile:${oc.address}:${Date.now()}`));
      const r = await payProtected(oc.pub, oc.wallet, m.protect, { merchant: merchant as Address, token, amount, ref });
      setDone({ id: r.id, tx: r.tx, amount: `${units(amount, dec, 6)} ${tokenSym}`, bonded: !!m.terms?.bondMode && freeBond !== null && freeBond >= amount });
      app.refresh();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  }

  if (done)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
        <Receipt
          headline={["Paid, ", "protected", "."]}
          amount={done.amount}
          rows={[
            { k: "Merchant", v: demo ? "Demo AI video app" : short(merchant, 6) },
            { k: "Held as", v: done.bonded ? "Merchant paid, bond locked" : "Escrow until the window ends" },
            { k: "Dispute window", v: m.terms ? duration(m.terms.windowSeconds) : "–" },
            { k: "Payment id", v: short(done.id, 8), mono: true },
          ]}
          txs={[{ label: "Pay", hash: done.tx }]}
        />
        <View style={{ padding: gutter, gap: 10 }}>
          <Button title="View protection" kind="paper" icon="shield-checkmark-outline" onPress={() => router.replace({ pathname: "/dispute/[id]", params: { id: done.id } })} />
          <Button title="Done" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title={demo ? "Demo AI video app" : "Protected payment"} sub={demo ? "Demo merchant · Base fork" : short(merchant, 6)} onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {m.error ? <ErrorBlock message={m.error} onRetry={m.reload} /> : null}
        {m.terms === null ? <ErrorBlock message="This merchant has no NorenProtect terms, so payments to it can't be protected." /> : null}

        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <Text weight="bold" size={16}>
              Terms
            </Text>
            {demo ? <Tag label="Demo merchant" tone="kaki" /> : null}
          </View>
          {m.terms === undefined ? (
            <Skeleton rows={3} />
          ) : m.terms ? (
            <>
              <KV k="Dispute window" v={duration(m.terms.windowSeconds)} />
              <KV k="Arbiter" v={short(m.terms.arbiter, 6)} mono />
              <KV k="Penalty if it loses" v={bps(m.terms.penaltyBps)} />
              <KV k="Mode" v={m.terms.bondMode ? "Bond: paid now, bond locked" : "Escrow"} />
              <KV k="Free bond (USDC)" v={m.bond ? `${usdc(m.bond.free)}` : "…"} mono />
            </>
          ) : null}
        </Card>

        <View style={{ marginTop: 12 }}>
          <Card style={{ paddingVertical: 4 }}>
            <Row
              title="Public record"
              meta={m.record ? `${m.record.payments} payments · ${m.record.disputes} disputes · ${m.record.lostByDefault + m.record.lostByRuling} lost` : "…"}
              onPress={() => router.push({ pathname: "/merchant/[address]", params: { address: merchant } })}
            />
          </Card>
        </View>

        <SectionTitle title="Pay" />
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip label="USDC" active={tokenSym === "USDC"} onPress={() => setTokenSym("USDC")} icon={<Mark id="USDC" size={22} />} />
            <Chip label="NVDA" active={tokenSym === "NVDA"} onPress={() => setTokenSym("NVDA")} icon={<Mark id="NVDA" size={22} />} />
          </View>
          <Field label={`Amount (${tokenSym})`} value={text} onChangeText={(t) => setText(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder={tokenSym === "USDC" ? "12.00" : "0.05"} style={{ fontFamily: "SpaceMono_400Regular" }} />
          <KV k="You hold" v={bal === null ? "…" : `${units(bal, dec, 4)} ${tokenSym}`} mono />
          {amount && m.terms ? <KV k="Held as" v={m.terms.bondMode && freeBond !== null && freeBond >= amount ? "Merchant paid now, bond locked" : "Escrow"} /> : null}
        </Card>
        {bal === 0n && isFork(cfg) ? (
          <View style={{ marginTop: 12 }}>
            <Button
              title={tokenSym === "USDC" ? "Get test USDC" : "Get test stock"}
              kind="paper"
              icon="water-outline"
              loading={busy === "faucet"}
              onPress={async () => {
                setBusy("faucet");
                try {
                  await (tokenSym === "USDC" ? api.faucet(oc!.address) : api.stockFaucet(oc!.address));
                  app.refresh();
                } catch (e) {
                  toast({ kind: "error", text: explainError(e) });
                } finally {
                  setBusy(null);
                }
              }}
            />
          </View>
        ) : null}
        <View style={{ marginTop: 14 }}>
          <Button
            title={amount ? `Pay ${units(amount, dec, 6)} ${tokenSym} · protected` : "Pay with protection"}
            kind="kaki"
            icon="shield-checkmark-outline"
            loading={busy === "pay"}
            disabled={!!busy || !m.terms || !enough}
            hint={amount === null ? "Enter an amount." : !enough ? `Not enough ${tokenSym}.` : undefined}
            onPress={pay}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
