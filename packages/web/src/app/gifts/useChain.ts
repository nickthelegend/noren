// Chain time and the Gifts/Disputes clients for the web app.
// Countdowns and "can I settle / unwrap yet" use the chain's next block time, not this computer's clock: on a fork the
// two can differ by days after a clock move, and the contracts only ever look at block.timestamp.
import { useEffect, useMemo, useState } from "react";
import type { Wallet } from "../NorenApp";
import { giftsOnchain, type Onchain } from "./onchain";

export function useGiftsOnchain(w: Wallet): Onchain {
  return useMemo(() => giftsOnchain(w), [w.oc]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useChainNow(oc: Onchain, everyMs = 5000): number {
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    let on = true;
    const read = () =>
      oc.pub
        .getBlock({ blockTag: "pending" })
        .then((b) => on && setOffset(Number(b.timestamp) - Math.floor(Date.now() / 1000)))
        .catch(() => {});
    read();
    const t = setInterval(() => { setTick(Math.floor(Date.now() / 1000)); read(); }, everyMs);
    return () => { on = false; clearInterval(t); };
  }, [oc, everyMs]);
  return tick + offset;
}

export const countdown = (until: number, now: number) => {
  const s = until - now;
  if (s <= 0) return "now";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
};
export const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const stamp = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const units = (v: bigint, decimals: number, dp = 4) => (Number(v) / 10 ** decimals).toLocaleString("en-US", { maximumFractionDigits: dp });
export const usdc2 = (v: bigint) => (Number(v) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Small amounts (interest so far) keep their digits. */
export const usdcFine = (v: bigint) => { const n = Number(v) / 1e6; return n > 0 && n < 0.01 ? n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 }) : usdc2(v); };
export const bps = (b: number) => `${(b / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
export const duration = (s: number) => (s % 86400 === 0 ? `${s / 86400} ${s === 86400 ? "day" : "days"}` : s % 3600 === 0 ? `${s / 3600} ${s === 3600 ? "hour" : "hours"}` : `${Math.round(s / 60)} min`);
