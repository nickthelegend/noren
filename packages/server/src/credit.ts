/**
 * Pay later and pay with stocks, on the merchant server.
 * - Watches NorenCreditLine `Drawn` logs on Base and settles the matching Noren invoice (method "credit").
 * - A Base-fork faucet that moves real Coinbase stocks and USDC from mainnet holders by impersonation (fork only).
 * The NorenCreditLine ABI here is the fixed interface in NOREN-AGENTS-CONTEXT.md, not a guess.
 */
import { createPublicClient, encodeFunctionData, erc20Abi, http, parseAbi, parseAbiItem, parseUnits, toHex, type Address, type Hex } from 'viem';

export const creditLineAbi = parseAbi([
  'function payInvoice(bytes32 lineId, address merchant, uint256 amount, bytes32 invoiceId)',
  'function repay(bytes32 lineId, uint256 amount)',
  'event Drawn(bytes32 indexed lineId, uint256 amount, bytes32 invoiceId, address merchant)',
  'event Repaid(bytes32 indexed lineId, uint256 amount)',
]);

export type CreditDraw = { lineId: Hex; amount: bigint; invoiceId: Hex; merchant: Address; txHash: Hex; blockNumber: bigint; timestamp: number };

/** Why a credit draw can't settle an invoice, or null when it can. Pure, so it is unit-tested without a chain. */
export function creditDrawProblem(row: { invoice: { merchant: string; amount: bigint; expiry: bigint }; status: string } | undefined, draw: CreditDraw, payout: string | undefined): string | null {
  if (!row) return 'UnknownInvoice: no Noren invoice with that id';
  if (row.status !== 'draft' && row.status !== 'open') return `AlreadySettled: invoice is ${row.status}`;
  if (BigInt(draw.timestamp) > row.invoice.expiry) return 'Expired: drawn after the invoice expired';
  if (draw.amount !== row.invoice.amount) return `AmountMismatch: drew ${draw.amount}, invoice is ${row.invoice.amount}`;
  const to = draw.merchant.toLowerCase();
  if (to !== row.invoice.merchant.toLowerCase() && to !== payout?.toLowerCase()) return 'WrongMerchant: credit went to another address';
  return null;
}

/** Polls Drawn logs from `fromBlock` and hands each one to `onDraw` in block order. Returns a stop function. */
export function watchCreditDraws(opts: { rpcUrl: string; creditLine: Address; fromBlock?: bigint; intervalMs?: number; onDraw: (d: CreditDraw) => Promise<void>; onError?: (e: Error) => void }) {
  const client: any = createPublicClient({ transport: http(opts.rpcUrl), cacheTime: 0 });
  let next: bigint | undefined = opts.fromBlock;
  let busy = false, stopped = false;
  const tick = async () => {
    if (busy || stopped) return; busy = true;
    try {
      const head: bigint = await client.getBlockNumber();
      if (next === undefined) next = head + 1n;
      if (next > head) return;
      const logs = await client.getLogs({ address: opts.creditLine, event: creditLineAbi[2], fromBlock: next, toBlock: head });
      const times = new Map<bigint, number>();
      for (const log of logs) {
        if (!times.has(log.blockNumber)) times.set(log.blockNumber, Number((await client.getBlock({ blockNumber: log.blockNumber })).timestamp));
        await opts.onDraw({ lineId: log.args.lineId, amount: log.args.amount, invoiceId: log.args.invoiceId, merchant: log.args.merchant, txHash: log.transactionHash, blockNumber: log.blockNumber, timestamp: times.get(log.blockNumber)! });
      }
      next = head + 1n;
    } catch (e: any) { opts.onError?.(e); } finally { busy = false; }
  };
  const timer = setInterval(tick, opts.intervalMs ?? 1500);
  void tick();
  return { stop: () => { stopped = true; clearInterval(timer); }, tick };
}

/* ------------------------------------------------------------------ protected payments (NorenProtect) */

const protectPaidEvent = parseAbiItem('event Paid(bytes32 indexed id, address indexed merchant, address indexed buyer, address token, uint256 amount, bool bonded, uint64 windowEnd, bytes32 ref)');
export type ProtectedPaid = { id: Hex; merchant: Address; buyer: Address; token: Address; amount: bigint; bonded: boolean; windowEnd: number; ref: Hex; txHash: Hex; blockNumber: bigint; timestamp: number };

/** Why a NorenProtect payment can't settle `row` (null = it pays the invoice): USDC, to the invoice's merchant, at least
 *  the invoice amount, before it expired, and the invoice still open. */
export function protectedPaymentProblem(row: { invoice: { merchant: string; amount: bigint; expiry: bigint }; status: string } | undefined, p: ProtectedPaid, usdc: string): string | null {
  if (!row) return 'UnknownInvoice: no Noren invoice with that id';
  if (row.status !== 'draft' && row.status !== 'open') return `AlreadySettled: invoice is ${row.status}`;
  if (BigInt(p.timestamp) > row.invoice.expiry) return 'Expired: paid after the invoice expired';
  if (p.merchant.toLowerCase() !== row.invoice.merchant.toLowerCase()) return 'WrongMerchant: paid to another merchant';
  if (p.token.toLowerCase() !== usdc.toLowerCase()) return 'WrongToken: protected invoices settle in USDC';
  if (p.amount < row.invoice.amount) return `AmountMismatch: paid ${p.amount}, invoice is ${row.invoice.amount}`;
  return null;
}

/** Marks the invoice paid through NorenProtect (the money is in escrow or backed by the merchant's bond). */
export function applyProtectedPayment(row: Record<string, unknown>, p: ProtectedPaid) {
  Object.assign(row, { status: 'paid', method: 'protected', protectId: p.id, protectWindowEnd: p.windowEnd, paymentTx: p.txHash, paidAt: p.timestamp, paymentBlock: p.blockNumber.toString() });
}

/** Follows NorenProtect's Paid logs (the app pays an invoice with protection, ref = the invoice id). */
export function watchProtectedPayments(opts: { rpcUrl: string; protect: Address; fromBlock?: bigint; intervalMs?: number; onPaid: (p: ProtectedPaid) => Promise<void>; onError?: (e: Error) => void }) {
  const client: any = createPublicClient({ transport: http(opts.rpcUrl), cacheTime: 0 });
  let next: bigint | undefined = opts.fromBlock;
  let busy = false, stopped = false;
  const tick = async () => {
    if (busy || stopped) return; busy = true;
    try {
      const head: bigint = await client.getBlockNumber();
      if (next === undefined) next = head + 1n;
      if (next > head) return;
      const logs = await client.getLogs({ address: opts.protect, event: protectPaidEvent, fromBlock: next, toBlock: head });
      for (const log of logs) {
        const ts = Number((await client.getBlock({ blockNumber: log.blockNumber })).timestamp);
        const a = log.args;
        await opts.onPaid({ id: a.id, merchant: a.merchant, buyer: a.buyer, token: a.token, amount: a.amount, bonded: a.bonded, windowEnd: Number(a.windowEnd), ref: a.ref, txHash: log.transactionHash, blockNumber: log.blockNumber, timestamp: ts });
      }
      next = head + 1n;
    } catch (e: any) { opts.onError?.(e); } finally { busy = false; }
  };
  const timer = setInterval(tick, opts.intervalMs ?? 1500);
  void tick();
  return { stop: () => { stopped = true; clearInterval(timer); }, tick };
}

/* ------------------------------------------------------------------ Base fork faucet */

/** Base mainnet addresses (verified by live RPC, Nov 22 2026). Holders are only impersonated on a local fork. */
export const BASE_STOCKS = {
  chainId: 8453,
  rpc: 'https://mainnet.base.org',
  explorer: 'https://basescan.org',
  usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address,
  /** Coinbase tokenized stocks (B20 Asset precompiles, 8 decimals). */
  stocks: {
    NVDA: '0xb20000000000000000000078ee7ce2fE4908108C', TSLA: '0xb2000000000000000000001e800a7f5189430cD0', AAPL: '0xb200000000000000000000C2e324d24d7eEcd1fb', GOOGL: '0xb2000000000000000000002D0BA3164cc74f58B7',
    META: '0xb2000000000000000000008bC8786B856E61707C', MSFT: '0xB200000000000000000000Ab99cFa739E253872B', AMZN: '0xb200000000000000000000d9192b6B456483C2E8', MSTR: '0xb2000000000000000000004884b426556b92883d',
  } as Record<string, Address>,
  /** Real mainnet holders: the Uniswap v4 PoolManager (USDC) and a contract holding hundreds of each stock. */
  holders: { USDC: '0x498581fF718922c3f8e6A244956aF099B2652b2b' as Address, STOCKS: '0x51C72848c68a965f66FA7a88855F9f7784502a7F' as Address },
};

const isLoopback = (url: string) => { try { return ['127.0.0.1', 'localhost'].includes(new URL(url).hostname); } catch { return false; } };
/** Hosted demo: the one Base fork RPC the operator named (a fork node, so no real funds move). */
const isNamedFork = (url: string) => !!process.env.NOREN_BASE_FORK_RPC && url === process.env.NOREN_BASE_FORK_RPC;

/** Refuses anything but a local Anvil fork of Base mainnet that runs the B20 stock precompiles (base-anvil). */
export async function assertBaseFork(rpcUrl: string) {
  if (!isLoopback(rpcUrl) && !isNamedFork(rpcUrl)) throw new Error('Setup required: the stock faucet needs a loopback Base fork RPC or the hosted fork (NOREN_BASE_FORK_RPC)');
  const rpc = async (method: string, params: unknown[] = []) => { const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; };
  const chain = Number(BigInt(await rpc('eth_chainId')));
  if (chain !== BASE_STOCKS.chainId) throw new Error(`Setup required: the Base fork must report chain ${BASE_STOCKS.chainId}; RPC returned ${chain}`);
  const info = await rpc('anvil_nodeInfo').catch(() => null);
  if (!info?.forkConfig?.forkUrl) throw new Error('Setup required: the Base RPC is not a local Anvil fork');
  // A B20 token has no EVM bytecode (code 0xef): it only answers on a node that runs Base's precompiles.
  const symbol = await rpc('eth_call', [{ to: BASE_STOCKS.stocks.NVDA, data: '0x95d89b41' }, 'latest']).catch(() => null);
  if (!symbol || symbol === '0x') throw new Error('Setup required: NVDAc does not answer on this fork; run it with base-anvil (Base Foundry), which runs the B20 precompiles');
}

/** Gives `to` gas ETH, 120 USDC, 6 NVDAc and a little of every other stock on the Base fork, moved from real mainnet holders
 *  by impersonation (fork only). Returns the tx hashes. */
export async function stockFaucet(rpcUrl: string, to: Address, amounts = { nvda: '6', usdc: '120', eth: '1' }) {
  await assertBaseFork(rpcUrl);
  const client: any = createPublicClient({ transport: http(rpcUrl), cacheTime: 0 });
  await client.request({ method: 'anvil_setBalance', params: [to, toHex(parseUnits(amounts.eth, 18))] });
  const out: Record<string, Hex> = {};
  const transfers: [string, Address, Address, bigint][] = [
    ['USDC', BASE_STOCKS.usdc, BASE_STOCKS.holders.USDC, parseUnits(amounts.usdc, 6)],
    ['NVDA', BASE_STOCKS.stocks.NVDA, BASE_STOCKS.holders.STOCKS, parseUnits(amounts.nvda, 8)],
    ...(['TSLA', 'AAPL', 'GOOGL', 'META', 'MSFT', 'AMZN', 'MSTR'].map(sym => [sym, BASE_STOCKS.stocks[sym], BASE_STOCKS.holders.STOCKS, parseUnits(sym === 'META' || sym === 'MSFT' ? '0.5' : '1', 8)] as [string, Address, Address, bigint])),
  ];
  for (const [symbol, token, holder, value] of transfers) {
    const have: bigint = await client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [holder] });
    if (have < value) throw new Error(`Faucet empty: the ${symbol} holder on this fork has ${have}, needs ${value}. Restart the Base fork.`);
    await client.request({ method: 'anvil_impersonateAccount', params: [holder] });
    try {
      await client.request({ method: 'anvil_setBalance', params: [holder, toHex(10n ** 18n)] });
      const hash = await client.request({ method: 'eth_sendTransaction', params: [{ from: holder, to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, value] }) }] }) as Hex;
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error(`${symbol} transfer reverted on the fork (the issuer's transfer policy may block it): ${hash}`);
      out[symbol] = hash;
    } finally { await client.request({ method: 'anvil_stopImpersonatingAccount', params: [holder] }); }
  }
  return out;
}

/* ------------------------------------------------------------------ Pay with stock: NorenGateway on Base */

/** NorenGateway (packages/stocks): a merchant invoice in USDC that a customer pays with USDC, ETH or a Coinbase stock. */
export const gatewayAbi = parseAbi([
  'function createInvoice(bytes32 invoiceId, uint128 amountUsdc, uint64 expiry)',
  'function invoice(address merchant, bytes32 invoiceId) view returns ((uint128 amountUsdc, uint64 expiry, uint8 status, address payer, address asset, uint256 assetIn))',
  'function quote(address merchant, bytes32 invoiceId, address asset) view returns (uint256 assetIn, uint256 priceUsd8, bool marketClosed)',
  'function pay(bytes32 invoiceId, address merchant, address asset, uint256 maxAssetIn) payable returns (uint256 assetIn)',
  'event InvoicePaid(address indexed merchant, bytes32 indexed invoiceId, address indexed payer, address asset, uint256 assetIn, uint256 usdcOut, uint256 priceUsd8)',
]);

export type StockPayment = { merchant: Address; invoiceId: Hex; payer: Address; asset: Address; assetIn: bigint; usdcOut: bigint; priceUsd8: bigint; txHash: Hex; blockNumber: bigint; timestamp: number };

/** Watches InvoicePaid for every merchant on NorenGateway. */
export function watchStockPayments(opts: { rpcUrl: string; gateway: Address; fromBlock?: bigint; intervalMs?: number; onPaid: (p: StockPayment) => Promise<void>; onError?: (e: Error) => void }) {
  const client: any = createPublicClient({ transport: http(opts.rpcUrl), cacheTime: 0 });
  let next = opts.fromBlock, busy = false, stopped = false;
  const tick = async () => {
    if (busy || stopped) return; busy = true;
    try {
      const head: bigint = await client.getBlockNumber();
      if (next === undefined) next = head + 1n;
      if (next > head) return;
      const logs = await client.getLogs({ address: opts.gateway, event: gatewayAbi[4], fromBlock: next, toBlock: head });
      for (const log of logs) {
        const block = await client.getBlock({ blockNumber: log.blockNumber });
        await opts.onPaid({ merchant: log.args.merchant, invoiceId: log.args.invoiceId, payer: log.args.payer, asset: log.args.asset, assetIn: log.args.assetIn, usdcOut: log.args.usdcOut, priceUsd8: log.args.priceUsd8, txHash: log.transactionHash, blockNumber: log.blockNumber, timestamp: Number(block.timestamp) });
      }
      next = head + 1n;
    } catch (e: any) { opts.onError?.(e); } finally { busy = false; }
  };
  const timer = setInterval(tick, opts.intervalMs ?? 1500);
  void tick();
  return { stop: () => { stopped = true; clearInterval(timer); }, tick };
}
