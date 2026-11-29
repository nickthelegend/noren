/**
 * Pay with stocks and pay later, in the browser, on one chain: Base (a local fork of Base mainnet in dev).
 * - Coinbase tokenized stocks (B20, 8 decimals) priced by Chainlink's tokenized-equity feeds; NorenCredit, NorenGateway.
 * - NorenCreditLine, which the credit relay keeps in step with NorenCredit.
 * The customer's wallet is the active wallet (signer.ts: the Privy embedded wallet, or this browser's test key), the
 * same one the private checkout uses. Nothing here is simulated: if a contract isn't deployed, calls fail and the UI says so.
 */
import { createPublicClient, createWalletClient, defineChain, erc20Abi, http, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { activeAccount, walletTransport } from "./signer";
import { localFork } from "@noren/core";
import type { Config } from "./api";
import { HOSTED } from "./network";
import { BUILDER_SUFFIX } from "./builder-code";
/** Pay later needs NorenCreditLine plus the CRE credit bridge, which the hosted demo does not run. */
const NO_CREDIT_LINE = HOSTED ? "Setup required: this server has no NorenCreditLine; Pay later needs the credit line and its relay (see README)" : "Setup required: NorenCreditLine isn't deployed on the Base fork (pnpm dev:all, packages/credit-line)";

export type CreditCfg = {
  creditLine: Address | null; stocksRpc: string | null;
  /** First blocks worth scanning: the stock contracts' and NorenCreditLine's deploy blocks, as decimal strings. */
  stocksFromBlock?: string; creditFromBlock?: string;
  creditContract?: Address; underwriterUrl?: string; aiUnderwriterUrl?: string; stockOracle?: Address; gateway?: Address | null;
  /** 8453 (Base). */
  stocksChainId?: number; [k: string]: unknown;
};
export const creditOf = (cfg: Config | null): CreditCfg | null => ((cfg as unknown as { credit?: CreditCfg | null })?.credit ?? null);

/** NorenGateway takes native ETH as asset 0x0 (priced as WETH by Chainlink ETH/USD). */
export const NATIVE_ETH = "0x0000000000000000000000000000000000000000" as Address;

/** WETH on Base: NorenGateway records an ETH payment (asset 0x0) as WETH. */
export const WETH_ADDR = "0x4200000000000000000000000000000000000006" as Address;
/** Symbol of an asset NorenGateway recorded: a Coinbase stock, ETH (recorded as WETH) or USDC. */
export const assetSym = (a?: string): string | undefined => (!a ? undefined : a.toLowerCase() === WETH_ADDR.toLowerCase() ? "ETH" : a.toLowerCase() === USDC.toLowerCase() ? "USDC" : STOCKS.find((x) => x.token.toLowerCase() === a.toLowerCase())?.sym);

/** Coinbase tokenized stocks on Base (B20, 8 decimals) and their Chainlink tokenized-equity feeds (total-return value of one token). */
export const STOCK_DECIMALS = 8;
export const STOCKS: { sym: string; name: string; token: Address; feed: Address }[] = [
  { sym: "NVDA", name: "NVIDIA", token: "0xb20000000000000000000078ee7ce2fE4908108C", feed: "0x04689a41629776563E6822F76f2e57D148d28513" },
  { sym: "TSLA", name: "Tesla", token: "0xb2000000000000000000001e800a7f5189430cD0", feed: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4" },
  { sym: "AAPL", name: "Apple", token: "0xb200000000000000000000C2e324d24d7eEcd1fb", feed: "0x787f13dEa48Db0897CbCDD985de77809D837F988" },
  { sym: "MSTR", name: "Strategy", token: "0xb2000000000000000000004884b426556b92883d", feed: "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a" },
  { sym: "MSFT", name: "Microsoft", token: "0xB200000000000000000000Ab99cFa739E253872B", feed: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c" },
  { sym: "AMZN", name: "Amazon", token: "0xb200000000000000000000d9192b6B456483C2E8", feed: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295" },
  { sym: "GOOGL", name: "Alphabet", token: "0xb2000000000000000000002D0BA3164cc74f58B7", feed: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2" },
  { sym: "META", name: "Meta", token: "0xb2000000000000000000008bC8786B856E61707C", feed: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D" },
];
export const USDC: Address = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const USDC_FEED: Address = "0x7e860098F58bBFC8648a4311b374B1D669a2bc6B";

const feedAbi = parseAbi(["function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)"]);
export const creditEvents = {
  opened: parseAbiItem("event CreditLineOpened(address indexed borrower, bytes32 indexed lineId, uint256 limitUsdc6, uint64 expiry, uint256 collateralValueUsd8)"),
  closed: parseAbiItem("event CreditLineClosed(bytes32 indexed lineId)"),
};
export const creditLineAbi = parseAbi([
  "function payInvoice(bytes32 lineId, address merchant, uint256 amount, bytes32 invoiceId)",
  "function repay(bytes32 lineId, uint256 amount)",
  "event Drawn(bytes32 indexed lineId, uint256 amount, bytes32 invoiceId, address merchant)",
  "event Repaid(bytes32 indexed lineId, uint256 amount)",
  "function lines(bytes32 lineId) view returns ((address borrower, uint64 expiry, uint64 updatedAt, bool closed, uint256 limitUsdc6, uint256 drawnUsdc6, uint256 repaidUsdc6))",
  "function available(bytes32 lineId) view returns (uint256)",
  "function drawToPool(bytes32 lineId, uint256 amount, uint256 precommitment) returns (uint256)",
  "function privacyEntrypoint() view returns (address)",
  "event DrawnToPool(bytes32 indexed lineId, uint256 amount, uint256 precommitment, uint256 commitment)",
]);
const entrypointConfigAbi = parseAbi(["function assetConfig(address asset) view returns (address pool, uint256 minimumDepositAmount, uint256 vettingFeeBPS, uint256 maxRelayFeeBPS)"]);

export const gatewayAbi = parseAbi([
  "function quote(address merchant, bytes32 invoiceId, address asset) view returns (uint256 assetIn, uint256 priceUsd8, bool marketClosed)",
  "function pay(bytes32 invoiceId, address merchant, address asset, uint256 maxAssetIn) payable returns (uint256 assetIn)",
  "function spreadBps(address asset) view returns (uint16)",
  "function quoteRoute(address merchant, bytes32 invoiceId, address asset) view returns (uint256 assetIn, uint256 priceUsd8, bool marketClosed, bytes32 strategyHash)",
]);
export const baseChain = (url: string, id = 8453) => defineChain({ id, name: id === 8453 && !/127\.0\.0\.1|localhost/.test(url) ? "Base" : "Base · mainnet fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [url] } } });

/** The active wallet as a viem account. */
export const customerAccount = () => activeAccount();

export type Holding = { sym: string; name: string; token: Address; balance: bigint; price8: bigint; updatedAt: number; value8: bigint };
export type Line = { lineId: Hex; limit: bigint; expiry: number; collateral8: bigint; openedTx: Hex; openedBlock: bigint; closed: boolean; drawn: bigint; repaid: bigint; draws: { amount: bigint; invoiceId: Hex; merchant: Address; tx: Hex; toPool: boolean }[] };

export function makeOnchain(cfg: Config) {
  const credit = creditOf(cfg);
  const account = activeAccount();
  const arcChain = localFork(cfg.rpcUrl);
  const arc = createPublicClient({ chain: arcChain, transport: http(cfg.rpcUrl) });
  const arcWallet = createWalletClient({ dataSuffix: BUILDER_SUFFIX, chain: arcChain, transport: walletTransport(cfg.rpcUrl), account });
  const rhChain = credit?.stocksRpc ? baseChain(credit.stocksRpc, credit.stocksChainId ?? 8453) : null;
  // A fresh fork fetches each contract from Base mainnet on first touch, so allow slow first reads.
  const rh = rhChain ? createPublicClient({ chain: rhChain, transport: http(credit!.stocksRpc!, { timeout: 45_000, retryCount: 2 }) }) : null;
  const need = () => { if (!rh || !credit?.stocksRpc) throw new Error("Setup required: the stock contracts aren't on this stack. Start everything with pnpm dev:all"); return rh; };

  return {
    address: account.address,
    credit,
    /** Coinbase stocks and USDC this address holds on Base, valued at the live Chainlink price (8 decimals). */
    async holdings(): Promise<{ stocks: Holding[]; usdc: bigint; eth: bigint }> {
      const c = need();
      const [eth, usdc, rows] = await Promise.all([
        c.getBalance({ address: account.address }),
        c.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }),
        Promise.all(STOCKS.map(async (s) => {
          const [balance, round] = await Promise.all([
            c.readContract({ address: s.token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }),
            c.readContract({ address: s.feed, abi: feedAbi, functionName: "latestRoundData" }),
          ]);
          const price8 = round[1] > 0n ? round[1] : 0n;
          return { ...s, balance, price8, updatedAt: Number(round[3]), value8: (balance * price8) / 10n ** BigInt(STOCK_DECIMALS) };
        })),
      ]);
      return { stocks: rows, usdc, eth };
    },
    /** Credit lines opened for this borrower (NorenCredit.CreditLineOpened), with NorenCreditLine draws and repayments. */
    async lines(): Promise<Line[]> {
      const c = need();
      const fromRh = credit?.stocksFromBlock ? BigInt(credit.stocksFromBlock) : undefined;
      if (!credit?.creditContract) throw new Error("Setup required: NorenCredit isn't deployed on this stack (packages/stocks)");
      const opened = await c.getLogs({ address: credit.creditContract, event: creditEvents.opened, args: { borrower: account.address }, fromBlock: fromRh ?? "earliest", toBlock: "latest" });
      if (!opened.length) return [];
      const closed = await c.getLogs({ address: credit.creditContract, event: creditEvents.closed, fromBlock: fromRh ?? "earliest", toBlock: "latest" });
      const closedIds = new Set(closed.map((l) => l.args.lineId!.toLowerCase()));
      const fromArc = credit.creditFromBlock ? BigInt(credit.creditFromBlock) : BigInt(cfg.deployment.deploymentBlock);
      const creditLine = credit.creditLine;
      return Promise.all(opened.map(async (l) => {
        const lineId = l.args.lineId!;
        const [drawn, repaid] = !creditLine ? [[], []] : await Promise.all([
          arc.getLogs({ address: creditLine, event: creditLineAbi[2], args: { lineId }, fromBlock: fromArc, toBlock: "latest" }),
          arc.getLogs({ address: creditLine, event: creditLineAbi[3], args: { lineId }, fromBlock: fromArc, toBlock: "latest" }),
        ]);
        return {
          lineId, limit: l.args.limitUsdc6!, expiry: Number(l.args.expiry!), collateral8: l.args.collateralValueUsd8!, openedTx: l.transactionHash!, openedBlock: l.blockNumber!,
          closed: closedIds.has(lineId.toLowerCase()),
          drawn: drawn.reduce((a, d) => a + d.args.amount!, 0n), repaid: repaid.reduce((a, r) => a + r.args.amount!, 0n),
          // drawToPool logs Drawn with merchant = the Kohaku Entrypoint: a draw into this borrower's private balance.
          draws: drawn.map((d) => ({ amount: d.args.amount!, invoiceId: d.args.invoiceId!, merchant: d.args.merchant!, tx: d.transactionHash!, toPool: d.args.merchant!.toLowerCase() === cfg.deployment.entrypoint.toLowerCase() })),
        };
      }));
    },
    /** Pays a Noren invoice from the credit pool. The merchant server sees the Drawn log and settles the invoice. */
    async payInvoice(lineId: Hex, merchant: Address, amount: bigint, invoiceId: Hex) {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      await arc.simulateContract({ account, address: creditLine, abi: creditLineAbi, functionName: "payInvoice", args: [lineId, merchant, amount, invoiceId] });
      const hash = await arcWallet.writeContract({ address: creditLine, abi: creditLineAbi, functionName: "payInvoice", args: [lineId, merchant, amount, invoiceId], chain: arcChain });
      const r = await arc.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`payInvoice reverted: ${hash}`);
      return { hash, gasUsed: r.gasUsed };
    },
    /** Pay later, privately: is drawToPool on, and the pool's minimum deposit (a draw can't be smaller). */
    async poolDraw() {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      const [entrypoint, cfgRow] = await Promise.all([
        arc.readContract({ address: creditLine, abi: creditLineAbi, functionName: "privacyEntrypoint" }).catch(() => null),
        arc.readContract({ address: cfg.deployment.entrypoint, abi: entrypointConfigAbi, functionName: "assetConfig", args: [cfg.deployment.usdc] }),
      ]);
      const on = !!entrypoint && entrypoint.toLowerCase() === cfg.deployment.entrypoint.toLowerCase();
      return { on, minimum: cfgRow[1] };
    },
    /** Draws on the line straight into the Kohaku pool under this wallet's precommitment (NorenCreditLine.drawToPool). */
    async drawToPool(lineId: Hex, amount: bigint, precommitment: bigint) {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      await arc.simulateContract({ account, address: creditLine, abi: creditLineAbi, functionName: "drawToPool", args: [lineId, amount, precommitment] });
      const hash = await arcWallet.writeContract({ address: creditLine, abi: creditLineAbi, functionName: "drawToPool", args: [lineId, amount, precommitment], chain: arcChain });
      const r = await arc.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`drawToPool reverted: ${hash}`);
      return { hash, gasUsed: r.gasUsed };
    },
    /** Repays the line in USDC (approve, then repay). The credit relay carries the Repaid log back to NorenCredit. */
    async repay(lineId: Hex, amount: bigint) {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      const usdc = cfg.deployment.usdc;
      const allowance = await arc.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [account.address, creditLine] });
      if (allowance < amount) {
        const a = await arcWallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "approve", args: [creditLine, amount], chain: arcChain });
        if ((await arc.waitForTransactionReceipt({ hash: a })).status !== "success") throw new Error(`USDC approval reverted: ${a}`);
      }
      await arc.simulateContract({ account, address: creditLine, abi: creditLineAbi, functionName: "repay", args: [lineId, amount] });
      const hash = await arcWallet.writeContract({ address: creditLine, abi: creditLineAbi, functionName: "repay", args: [lineId, amount], chain: arcChain });
      if ((await arc.waitForTransactionReceipt({ hash })).status !== "success") throw new Error(`repay reverted: ${hash}`);
      return hash;
    },
    /** What `asset` it takes to pay a NorenGateway invoice now (Chainlink price plus the vault's spread). */
    async stockQuote(gateway: Address, merchant: Address, invoiceId: Hex, asset: Address) {
      const c = need();
      const spread = Number(await c.readContract({ address: gateway, abi: gatewayAbi, functionName: "spreadBps", args: [asset] }));
      // quoteRoute (1inch Aqua makers first, the vault as fallback) when the gateway has it; plain quote otherwise.
      try {
        const [assetIn, priceUsd8, marketClosed, strategyHash] = await c.readContract({ address: gateway, abi: gatewayAbi, functionName: "quoteRoute", args: [merchant, invoiceId, asset] });
        const viaMaker = BigInt(strategyHash) !== 0n;
        return { assetIn, priceUsd8, marketClosed, spreadBps: spread, route: (viaMaker ? "aqua-maker" : "vault") as "aqua-maker" | "vault", strategyHash: viaMaker ? strategyHash : null };
      } catch {
        const [assetIn, priceUsd8, marketClosed] = await c.readContract({ address: gateway, abi: gatewayAbi, functionName: "quote", args: [merchant, invoiceId, asset] });
        return { assetIn, priceUsd8, marketClosed, spreadBps: spread, route: "vault" as const, strategyHash: null };
      }
    },
    /** Approve the stock to the gateway, then pay. maxAssetIn allows 1% price movement. */
    async payWithStock(gateway: Address, merchant: Address, invoiceId: Hex, asset: Address, quoted: bigint) {
      const c = need(); const chain = rhChain!;
      const w = createWalletClient({ dataSuffix: BUILDER_SUFFIX, chain, transport: walletTransport(credit!.stocksRpc!), account });
      const max = quoted + quoted / 100n;
      const allowance = await c.readContract({ address: asset, abi: erc20Abi, functionName: "allowance", args: [account.address, gateway] });
      if (allowance < max) {
        const a = await w.writeContract({ address: asset, abi: erc20Abi, functionName: "approve", args: [gateway, max], chain });
        if ((await c.waitForTransactionReceipt({ hash: a })).status !== "success") throw new Error(`Approval reverted: ${a}`);
      }
      await c.simulateContract({ account, address: gateway, abi: gatewayAbi, functionName: "pay", args: [invoiceId, merchant, asset, max] });
      const hash = await w.writeContract({ address: gateway, abi: gatewayAbi, functionName: "pay", args: [invoiceId, merchant, asset, max], chain });
      const r = await c.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`NorenGateway.pay reverted: ${hash}`);
      return hash;
    },
    /** Pay with native ETH (NorenGateway.pay with asset 0x0 and msg.value). The gateway prices it as WETH
     *  through the same Aqua makers or vault, and refunds any excess over the quote. maxAssetIn allows 1% movement. */
    async payWithEth(gateway: Address, merchant: Address, invoiceId: Hex, quoted: bigint) {
      const c = need(); const chain = rhChain!;
      const w = createWalletClient({ dataSuffix: BUILDER_SUFFIX, chain, transport: walletTransport(credit!.stocksRpc!), account });
      const max = quoted + quoted / 100n;
      await c.simulateContract({ account, address: gateway, abi: gatewayAbi, functionName: "pay", args: [invoiceId, merchant, NATIVE_ETH, max], value: max });
      const hash = await w.writeContract({ address: gateway, abi: gatewayAbi, functionName: "pay", args: [invoiceId, merchant, NATIVE_ETH, max], value: max, chain });
      const r = await c.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`NorenGateway.pay (ETH) reverted: ${hash}`);
      return hash;
    },
    /** The line as NorenCreditLine sees it (written by the credit relay). live = the relay has delivered it. */
    async arcLine(lineId: Hex) {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      const [l, available] = await Promise.all([
        arc.readContract({ address: creditLine, abi: creditLineAbi, functionName: "lines", args: [lineId] }),
        arc.readContract({ address: creditLine, abi: creditLineAbi, functionName: "available", args: [lineId] }),
      ]);
      const live = l.borrower !== "0x0000000000000000000000000000000000000000";
      return { live, closed: l.closed, limit: l.limitUsdc6, expiry: Number(l.expiry), drawn: l.drawnUsdc6, repaid: l.repaidUsdc6, updatedAt: Number(l.updatedAt), available };
    },
    /** Raw access to the Base RPC for the stock and credit calls (credit-actions.ts). */
    base() {
      const c = need();
      return { pub: c, wallet: createWalletClient({ dataSuffix: BUILDER_SUFFIX, chain: rhChain!, transport: walletTransport(credit!.stocksRpc!, { timeout: 45_000 }), account }), chain: rhChain!, account };
    },
    /** The settlement chain's public client (reads only); on Base the same chain as the stocks. */
    arcPublic: () => arc,
    arcGas: () => arc.getBalance({ address: account.address }),
    arcUsdc: () => arc.readContract({ address: cfg.deployment.usdc, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }),
  };
}
export type Onchain = ReturnType<typeof makeOnchain>;
export const usd8 = (v: bigint, dp = 2) => (Number(v) / 1e8).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const units = (v: bigint, decimals: number, dp = 4) => (Number(v) / 10 ** decimals).toLocaleString("en-US", { maximumFractionDigits: dp });
