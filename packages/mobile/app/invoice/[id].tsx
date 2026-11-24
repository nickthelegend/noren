// Pay a Noren invoice: USDC (straight to the merchant's payout, verified by the server), a Coinbase stock (through
// NorenGateway at the Chainlink price via 1inch Aqua makers), or credit against stocks (NorenCreditLine.payInvoice).
// A merchant with NorenProtect terms is paid through protection. "Pay privately" opens Noren's private checkout in an
// in-app browser: its Groth16 proof needs WebAssembly, which React Native's engine (Hermes) doesn't have, so the proof
// is made in that browser and the private balance lives there, not in this app's wallet.
import React, { useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Address, Hex } from "viem";
import { Ionicons } from "@expo/vector-icons";
import { Box, Button, Card, Chip, ErrorBlock, KV, Money, Segmented, SheetHeader, Skeleton, StateBlock, Tag, Text } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Receipt, type ReceiptRow } from "../../src/ui/Receipt";
import { color, gutter } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useToast } from "../../src/ui/Toast";
import { api, isFork, WEB, type InvoiceView } from "../../src/lib/config";
import { checkoutUrl, webOriginFrom } from "../../src/lib/links";
import { bps, day, duration, short, units, usd8, usdc } from "../../src/lib/format";
import { availableOf, splitParts } from "../../src/lib/credit";
import { STOCK_DECIMALS, type StockQuote } from "../../src/chain/onchain";
import { payProtected, protectTerms, type ProtectTerms } from "../../src/chain/protect";
import { explainError } from "../../src/wallet/WalletProvider";

type Method = "usdc" | "stock" | "credit" | "private";
type Mirror = Awaited<ReturnType<typeof api.mirrorOnGateway>>;

export default function Invoice() {
  const { id, link } = useLocalSearchParams<{ id: string; link?: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc, cfg, line } = app;
  const toast = useToast();
  const [view, setView] = useState<InvoiceView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [terms, setTerms] = useState<ProtectTerms | null | undefined>(undefined);
  const [payout, setPayout] = useState<Address | null | undefined>(undefined);
  const [method, setMethod] = useState<Method>("stock");
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ rows: ReceiptRow[]; txs: { label: string; hash: string }[]; amount: string; protectId?: Hex } | null>(null);
  const web = (link && webOriginFrom(link)) || WEB;

  useEffect(() => {
    api
      .invoice(id)
      .then(setView)
      .catch((e) => setErr(explainError(e)));
  }, [id]);
  useEffect(() => {
    if (!oc || !view) return;
    const protect = cfg?.credit?.protect;
    (protect ? protectTerms(oc.pub, protect, view.invoice.merchant) : Promise.resolve(null)).then(setTerms).catch(() => setTerms(null));
    oc.payoutOf(view.invoice.merchant).then(setPayout).catch((e) => setErr(explainError(e)));
  }, [oc, view, cfg]);

  if (err)
    return (
      <Shell onClose={() => router.back()}>
        <ErrorBlock message={err} />
      </Shell>
    );
  if (!view)
    return (
      <Shell onClose={() => router.back()}>
        <Card>
          <Skeleton rows={3} />
        </Card>
      </Shell>
    );

  const amount = BigInt(view.invoice.amount);
  const shop = view.merchantName ?? short(view.invoice.merchant, 6);
  const open = view.status === "draft" || view.status === "open";

  if (done)
    return (
      <SafeAreaView style={s.root} edges={["top", "bottom"]}>
        <Receipt headline={["Paid ", shop, "."]} amount={done.amount} rows={done.rows} txs={done.txs} />
        <View style={{ padding: gutter, gap: 10 }}>
          {done.protectId ? <Button title="View protection" kind="paper" icon="shield-checkmark-outline" onPress={() => router.replace({ pathname: "/dispute/[id]", params: { id: done.protectId! } })} /> : null}
          <Button title="Done" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );

  const run = async (k: string, f: () => Promise<void>) => {
    setBusy(k);
    try {
      await f();
      app.refresh();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Shell onClose={() => router.back()} title={shop} sub={view.description ?? "Payment link"}>
      <Card style={{ alignItems: "center", gap: 6 }}>
        <Text size={13} weight="bold" color={color.faint}>
          {view.description ?? "Payment"}
        </Text>
        <Money value={Number(amount) / 1e6} size={44} />
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
          <Tag label="USDC on Base" tone="ai" />
          <Tag label={open ? `Due by ${day(Number(view.invoice.expiry))}` : view.status} tone={open ? "muted" : view.status === "paid" ? "ok" : "bad"} />
          {terms ? <Tag label="Protected · refundable in days" tone="ok" /> : null}
        </View>
      </Card>

      {!open ? (
        <View style={{ marginTop: 12 }}>
          <StateBlock icon={view.status === "paid" ? "checkmark-circle-outline" : "close-circle-outline"} title={view.status === "paid" ? "Already paid" : `This invoice is ${view.status}`} body={view.paymentTx ? `tx ${short(view.paymentTx, 10)}` : undefined} />
        </View>
      ) : (
        <>
          <View style={{ marginTop: 14 }}>
            <Segmented<Method>
              value={method}
              onChange={setMethod}
              options={[
                { id: "stock", label: "Stocks" },
                { id: "usdc", label: "USDC" },
                { id: "credit", label: "Credit" },
                { id: "private", label: "Private" },
              ]}
            />
          </View>
          <View style={{ marginTop: 12 }}>
            {method === "usdc" ? (
              <UsdcMethod amount={amount} shop={shop} payout={payout} terms={terms} busy={busy} onPay={() =>
                run("usdc", async () => {
                  if (!oc || !cfg) throw new Error("Setup required: the Noren server isn't reachable (pnpm dev:all)");
                  if (terms && cfg.credit?.protect) {
                    const r = await payProtected(oc.pub, oc.wallet, cfg.credit.protect, { merchant: view.invoice.merchant, token: cfg.deployment.usdc, amount, ref: view.invoice.invoiceId });
                    setDone({
                      amount: `${usdc(amount)} USDC`,
                      protectId: r.id,
                      rows: [
                        { k: "Merchant", v: shop },
                        { k: "Protection", v: `${duration(terms.windowSeconds)} to dispute` },
                        { k: "Invoice status", v: "set by the merchant (NorenProtect payments aren't read by the Noren server yet)" },
                      ],
                      txs: [{ label: "Pay", hash: r.tx }],
                    });
                    return;
                  }
                  if (!payout) throw new Error(`${shop} has no payout address registered on NorenCheckout`);
                  const h = await oc.transferUsdc(payout, amount);
                  const v = await api.payUsdc(view.invoice.invoiceId, h);
                  setDone({ amount: `${usdc(amount)} USDC`, rows: [{ k: "Merchant", v: shop }, { k: "Server check", v: v.status === "paid" ? "Verified on Base" : v.status }, { k: "Privacy", v: "Public (your address is visible)" }], txs: [{ label: "USDC", hash: h }] });
                })
              } />
            ) : method === "stock" ? (
              <StockMethod view={view} shop={shop} busy={busy} setBusy={setBusy} onDone={(h, q, sym) => setDone({ amount: `${units(q.assetIn, STOCK_DECIMALS, 6)} ${sym}`, rows: [{ k: "Merchant", v: shop }, { k: `${shop} receives`, v: `${usdc(amount)} USDC` }, { k: "Chainlink price", v: `$${usd8(q.priceUsd8)}` }, { k: "Route", v: q.route === "aqua-maker" ? "1inch Aqua maker" : "Noren vault" }, ...(terms ? [{ k: "Protection", v: "Not protected (stock payments settle through NorenGateway)" }] : [])], txs: [{ label: "Pay", hash: h }] })} />
            ) : method === "credit" ? (
              <CreditMethod amount={amount} shop={shop} busy={busy} terms={terms} onPay={() =>
                run("credit", async () => {
                  if (!oc || !line) throw new Error("No credit line yet");
                  const to = payout ?? view.invoice.merchant;
                  const h = await oc.payInvoice(line.lineId, to, amount, view.invoice.invoiceId);
                  setDone({ amount: `${usdc(amount)} USDC`, rows: [{ k: "Merchant", v: shop }, { k: "From", v: "Your credit line" }, { k: "Line", v: short(line.lineId, 8), mono: true }], txs: [{ label: "Draw", hash: h }] });
                })
              } />
            ) : (
              <PrivateMethod url={checkoutUrl(web, view.invoice.invoiceId)} shop={shop} amount={amount} />
            )}
          </View>
        </>
      )}
    </Shell>
  );
}

function Shell({ children, onClose, title = "Pay", sub }: { children: React.ReactNode; onClose: () => void; title?: string; sub?: string }) {
  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title={title} sub={sub} onClose={onClose} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

function PrivateMethod({ url, shop, amount }: { url: string; shop: string; amount: bigint }) {
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Ionicons name="eye-off-outline" size={22} color={color.kakiInk} />
          <Text weight="bold" size={16} style={{ flex: 1 }}>
            Pay privately
          </Text>
          <Tag label="Zero-knowledge" tone="kaki" />
        </View>
        <Text size={14} color={color.dim} style={{ lineHeight: 20 }}>
          {shop} gets {usdc(amount)} USDC from Noren's privacy pool on Base and never learns who paid. The proof is made on this phone, in Noren's private checkout.
        </Text>
        <KV k="Opens in" v="An in-app browser" />
        <KV k="Private balance" v="Kept in that browser, not this wallet" />
      </Card>
      <Button
        title="Open the private checkout"
        kind="kaki"
        icon="lock-closed-outline"
        loading={opening}
        onPress={async () => {
          setOpening(true);
          try {
            await openInApp(url);
          } catch (e) {
            toast({ kind: "error", text: explainError(e) });
          } finally {
            setOpening(false);
          }
        }}
      />
    </View>
  );
}

/** expo-web-browser (Custom Tabs / SFSafariViewController) when the build has it, else the system browser. */
async function openInApp(url: string) {
  let WB: typeof import("expo-web-browser") | null = null;
  try {
    WB = require("expo-web-browser");
  } catch {
    WB = null;
  }
  if (WB?.openBrowserAsync) {
    try {
      await WB.openBrowserAsync(url, { toolbarColor: color.canvas, controlsColor: color.ai, showTitle: true });
      return;
    } catch {
      /* a build without the native module: fall through to the system browser */
    }
  }
  await Linking.openURL(url);
}

function UsdcMethod({ amount, shop, payout, terms, busy, onPay }: { amount: bigint; shop: string; payout: Address | null | undefined; terms: ProtectTerms | null | undefined; busy: string | null; onPay: () => void }) {
  const { hold, cfg, oc, refresh } = useApp();
  const toast = useToast();
  const [fauc, setFauc] = useState(false);
  const bal = hold?.usdc ?? null;
  const enough = bal !== null && bal >= amount;
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <Mark id="USDC" size={32} />
          <Text weight="bold" size={16} style={{ flex: 1 }}>
            USDC
          </Text>
          <Text weight="bold" mono>
            {bal === null ? "…" : usdc(bal)}
          </Text>
        </View>
        {terms ? (
          <>
            <KV k="Paid through" v="NorenProtect" />
            <KV k="Dispute window" v={duration(terms.windowSeconds)} />
            <KV k="Merchant penalty if it loses" v={bps(terms.penaltyBps)} />
          </>
        ) : (
          <>
            <KV k="Pays to" v={payout === undefined ? "…" : payout ? short(payout, 6) : "no payout address"} mono />
            <KV k="Privacy" v="Public" />
          </>
        )}
      </Card>
      {bal !== null && !enough && isFork(cfg) ? (
        <Button
          title="Get test USDC"
          kind="paper"
          icon="water-outline"
          loading={fauc}
          onPress={async () => {
            setFauc(true);
            try {
              await api.faucet(oc!.address);
              refresh();
            } catch (e) {
              toast({ kind: "error", text: explainError(e) });
            } finally {
              setFauc(false);
            }
          }}
        />
      ) : null}
      <Button
        title={terms ? `Pay ${usdc(amount)} USDC · protected` : `Pay ${usdc(amount)} USDC`}
        kind="kaki"
        icon={terms ? "shield-checkmark-outline" : undefined}
        loading={busy === "usdc"}
        disabled={!!busy || !enough || (!terms && !payout)}
        hint={!enough ? "Not enough USDC." : !payout && !terms ? `${shop} has no payout address.` : undefined}
        onPress={onPay}
      />
    </View>
  );
}

function StockMethod({ view, shop, busy, setBusy, onDone }: { view: InvoiceView; shop: string; busy: string | null; setBusy: (b: string | null) => void; onDone: (h: Hex, q: StockQuote, sym: string) => void }) {
  const { oc, hold, cfg, refresh } = useApp();
  const toast = useToast();
  const [mirror, setMirror] = useState<Mirror | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sym, setSym] = useState<string | null>(null);
  const [q, setQ] = useState<StockQuote | null>(null);
  const stocks = useMemo(() => (hold ? [...hold.stocks].sort((a, b) => (b.balance > 0n ? 1 : 0) - (a.balance > 0n ? 1 : 0)) : null), [hold]);
  const s = stocks?.find((x) => x.sym === sym);

  useEffect(() => {
    api.mirrorOnGateway(view.invoice.invoiceId).then(setMirror).catch((e) => setErr(explainError(e)));
  }, [view.invoice.invoiceId]);
  useEffect(() => {
    if (!sym && stocks?.length) setSym((stocks.find((x) => x.balance > 0n) ?? stocks[0]).sym);
  }, [stocks, sym]);
  useEffect(() => {
    if (!oc || !mirror || !s) return;
    let on = true;
    setQ(null);
    const get = () => oc.stockQuote(mirror.gateway, mirror.merchant, mirror.invoiceId, s.token).then((x) => on && setQ(x));
    get().catch((e) => on && setErr(explainError(e)));
    const t = setInterval(() => get().catch(() => {}), 10_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [oc, mirror, s?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <ErrorBlock message={err} />;
  if (!stocks || !mirror) return <Card><Skeleton rows={3} /></Card>;
  const none = !stocks.some((x) => x.balance > 0n);
  const enough = !!s && !!q && s.balance >= q.assetIn;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {stocks.map((x) => (
          <Chip key={x.sym} label={x.sym} active={x.sym === sym} onPress={() => setSym(x.sym)} icon={<Mark id={x.sym} size={22} />} />
        ))}
      </View>
      <Card>
        <KV k="You pay" v={q ? `${units(q.assetIn, STOCK_DECIMALS, 6)} ${sym}` : "…"} mono />
        <KV k="Chainlink price" v={q ? `$${usd8(q.priceUsd8)}` : "…"} />
        <KV k="Route" v={!q ? "…" : q.route === "aqua-maker" ? "1inch Aqua maker · SwapVM" : `Noren vault · ${(q.spreadBps / 100).toFixed(2)}% spread`} />
        <KV k={`${shop} receives`} v={`${usdc(mirror.amountUsdc)} USDC`} />
        <KV k="You hold" v={s ? `${units(s.balance, STOCK_DECIMALS, 4)} ${sym}` : "…"} mono />
        {q?.marketClosed ? <Tag label="US markets closed: wider spread" tone="kaki" /> : null}
      </Card>
      {none && isFork(cfg) ? (
        <Button
          title="Get test stock"
          kind="paper"
          icon="trending-up-outline"
          loading={busy === "sfaucet"}
          onPress={async () => {
            setBusy("sfaucet");
            try {
              await api.stockFaucet(oc!.address);
              refresh();
            } catch (e) {
              toast({ kind: "error", text: explainError(e) });
            } finally {
              setBusy(null);
            }
          }}
        />
      ) : null}
      <Button
        title={q && s ? `Pay with ${units(q.assetIn, STOCK_DECIMALS, 4)} ${sym}` : "Pay with stock"}
        kind="kaki"
        loading={busy === "stock"}
        disabled={!!busy || !enough}
        hint={!q ? "Quoting…" : `Not enough ${sym}.`}
        onPress={async () => {
          if (!oc || !q || !s) return;
          setBusy("stock");
          try {
            const h = await oc.payWithStock(mirror.gateway, mirror.merchant, mirror.invoiceId, s.token, q.assetIn);
            refresh();
            onDone(h, q, s.sym);
          } catch (e) {
            toast({ kind: "error", text: explainError(e) });
          } finally {
            setBusy(null);
          }
        }}
      />
      <Text size={12} mono color={color.faint} style={{ textAlign: "center" }}>
        Powered by SwapVM — © Degensoft Ltd 2025
      </Text>
    </View>
  );
}

function CreditMethod({ amount, shop, busy, terms, onPay }: { amount: bigint; shop: string; busy: string | null; terms: ProtectTerms | null | undefined; onPay: () => void }) {
  const { oc, line, linesError, position } = useApp();
  const router = useRouter();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    oc?.installments().then(setN);
  }, [oc]);
  if (linesError) return <ErrorBlock message={linesError} />;
  if (!line)
    return (
      <View style={{ gap: 12 }}>
        <StateBlock icon="layers-outline" title="No credit line yet" body="Lock a Coinbase stock to open one." />
        <Button title="Open a credit line" kind="paper" icon="add" onPress={() => router.push("/credit")} />
      </View>
    );
  const available = availableOf(line.limit, line.drawn, line.repaid);
  const parts = n ? splitParts(amount, n) : [];
  return (
    <View style={{ gap: 12 }}>
      <Card>
        <KV k="Available credit" v={`${usdc(available)} USDC`} tone={color.ok} />
        <KV k="Line" v={short(line.lineId, 6)} mono />
        {available >= amount
          ? <KV k="After this" v={`${usdc(available - amount)} USDC left`} />
          : <KV k="Short by" v={`${usdc(amount - available)} USDC`} tone={color.bad} />}
        <KV k="Line on Base" v={position?.live ? "Live" : "Syncing (credit relay)"} />
        {terms ? <KV k="Protection" v="Not protected (paid from the line)" /> : null}
      </Card>
      {parts.length ? (
        <Box>
          <Text size={13} weight="bold" color={color.dim}>
            Pay in {parts.length}, by {day(line.expiry)}
          </Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            {parts.map((p, i) => (
              <View key={i} style={s.part}>
                <Text size={12} weight="bold" color={color.faint}>
                  {i + 1}
                </Text>
                <Text size={14} weight="bold" mono numberOfLines={1} adjustsFontSizeToFit>
                  {usdc(p)}
                </Text>
              </View>
            ))}
          </View>
        </Box>
      ) : null}
      <Button
        title={`Use ${usdc(amount)} USDC of my credit`}
        kind="kaki"
        icon="layers-outline"
        loading={busy === "credit"}
        disabled={!!busy || available < amount}
        hint={`Not enough credit (${usdc(available)} USDC available).`}
        onPress={onPay}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  part: { flex: 1, backgroundColor: color.card, borderRadius: 12, padding: 10, gap: 2, borderWidth: 1, borderColor: color.hairline },
});
