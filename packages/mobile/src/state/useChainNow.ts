import { useEffect, useRef, useState } from "react";
import { useApp } from "./AppProvider";

/**
 * "Now" on Base, in seconds: the pending block's timestamp, re-read every 15 s and advanced by the phone's clock in
 * between. Dispute deadlines and unlock dates are enforced against block time, so countdowns and "settle" buttons
 * follow it (on a fork whose clock was moved, or a phone with a wrong clock, the chain still decides). Falls back to
 * the phone's clock until the first block is read. Read from the pending block, so an idle fork doesn't freeze it.
 */
export function useChainNow(tickMs = 1000) {
  const { oc } = useApp();
  const offset = useRef(0);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    let alive = true;
    const sync = () =>
      oc?.pub
        // The pending block's timestamp is the time the next transaction will see: on Base the next block, on an
        // Anvil fork Anvil's own clock (which can run behind or ahead of the phone, and keeps moving when idle).
        .getBlock({ blockTag: "pending" })
        .catch(() => oc.pub.getBlock())
        .then((b: { timestamp: bigint }) => { if (alive) offset.current = Number(b.timestamp) - Math.floor(Date.now() / 1000); })
        .catch(() => {});
    sync();
    const s = setInterval(sync, 15_000);
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000) + offset.current), tickMs);
    return () => { alive = false; clearInterval(s); clearInterval(t); };
  }, [oc, tickMs]);
  return now;
}
