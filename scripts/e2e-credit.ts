/**
 * `pnpm e2e:credit`: credit against stocks, pay later and pay with stocks, end to end, against a running `pnpm dev:all`.
 * One chain: a local fork of Base mainnet with real Coinbase tokenized stocks, USDC and Chainlink feeds.
 *   1. fork faucet: real NVDAc + USDC to a fresh borrower, moved from real Base holders
 *   2. EIP-712 credit attestation from the underwriter (a wallet holding stock gets at least the collateral-only tier)
 *   3. NorenCredit.applyAttestation + openCreditLine (2 NVDAc collateral at the Chainlink price)
 *   4. the credit relay writes the limit to NorenCreditLine (same chain)
 *   5. a Noren invoice is paid later from the line; the merchant server settles it (method "credit")
 *   6. a second invoice is paid with NVDAc through NorenGateway; the server settles it (method "stocks")
 *   7. the relay carries Drawn back to NorenCredit
 *   8. the borrower repays half; the relay carries Repaid back
 * Borrower keys are fresh random keys; nothing touches a public chain.
 */
import { createPublicClient, createWalletClient, erc20Abi, http, parseAbi, parseAbiItem, parseUnits, toHex, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { localFork } from '@noren/core';
import { BASE_STOCKS } from '../packages/server/src/credit.ts';

const SERVER = process.env.NOREN_SERVER ?? `http://127.0.0.1:${process.env.NOREN_SERVER_PORT ?? 8790}`;
const token = process.env.NOREN_MERCHANT_TOKEN;
if (!token) throw new Error('Setup required: NOREN_MERCHANT_TOKEN (the token pnpm dev:all printed)');
const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
const results: [string, string][] = [];
const ok = (step: string, detail: string) => { results.push([step, detail]); console.log(`✓ ${step} (${at()}): ${detail}`); };
const json = async (path: string, init?: RequestInit) => { const r = await fetch(SERVER + path, init); const j = await r.json(); if (!r.ok) throw new Error(`${path}: ${j.error}`); return j; };
async function until<T>(what: string, f: () => Promise<T | undefined | null | false>, ms = 120_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await f().catch(() => undefined); if (v) return v; if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`); await new Promise(r => setTimeout(r, 1000)); }
}

const cfg = await json('/config');
const c = cfg.credit;
if (!c?.creditLine || !c?.creditContract || !c?.gateway || !c?.stocksRpc) throw new Error('Setup required: start pnpm dev:all with the stock contracts, NorenCreditLine and the credit relay');
const chain = localFork(cfg.rpcUrl);
const pc: any = createPublicClient({ chain, transport: http(cfg.rpcUrl, { timeout: 60_000 }), cacheTime: 0 });
const borrower = privateKeyToAccount(generatePrivateKey());
const w = createWalletClient({ chain, transport: http(cfg.rpcUrl, { timeout: 60_000 }), account: borrower });
const send = async (w: any, pub: any, req: any) => { const hash = await w.writeContract(req); const r = await pub.waitForTransactionReceipt({ hash }); if (r.status !== 'success') throw new Error(`${req.functionName} reverted: ${hash}`); return { hash: hash as Hex, gas: r.gasUsed as bigint }; };

const lensAbi = parseAbi(['function maxCreditLimit(address borrower, address collateral, uint256 amount) view returns (uint256 limitUsdc6, uint256 valueUsd8, uint16 ltvBps)']);
const creditAbi = parseAbi([
  'function applyAttestation((address borrower,uint8 tier,uint256 limitUsdc,uint16 collateralRatioBps,uint256 nonce,uint64 expiry) a, bytes signature)',
  'function attestationNonce(address) view returns (uint256)',
  'function creditTerms(address) view returns (uint8 tier, uint256 limitUsdc, uint16 ratioBps, uint256 availableUsdc)',
  'function openCreditLine(address collateral, uint256 collateralAmount, uint256 limitUsdc6, uint64 expiry) payable returns (bytes32)',
  'function line(bytes32) view returns ((address borrower,address collateral,uint64 expiry,uint64 asOf,uint64 closeRequestedAt,uint8 status,uint256 collateralAmount,uint256 limitUsdc,uint256 drawn,uint256 repaid))',
  'event CreditLineOpened(address indexed borrower, bytes32 indexed lineId, uint256 limitUsdc6, uint64 expiry, uint256 collateralValueUsd8)',
]);
const lineAbi = parseAbi([
  'function lines(bytes32) view returns ((address borrower,uint64 expiry,uint64 updatedAt,bool closed,uint256 limitUsdc6,uint256 drawnUsdc6,uint256 repaidUsdc6))',
  'function payInvoice(bytes32 lineId, address merchant, uint256 amount, bytes32 invoiceId)', 'function repay(bytes32 lineId, uint256 amount)',
]);
const gatewayAbi = parseAbi(['function quote(address merchant, bytes32 invoiceId, address asset) view returns (uint256 assetIn, uint256 priceUsd8, bool marketClosed)', 'function pay(bytes32 invoiceId, address merchant, address asset, uint256 maxAssetIn) payable returns (uint256)']);

// 1. faucet
const f = await json('/dev/stock-faucet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: borrower.address }) });
ok('Base fork faucet', `6 NVDAc (tx ${f.NVDA}) and 120 USDC (tx ${f.USDC}) moved from real Base holders to fresh borrower ${borrower.address}`);

// 2. attestation
const nonce = await pc.readContract({ address: c.creditContract, abi: creditAbi, functionName: 'attestationNonce', args: [borrower.address] });
if (!c.underwriterUrl) throw new Error('Setup required: the history underwriter is not running (pnpm dev:all with packages/stocks/underwriter)');
const r = await fetch(`${c.underwriterUrl}/attest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ borrower: borrower.address }) }).then(r => r.json());
if (r.declined || !r.attestation) throw new Error(`Underwriter declined the borrower: ${r.reason ?? r.error}`);
const attestation = { ...r.attestation, limitUsdc: BigInt(r.attestation.limitUsdc), nonce: BigInt(r.attestation.nonce), expiry: BigInt(r.attestation.expiry) };
const signature: Hex = r.signature;
const signer = `underwriter service ${r.signer}${r.decisionSource ? ` (${r.decisionSource})` : ''}`;
void nonce;
const applied = await send(w, pc, { address: c.creditContract, abi: creditAbi, functionName: 'applyAttestation', args: [attestation, signature] });
const terms = await pc.readContract({ address: c.creditContract, abi: creditAbi, functionName: 'creditTerms', args: [borrower.address] });
ok('EIP-712 attestation verified on-chain', `tier ${terms[0]}, collateral ratio ${terms[2] / 100}%, signed by ${signer}; applyAttestation tx ${applied.hash}`);

// 3. open the line: 2 NVDAc at the Chainlink price (Coinbase stocks have 8 decimals)
const collateral = parseUnits('2', 8);
await send(w, pc, { address: BASE_STOCKS.stocks.NVDA, abi: erc20Abi, functionName: 'approve', args: [c.creditContract, collateral] });
// Size the line from NorenCreditLens.maxCreditLimit (collateral risk value x the tier LTV, capped by the on-chain
// reputation tier and the available credit), never from creditTerms alone: 150 USDC, or less if that is all it allows.
if (!c.creditLens) throw new Error('Setup required: NorenCreditLens (creditLens) is not in this stack\'s config');
const [maxLimit, , maxLtv] = await pc.readContract({ address: c.creditLens, abi: lensAbi, functionName: 'maxCreditLimit', args: [borrower.address, BASE_STOCKS.stocks.NVDA, collateral] });
const limit = (maxLimit < 150_000_000n ? maxLimit : 150_000_000n) / 1_000_000n * 1_000_000n, expiry = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);
if (limit === 0n) throw new Error(`maxCreditLimit allows no line for 2 NVDA (LTV ${Number(maxLtv) / 100}%)`);
const opened = await send(w, pc, { address: c.creditContract, abi: creditAbi, functionName: 'openCreditLine', args: [BASE_STOCKS.stocks.NVDA, collateral, limit, expiry] });
const [ev] = await pc.getLogs({ address: c.creditContract, event: parseAbiItem('event CreditLineOpened(address indexed borrower, bytes32 indexed lineId, uint256 limitUsdc6, uint64 expiry, uint256 collateralValueUsd8)'), args: { borrower: borrower.address }, fromBlock: BigInt(c.stocksFromBlock) });
const lineId: Hex = ev.args.lineId;
ok('Credit line opened against NVDAc', `2 NVDA locked (collateral $${(Number(ev.args.collateralValueUsd8) / 1e8).toFixed(2)} at Chainlink), limit ${Number(limit) / 1e6} USDC (maxCreditLimit ${(Number(maxLimit) / 1e6).toFixed(2)} at ${Number(maxLtv) / 100}% LTV), line ${lineId}, tx ${opened.hash}`);

// 4. the credit relay: NorenCredit → NorenCreditLine
const tOpen = Date.now();
await until('the credit relay to sync the line', async () => (await pc.readContract({ address: c.creditLine, abi: lineAbi, functionName: 'lines', args: [lineId] })).limitUsdc6 === limit);
const bridge1 = await until('the relay log entry', async () => (await json('/credit/bridge')).find((e: any) => e.lineId === lineId && e.event === 'CreditLineOpened'), 30_000);
ok('Credit relay → NorenCreditLine', `limit ${Number(limit) / 1e6} USDC after ${((Date.now() - tOpen) / 1000).toFixed(1)} s; relay tx ${bridge1.tx}`);

// 5. pay later
const merchant = cfg.merchant as Address;
const expiryInv = String(Math.floor(Date.now() / 1000) + 3600);
const inv = await json(`/merchants/${merchant}/invoices`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ amount: '7500000', expiry: expiryInv, description: 'Pour-over, beans to go' }) });
const invoiceId: Hex = inv.invoice.invoiceId;
await pc.request({ method: 'anvil_setBalance', params: [borrower.address, toHex(10n ** 18n)] });
const drawTx = await send(w, pc, { address: c.creditLine, abi: lineAbi, functionName: 'payInvoice', args: [lineId, merchant, 7_500_000n, invoiceId] });
const settled = await until('the merchant server to settle the credit payment', async () => { const r = await json(`/invoices/${invoiceId}`); return r.status === 'paid' && r.method === 'credit' && r; });
ok('Pay later: invoice settled', `7.50 USDC drawn from the line (tx ${drawTx.hash}, ${drawTx.gas} gas); server marked ${invoiceId.slice(0, 10)}… paid, method ${settled.method}`);

// 8. pay with stocks
const inv2 = await json(`/merchants/${merchant}/invoices`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ amount: '7500000', expiry: expiryInv, description: 'Ceramic mug' }) });
const id2: Hex = inv2.invoice.invoiceId;
const m = await json(`/invoices/${id2}/stocks`, { method: 'POST' });
const [assetIn, priceUsd8] = await pc.readContract({ address: m.gateway, abi: gatewayAbi, functionName: 'quote', args: [m.merchant, id2, BASE_STOCKS.stocks.NVDA] }); // quote() follows the same route as pay()
const max = assetIn + assetIn / 100n;
await send(w, pc, { address: BASE_STOCKS.stocks.NVDA, abi: erc20Abi, functionName: 'approve', args: [m.gateway, max] });
const payTx = await send(w, pc, { address: m.gateway, abi: gatewayAbi, functionName: 'pay', args: [id2, m.merchant, BASE_STOCKS.stocks.NVDA, max] });
const s2 = await until('the merchant server to settle the stock payment', async () => { const r = await json(`/invoices/${id2}`); return r.status === 'paid' && r.method === 'stocks' && r; });
ok('Pay with stocks: invoice settled', `${(Number(assetIn) / 1e8).toFixed(8)} NVDAc at $${(Number(priceUsd8) / 1e8).toFixed(2)} (tx ${payTx.hash}); merchant received ${(Number(s2.stock.usdcOut) / 1e6).toFixed(2)} USDC via ${s2.stock.route === 'aqua-maker' ? `a 1inch Aqua maker (fee ${(Number(s2.stock.makerFeeUsdc) / 1e6).toFixed(4)} USDC)` : 'the vault'}; server method ${s2.method}`);

// 6. the relay: Drawn → NorenCredit
await until('Drawn to reach NorenCredit', async () => (await pc.readContract({ address: c.creditContract, abi: creditAbi, functionName: 'line', args: [lineId] })).drawn === 7_500_000n);
const bridge2 = await until('the relay log entry', async () => (await json('/credit/bridge')).find((e: any) => e.lineId === lineId && e.direction === 'line->credit'), 30_000);
ok('Credit relay → NorenCredit (Drawn)', `NorenCredit line drawn = 7.50 USDC; relay tx ${bridge2.tx}`);

// 7. repay half (the borrower already holds faucet USDC)
await send(w, pc, { address: cfg.deployment.usdc, abi: erc20Abi, functionName: 'approve', args: [c.creditLine, 3_750_000n] });
const repayTx = await send(w, pc, { address: c.creditLine, abi: lineAbi, functionName: 'repay', args: [lineId, 3_750_000n] });
await until('Repaid to reach NorenCredit', async () => (await pc.readContract({ address: c.creditContract, abi: creditAbi, functionName: 'line', args: [lineId] })).repaid === 3_750_000n);
const bridge3 = (await json('/credit/bridge')).find((e: any) => e.lineId === lineId && e.direction === 'line->credit');
ok('Repay + credit relay → NorenCredit (Repaid)', `3.75 USDC repaid (tx ${repayTx.hash}); NorenCredit repaid = 3.75 USDC; relay tx ${bridge3?.tx}`);

console.log(`\nAll ${results.length} steps passed in ${at()} (local Base fork only).`);
