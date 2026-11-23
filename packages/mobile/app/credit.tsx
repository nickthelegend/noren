// Credit against stocks: lock a Coinbase stock on NorenCredit (the underwriter's EIP-712 attestation when needed),
// the credit relay makes the line spendable on NorenCreditLine, pay with it at any Noren checkout (Pay in 3), repay
// in USDC. The limit is NorenCreditLens.maxCreditLimit at the reputation LTV, never an invented number.
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, Field, KV, SectionTitle, SheetHeader, Skeleton, Stat, StateBlock, Tag, Text, TxHash } from "../src/ui/kit";
import { Mark } from "../src/ui/Logo";
import { Spot, useTour } from "../src/ui/Tour";
import { color, gutter, radius } from "../src/ui/theme";
import { useApp } from "../src/state/AppProvider";
import { useToast } from "../src/ui/Toast";
import { explainError } from "../src/wallet/WalletProvider";
import { STOCK_DECIMALS, type Collateral, type Quote } from "../src/chain/onchain";
import { availableOf, nextDue, schedule } from "../src/lib/credit";
import { day, parseAmount, units, usd8, usdc } from "../src/lib/format";
import { api, isFork } from "../src/lib/config";

const TOUR = [
  { id: "credit.lock", title: "Lock a stock", body: "Your shares stay yours; they back a USDC line for 30 days." },
  { id: "credit.limit", title: "Your limit", body: "Read live from NorenCreditLens at your reputation tier." },
];

export default function Credit() {
  const router = useRouter();
  const app = useApp();
  const { oc, line, position, linesError, hold, cfg } = app;
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    oc?.installments().then(setN);
  }, [oc]);

  const run = async (label: string, f: () => Promise<Hex>) => {
    setBusy(label);
    try {
      const h = await f();
      setTx({ label, hash: h });
      toast({ kind: "ok", text: label, tx: h });
      app.refresh();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
      setStep(null);
    }
  };

  const owed = line ? line.drawn - line.repaid : 0n;
  const plan = line ? schedule(line, n) : [];
  const due = nextDue(plan, owed);
  const shortUsdc = hold !== null && due > 0n && hold.usdc < due;

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Credit" sub="Against Coinbase stocks · Base fork" onClose={() => router.back()} back />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {linesError ? <ErrorBlock message={linesError} onRetry={app.refresh} /> : null}
        {!app.lines && !linesError ? (
          <Card>
            <Skeleton rows={3} />
          </Card>
        ) : line ? (
          <>
            <View style={s.hero}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text size={13} weight="bold" color="rgba(251,248,241,0.72)">
                  Available
                </Text>
                <Tag label={position?.live ? "Live on Base" : "Syncing · credit relay"} tone={position?.live ? "ok" : "kaki"} />
              </View>
              <Text weight="bold" size={40} color="#fbf8f1" mono>
                {usdc(position?.live ? position.available : availableOf(line.limit, line.drawn, line.repaid))}
              </Text>
              <Text size={13} color="rgba(251,248,241,0.72)">
                USDC · expires {day(line.expiry)}
              </Text>
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Stat label="Limit" value={usdc(line.limit)} mono />
              <Stat label="Owed" value={usdc(owed)} mono tone={owed > 0n ? color.kakiInk : undefined} />
              <Stat label="Collateral" value={`$${usd8(line.collateral8, 0)}`} mono />
            </View>

            {plan.length ? (
              <Card>
                <Text weight="bold" size={16} style={{ marginBottom: 8 }}>
                  Pay in {plan.length}
                </Text>
                {plan.map((p, i) => (
                  <View key={i} style={s.part}>
                    <View style={[s.partNode, p.paid && { backgroundColor: color.ok, borderColor: color.ok }]}>
                      {p.paid ? <Ionicons name="checkmark" size={14} color="#fffdf8" /> : <Text size={12} weight="bold" color={color.dim}>{i + 1}</Text>}
                    </View>
                    <Text size={14} style={{ flex: 1 }} color={p.paid ? color.faint : color.ink}>
                      {p.paid ? "Paid" : `By ${day(p.due)}`}
                    </Text>
                    <Text size={14} weight="bold" mono>
                      {usdc(p.amount)}
                    </Text>
                  </View>
                ))}
              </Card>
            ) : (
              <StateBlock icon="bag-outline" title="Nothing drawn yet" body="Choose Credit at any Noren checkout." action="Pay" onAction={() => router.push("/(tabs)/pay")} />
            )}

            {owed > 0n ? (
              <View style={{ gap: 10 }}>
                {shortUsdc && isFork(cfg) ? (
                  <Button
                    title="Get test USDC"
                    kind="paper"
                    icon="water-outline"
                    loading={busy === "faucet"}
                    onPress={async () => {
                      setBusy("faucet");
                      try {
                        await api.faucet(oc!.address);
                        app.refresh();
                      } catch (e) {
                        toast({ kind: "error", text: explainError(e) });
                      } finally {
                        setBusy(null);
                      }
                    }}
                  />
                ) : null}
                <Button title={`Repay ${usdc(due)} USDC`} kind="kaki" loading={busy === "Repaid"} disabled={!!busy || shortUsdc} hint="Not enough USDC." onPress={() => run("Repaid", () => oc!.repay(line.lineId, due))} />
              </View>
            ) : null}
            <TxHash hash={line.openedTx} label="Line opened" />
          </>
        ) : (
          <Lock busy={busy} step={step} onOpen={(c, amt) => run("Line opened", async () => (await oc!.openLine(c, amt, setStep)).hash)} />
        )}
        {tx && tx.hash.toLowerCase() !== line?.openedTx?.toLowerCase() ? <TxHash hash={tx.hash} label={tx.label} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Lock({ busy, step, onOpen }: { busy: string | null; step: string | null; onOpen: (c: Collateral, amount: string) => void }) {
  const app = useApp();
  const { oc, hold, cfg } = app;
  const toast = useToast();
  const [sym, setSym] = useState<string | null>(null);
  const [amt, setAmt] = useState("1");
  const [q, setQ] = useState<Quote | null>(null);
  const [qe, setQe] = useState<string | null>(null);
  const [fauc, setFauc] = useState(false);
  const cols: Collateral[] = (hold?.stocks ?? []).filter((x) => x.balance > 0n).map((x) => ({ sym: x.sym, token: x.token, decimals: STOCK_DECIMALS, balance: x.balance, price8: x.price8 }));
  const c = cols.find((x) => x.sym === sym) ?? cols[0];
  const raw = c ? parseAmount(amt || "", c.decimals) : null;
  const tooMuch = !c || raw === null || raw > c.balance;
  useTour("credit", TOUR, !!hold);

  useEffect(() => {
    if (!oc || !c || !raw) return setQ(null);
    let on = true;
    setQe(null);
    const t = setTimeout(() => {
      oc.quote(c, amt)
        .then((x) => on && setQ(x))
        .catch((e) => on && (setQ(null), setQe(explainError(e))));
    }, 350);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [oc, c?.token, amt, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hold) return <Card><Skeleton rows={3} /></Card>;
  if (!cols.length)
    return (
      <View style={{ gap: 12 }}>
        <StateBlock icon="trending-up-outline" title="No Coinbase stock to lock" body="Credit is backed by stock you hold on Base." />
        {isFork(cfg) ? (
          <Button
            title="Get test stock (NVDA)"
            kind="paper"
            icon="trending-up-outline"
            loading={fauc}
            onPress={async () => {
              setFauc(true);
              try {
                await api.stockFaucet(oc!.address);
                app.refresh();
              } catch (e) {
                toast({ kind: "error", text: explainError(e) });
              } finally {
                setFauc(false);
              }
            }}
          />
        ) : null}
      </View>
    );

  return (
    <>
      <Spot id="credit.lock">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {cols.map((x) => (
            <Chip key={x.sym} label={x.sym} active={x.sym === c?.sym} onPress={() => setSym(x.sym)} icon={<Mark id={x.sym} size={22} />} />
          ))}
        </View>
        <Card style={{ gap: 8, marginTop: 12 }}>
          <Field label={`Lock (${c?.sym} shares)`} value={amt} onChangeText={(t) => setAmt(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" style={{ fontFamily: "SpaceMono_400Regular" }} />
          <KV k="You hold" v={c ? `${units(c.balance, c.decimals, 4)} ${c.sym}` : "–"} mono />
          <KV k="Chainlink price" v={c?.price8 ? `$${usd8(c.price8)}` : "–"} />
        </Card>
      </Spot>
      <Spot id="credit.limit">
        <View style={s.limit}>
          <Text size={13} weight="bold" color={color.faint}>
            Credit limit
          </Text>
          <Text weight="bold" size={34} mono color={q ? color.ai : color.faint}>
            {q ? usdc(q.limitUsdc6) : "…"}
          </Text>
          <Text size={12} color={color.faint}>
            USDC · {q?.needsAttestation ? "estimate at your reputation tier; signed terms set it" : "NorenCreditLens.maxCreditLimit"}
          </Text>
        </View>
      </Spot>
      {qe ? (
        <ErrorBlock message={qe} />
      ) : (
        <Card>
          <KV k="Collateral value (risk)" v={q ? `$${usd8(q.collateral8)}` : "–"} />
          <KV k="Your tier lends" v={q ? `${q.ltvBps / 100}%${q.repLtvBps ? ` · cap ${q.repLtvBps / 100}%` : ""}` : "–"} />
          <KV k={`Liquidates if ${c?.sym} falls below`} v={q?.liquidation8 ? `$${usd8(q.liquidation8)}` : "–"} tone={color.bad} />
          <KV k="Term" v={q ? `${q.termDays} days` : "–"} />
        </Card>
      )}
      {step ? (
        <View style={s.stepNote}>
          <Ionicons name="hourglass-outline" size={16} color={color.ai} />
          <Text size={13} color={color.ai} style={{ flex: 1 }}>
            {step}
          </Text>
        </View>
      ) : null}
      <Button
        title={c && raw ? `Lock ${units(raw, c.decimals, 4)} ${c.sym}, open the line` : "Open the line"}
        kind="kaki"
        icon="lock-closed-outline"
        loading={busy === "Line opened"}
        disabled={!!busy || !q || tooMuch}
        hint={tooMuch ? `Not enough ${c?.sym ?? "stock"}.` : "Quoting…"}
        onPress={() => c && onOpen(c, amt)}
      />
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 4 },
  part: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  partNode: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: color.hairline2, alignItems: "center", justifyContent: "center" },
  limit: { backgroundColor: color.card, borderRadius: radius.card, padding: 18, borderWidth: 1.5, borderColor: color.ai, gap: 2 },
  stepNote: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: radius.field, backgroundColor: color.aiWash },
});
