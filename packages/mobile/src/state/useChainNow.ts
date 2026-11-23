import { useEffect, useRef, useState } from "react";
import { useApp } from "./AppProvider";

/**
 * "Now" on Base, in seconds: the latest block's timestamp, re-read every 15 s and advanced by the phone's clock in
 * between. Dispute deadlines and unlock dates are enforced against block time, so countdowns and "settle" buttons
 * follow it (on a fork whose clock was moved, or a phone with a wrong clock, the chain still decides). Falls back to
 * the phone's clock until the first block is read. It never runs behind the phone's clock: the next block can't be
 * older than now, and an idle fork (no new blocks) would otherwise freeze every countdown.
 */
export function useChainNow(tickMs = 1000) {
  const { oc } = useApp();
  const offset = useRef(0);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    let alive = true;
    const sync = () =>
      oc?.pub
        .getBlock()
        .then((b: { timestamp: bigint }) => { if (alive) offset.current = Math.max(0, Number(b.timestamp) - Math.floor(Date.now() / 1000)); })
        .catch(() => {});
    sync();
    const s = setInterval(sync, 15_000);
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000) + offset.current), tickMs);
    return () => { alive = false; clearInterval(s); clearInterval(t); };
  }, [oc, tickMs]);
  return now;
}
