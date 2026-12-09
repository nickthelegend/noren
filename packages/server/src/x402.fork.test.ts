// x402 v2 "exact" on a Base mainnet fork with real USDC (FiatToken v2.2, EIP-3009): the 402 requirements, a paid
// invoice settled on chain by Noren's own relayer, and every refusal a facilitator must make. Fork only (fresh keys,
// gas from anvil_setBalance, USDC moved from a real holder by impersonation); every change is reverted afterwards.
//   NOREN_BASE_RPC=http://127.0.0.1:8720 pnpm exec vitest run --config /dev/null packages/server/src/x402.fork.test.ts
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
import { createPublicClient, createWalletClient, http, parseAbi, toHex, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createX402, signPayment, unb64, type PaymentRequired, type Requirement, type SettleResponse } from './x402.ts';

const RPC = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8720';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
const HOLDER = '0x498581fF718922c3f8e6A244956aF099B2652b2b' as Address; // Uniswap v4 PoolManager on Base (real USDC)
const pub: any = createPublicClient({ transport: http(RPC) });
const erc20 = parseAbi(['function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)']);
const bal = (a: Address) => pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [a] }) as Promise<bigint>;
const now = async () => Number((await pub.getBlock()).timestamp);
const nonce = () => generatePrivateKey() as Hex; // 32 random bytes

const payer = privateKeyToAccount(generatePrivateKey());
const poor = privateKeyToAccount(generatePrivateKey());
const merchant = privateKeyToAccount(generatePrivateKey()).address;
const relayerKey = generatePrivateKey();
const invoices = new Map<string, { id: Hex; amount: bigint; payTo: Address; status: string }>();
const paid: { id: Hex; s: SettleResponse }[] = [];
// Which invoice each authorization nonce paid (the merchant server keeps this on the invoice row).
const credited = new Map<string, Hex>();
const inv = (n: number, amount: bigint, payTo = merchant) => { const id = toHex(n, { size: 32 }); invoices.set(id, { id, amount, payTo, status: 'open' }); return id; };
let server: Server; let base = ''; let snapshot: Hex;

beforeAll(async () => {
  if (Number(await pub.getChainId()) !== 8453) throw new Error(`Setup required: a Base mainnet fork at ${RPC}`);
  snapshot = await pub.request({ method: 'evm_snapshot' });
  // Mine the fork's own blocks first: a log search that reaches below the fork point goes to the upstream RPC (slow,
  // rate-limited). On Base itself there is no fork point, so the settlement search needs no such step.
  await pub.request({ method: 'anvil_mine', params: ['0x40', '0x1'] });
  for (const a of [privateKeyToAccount(relayerKey).address, HOLDER]) await pub.request({ method: 'anvil_setBalance', params: [a, toHex(10n ** 18n)] });
  await pub.request({ method: 'anvil_impersonateAccount', params: [HOLDER] });
  const h = await (createWalletClient({ account: HOLDER, transport: http(RPC) }) as any).writeContract({ address: USDC, abi: erc20, functionName: 'transfer', args: [payer.address, 100_000_000n], chain: null });
  await pub.waitForTransactionReceipt({ hash: h });
  await pub.request({ method: 'anvil_stopImpersonatingAccount', params: [HOLDER] });
  const mount = createX402({
    rpcUrl: RPC, usdc: USDC, relayerKey, invoice: async (id) => invoices.get(id) ?? null,
    creditedNonce: async (from, n) => credited.get(`${from.toLowerCase()}:${n.toLowerCase()}`) ?? null,
    onPaid: async (id, s, au) => { invoices.get(id)!.status = 'paid'; paid.push({ id, s }); credited.set(`${au.from.toLowerCase()}:${au.nonce.toLowerCase()}`, id); },
  });
  server = createServer(async (req, res) => { if (!(await mount(req, res))) { res.writeHead(404); res.end(); } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { server?.close(); if (snapshot) await pub.request({ method: 'evm_revert', params: [snapshot] }); });

const required = async (id: Hex) => {
  const r = await fetch(`${base}/x402/invoices/${id}`);
  expect(r.status).toBe(402);
  const pr = unb64<PaymentRequired>(r.headers.get('payment-required')!);
  return pr;
};
const pay = (id: Hex, header: string) => fetch(`${base}/x402/invoices/${id}`, { headers: { 'PAYMENT-SIGNATURE': header } });

describe('x402 v2 exact: paying a Noren invoice with one signed USDC authorization (Base fork)', () => {
  it('answers 402 with the requirements: USDC on eip155:8453, the amount, the payee and the EIP-712 domain', async () => {
    const id = inv(1, 12_500_000n);
    const pr = await required(id);
    expect(pr.x402Version).toBe(2);
    expect(pr.resource.url).toContain(`/x402/invoices/${id}`);
    expect(pr.accepts).toHaveLength(1);
    expect(pr.accepts[0]).toEqual({ scheme: 'exact', network: 'eip155:8453', amount: '12500000', asset: USDC, payTo: merchant, maxTimeoutSeconds: 300, extra: { name: 'USD Coin', version: '2' } });
  });

  it('settles a valid payment on chain, marks the invoice paid and returns PAYMENT-RESPONSE', async () => {
    const id = toHex(1, { size: 32 });
    const req = (await required(id)).accepts[0];
    const m0 = await bal(merchant), p0 = await bal(payer.address);
    const header = await signPayment(payer, 8453, req, await now(), nonce());
    const r = await pay(id, header);
    expect(r.status, await r.clone().text()).toBe(200);
    const s = unb64<SettleResponse>(r.headers.get('payment-response')!);
    expect(s).toMatchObject({ success: true, payer: payer.address, network: 'eip155:8453', amount: '12500000' });
    expect((await pub.getTransactionReceipt({ hash: s.transaction })).status).toBe('success');
    expect((await bal(merchant)) - m0).toBe(12_500_000n);
    expect(p0 - (await bal(payer.address))).toBe(12_500_000n);
    expect(invoices.get(id)!.status).toBe('paid');
    expect(paid.at(-1)!.s.transaction).toBe(s.transaction);
    // the same request again: the invoice is already paid
    expect((await pay(id, header)).status).toBe(409);
  });

  it('refuses a replayed authorization on another invoice (the nonce is spent on chain)', async () => {
    const first = inv(2, 5_000_000n), second = inv(3, 5_000_000n);
    const req = (await required(first)).accepts[0];
    const header = await signPayment(payer, 8453, req, await now(), nonce());
    const ok = await pay(first, header);
    expect(ok.status, await ok.clone().text()).toBe(200);
    const r = await pay(second, header);
    expect(r.status).toBe(402);
    expect((await r.json()).error).toBe('nonce already used');
  });

  it('refuses the wrong amount, the wrong payee, an expired authorization, a forged signature and too little USDC', async () => {
    const id = inv(4, 7_000_000n);
    const req = (await required(id)).accepts[0];
    const t = await now();
    const err = async (header: string) => { const r = await pay(id, header); expect(r.status).toBe(402); return (await r.json()).error as string; };
    // amount: the payer signs 1 USDC but claims to accept the 7 USDC requirement
    const cheap = JSON.parse(Buffer.from(await signPayment(payer, 8453, { ...req, amount: '1000000' }, t, nonce()), 'base64').toString());
    cheap.accepted = req;
    expect(await err(Buffer.from(JSON.stringify(cheap)).toString('base64'))).toBe('authorization amount does not match the invoice');
    // payee: the authorization pays someone else
    const other = JSON.parse(Buffer.from(await signPayment(payer, 8453, { ...req, payTo: payer.address }, t, nonce()), 'base64').toString());
    other.accepted = req;
    expect(await err(Buffer.from(JSON.stringify(other)).toString('base64'))).toBe('authorization pays someone else');
    // expired: signed long ago
    expect(await err(await signPayment(payer, 8453, req, t - 3600, nonce()))).toBe('authorization has expired');
    // forged: signed by another key on behalf of the payer
    const forged = JSON.parse(Buffer.from(await signPayment(poor, 8453, req, t, nonce()), 'base64').toString());
    forged.payload.authorization.from = payer.address;
    expect(await err(Buffer.from(JSON.stringify(forged)).toString('base64'))).toBe('invalid signature');
    // too little USDC: a valid signature from an empty wallet
    expect(await err(await signPayment(poor, 8453, req, t, nonce()))).toBe('insufficient USDC');
    expect(invoices.get(id)!.status).toBe('open');
  });

  it('credits a front-run payment once: someone else submits the signed authorization to USDC first', async () => {
    const id = inv(5, 3_000_000n);
    const req = (await required(id)).accepts[0];
    const header = await signPayment(payer, 8453, req, await now(), nonce());
    const au = unb64<any>(header).payload;
    // The authorization is public once signed: an outsider submits it straight to USDC before Noren does.
    const outsider = privateKeyToAccount(generatePrivateKey());
    await pub.request({ method: 'anvil_setBalance', params: [outsider.address, toHex(10n ** 17n)] });
    const usdc = parseAbi(['function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)']);
    const a = au.authorization;
    const m0 = await bal(merchant);
    const front = await (createWalletClient({ account: outsider, transport: http(RPC) }) as any).writeContract({ address: USDC, abi: usdc, functionName: 'transferWithAuthorization', chain: null,
      args: [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, au.signature] });
    await pub.waitForTransactionReceipt({ hash: front });
    expect((await bal(merchant)) - m0).toBe(3_000_000n);
    // The agent's request arrives after: Noren finds that settlement and marks this invoice paid with it.
    const r = await pay(id, header);
    expect(r.status, await r.clone().text()).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ status: 'paid', transaction: front, settledBy: 'someone else' });
    expect(invoices.get(id)!.status).toBe('paid');
    expect((await bal(merchant)) - m0).toBe(3_000_000n); // paid once, not twice
    // The same authorization can't pay a second invoice with the same payee and amount.
    const other = inv(6, 3_000_000n);
    const again = await pay(other, header);
    expect(again.status).toBe(402);
    expect((await again.json()).error).toBe('nonce already used');
    expect(invoices.get(other)!.status).toBe('open');
  });

  it('answers 404 for an unknown invoice and leaves other routes alone', async () => {
    expect((await fetch(`${base}/x402/invoices/${toHex(999, { size: 32 })}`)).status).toBe(404);
    expect((await fetch(`${base}/somewhere-else`)).status).toBe(404);
  });
});
