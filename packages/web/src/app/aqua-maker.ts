/**
 * Reads for "your deposit is 1inch Aqua liquidity": a Noren maker (an Earn deposit vault or the lender pool) and its
 * Aqua strategies on NorenLiquidity, with realised fees from the chain. Everything comes from contract reads and the
 * MakerFill / MakerSale logs; nothing is projected.
 */
import { parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import type { Wallet } from "./NorenApp";

export const liquidityAbi = parseAbi([
  "function strategiesOf(address maker) view returns (bytes32[])",
  "function strategy(bytes32 strategyHash) view returns ((address maker, address asset, bool active, uint16 bidSpreadBps, uint16 askSpreadBps, uint64 registeredAt, uint32 fills, uint256 volumeUsdc, uint256 feesUsdc, bytes data))",
  "function balances(bytes32 strategyHash) view returns (uint256 usdcBalance, uint256 assetBalance)",
  "function makerFeesUsdc(address maker) view returns (uint256)",
]);
const fillEv = parseAbiItem("event MakerFill(bytes32 indexed strategyHash, address indexed maker, address indexed asset, address taker, uint256 assetIn, uint256 usdcOut, uint256 oracleValueUsdc, uint256 feeUsdc)");
const saleEv = parseAbiItem("event MakerSale(bytes32 indexed strategyHash, address indexed maker, address indexed asset, address taker, uint256 assetOut, uint256 usdcIn, uint256 oracleValueUsdc, uint256 feeUsdc)");

export type MakerStrategy = { hash: Hex; asset: Address; active: boolean; bidBps: number; askBps: number; fills: number; volumeUsdc: bigint; feesUsdc: bigint; aquaUsdc: bigint; aquaAsset: bigint };
export type MakerFillRow = { kind: "buy" | "sell"; asset: Address; taker: Address; amount: bigint; usdc: bigint; feeUsdc: bigint; tx: Hex; block: bigint };
export type MakerView = { maker: Address; strategies: MakerStrategy[]; feesUsdc: bigint; fills: MakerFillRow[] };

/** One maker's Aqua strategies, live balances and its last fills (newest first). */
export async function readMaker(w: Wallet, maker: Address): Promise<MakerView> {
  const liq = w.oc.credit?.aquaLiquidity as Address | undefined;
  if (!liq) throw new Error("Setup required: NorenLiquidity (the Aqua maker registry) isn't in this stack's config (pnpm dev:all)");
  const { pub } = w.oc.base();
  const from = w.oc.credit?.stocksFromBlock ? BigInt(w.oc.credit.stocksFromBlock) : 0n;
  const [hashes, feesUsdc, buys, sells] = await Promise.all([
    pub.readContract({ address: liq, abi: liquidityAbi, functionName: "strategiesOf", args: [maker] }),
    pub.readContract({ address: liq, abi: liquidityAbi, functionName: "makerFeesUsdc", args: [maker] }),
    pub.getLogs({ address: liq, event: fillEv, args: { maker }, fromBlock: from, toBlock: "latest" }),
    pub.getLogs({ address: liq, event: saleEv, args: { maker }, fromBlock: from, toBlock: "latest" }),
  ]);
  const strategies = await Promise.all(hashes.map(async (h) => {
    const [s, b] = await Promise.all([
      pub.readContract({ address: liq, abi: liquidityAbi, functionName: "strategy", args: [h] }),
      pub.readContract({ address: liq, abi: liquidityAbi, functionName: "balances", args: [h] }).catch(() => [0n, 0n] as const),
    ]);
    return { hash: h, asset: s.asset, active: s.active, bidBps: s.bidSpreadBps, askBps: s.askSpreadBps, fills: s.fills, volumeUsdc: s.volumeUsdc, feesUsdc: s.feesUsdc, aquaUsdc: b[0], aquaAsset: b[1] };
  }));
  const fills: MakerFillRow[] = [
    ...buys.map((l) => ({ kind: "buy" as const, asset: l.args.asset!, taker: l.args.taker!, amount: l.args.assetIn!, usdc: l.args.usdcOut!, feeUsdc: l.args.feeUsdc!, tx: l.transactionHash!, block: l.blockNumber! })),
    ...sells.map((l) => ({ kind: "sell" as const, asset: l.args.asset!, taker: l.args.taker!, amount: l.args.assetOut!, usdc: l.args.usdcIn!, feeUsdc: l.args.feeUsdc!, tx: l.transactionHash!, block: l.blockNumber! })),
  ].sort((a, b) => (a.block === b.block ? 0 : a.block > b.block ? -1 : 1));
  return { maker, strategies, feesUsdc, fills };
}
