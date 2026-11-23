/**
 * Stocks, credit and payments on Base (a local fork of Base mainnet in dev), ported from the Noren web app
 * (packages/web/src/onchain.ts and credit-actions.ts) with the same contract calls; only the wallet differs: the
 * device's test key (src/wallet). Nothing here is simulated: a missing contract fails with "Setup required".
 */
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  erc20Abi,
  http,
  parseAbi,
  parseAbiItem,
  parseUnits,
  type Address,
  type Hex,
  type LocalAccount,
  type PublicClient,
} from "viem";
import { base } from "viem/chains";
import type { Config, CreditCfg } from "../lib/config";

const setup = (what: string) => new Error(`Setup required: ${what}`);
const NO_CREDIT_LINE = "Setup required: NorenCreditLine isn't deployed on the Base fork (pnpm dev:all, packages/credit-line)";

/** Coinbase tokenized stocks on Base (B20, 8 decimals) and their Chainlink tokenized-equity feeds. */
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
export const NATIVE_ETH: Address = "0x0000000000000000000000000000000000000000";
export const symOf = (token: string) =>
  token.toLowerCase() === USDC.toLowerCase() ? "USDC" : STOCKS.find((s) => s.token.toLowerCase() === token.toLowerCase())?.sym ?? `${token.slice(0, 6)}…`;
export const decimalsOf = (token: string) => (token.toLowerCase() === USDC.toLowerCase() ? 6 : STOCK_DECIMALS);

const feedAbi = parseAbi(["function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)"]);
export const creditEvents = {
  opened: parseAbiItem("event CreditLineOpened(address indexed borrower, bytes32 indexed lineId, uint256 limitUsdc6, uint64 expiry, uint256 collateralValueUsd8)"),
  closed: parseAbiItem("event CreditLineClosed(bytes32 indexed lineId)"),
};
/** NorenCreditLine (packages/credit-line/src/NorenCreditLine.sol). */
export const creditLineAbi = parseAbi([
  "function payInvoice(bytes32 lineId, address merchant, uint256 amount, bytes32 invoiceId)",
  "function repay(bytes32 lineId, uint256 amount)",
  "event Drawn(bytes32 indexed lineId, uint256 amount, bytes32 invoiceId, address merchant)",
  "event Repaid(bytes32 indexed lineId, uint256 amount)",
  "function lines(bytes32 lineId) view returns ((address borrower, uint64 expiry, uint64 updatedAt, bool closed, uint256 limitUsdc6, uint256 drawnUsdc6, uint256 repaidUsdc6))",
  "function available(bytes32 lineId) view returns (uint256)",
]);
export const gatewayAbi = parseAbi([
  "function quote(address merchant, bytes32 invoiceId, address asset) view returns (uint256 assetIn, uint256 priceUsd8, bool marketClosed)",
  "function pay(bytes32 invoiceId, address merchant, address asset, uint256 maxAssetIn) payable returns (uint256 assetIn)",
  "function spreadBps(address asset) view returns (uint16)",
  "function quoteRoute(address merchant, bytes32 invoiceId, address asset) view returns (uint256 assetIn, uint256 priceUsd8, bool marketClosed, bytes32 strategyHash)",
]);
const creditAbi = parseAbi([
  "function creditTerms(address) view returns (uint8 tier, uint256 limitUsdc, uint16 ratioBps, uint256 availableUsdc)",
  "function params() view returns (uint32 installmentInterval, uint32 gracePeriod, uint16 liquidationThresholdBps, uint16 liquidationBonusBps, uint16 merchantFeeBps, uint32 maxLineDuration, uint32 reportSkew)",
  "function applyAttestation((address borrower,uint8 tier,uint256 limitUsdc,uint16 collateralRatioBps,uint256 nonce,uint64 expiry) a, bytes signature)",
  "function openCreditLine(address collateral, uint256 collateralAmount, uint256 limitUsdc6, uint64 expiry) payable returns (bytes32)",
  "function INSTALLMENTS() view returns (uint256)",
]);
const lensAbi = parseAbi(["function maxCreditLimit(address borrower, address collateral, uint256 amount) view returns (uint256 limitUsdc6, uint256 valueUsd8, uint16 ltvBps)"]);
const repLtvAbi = parseAbi(["function ltvOf(address) view returns (uint16)"]);
/** NorenCheckout.merchantPayout(address) (selector 0x27f757c7, as packages/web/src/kit.tsx reads it). */
const checkoutAbi = parseAbi(["function merchantPayout(address merchant) view returns (address)"]);

/** viem's Base chain pointed at the fork's RPC. */
export const baseFork = (url: string, id = 8453) =>
  defineChain({ ...base, id, name: /10\.0\.2\.2|127\.0\.0\.1|localhost/.test(url) ? "Base · mainnet fork" : "Base", rpcUrls: { default: { http: [url] } } });

export type Holding = { sym: string; name: string; token: Address; balance: bigint; price8: bigint; updatedAt: number; value8: bigint };
export type Line = {
  lineId: Hex;
  limit: bigint;
  expiry: number;
  collateral8: bigint;
  openedTx: Hex;
  closed: boolean;
  drawn: bigint;
  repaid: bigint;
  draws: { amount: bigint; invoiceId: Hex; merchant: Address; tx: Hex }[];
};
export type Position = { live: boolean; closed: boolean; limit: bigint; expiry: number; drawn: bigint; repaid: bigint; updatedAt: number; available: bigint };
export type Collateral = { sym: string; token: Address; decimals: number; balance: bigint; price8?: bigint };
export type Quote = { collateral8: bigint; ltvBps: number; limitUsdc6: bigint; termDays: number; liquidation8?: bigint; tier: number; needsAttestation: boolean; repLtvBps?: number };
export type StockQuote = { assetIn: bigint; priceUsd8: bigint; marketClosed: boolean; spreadBps: number; route: "aqua-maker" | "vault"; strategyHash: Hex | null };

async function getJson(url: string, init?: RequestInit) {
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    throw setup(`can't reach ${url.replace(/^(https?:\/\/[^/]+).*$/, "$1")}`);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok && !j.status) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

export function makeOnchain(cfg: Config, account: LocalAccount) {
  const credit: CreditCfg | null = cfg.credit;
  const chain = baseFork(cfg.rpcUrl, cfg.chainId);
  // A fresh fork fetches each contract from Base mainnet on first touch, so allow slow first reads.
  const pub = createPublicClient({ chain, transport: http(cfg.rpcUrl, { timeout: 45_000, retryCount: 2 }) }) as PublicClient;
  const wallet = createWalletClient({ chain, transport: http(cfg.rpcUrl, { timeout: 45_000 }), account });
  const stocksChain = credit?.stocksRpc ? baseFork(credit.stocksRpc, credit.stocksChainId ?? 8453) : null;
  const rh = stocksChain ? (createPublicClient({ chain: stocksChain, transport: http(credit!.stocksRpc!, { timeout: 45_000, retryCount: 2 }) }) as PublicClient) : null;
  const rhWallet = stocksChain ? createWalletClient({ chain: stocksChain, transport: http(credit!.stocksRpc!, { timeout: 45_000 }), account }) : null;
  const need = () => {
    if (!rh || !credit?.stocksRpc) throw setup("the stock contracts aren't on this stack. Start everything with pnpm dev:all");
    return rh;
  };
  const contract = () => {
    if (!credit?.creditContract) throw setup("NorenCredit isn't deployed on the Base fork (packages/stocks)");
    return credit.creditContract;
  };
  const stocksFrom = credit?.stocksFromBlock ? BigInt(credit.stocksFromBlock) : BigInt(cfg.deployment.deploymentBlock);

  const oc = {
    address: account.address,
    credit,
    chain,
    pub,
    wallet,
    stocksFrom,

    /** Coinbase stocks, USDC and ETH this address holds on Base, valued at the live Chainlink price (8 decimals). */
    async holdings(): Promise<{ stocks: Holding[]; usdc: bigint; eth: bigint }> {
      const c = need();
      const [eth, usdc, rows] = await Promise.all([
        c.getBalance({ address: account.address }),
        c.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }),
        Promise.all(
          STOCKS.map(async (s) => {
            const [balance, round] = await Promise.all([
              c.readContract({ address: s.token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }),
              c.readContract({ address: s.feed, abi: feedAbi, functionName: "latestRoundData" }),
            ]);
            const price8 = round[1] > 0n ? round[1] : 0n;
            return { ...s, balance, price8, updatedAt: Number(round[3]), value8: (balance * price8) / 10n ** BigInt(STOCK_DECIMALS) };
          }),
        ),
      ]);
      return { stocks: rows, usdc, eth };
    },

    /** Credit lines opened for this borrower (NorenCredit.CreditLineOpened), with NorenCreditLine draws and repayments. */
    async lines(): Promise<Line[]> {
      const c = need();
      if (!credit?.creditContract) throw setup("NorenCredit isn't deployed on this stack (packages/stocks)");
      const opened = await c.getLogs({ address: credit.creditContract, event: creditEvents.opened, args: { borrower: account.address }, fromBlock: stocksFrom, toBlock: "latest" });
      if (!opened.length) return [];
      const closed = await c.getLogs({ address: credit.creditContract, event: creditEvents.closed, fromBlock: stocksFrom, toBlock: "latest" });
      const closedIds = new Set(closed.map((l) => l.args.lineId!.toLowerCase()));
      const fromArc = credit.creditFromBlock ? BigInt(credit.creditFromBlock) : BigInt(cfg.deployment.deploymentBlock);
      const creditLine = credit.creditLine;
      return Promise.all(
        opened.map(async (l) => {
          const lineId = l.args.lineId!;
          const [drawn, repaid] = !creditLine
            ? [[], []]
            : await Promise.all([
                pub.getLogs({ address: creditLine, event: creditLineAbi[2], args: { lineId }, fromBlock: fromArc, toBlock: "latest" }),
                pub.getLogs({ address: creditLine, event: creditLineAbi[3], args: { lineId }, fromBlock: fromArc, toBlock: "latest" }),
              ]);
          return {
            lineId,
            limit: l.args.limitUsdc6!,
            expiry: Number(l.args.expiry!),
            collateral8: l.args.collateralValueUsd8!,
            openedTx: l.transactionHash!,
            closed: closedIds.has(lineId.toLowerCase()),
            drawn: drawn.reduce((a, d) => a + d.args.amount!, 0n),
            repaid: repaid.reduce((a, r) => a + r.args.amount!, 0n),
            draws: drawn.map((d) => ({ amount: d.args.amount!, invoiceId: d.args.invoiceId!, merchant: d.args.merchant!, tx: d.transactionHash! })),
          };
        }),
      );
    },

    /** The line as NorenCreditLine sees it (written by the credit relay). live = the relay has delivered it. */
    async creditLinePosition(lineId: Hex): Promise<Position> {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      const [l, available] = await Promise.all([
        pub.readContract({ address: creditLine, abi: creditLineAbi, functionName: "lines", args: [lineId] }),
        pub.readContract({ address: creditLine, abi: creditLineAbi, functionName: "available", args: [lineId] }),
      ]);
      const live = l.borrower !== NATIVE_ETH;
      return { live, closed: l.closed, limit: l.limitUsdc6, expiry: Number(l.expiry), drawn: l.drawnUsdc6, repaid: l.repaidUsdc6, updatedAt: Number(l.updatedAt), available };
    },

    /** The merchant's registered payout address on NorenCheckout (null when none). */
    async payoutOf(merchant: Address): Promise<Address | null> {
      const p = await pub.readContract({ address: cfg.deployment.checkout, abi: checkoutAbi, functionName: "merchantPayout", args: [merchant] });
      return /^0x0{40}$/i.test(p) ? null : p;
    },

    /** Pay with USDC: one USDC.transfer to the merchant's payout address (simulated first). The server then verifies it. */
    async transferUsdc(to: Address, amount: bigint): Promise<Hex> {
      await pub.simulateContract({ account, address: cfg.deployment.usdc, abi: erc20Abi, functionName: "transfer", args: [to, amount] });
      const h = await wallet.writeContract({ address: cfg.deployment.usdc, abi: erc20Abi, functionName: "transfer", args: [to, amount], chain, account });
      const r = await pub.waitForTransactionReceipt({ hash: h });
      if (r.status !== "success") throw new Error(`USDC transfer reverted: ${h}`);
      return h;
    },

    /** Pays a Noren invoice from the credit line. The merchant server sees the Drawn log and settles the invoice. */
    async payInvoice(lineId: Hex, merchant: Address, amount: bigint, invoiceId: Hex): Promise<Hex> {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      await pub.simulateContract({ account, address: creditLine, abi: creditLineAbi, functionName: "payInvoice", args: [lineId, merchant, amount, invoiceId] });
      const hash = await wallet.writeContract({ address: creditLine, abi: creditLineAbi, functionName: "payInvoice", args: [lineId, merchant, amount, invoiceId], chain, account });
      const r = await pub.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`payInvoice reverted: ${hash}`);
      return hash;
    },

    /** Repays the line in USDC (approve, then repay). The credit relay carries the Repaid log back to NorenCredit. */
    async repay(lineId: Hex, amount: bigint): Promise<Hex> {
      const creditLine = credit?.creditLine;
      if (!creditLine) throw new Error(NO_CREDIT_LINE);
      const usdc = cfg.deployment.usdc;
      const allowance = await pub.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [account.address, creditLine] });
      if (allowance < amount) {
        const a = await wallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "approve", args: [creditLine, amount], chain, account });
        if ((await pub.waitForTransactionReceipt({ hash: a })).status !== "success") throw new Error(`USDC approval reverted: ${a}`);
      }
      await pub.simulateContract({ account, address: creditLine, abi: creditLineAbi, functionName: "repay", args: [lineId, amount] });
      const hash = await wallet.writeContract({ address: creditLine, abi: creditLineAbi, functionName: "repay", args: [lineId, amount], chain, account });
      if ((await pub.waitForTransactionReceipt({ hash })).status !== "success") throw new Error(`repay reverted: ${hash}`);
      return hash;
    },

    /** What `asset` it takes to pay a NorenGateway invoice now (1inch Aqua makers first, the vault as fallback). */
    async stockQuote(gateway: Address, merchant: Address, invoiceId: Hex, asset: Address): Promise<StockQuote> {
      const c = need();
      const spread = Number(await c.readContract({ address: gateway, abi: gatewayAbi, functionName: "spreadBps", args: [asset] }));
      try {
        const [assetIn, priceUsd8, marketClosed, strategyHash] = await c.readContract({ address: gateway, abi: gatewayAbi, functionName: "quoteRoute", args: [merchant, invoiceId, asset] });
        const viaMaker = BigInt(strategyHash) !== 0n;
        return { assetIn, priceUsd8, marketClosed, spreadBps: spread, route: viaMaker ? "aqua-maker" : "vault", strategyHash: viaMaker ? strategyHash : null };
      } catch {
        const [assetIn, priceUsd8, marketClosed] = await c.readContract({ address: gateway, abi: gatewayAbi, functionName: "quote", args: [merchant, invoiceId, asset] });
        return { assetIn, priceUsd8, marketClosed, spreadBps: spread, route: "vault", strategyHash: null };
      }
    },

    /** Approve the stock to the gateway, then pay. maxAssetIn allows 1% price movement. */
    async payWithStock(gateway: Address, merchant: Address, invoiceId: Hex, asset: Address, quoted: bigint): Promise<Hex> {
      const c = need();
      const w = rhWallet!;
      const max = quoted + quoted / 100n;
      const allowance = await c.readContract({ address: asset, abi: erc20Abi, functionName: "allowance", args: [account.address, gateway] });
      if (allowance < max) {
        const a = await w.writeContract({ address: asset, abi: erc20Abi, functionName: "approve", args: [gateway, max], chain: stocksChain!, account });
        if ((await c.waitForTransactionReceipt({ hash: a })).status !== "success") throw new Error(`Approval reverted: ${a}`);
      }
      await c.simulateContract({ account, address: gateway, abi: gatewayAbi, functionName: "pay", args: [invoiceId, merchant, asset, max] });
      const hash = await w.writeContract({ address: gateway, abi: gatewayAbi, functionName: "pay", args: [invoiceId, merchant, asset, max], chain: stocksChain!, account });
      const r = await c.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`NorenGateway.pay reverted: ${hash}`);
      return hash;
    },

    /** ETH balance for gas. */
    gas: () => pub.getBalance({ address: account.address }),
    usdcBalance: () => pub.readContract({ address: cfg.deployment.usdc, abi: erc20Abi, functionName: "balanceOf", args: [account.address] }),

    // ---------------------------------------------------------------- credit against stocks (credit-actions.ts)

    /** Coinbase stocks this wallet can lock on NorenCredit. */
    async collaterals(): Promise<Collateral[]> {
      if (!credit) return [];
      const h = await oc.holdings();
      return h.stocks.map((s) => ({ sym: s.sym, token: s.token, decimals: STOCK_DECIMALS, balance: s.balance, price8: s.price8 }));
    },

    /**
     * What locking `amount` gives: NorenCreditLens.maxCreditLimit (risk value x the tier LTV, capped by the on-chain
     * reputation tier). With no attestation applied yet (or a better reputation tier), it estimates at the reputation LTV.
     */
    async quote(s: Collateral, amount: string): Promise<Quote> {
      const c = need();
      if (!credit?.creditLens) throw setup("NorenCreditLens isn't in this stack's config (pnpm dev:all)");
      const raw = parseUnits(amount, s.decimals);
      const [[limitUsdc6, value8, lensLtv], t, p, repLtv] = await Promise.all([
        c.readContract({ address: credit.creditLens, abi: lensAbi, functionName: "maxCreditLimit", args: [account.address, s.token, raw] }),
        c.readContract({ address: contract(), abi: creditAbi, functionName: "creditTerms", args: [account.address] }),
        c.readContract({ address: contract(), abi: creditAbi, functionName: "params" }),
        credit.reputation ? c.readContract({ address: credit.reputation, abi: repLtvAbi, functionName: "ltvOf", args: [account.address] }) : Promise.resolve(0),
      ]);
      const appliedLtv = Number(t[2]) ? Math.floor(1e8 / Number(t[2])) : 0;
      const needsAttestation = Number(t[2]) === 0 || (Number(repLtv) > 0 && appliedLtv + 1 < Math.min(Number(repLtv), 8000));
      let ltvBps = Number(lensLtv),
        limit = limitUsdc6;
      if (needsAttestation) {
        ltvBps = Math.min(Number(repLtv) || 6600, 8000);
        limit = ((value8 / 100n) * BigInt(ltvBps)) / 10_000n;
      }
      const liquidation8 = raw > 0n ? (((limit * 100n * BigInt(p[2])) / 10_000n) * 10n ** BigInt(s.decimals)) / raw : undefined;
      return { collateral8: value8, ltvBps, limitUsdc6: limit, termDays: 30, liquidation8, tier: Number(t[0]), needsAttestation, repLtvBps: Number(repLtv) };
    },

    /** Attest if needed (the underwriter's EIP-712 signature), then lock the stock and open the line on NorenCredit. */
    async openLine(s: Collateral, amount: string, say: (step: string) => void = () => {}): Promise<{ text: string; hash: Hex }> {
      const c = need();
      const w = rhWallet!;
      const send = async (req: Parameters<typeof w.writeContract>[0]) => {
        const h = await w.writeContract(req);
        const r = await c.waitForTransactionReceipt({ hash: h });
        if (r.status !== "success") throw new Error(`${req.functionName} reverted: ${h}`);
        return h;
      };
      const q = await oc.quote(s, amount);
      if (q.needsAttestation) {
        if (!credit?.underwriterUrl) throw setup("the history underwriter isn't running (packages/stocks)");
        say("Asking the underwriter for signed terms (about 30 s)…");
        const a = await getJson(`${credit.underwriterUrl}/attest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ borrower: account.address }) });
        if (a.declined) throw new Error(`Declined by the underwriter: ${a.reason}`);
        const att = a.attestation;
        say(`Signed: tier ${att.tier}. Applying the attestation on NorenCredit…`);
        await send({
          address: contract(),
          abi: creditAbi,
          functionName: "applyAttestation",
          args: [{ borrower: att.borrower as Address, tier: att.tier, limitUsdc: BigInt(att.limitUsdc), collateralRatioBps: att.collateralRatioBps, nonce: BigInt(att.nonce), expiry: BigInt(att.expiry) }, a.signature as Hex],
          chain: stocksChain!,
          account,
        });
      }
      const raw = parseUnits(amount, s.decimals);
      const [max] = await c.readContract({ address: credit!.creditLens!, abi: lensAbi, functionName: "maxCreditLimit", args: [account.address, s.token, raw] });
      const limit = (max / 10_000n) * 10_000n; // whole cents
      if (limit === 0n) throw new Error("NorenCreditLens.maxCreditLimit allows no line for this collateral yet");
      say(`Locking ${amount} ${s.sym} and opening a ${(Number(limit) / 1e6).toFixed(2)} USDC line…`);
      await send({ address: s.token, abi: erc20Abi, functionName: "approve", args: [contract(), raw], chain: stocksChain!, account });
      const expiry = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);
      const h = await send({ address: contract(), abi: creditAbi, functionName: "openCreditLine", args: [s.token, raw, limit, expiry], chain: stocksChain!, account });
      return { text: `Locked ${amount} ${s.sym}, opened a ${(Number(limit) / 1e6).toFixed(2)} USDC line`, hash: h };
    },

    /** Installment count from NorenCredit (public INSTALLMENTS; Pay in 3). null when the contract doesn't expose it. */
    async installments(): Promise<number | null> {
      try {
        return Number(await need().readContract({ address: contract(), abi: creditAbi, functionName: "INSTALLMENTS" }));
      } catch {
        return null;
      }
    },
  };
  return oc;
}
export type Onchain = ReturnType<typeof makeOnchain>;
