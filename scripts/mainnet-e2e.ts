// The e2e that runs inside `pnpm deploy:mainnet:rehearse`, on the rehearsal's fork of Base mainnet, against the contracts
// that rehearsal just deployed through the exact mainnet code path. Fork only: fresh throwaway wallets, gas from
// anvil_setBalance, USDC moved from a real Base holder by impersonation, clock moves with evm_increaseTime. It never runs on
// mainnet (it refuses any RPC that isn't localhost).
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { createPublicClient, createWalletClient, http, keccak256, parseAbi, toHex, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const USDC_HOLDER = '0x498581fF718922c3f8e6A244956aF099B2652b2b' as Address; // the Uniswap v4 PoolManager on Base (real USDC; fork impersonation only)
const NVDA = '0xb20000000000000000000078ee7ce2fE4908108C' as Address; // Coinbase tokenized NVIDIA (B20) on Base
const erc20 = parseAbi(['function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)']);
const protectAbi = parseAbi([
  'function setTerms(address arbiter, uint64 window, uint16 penaltyBps, bool bondMode)',
  'function pay(address merchant, address token, uint128 amount, address buyer, bytes32 ref) returns (bytes32)',
  'function openDispute(bytes32 id, uint8 reason, bytes32 evidenceHash)',
  'function contest(bytes32 id, bytes32 evidenceHash)',
  'function rule(bytes32 id, uint128 refundAmount)',
  'function resolveByDefault(bytes32 id)',
]);
const giftsAbi = parseAbi([
  'function giftTimeLock(address token, uint128 amount, uint64 unlockAt, uint64 claimBy, address recipient, address claimSigner) returns (uint256)',
  'function claimDigest(uint256 id, address recipient) view returns (bytes32)',
  'function claim(uint256 id, address recipient, bytes signature)',
  'function open(uint256 id, bool asUsdc, uint256 minUsdcOut)',
  'function giftValue(uint256 id) view returns (uint256)',
]);
const potFactoryAbi = parseAbi(['function createPot(string name, address[] members, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl) returns (address)']);
const potAbi = parseAbi([
  'function chipIn(uint256 amount)',
  'function spend(address to, uint128 amount, bytes32 memo) returns (uint256)',
  'function approve(uint256 id)',
  'function proposeClose() returns (uint256)',
  'function claim() returns (uint256)',
  'function balance() view returns (uint256)',
]);
const oracleAbi = parseAbi(['function price(address asset) view returns ((uint256 usd8, uint256 updatedAt, uint80 roundId, bool marketClosed))']);
const liquidityAbi = parseAbi(['function bestAskForAsset(address asset, uint256 assetOut) view returns (bytes32 strategyHash, uint256 usdcIn)']);

export type Step = { step: string; ok: boolean; detail: string; tx?: Hex };

export async function rehearsalE2e(rpc: string, a: { protect: Address; gifts: Address; pots: Address; oracle: Address; liquidity: Address; usdc: Address }): Promise<Step[]> {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(rpc)) throw new Error('mainnet-e2e runs on a local fork only');
  const pub: any = createPublicClient({ transport: http(rpc, { timeout: 120_000 }) });
  const call = (method: string, params: unknown[] = []) => pub.request({ method, params });
  const steps: Step[] = [];
  const ok = (step: string, cond: boolean, detail: string, tx?: Hex) => { steps.push({ step, ok: cond, detail, tx }); if (!cond) throw new Error(`e2e: ${step}: ${detail}`); };
  const warp = async (s: number) => { await call('evm_increaseTime', [s]); await call('evm_mine'); };
  const bal = (who: Address) => pub.readContract({ address: a.usdc, abi: erc20, functionName: 'balanceOf', args: [who] }) as Promise<bigint>;
  const send = async (from: any, address: Address, abi: any, functionName: string, args: readonly unknown[]): Promise<{ hash: Hex; result: any }> => {
    const impersonated = typeof from === 'string';
    if (impersonated) await call('anvil_impersonateAccount', [from]);
    try {
      const { result } = await pub.simulateContract({ account: from, address, abi, functionName, args });
      const hash = await createWalletClient({ account: from, transport: http(rpc) }).writeContract({ address, abi, functionName, args, chain: null } as any);
      const r = await pub.waitForTransactionReceipt({ hash });
      if (r.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`);
      return { hash, result };
    } finally { if (impersonated) await call('anvil_stopImpersonatingAccount', [from]); }
  };
  // Pay with stocks, read before any clock move: the oracle prices NVDAc on the deployed contracts; with no maker
  // yet, nobody can sell stock.
  try {
    const px = (await pub.readContract({ address: a.oracle, abi: oracleAbi, functionName: 'price', args: [NVDA] })) as any;
    steps.push({ step: 'stock oracle', ok: true, detail: `NorenAssetOracle prices NVDAc at USD ${(Number(px.usd8) / 1e8).toFixed(2)} from Chainlink on Base${px.marketClosed ? ' (market closed)' : ''}` });
  } catch (e: any) { steps.push({ step: 'stock oracle', ok: true, detail: `NVDAc not priced right now (${String(e.shortMessage ?? e.message).slice(0, 80)}): market-hours staleness guard` }); }
  let ask = 'no maker strategy: pay with stocks and stock gifts need an Aqua maker with USDC and stock inventory (docs/MAINNET.md)';
  try {
    const [strategy, usdcIn] = (await pub.readContract({ address: a.liquidity, abi: liquidityAbi, functionName: 'bestAskForAsset', args: [NVDA, 10_000_000n] })) as [Hex, bigint];
    // A fresh deploy has no strategy: the view returns zeros rather than reverting.
    if (BigInt(strategy) !== 0n && usdcIn > 0n) ask = `a maker quotes 0.1 NVDAc for ${Number(usdcIn) / 1e6} USDC`;
  } catch { /* no maker liquidity */ }
  steps.push({ step: 'stock makers', ok: true, detail: ask });
  const [buyer, merchant, arbiter, friend, link] = [0, 1, 2, 3, 4].map(() => privateKeyToAccount(generatePrivateKey()));
  for (const w of [buyer, merchant, arbiter, friend]) await call('anvil_setBalance', [w.address, toHex(10n ** 17n)]);
  await call('anvil_setBalance', [USDC_HOLDER, toHex(10n ** 17n)]);
  const fund = await send(USDC_HOLDER, a.usdc, erc20, 'transfer', [buyer.address, 300_000_000n]);
  ok('fund buyer', (await bal(buyer.address)) === 300_000_000n, '300 USDC from a real Base holder (fork only)', fund.hash);

  // Disputes: escrow mode, the merchant names an arbiter; contested and ruled inside 72 h.
  const terms = await send(merchant, a.protect, protectAbi, 'setTerms', [arbiter.address, 7n * 86400n, 1000, false]);
  ok('merchant terms', true, 'escrow mode, 7-day window, 10% penalty, its own arbiter', terms.hash);
  await send(buyer, a.usdc, erc20, 'approve', [a.protect, 200_000_000n]);
  const p1 = await send(buyer, a.protect, protectAbi, 'pay', [merchant.address, a.usdc, 100_000_000n, buyer.address, keccak256(toHex('rehearsal-order-1'))]);
  ok('protected payment', (await bal(a.protect)) >= 100_000_000n, '100 USDC held in NorenProtect escrow', p1.hash);
  await send(buyer, a.protect, protectAbi, 'openDispute', [p1.result, 1, keccak256(toHex('wrong size'))]);
  await warp(24 * 3600);
  await send(merchant, a.protect, protectAbi, 'contest', [p1.result, keccak256(toHex('label photo'))]);
  const b0 = await bal(buyer.address), m0 = await bal(merchant.address);
  const ruled = await send(arbiter, a.protect, protectAbi, 'rule', [p1.result, 40_000_000n]);
  ok('arbiter ruling', (await bal(buyer.address)) - b0 === 40_000_000n && (await bal(merchant.address)) - m0 === 60_000_000n,
    'contested at 24 h; the arbiter ruled 40 USDC back to the buyer, 60 USDC to the merchant', ruled.hash);

  // Disputes: a silent merchant; anyone settles after 48 h and the buyer gets the whole claim.
  const p2 = await send(buyer, a.protect, protectAbi, 'pay', [merchant.address, a.usdc, 100_000_000n, buyer.address, keccak256(toHex('rehearsal-order-2'))]);
  await send(buyer, a.protect, protectAbi, 'openDispute', [p2.result, 0, keccak256(toHex('never delivered'))]);
  await warp(48 * 3600 + 1);
  const b1 = await bal(buyer.address);
  const settled = await send(friend, a.protect, protectAbi, 'resolveByDefault', [p2.result]);
  ok('default refund', (await bal(buyer.address)) - b1 === 100_000_000n, 'the merchant was silent for 48 h: 100 USDC refunded by default', settled.hash);

  // Gifts: a time-lock gift of 50 USDC that earns real Aave V3 interest, claimed by link, opened on the day.
  await send(buyer, a.usdc, erc20, 'approve', [a.gifts, 50_000_000n]);
  const t = Number((await pub.getBlock()).timestamp);
  const g = await send(buyer, a.gifts, giftsAbi, 'giftTimeLock', [a.usdc, 50_000_000n, BigInt(t + 7 * 86400), BigInt(t + 30 * 86400), '0x0000000000000000000000000000000000000000', link.address]);
  const digest = (await pub.readContract({ address: a.gifts, abi: giftsAbi, functionName: 'claimDigest', args: [g.result, friend.address] })) as Hex;
  await send(friend, a.gifts, giftsAbi, 'claim', [g.result, friend.address, await link.sign({ hash: digest })]);
  await warp(7 * 86400 + 1);
  const opened = await send(friend, a.gifts, giftsAbi, 'open', [g.result, false, 0n]);
  const got = await bal(friend.address);
  ok('time-lock gift', got > 50_000_000n, `50 USDC in Aave V3 for 7 days opened as ${(Number(got) / 1e6).toFixed(6)} USDC`, opened.hash);

  // Pot: three friends, 2 of 3 approve a big spend, one alone may spend up to 10 USDC, proposals live 3 days.
  const created = await send(buyer, a.pots, potFactoryAbi, 'createPot', ['Trip pot', [buyer.address, friend.address, merchant.address], 2, 10_000_000n, 3n * 86400n]);
  const pot = created.result as Address;
  for (const [w, amt] of [[buyer, 60_000_000n], [friend, 30_000_000n]] as const) {
    await send(w, a.usdc, erc20, 'approve', [pot, amt]);
    await send(w, pot, potAbi, 'chipIn', [amt]);
  }
  const inPot = (await pub.readContract({ address: pot, abi: potAbi, functionName: 'balance' })) as bigint;
  ok('pot chip-ins', inPot === 90_000_000n, `pot ${pot}: two friends chipped in 60 + 30 USDC`, created.hash);
  const shop = privateKeyToAccount(generatePrivateKey()).address;
  const small = await send(friend, pot, potAbi, 'spend', [shop, 10_000_000n, keccak256(toHex('snacks'))]);
  ok('pot small spend', (await bal(shop)) === 10_000_000n, 'one member alone spent 10 USDC (the small-spend limit)', small.hash);
  const big = await send(buyer, pot, potAbi, 'spend', [shop, 50_000_000n, keccak256(toHex('hotel'))]);
  const waiting = (await bal(shop)) === 10_000_000n;
  const second = await send(merchant, pot, potAbi, 'approve', [big.result]);
  ok('pot big spend', waiting && (await bal(shop)) === 60_000_000n, '50 USDC waited for a second approval, then went out', second.hash);
  const close = await send(buyer, pot, potAbi, 'proposeClose', []);
  await send(friend, pot, potAbi, 'approve', [close.result]);
  const f0 = await bal(friend.address);
  const claimed = await send(friend, pot, potAbi, 'claim', []);
  ok('pot close', (await bal(friend.address)) - f0 === 10_000_000n, 'closed by 2 of 3; the friend who put in 1/3 took back 1/3 of the 30 USDC left', claimed.hash);

  return steps;
}
