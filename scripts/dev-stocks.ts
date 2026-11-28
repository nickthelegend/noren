/**
 * dev:all on Base: deploys the stock contracts (packages/stocks) and NorenCreditLine (packages/credit-line) onto the
 * one local Base fork the stack runs, and gives the lender pool and the Dutch auction their Aqua makers.
 * Anvil's published dev accounts sign everything here; they mean something only on this disposable fork.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPublicClient, encodeAbiParameters, encodeDeployData, encodeFunctionData, erc20Abi, http, maxUint256, parseAbi, toHex, type Address, type Hex } from 'viem';
import { BASE_STOCKS } from '../packages/server/src/credit.ts';
import type { BaseContext } from './stack.ts';

/** Anvil #8: relays credit reports between NorenCredit and NorenCreditLine (the forwarder of both on the fork). */
export const CREDIT_RELAYER = '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f' as Address;
export const STOCKS_DEPLOYMENT = resolve('packages/stocks/.fork/deployment.json');

export type StocksDeployment = {
  oracle: Address; vault: Address; gateway: Address; credit: Address; liquidity?: Address; dutchAuction?: Address; reputation?: Address; borrow?: Address;
  creditLens?: Address; depositVaults?: { asset: Address; vault: Address }[]; swapRouter?: Address; aqua?: Address; demoMaker?: Address; owner: Address;
  usdc: Address; weth: Address; deployBlock: number; worldIdSigner?: Address;
  /** NorenProtect (buyer protection) and the fork's demo merchant terms. */
  gifts?: Address; pots?: Address; umaArbiter?: Address;
  protect?: Address; protectDemo?: { merchant: Address; arbiter: Address; windowSeconds: number; penaltyBps: number; bondUsdc: number; bondTx: string };
};

async function rpc(url: string, method: string, params: unknown[] = []) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(`${method}: ${j.error.message}`); return j.result;
}

/** packages/stocks/scripts/deploy-fork.sh against the stack's fork port: Deploy.s.sol, demo balances, peg makers. */
export function deployStocks(rpcUrl: string): StocksDeployment {
  const port = new URL(rpcUrl).port;
  try {
    execFileSync('sh', ['scripts/deploy-fork.sh'], { cwd: resolve('packages/stocks'), env: { ...process.env, NOREN_BASE_FORK_PORT: port, NOREN_BASE_FORWARDER: CREDIT_RELAYER }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  } catch (e: any) { throw new Error(`packages/stocks deploy-fork.sh failed: ${String(e.stdout ?? '').slice(-500)} ${String(e.stderr ?? '').slice(-300)}`); }
  return JSON.parse(readFileSync(STOCKS_DEPLOYMENT, 'utf8'));
}

/** Moves real Base USDC from the Uniswap v4 PoolManager (impersonated, fork only). */
export async function fundUsdc(rpcUrl: string, to: Address, amount: bigint) {
  const c: any = createPublicClient({ transport: http(rpcUrl), cacheTime: 0 });
  const holder = BASE_STOCKS.holders.USDC;
  await rpc(rpcUrl, 'anvil_impersonateAccount', [holder]);
  try {
    await rpc(rpcUrl, 'anvil_setBalance', [holder, toHex(10n ** 18n)]);
    const h = await rpc(rpcUrl, 'eth_sendTransaction', [{ from: holder, to: BASE_STOCKS.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] }) }]) as Hex;
    if ((await c.waitForTransactionReceipt({ hash: h })).status !== 'success') throw new Error(`USDC funding reverted: ${h}`);
    return h;
  } finally { await rpc(rpcUrl, 'anvil_stopImpersonatingAccount', [holder]); }
}

/** NorenCreditLine on the Base fork: owned by the deployer, fed by the credit relayer, with a pool of real USDC and the
 *  stack's Privacy Pool wired in for "Pay later, privately" (drawToPool). */
export async function deployCreditLine(base: BaseContext, poolUsdc = 10_000_000_000n) {
  execFileSync('forge', ['build'], { cwd: resolve('packages/credit-line'), stdio: ['ignore', 'ignore', 'inherit'] });
  const art = JSON.parse(readFileSync(resolve('packages/credit-line/out/NorenCreditLine.sol/NorenCreditLine.json'), 'utf8'));
  const data = encodeDeployData({ abi: art.abi, bytecode: art.bytecode.object as Hex, args: [base.deployment.usdc, CREDIT_RELAYER, base.deployer] });
  const hash = await base.client.request({ method: 'eth_sendTransaction', params: [{ from: base.deployer, data }] }) as Hex;
  const r = await base.client.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`NorenCreditLine deploy reverted: ${hash}`);
  const creditLine = r.contractAddress as Address;
  const fundTx = await fundUsdc(base.rpcUrl, creditLine, poolUsdc);
  const wire = await base.client.request({ method: 'eth_sendTransaction', params: [{ from: base.deployer, to: creditLine, data: encodeFunctionData({ abi: parseAbi(['function setPrivacyPool(address entrypoint, address pool)']), functionName: 'setPrivacyPool', args: [base.deployment.entrypoint, base.deployment.pool] }) }] }) as Hex;
  if ((await base.client.waitForTransactionReceipt({ hash: wire })).status !== 'success') throw new Error(`NorenCreditLine.setPrivacyPool reverted: ${wire}`);
  return { creditLine, deployBlock: r.blockNumber as bigint, deployTx: hash, fundTx, poolUsdc };
}

/**
 * One balance, several jobs (fork only). The lender pool (NorenVault) ships a vault-backed NVDA strategy, and the demo
 * maker ships the NVDA Dutch-auction strategy that partial Pay-in-3 liquidations sell into. Idempotent.
 */
export async function seedLiquidityMakers(rpcUrl: string, d: StocksDeployment): Promise<string[]> {
  const c: any = createPublicClient({ transport: http(rpcUrl), cacheTime: 0 });
  const NVDA = BASE_STOCKS.stocks.NVDA;
  const send = async (from: Address, to: Address, data: Hex, what: string) => {
    const h = await rpc(rpcUrl, 'eth_sendTransaction', [{ from, to, data }]) as Hex;
    if ((await c.waitForTransactionReceipt({ hash: h })).status !== 'success') throw new Error(`${what} reverted: ${h}`);
    return h;
  };
  const done: string[] = [];
  const liqAbi = parseAbi(['function strategiesOf(address maker) view returns (bytes32[])']);
  if (d.liquidity && (await c.readContract({ address: d.liquidity, abi: liqAbi, functionName: 'strategiesOf', args: [d.vault] })).length === 0) {
    const vaultAbi = parseAbi(['function shipAquaStrategy(address liquidity, address token, (uint16 bidSpreadBps, uint16 askSpreadBps, uint16 closedExtraBps, uint64 minPriceUsd8, uint64 maxPriceUsd8, uint64 salt) t, uint256 usdcVirtual) returns (bytes32)']);
    await send(d.owner, d.vault, encodeFunctionData({ abi: vaultAbi, functionName: 'shipAquaStrategy', args: [d.liquidity, NVDA, { bidSpreadBps: 40, askSpreadBps: 80, closedExtraBps: 300, minPriceUsd8: 0n, maxPriceUsd8: 0n, salt: 0n }, 20_000_000_000n] }), 'NorenVault.shipAquaStrategy');
    done.push('lender pool NorenVault ships an NVDA Aqua strategy (20,000 USDC virtual)');
  }
  const dutchAbi = parseAbi([
    'function strategiesFor(address asset) view returns (bytes32[])',
    'function buildOrder(address maker, address asset, uint64 salt) view returns ((address maker, uint256 traits, bytes data) o, bytes32 h)',
    'function register(address asset, uint64 salt)',
  ]);
  const maker = d.demoMaker;
  if (d.dutchAuction && maker && d.aqua && d.swapRouter && (await c.readContract({ address: d.dutchAuction, abi: dutchAbi, functionName: 'strategiesFor', args: [NVDA] })).length === 0) {
    if ((await c.readContract({ address: d.usdc, abi: erc20Abi, functionName: 'allowance', args: [maker, d.aqua] })) < 10n ** 12n)
      await send(maker, d.usdc, encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [d.aqua, maxUint256] }), 'USDC approve Aqua');
    const [order] = await c.readContract({ address: d.dutchAuction, abi: dutchAbi, functionName: 'buildOrder', args: [maker, NVDA, 0n] });
    const aquaAbi = parseAbi(['function ship(address app, bytes strategy, address[] tokens, uint256[] amounts) returns (bytes32)']);
    const strategy = encodeAbiParameters([{ type: 'tuple', components: [{ name: 'maker', type: 'address' }, { name: 'traits', type: 'uint256' }, { name: 'data', type: 'bytes' }] }], [order]);
    await send(maker, d.aqua, encodeFunctionData({ abi: aquaAbi, functionName: 'ship', args: [d.swapRouter, strategy, [d.usdc, NVDA], [5_000_000_000n, 0n]] }), 'Aqua.ship (Dutch NVDA)');
    await send(maker, d.dutchAuction, encodeFunctionData({ abi: dutchAbi, functionName: 'register', args: [NVDA, 0n] }), 'NorenDutchAuction.register');
    done.push('demo maker ships the NVDA Dutch-auction strategy (5,000 USDC virtual) from the same balance as its peg strategies');
  }
  return done;
}

/** Fork only: a repaid NorenBorrow loan counts as a reputation milestone after 15 minutes instead of a day (owner call). */
export async function forkLoanMilestone(rpcUrl: string, d: StocksDeployment) {
  if (!d.borrow) return;
  const c: any = createPublicClient({ transport: http(rpcUrl), cacheTime: 0 });
  const a = parseAbi(['function setParams(uint16 liqLtv, uint16 bonus, uint16 rate, uint256 minPrincipal, uint32 minAge)', 'function liquidationLtvBps() view returns (uint16)', 'function liquidationBonusBps() view returns (uint16)', 'function borrowRateBps() view returns (uint16)', 'function minMilestonePrincipal() view returns (uint256)']);
  const [liq, bonus, rate, minP] = await Promise.all(['liquidationLtvBps', 'liquidationBonusBps', 'borrowRateBps', 'minMilestonePrincipal'].map((f) => c.readContract({ address: d.borrow, abi: a, functionName: f })));
  const h = await rpc(rpcUrl, 'eth_sendTransaction', [{ from: d.owner, to: d.borrow, data: encodeFunctionData({ abi: a, functionName: 'setParams', args: [liq, bonus, rate, minP, 900] }) }]) as Hex;
  if ((await c.waitForTransactionReceipt({ hash: h })).status !== 'success') throw new Error(`NorenBorrow.setParams reverted: ${h}`);
}
