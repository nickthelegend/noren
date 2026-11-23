/**
 * Bridge: bring USDC to Base. On Base mainnet, Circle CCTP V2 burns USDC on the source chain and mints it on Base after
 * Circle's attestation. A local fork can't receive Circle's attestations, and this build ships no mainnet CCTP route
 * yet, so the tab says so instead of showing a transfer that can't happen. Your Base balance is below.
 */
import { useEffect, useState } from "react";
import { erc20Abi } from "viem";
import { USDC } from "../onchain";
import type { Wallet } from "./NorenApp";
import { Card, SetupCard, Skel } from "./kit";
import { fmtUnits } from "./tokens";
import { Mark } from "../logos";
import { MAINNET, NET_LABEL } from "../network";
import { msgOf } from "../ui";

export function BridgeTab({ w }: { w: Wallet }) {
  const [have, setHave] = useState<bigint | undefined>();
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => {
      try {
        const { pub, account } = w.oc.base();
        pub.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }).then((b) => on && setHave(b)).catch((e) => on && setErr(msgOf(e)));
      } catch (e) { on && setErr(msgOf(e)); }
    };
    load(); const t = setInterval(load, 5000);
    return () => { on = false; clearInterval(t); };
  }, [w.oc]);
  return (
    <div className="nk-col">
      <Card title="USDC to Base" sub="Circle CCTP V2: burn on the source chain, mint on Base after Circle's attestation." pill={<span className="nk-pill fork"><Mark id="BASE" size={14} /> {NET_LABEL}</span>}>
        <div className="nk-pad">
          <SetupCard
            title={MAINNET ? "CCTP into Base isn't in this build yet" : "CCTP needs Base mainnet"}
            text={MAINNET
              ? "Noren on Base doesn't ship a CCTP route yet. Send USDC to this address on Base from any wallet or exchange; it is ready to pay, earn and borrow at once."
              : "This app runs on a local fork of Base mainnet, which can't receive Circle's attestations. On Base, send USDC to this address from any wallet or exchange; on the fork, use Get test stock in your profile."}
          />
        </div>
      </Card>
      <Card title="Your USDC on Base">
        <div className="nk-pad">{err ? <div className="nk-err" role="alert">{err}</div> : have === undefined ? <Skel rows={1} /> : <p className="nk-big">{fmtUnits(have, 6, 2)} USDC</p>}</div>
      </Card>
    </div>
  );
}
