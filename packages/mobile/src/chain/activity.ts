/**
 * Recent activity, from the chain only (ported from packages/web/src/app/activity.ts): USDC and Coinbase stock
 * transfers to and from this address on Base since the stack's deploy block. Private payments are web-only in this
 * build, so the browser-receipt part of the web version is not here. An empty wallet shows an empty list.
 */
import { parseAbiItem, type Address, type Hex, type PublicClient } from "viem";
import type { Config } from "../lib/config";
import { STOCKS } from "./onchain";

export type Activity = { id: string; at: number; kind: "in" | "out" | "credit" | "protect" | "pay"; title: string; detail: string; amount: string; sign: "+" | "−"; tx: Hex };

const transferEv = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const fmt = (v: bigint, d: number, dp = 2) => (Number(v) / 10 ** d).toLocaleString("en-US", { minimumFractionDigits: d === 6 ? 2 : 0, maximumFractionDigits: dp });

const tsCache = new Map<string, number>();
async function stamp(pub: PublicClient, block: bigint) {
  const k = String(block);
  if (!tsCache.has(k)) tsCache.set(k, Number((await pub.getBlock({ blockNumber: block })).timestamp));
  return tsCache.get(k)!;
}

async function transfers(pub: PublicClient, token: Address, me: Address, fromBlock: bigint) {
  const [ins, outs] = await Promise.all([
    pub.getLogs({ address: token, event: transferEv, args: { to: me }, fromBlock, toBlock: "latest" }),
    pub.getLogs({ address: token, event: transferEv, args: { from: me }, fromBlock, toBlock: "latest" }),
  ]);
  return [...ins.map((l) => ({ l, dir: "in" as const })), ...outs.map((l) => ({ l, dir: "out" as const }))];
}

export async function readActivity(pub: PublicClient, cfg: Config, me: Address, fromBlock: bigint, limit = 12): Promise<Activity[]> {
  const known: Record<string, string> = {
    [cfg.merchant.toLowerCase()]: "the test shop",
    "0x0000000000000000000000000000000000000000": "the fork faucet",
  };
  const c = cfg.credit;
  if (c?.creditLine) known[c.creditLine.toLowerCase()] = "your credit line";
  if (c?.protect) known[c.protect.toLowerCase()] = "buyer protection escrow";
  if (c?.gateway) known[c.gateway.toLowerCase()] = "NorenGateway";
  if (c?.creditContract) known[c.creditContract.toLowerCase()] = "NorenCredit";
  if (c?.protectDemo?.merchant) known[c.protectDemo.merchant.toLowerCase()] = "the demo merchant";

  const tokens = [{ sym: "USDC", addr: cfg.deployment.usdc, dec: 6 }, ...STOCKS.map((s) => ({ sym: s.sym, addr: s.token, dec: 8 }))];
  const logs = (await Promise.all(tokens.map(async (t) => (await transfers(pub, t.addr, me, fromBlock)).map((x) => ({ ...x, t })))))
    .flat()
    .sort((a, b) => Number(b.l.blockNumber! - a.l.blockNumber!) || (b.l.logIndex ?? 0) - (a.l.logIndex ?? 0))
    .slice(0, limit);
  const out: Activity[] = [];
  for (const { l, dir, t } of logs) {
    const other = (dir === "in" ? l.args.from! : l.args.to!).toLowerCase();
    const name = known[other];
    const kind: Activity["kind"] = name === "your credit line" ? "credit" : name === "buyer protection escrow" ? "protect" : name === "NorenGateway" ? "pay" : dir;
    out.push({
      id: `${l.transactionHash}-${l.logIndex}`,
      at: await stamp(pub, l.blockNumber!),
      kind,
      title:
        kind === "credit"
          ? dir === "in" ? "Credit line draw" : "Credit line repayment"
          : kind === "protect"
            ? dir === "in" ? "Protection refund" : "Protected payment"
            : kind === "pay"
              ? `Paid with ${t.sym}`
              : `${dir === "in" ? "Received" : "Sent"} ${t.sym}${name ? ` ${dir === "in" ? "from" : "to"} ${name}` : ""}`,
      detail: name ?? `${other.slice(0, 6)}…${other.slice(-4)}`,
      amount: `${fmt(l.args.value!, t.dec, t.dec === 6 ? 2 : 4)} ${t.sym}`,
      sign: dir === "in" ? "+" : "−",
      tx: l.transactionHash!,
    });
  }
  return out;
}
