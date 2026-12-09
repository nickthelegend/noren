// x402 v2 "exact": the checks that run before any chain read, offline. The chain-side checks (unused nonce, balance)
// and settlement are in x402.fork.test.ts. No client is passed: each case is refused before one would be used.
import { describe, expect, it } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Hex } from 'viem';
import { b64, requirementFor, signPayment, unb64, verifyPayment, type PaymentPayload } from './x402.ts';

const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const payTo = privateKeyToAccount(generatePrivateKey()).address;
const payer = privateKeyToAccount(generatePrivateKey());
const req = requirementFor({ amount: 12_500_000n, usdc: USDC, payTo, name: 'USD Coin', version: '2' });
const NOW = 1_800_000_000;
const nonce = () => generatePrivateKey() as Hex;
const payload = async (over: Partial<typeof req> = {}, at = NOW, who = payer) => unb64<PaymentPayload>(await signPayment(who, 8453, { ...req, ...over }, at, nonce()));
const check = (p: PaymentPayload, now = NOW) => verifyPayment(null, 8453, req, p, now);

describe('x402 requirement', () => {
  it('is USDC on eip155:8453 with checksummed addresses, the amount as a string and USDC\'s EIP-712 domain', () => {
    expect(req).toEqual({ scheme: 'exact', network: 'eip155:8453', amount: '12500000', asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', payTo, maxTimeoutSeconds: 300, extra: { name: 'USD Coin', version: '2' } });
  });
  it('round-trips through the base64 headers', () => {
    expect(unb64(b64({ a: 1, b: 'x' }))).toEqual({ a: 1, b: 'x' });
  });
});

describe('x402 verification before any chain read', () => {
  it('refuses another protocol version', async () => {
    expect(await check({ ...(await payload()), x402Version: 1 })).toBe('unsupported x402Version');
  });
  it('refuses another network or scheme', async () => {
    const p = await payload();
    expect(await check({ ...p, accepted: { ...p.accepted, network: 'eip155:84532' } })).toBe('scheme or network does not match');
  });
  it('refuses an accepted requirement that is not the one offered', async () => {
    const p = await payload();
    expect(await check({ ...p, accepted: { ...p.accepted, amount: '1' } })).toBe('the accepted requirement is not the one offered');
  });
  it('refuses an authorization that pays someone else or another amount', async () => {
    const elsewhere = await payload({ payTo: payer.address }); elsewhere.accepted = req;
    expect(await check(elsewhere)).toBe('authorization pays someone else');
    const cheaper = await payload({ amount: '1000000' }); cheaper.accepted = req;
    expect(await check(cheaper)).toBe('authorization amount does not match the invoice');
  });
  it('refuses an authorization outside its time window, or one that lives too long', async () => {
    expect(await check(await payload({}, NOW + 3600))).toBe('authorization is not valid yet');
    expect(await check(await payload({}, NOW - 3600))).toBe('authorization has expired');
    const long = await payload({ maxTimeoutSeconds: 86_400 }); long.accepted = req;
    expect(await check(long)).toBe('authorization lives longer than maxTimeoutSeconds');
  });
  it('refuses a signature from anyone but the payer it names', async () => {
    const forged = await payload({}, NOW, privateKeyToAccount(generatePrivateKey()));
    forged.payload.authorization.from = payer.address;
    expect(await check(forged)).toBe('invalid signature');
  });
});
