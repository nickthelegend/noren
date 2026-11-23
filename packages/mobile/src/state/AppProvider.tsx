// The app's live state: the server config, this wallet's holdings on Base, its credit lines and protected payments.
// Every number comes from the chain or the Noren server; while loading it is null, on failure the error is kept.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Address } from "viem";
import { loadConfig, type Config } from "../lib/config";
import { useWallet, explainError } from "../wallet/WalletProvider";
import { makeOnchain, type Holding, type Line, type Onchain, type Position } from "../chain/onchain";
import { protectedPaymentsOf, type ProtectedPayment } from "../chain/protect";
import { indexedDisputes } from "../chain/protectIndex";
import { availableOf } from "../lib/credit";

type Hold = { stocks: Holding[]; usdc: bigint; eth: bigint };
type Ctx = {
  cfg: Config | null;
  cfgError: string | null;
  oc: Onchain | null;
  hold: Hold | null;
  holdError: string | null;
  lines: Line[] | null;
  linesError: string | null;
  /** The newest open line and its NorenCreditLine position (null while there is none). */
  line: Line | null;
  position: Position | null;
  protectedPayments: ProtectedPayment[] | null;
  protectError: string | null;
  /** Credit available (USDC 6 dp) across open lines, null while loading. */
  creditAvailable: bigint | null;
  tick: number;
  refresh: () => Promise<void>;
};

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const { account } = useWallet();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [linesError, setLinesError] = useState<string | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [pp, setPp] = useState<ProtectedPayment[] | null>(null);
  const [protectError, setProtectError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const busy = useRef(false);

  const oc = useMemo(() => (cfg && account ? makeOnchain(cfg, account) : null), [cfg, account]);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      let c = cfg;
      if (!c) {
        try {
          c = await loadConfig();
          setCfg(c);
          setCfgError(null);
        } catch (e) {
          setCfgError(explainError(e));
          return;
        }
      }
      if (!oc) return; // the memo re-runs with the new config and calls refresh again
      await Promise.all([
        oc.holdings().then((h) => (setHold(h), setHoldError(null))).catch((e) => setHoldError(explainError(e))),
        oc
          .lines()
          .then(async (l) => {
            setLines(l);
            setLinesError(null);
            const last = l.filter((x) => !x.closed).at(-1);
            setPosition(last ? await oc.creditLinePosition(last.lineId).catch(() => null) : null);
          })
          .catch((e) => setLinesError(explainError(e))),
        c.credit?.protect
          ? indexedDisputes(oc.address as Address)
              .then((x) => x.mine)
              .catch(() => protectedPaymentsOf(oc.pub, c.credit!.protect!, oc.address as Address, oc.stocksFrom))
              .then((p) => (setPp(p), setProtectError(null)))
              .catch((e) => setProtectError(explainError(e)))
          : Promise.resolve(setProtectError("Setup required: NorenProtect isn't in this server's config (pnpm dev:all on the base branch)")),
      ]);
      setTick((t) => t + 1);
    } finally {
      busy.current = false;
    }
  }, [cfg, oc]);

  // A different test wallet: drop the previous wallet's numbers before reading the new one's.
  useEffect(() => {
    setHold(null);
    setLines(null);
    setPosition(null);
    setPp(null);
  }, [account]);

  useEffect(() => {
    if (account) refresh();
  }, [account, oc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll while the app is in the foreground.
  useEffect(() => {
    if (!account) return;
    const t = setInterval(() => {
      if (AppState.currentState === "active") refresh();
    }, 15_000);
    return () => clearInterval(t);
  }, [account, refresh]);

  const line = lines?.filter((l) => !l.closed).at(-1) ?? null;
  const creditAvailable = lines ? lines.filter((l) => !l.closed).reduce((s, l) => s + availableOf(l.limit, l.drawn, l.repaid), 0n) : null;

  const value: Ctx = {
    cfg,
    cfgError,
    oc,
    hold,
    holdError,
    lines,
    linesError,
    line,
    position,
    protectedPayments: pp,
    protectError,
    creditAvailable,
    tick,
    refresh,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}
