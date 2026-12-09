/**
 * `pnpm e2e:x402`: an AI agent pays a real shop order over x402, end to end, against a running `pnpm dev:all`.
 * One chain: a local fork of Base mainnet with real USDC.
 *   1. Aubelle (the demo shop) creates an order; Noren makes its invoice
 *   2. a fresh agent wallet gets USDC and gas from the fork faucet
 *   3. GET /x402/invoices/<id> answers 402 with the exact USDC requirement (the invoice amount, the shop's payout)
 *   4. the agent signs one EIP-3009 authorization; Noren verifies and settles it on chain
 *   5. Noren marks the invoice paid (method x402, the agent as payer) and the shop's order turns Paid via the webhook
 *   6. replaying the same payment is refused (409)
 * The agent key is a fresh random key; nothing touches a public chain.
 */
import { createPublicClient, erc20Abi, http, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { payInvoice } from './x402-pay.ts';

const SERVER = process.env.NOREN_SERVER ?? `http://127.0.0.1:${process.env.NOREN_SERVER_PORT ?? 8790}`;
const SHOP = process.env.NOREN_SHOP ?? 'http://127.0.0.1:8780';
const RPC = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8645';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
const ok = (step: string, detail: string) => console.log(`✓ ${step} (${at()}): ${detail}`);
const fail = (m: string): never => { throw new Error(m); };
const json = async (url: string, init?: RequestInit) => { const r = await fetch(url, init); const j = await r.json().catch(() => ({})); if (!r.ok) fail(`${url}: ${r.status} ${j.error ?? ''}`); return j; };
const pub: any = createPublicClient({ transport: http(RPC) });

if (Number(await pub.getChainId()) !== 8453) fail(`Setup required: a Base mainnet fork at ${RPC} (pnpm dev:all)`);
const order = await json(`${SHOP}/api/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ slug: 'elodie-linen', size: 'S', qty: 1 }] }) });
const invoiceId = (/0x[0-9a-fA-F]{64}/.exec(String(order.checkoutUrl))?.[0] ?? fail(`no invoice id in ${order.checkoutUrl}`)) as Hex;
ok('shop order', `${order.orderId}: Noren invoice ${invoiceId.slice(0, 12)}…`);

const key = generatePrivateKey();
const agent = privateKeyToAccount(key).address;
await json(`${SERVER}/dev/faucet`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: agent }) });
const funded = (await pub.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [agent] })) as bigint;
ok('agent funded', `${agent} holds ${Number(funded) / 1e6} USDC (fork faucet)`);

const url = `${SERVER}/x402/invoices/${invoiceId}`;
const r = await payInvoice(url, key, { maxUsdc: 1000, now: async () => Number((await pub.getBlock()).timestamp) });
ok('x402 paid', `${r.usdc} USDC to ${r.requirement.payTo}, settled in ${r.receipt.transaction}`);
const receipt = await pub.getTransactionReceipt({ hash: r.receipt.transaction });
if (receipt.status !== 'success') fail('the settlement transaction reverted');

const inv = await json(`${SERVER}/invoices/${invoiceId}`);
if (inv.status !== 'paid' || inv.method !== 'x402' || String(inv.payer).toLowerCase() !== agent.toLowerCase()) fail(`invoice is ${inv.status} via ${inv.method}, payer ${inv.payer}`);
ok('invoice paid', `status paid, method x402, payer = the agent, tx ${String(inv.paymentTx).slice(0, 12)}…`);

let shopStatus = '';
for (let i = 0; i < 30 && shopStatus !== 'paid'; i++) { shopStatus = (await json(`${SHOP}/api/orders/${order.orderId}`)).status; if (shopStatus !== 'paid') await new Promise((res) => setTimeout(res, 1000)); }
if (shopStatus !== 'paid') fail(`the shop's order is still ${shopStatus}`);
ok('shop notified', 'Aubelle marked the order Paid from the signed Noren webhook');

const again = await fetch(url);
if (again.status !== 409) fail(`a second request for the paid invoice answered ${again.status}, not 409`);
ok('no double payment', 'the paid invoice answers 409');
console.log(`\nx402 end to end: 6/6 steps in ${at()}`);
