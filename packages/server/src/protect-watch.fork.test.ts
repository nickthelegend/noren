// Needs the Base fork from packages/stocks: sh scripts/fork.sh && sh scripts/deploy-fork.sh (port 8720, NorenProtect and the
// demo merchant's terms in packages/stocks/.fork/deployment.json). Run: pnpm exec vitest run --config /dev/null packages/server/src/protect-watch.fork.test.ts
// A real NorenProtect payment (Anvil #1, a published dev key, fork only) with ref = an invoice id flows through the
// server's watcher and settles the matching invoice row; mismatched rows are refused with a reason.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicClient, createWalletClient, erc20Abi, http, keccak256, parseAbi, toHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { applyProtectedPayment, protectedPaymentProblem, watchProtectedPayments, type ProtectedPaid } from './credit.ts';

const rpc = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8720';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
const customer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const protectAbi = parseAbi(['function pay(address merchant, address token, uint128 amount, address buyer, bytes32 ref) returns (bytes32)']);
const pub: any = createPublicClient({ transport: http(rpc), cacheTime: 0 });
const wallet: any = createWalletClient({ account: customer, transport: http(rpc) });

let d: { protect: Address; protectDemo: { merchant: Address } };
let snapshot: Hex;
beforeAll(async () => {
  d = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../stocks/.fork/deployment.json'), 'utf8'));
  if ((await pub.getChainId()) !== 8453 || !d.protect || !(await pub.getBytecode({ address: d.protect }))) throw new Error('Setup required: a Base fork with NorenProtect on 8720 (packages/stocks scripts/fork.sh + deploy-fork.sh)');
  snapshot = await pub.request({ method: 'evm_snapshot' });
});
afterAll(async () => { if (snapshot) await pub.request({ method: 'evm_revert', params: [snapshot] }); });

describe('the server settles an invoice paid through NorenProtect (Base fork)', () => {
  it('a real Paid log with ref = the invoice id marks the open invoice paid; mismatches are refused', async () => {
    const invoiceId = keccak256(toHex(`protect-watch-test-${Date.now()}`));
    const merchant = d.protectDemo.merchant;
    const head: bigint = await pub.getBlockNumber();
    const seen: ProtectedPaid[] = [];
    const watch = watchProtectedPayments({ rpcUrl: rpc, protect: d.protect, fromBlock: head + 1n, intervalMs: 300, onPaid: async (p) => { seen.push(p); } });
    try {
      const approve = await wallet.writeContract({ address: USDC, abi: erc20Abi, functionName: 'approve', args: [d.protect, 30_000_000n], chain: null });
      await pub.waitForTransactionReceipt({ hash: approve });
      const tx = await wallet.writeContract({ address: d.protect, abi: protectAbi, functionName: 'pay', args: [merchant, USDC, 30_000_000n, customer.address, invoiceId], chain: null });
      expect((await pub.waitForTransactionReceipt({ hash: tx })).status).toBe('success');
      for (let i = 0; i < 60 && !seen.some((p) => p.txHash === tx); i++) await new Promise((r) => setTimeout(r, 250));
      const p = seen.find((x) => x.txHash === tx)!;
      expect(p).toMatchObject({ merchant, buyer: customer.address, token: USDC, amount: 30_000_000n, ref: invoiceId, bonded: true });

      const row: Record<string, any> = { invoice: { invoiceId, merchant, amount: 30_000_000n, expiry: BigInt(p.timestamp + 3600) }, status: 'open' };
      expect(protectedPaymentProblem(row as any, p, USDC)).toBeNull();
      applyProtectedPayment(row, p);
      expect(row).toMatchObject({ status: 'paid', method: 'protected', protectId: p.id, paymentTx: tx, protectWindowEnd: p.windowEnd });

      // replay, wrong merchant, too little, wrong token, expired
      expect(protectedPaymentProblem(row as any, p, USDC)).toMatch(/AlreadySettled/);
      const open = (over: Record<string, unknown>) => ({ invoice: { invoiceId, merchant, amount: 30_000_000n, expiry: BigInt(p.timestamp + 3600), ...over }, status: 'open' }) as any;
      expect(protectedPaymentProblem(open({ merchant: customer.address }), p, USDC)).toMatch(/WrongMerchant/);
      expect(protectedPaymentProblem(open({ amount: 30_000_001n }), p, USDC)).toMatch(/AmountMismatch/);
      expect(protectedPaymentProblem(open({}), { ...p, token: '0x4200000000000000000000000000000000000006' }, USDC)).toMatch(/WrongToken/);
      expect(protectedPaymentProblem(open({ expiry: BigInt(p.timestamp - 1) }), p, USDC)).toMatch(/Expired/);
      expect(protectedPaymentProblem(undefined, p, USDC)).toMatch(/UnknownInvoice/);
    } finally { watch.stop(); }
  });
});
