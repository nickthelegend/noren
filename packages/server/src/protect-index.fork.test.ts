// Needs the Base fork from packages/stocks: sh scripts/fork.sh && sh scripts/deploy-fork.sh (port 8720, NorenProtect and the
// demo merchant's terms in packages/stocks/.fork/deployment.json). Run: pnpm exec vitest run --config /dev/null packages/server/src/protect-index.fork.test.ts
// The server's NorenProtect index against real transactions (Anvil #1, a published dev key, fork only): it sweeps the
// contract's events, then a protected payment and a dispute appear in the index exactly as NorenProtect reports them.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicClient, createWalletClient, erc20Abi, http, keccak256, parseAbi, toHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createProtectIndex, protectIndexAbi, type ProtectIndex } from './protect-index.ts';

const rpc = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8720';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
const customer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const protectAbi = parseAbi(['function pay(address merchant, address token, uint128 amount, address buyer, bytes32 ref) returns (bytes32)', 'function openDispute(bytes32 id, uint8 reason, bytes32 evidenceHash)']);
const pub: any = createPublicClient({ transport: http(rpc), cacheTime: 0 });
const wallet: any = createWalletClient({ account: customer, transport: http(rpc) });

let d: { protect: Address; deployBlock: string | number; protectDemo: { merchant: Address } };
let snapshot: Hex;
let index: ProtectIndex;
beforeAll(async () => {
  d = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../stocks/.fork/deployment.json'), 'utf8'));
  if ((await pub.getChainId()) !== 8453 || !d.protect || !(await pub.getBytecode({ address: d.protect }))) throw new Error('Setup required: a Base fork with NorenProtect on 8720 (packages/stocks scripts/fork.sh + deploy-fork.sh)');
  snapshot = await pub.request({ method: 'evm_snapshot' });
  index = createProtectIndex({ rpcUrl: rpc, protect: d.protect, usdc: USDC, fromBlock: BigInt(d.deployBlock), intervalMs: 60_000 });
}, 120_000);
afterAll(async () => { index?.stop(); if (snapshot) await pub.request({ method: 'evm_revert', params: [snapshot] }); });

describe('the server indexes NorenProtect (Base fork)', () => {
  it('a real protected payment and dispute appear in the index as the contract reports them', async () => {
    expect(await index.ready()).toBe(true);
    const merchant = d.protectDemo.merchant;
    const before = index.merchants().find((m) => m.merchant.toLowerCase() === merchant.toLowerCase());
    expect(before?.terms, 'the demo merchant published terms').toBeTruthy();
    const open0 = index.summary().open;

    const send = async (args: Record<string, unknown>) => { const h = await wallet.writeContract({ ...args, chain: null }); expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe('success'); return h as Hex; };
    await send({ address: USDC, abi: erc20Abi, functionName: 'approve', args: [d.protect, 25_000_000n] });
    const payTx = await send({ address: d.protect, abi: protectAbi, functionName: 'pay', args: [merchant, USDC, 25_000_000n, customer.address, keccak256(toHex(`index-test-${Date.now()}`))] });
    const paid = (await pub.getContractEvents({ address: d.protect, abi: protectIndexAbi, eventName: 'Paid', fromBlock: (await pub.getTransactionReceipt({ hash: payTx })).blockNumber })) as any[];
    const id = paid.find((l) => l.transactionHash === payTx).args.id as Hex;
    await send({ address: d.protect, abi: protectAbi, functionName: 'openDispute', args: [id, 0, keccak256(toHex('nothing arrived'))] });

    await index.tick();
    const mine = index.paymentsOf(customer.address);
    const row = mine.find((p) => p.id.toLowerCase() === id.toLowerCase());
    expect(row).toMatchObject({ merchant, buyer: customer.address, token: USDC, amount: 25_000_000n, claim: 25_000_000n, state: 'Disputed' });
    const onChain = await pub.readContract({ address: d.protect, abi: protectIndexAbi, functionName: 'payment', args: [id] });
    expect(row!.disputedAt).toBe(Number(onChain.disputedAt));
    expect(row!.deadline).toBe(Number(onChain.disputedAt) + 48 * 3600);
    expect(index.summary().open).toBe(open0 + 1);
    const after = index.merchants().find((m) => m.merchant.toLowerCase() === merchant.toLowerCase())!;
    expect(after.record.disputes).toBe(before!.record.disputes + 1);
    expect(after.record.payments).toBe(before!.record.payments + 1);
  }, 120_000);
});
