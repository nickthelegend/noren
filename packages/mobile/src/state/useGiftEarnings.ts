// What a waiting gift has earned, read from the chain: Aave interest for USDC (giftValue − principal, variable rate)
// or, for a stock, the dividends reinvested through its B20 multiplier since the gift's block.
import { useEffect, useState } from "react";
import { useApp } from "./AppProvider";
import { giftMultipliers, type Gift } from "../chain/gifts";
import { USDC } from "../chain/onchain";
import { dividendPercent, interestEarned } from "../lib/gifts";

export type Earnings = { kind: "interest"; amount: bigint } | { kind: "dividends"; pct: number } | { kind: "none" };

export function useGiftEarnings(g: Gift | null) {
  const { oc, tick } = useApp();
  const [e, setE] = useState<Earnings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!oc || !g) return;
    if (g.opened || g.refunded) return setE({ kind: "none" });
    if (g.token.toLowerCase() === USDC.toLowerCase()) return setE({ kind: "interest", amount: interestEarned(g.value, g.amount) });
    let on = true;
    giftMultipliers(oc, g)
      .then((m) => on && (setE(m ? { kind: "dividends", pct: dividendPercent(m.now, m.atGift) } : { kind: "none" }), setErr(null)))
      .catch((x) => on && setErr(String((x as Error)?.message ?? x).split("\n")[0]));
    return () => {
      on = false;
    };
  }, [oc, g?.id, g?.value, g?.opened, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { earnings: e, error: err };
}
