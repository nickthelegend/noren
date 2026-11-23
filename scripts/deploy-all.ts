// Noren on Base: the whole mainnet deploy, rehearsed end to end on a fresh fork of Base mainnet.
//
//   pnpm deploy:all:dry
//
// One run, no key and no money:
//   1. forks Base mainnet with base-anvil on 127.0.0.1:8706 (fresh state at the latest block);
//   2. deploys every contract from the deployer (Anvil #0 on the fork):
//      - the privacy checkout (scripts/deploy-base.ts): verifiers, Entrypoint, the USDC pool, NorenCheckout;
//      - the stock contracts (Deploy.s.sol through packages/stocks/scripts/deploy-fork.sh, NOREN_DEMO=0):
//        oracle, vault, gateway, credit, Aqua router and makers, Dutch auction, reputation, borrow, Earn vaults,
//        lens, NorenProtect, NorenUmaArbiter, NorenGifts;
//      - NorenCreditLine;
//      then the post-deploy settings the runbook lists (the L2 sequencer uptime feed);
//   3. verifies every constructor argument and cross-contract wire on-chain against the expected Base addresses;
//   4. seeds the first merchant: a store on NorenCheckout, NorenProtect terms with UMA's oracle as arbiter, a 1 USDC
//      minimum and a 500 USDC refund bond;
//   5. measures the deployer's gas and prices it at Base's live gas price (1.5x margin);
//   6. writes deployments/8453-dryrun-all.json and docs/DEPLOYMENT.md (the deployment table).
//
// Base mainnet itself: pending. It needs a funded deployer (NOREN_DEPLOYER_KEY) and NOREN_BASE_MAINNET_APPROVED=yes,
// and follows docs/DEPLOY-BASE.md. This script never sends a mainnet transaction.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPublicClient, createWalletClient, encodeDeployData, erc20Abi, formatEther, http, parseAbi, stringToHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { BASE_RPC, BASE_USDC, jsonBigints, localFork } from '@noren/core';
import { baseAnvil, deployBase } from './deploy-base.ts';

if (!process.argv.includes('--dry-run')) {
  console.error('Base mainnet deploy: pending. It needs a funded deployer (NOREN_DEPLOYER_KEY) and NOREN_BASE_MAINNET_APPROVED=yes; follow docs/DEPLOY-BASE.md. This script only runs the fork dry run: pnpm deploy:all:dry');
  process.exit(2);
}

const PORT = Number(process.env.NOREN_DRYRUN_PORT ?? 8706);
const RPC = `http://127.0.0.1:${PORT}`;
const FORK_URL = process.env.NOREN_FORK_URL ?? BASE_RPC;
// Anvil's published dev accounts: fork only.
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex; // #0
const MERCHANT_KEY = '0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba' as Hex; // #5: the first store
const deployer = privateKeyToAccount(DEPLOYER_KEY);
const merchant = privateKeyToAccount(MERCHANT_KEY);
const BASE = {
  usdc: BASE_USDC as Address,
  weth: '0x4200000000000000000000000000000000000006' as Address,
  aqua: '0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a' as Address,
  aave: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address,
  umaOov3: '0x2aBf1Bd76655de80eDB3086114315Eec75AF500c' as Address,
  sequencerFeed: '0xBCF85224fc0756B9Fa45aA7892530B47e10b6433' as Address,
  usdcHolder: '0x498581fF718922c3f8e6A244956aF099B2652b2b' as Address, // Uniswap v4 PoolManager, impersonated on the fork only
};
const t0 = Date.now();
const log = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${m}`);

async function rpc(method: string, params: unknown[] = []): Promise<any> {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j: any = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const anvil: ChildProcess = spawn(baseAnvil(), ['--silent', '--host', '127.0.0.1', '--port', String(PORT), '--fork-url', FORK_URL], { stdio: ['ignore', 'ignore', 'pipe'] });
const stop = () => { try { anvil.kill(); } catch { /* gone */ } };
process.on('exit', stop);
let failed = false;

try {
  for (let i = 0; i < 90; i++) { try { if (Number(await rpc('eth_chainId')) === 8453) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); }
  if (Number(await rpc('eth_chainId')) !== 8453) throw new Error('the fork did not start');
  const chain = localFork(RPC);
  const pub: any = createPublicClient({ chain, transport: http(RPC, { timeout: 120_000 }), cacheTime: 0 });
  const startBlock: bigint = await pub.getBlockNumber();
  log(`fork of Base mainnet at block ${startBlock} on ${RPC}`);
  // Fork-only account state: plain EOAs (Base mainnet gives every Anvil account a third party's EIP-7702 code) and gas.
  for (const a of [deployer.address, merchant.address]) {
    await rpc('anvil_setCode', [a, '0x']);
    await rpc('anvil_setBalance', [a, '0x56BC75E2D63100000']);
  }

  // ---- 1. privacy checkout
  const checkout = await deployBase(RPC, deployer.address, DEPLOYER_KEY, false);
  log(`privacy checkout: NorenCheckout ${checkout.checkout}`);

  // ---- 2. stock contracts, lender pool and Aqua maker (Deploy.s.sol)
  const stocksOut = resolve('deployments/8453-dryrun-stocks.json');
  execFileSync('sh', ['packages/stocks/scripts/deploy-fork.sh'], { env: { ...process.env, NOREN_BASE_FORK_PORT: String(PORT), NOREN_DEMO: '0', NOREN_DEPLOYMENT_OUT: stocksOut }, stdio: ['ignore', 'ignore', 'inherit'] });
  const s = JSON.parse(readFileSync(stocksOut, 'utf8'));
  log(`stock contracts: ${['oracle', 'vault', 'gateway', 'credit', 'liquidity', 'dutchAuction', 'reputation', 'borrow', 'creditLens', 'protect', 'umaArbiter', 'gifts'].length} core + ${s.depositVaults.length} Earn vaults + ${s.makerStrategies.length} maker strategies`);

  // ---- 3. NorenCreditLine
  execFileSync('forge', ['build'], { cwd: resolve('packages/credit-line'), stdio: ['ignore', 'ignore', 'inherit'] });
  const art = JSON.parse(readFileSync(resolve('packages/credit-line/out/NorenCreditLine.sol/NorenCreditLine.json'), 'utf8'));
  const wallet: any = createWalletClient({ chain, account: deployer, transport: http(RPC) });
  const sendOk = async (w: any, args: Record<string, unknown>) => {
    const hash = await w.writeContract({ ...args, chain });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`${String(args.functionName)} reverted: ${hash}`);
    return hash as Hex;
  };
  const lineHash = await wallet.sendTransaction({ data: encodeDeployData({ abi: art.abi, bytecode: art.bytecode.object as Hex, args: [BASE.usdc, s.forwarder, deployer.address] }) });
  const lineR = await pub.waitForTransactionReceipt({ hash: lineHash });
  if (lineR.status !== 'success' || !lineR.contractAddress) throw new Error(`NorenCreditLine deploy reverted: ${lineHash}`);
  const creditLine = lineR.contractAddress as Address;
  log(`NorenCreditLine ${creditLine}`);

  // ---- post-deploy settings (runbook step 3)
  await sendOk(wallet, { address: s.oracle, abi: parseAbi(['function setSequencerUptimeFeed(address feed, uint32 gracePeriod)']), functionName: 'setSequencerUptimeFeed', args: [BASE.sequencerFeed, 3600] });
  log('oracle: Base L2 sequencer uptime feed set (1 h grace)');

  // ---- 4. verify every argument and wire on-chain
  const read = (address: Address, fn: string, out = 'address', args: unknown[] = []) =>
    pub.readContract({ address, abi: parseAbi([`function ${fn}(${args.map(() => 'address').join(',')}) view returns (${out})`]), functionName: fn, args });
  const eq = (a: unknown, b: unknown) => String(a).toLowerCase() === String(b).toLowerCase();
  const checks: [string, () => Promise<unknown>, unknown][] = [
    ['NorenCheckout.entrypoint', () => read(checkout.checkout, 'entrypoint'), checkout.entrypoint],
    ['NorenCheckout.pool', () => read(checkout.checkout, 'pool'), checkout.pool],
    ['NorenGateway.usdc', () => read(s.gateway, 'usdc'), BASE.usdc],
    ['NorenGateway.weth', () => read(s.gateway, 'weth'), BASE.weth],
    ['NorenGateway.oracle', () => read(s.gateway, 'oracle'), s.oracle],
    ['NorenGateway.vault', () => read(s.gateway, 'vault'), s.vault],
    ['NorenVault.oracle', () => read(s.vault, 'oracle'), s.oracle],
    ['NorenCredit.oracle', () => read(s.credit, 'oracle'), s.oracle],
    ['NorenCredit.vault', () => read(s.credit, 'vault'), s.vault],
    ['NorenCredit.gateway', () => read(s.credit, 'gateway'), s.gateway],
    ['NorenLiquidity.aqua', () => read(s.liquidity, 'aqua'), BASE.aqua],
    ['NorenLiquidity.oracle', () => read(s.liquidity, 'oracle'), s.oracle],
    ['NorenLiquidity.usdc', () => read(s.liquidity, 'usdc'), BASE.usdc],
    ['NorenBorrow.lender', () => read(s.borrow, 'lender'), s.vault],
    ['NorenBorrow.reputation', () => read(s.borrow, 'reputation'), s.reputation],
    ['NorenGifts.usdc', () => read(s.gifts, 'usdc'), BASE.usdc],
    ['NorenGifts.aave', () => read(s.gifts, 'aave'), BASE.aave],
    ['NorenGifts.liquidity', () => read(s.gifts, 'liquidity'), s.liquidity],
    ['NorenGifts.oracle', () => read(s.gifts, 'oracle'), s.oracle],
    ['NorenUmaArbiter.protect', () => read(s.umaArbiter, 'protect'), s.protect],
    ['NorenUmaArbiter.oo', () => read(s.umaArbiter, 'oo'), BASE.umaOov3],
    ['NorenUmaArbiter.currency', () => read(s.umaArbiter, 'currency'), BASE.usdc],
    ['NorenUmaArbiter.liveness (s)', () => read(s.umaArbiter, 'liveness', 'uint64'), 86_400n],
    ['NorenUmaArbiter.identifier', () => read(s.umaArbiter, 'identifier', 'bytes32'), stringToHex('ASSERT_TRUTH2', { size: 32 })],
    ['NorenProtect.RESPOND_WINDOW (s)', () => read(s.protect, 'RESPOND_WINDOW', 'uint64'), 172_800n],
    ['NorenProtect.RULE_WINDOW (s)', () => read(s.protect, 'RULE_WINDOW', 'uint64'), 259_200n],
    ['NorenCreditLine.usdc', () => read(creditLine, 'usdc'), BASE.usdc],
    ['NorenCreditLine.forwarder', () => read(creditLine, 'forwarder'), s.forwarder],
    ['NorenCreditLine.owner', () => read(creditLine, 'owner'), deployer.address],
    ['NorenAssetOracle.sequencerUptimeFeed', () => read(s.oracle, 'sequencerUptimeFeed'), BASE.sequencerFeed],
  ];
  const verified: { check: string; value: string; ok: boolean }[] = [];
  for (const [label, get, want] of checks) {
    const got = await get();
    verified.push({ check: label, value: String(got), ok: eq(got, want) });
  }
  const contracts: Record<string, Address> = {
    NorenCheckout: checkout.checkout, Entrypoint: checkout.entrypoint, 'Privacy pool (USDC)': checkout.pool, WithdrawalVerifier: checkout.withdrawalVerifier as Address, CommitmentVerifier: checkout.commitmentVerifier as Address,
    NorenAssetOracle: s.oracle, NorenVault: s.vault, NorenGateway: s.gateway, NorenCredit: s.credit, 'Noren SwapVM router': s.swapRouter, NorenLiquidity: s.liquidity,
    NorenDutchAuction: s.dutchAuction, NorenReputation: s.reputation, NorenBorrow: s.borrow, NorenCreditLens: s.creditLens, NorenProtect: s.protect, NorenUmaArbiter: s.umaArbiter, NorenGifts: s.gifts, NorenCreditLine: creditLine,
  };
  for (const v of s.depositVaults as { asset: Address; vault: Address }[]) contracts[`Earn vault (${v.asset.slice(0, 8)}…)`] = v.vault;
  for (const [name, address] of Object.entries(contracts)) {
    const code: Hex = await pub.getCode({ address });
    verified.push({ check: `${name} has code`, value: `${(code.length - 2) / 2} bytes`, ok: code.length > 2 });
  }
  const bad = verified.filter((v) => !v.ok);
  log(`verified ${verified.length - bad.length}/${verified.length} arguments, wires and code checks`);
  if (bad.length) throw new Error('verification failed: ' + bad.map((b) => `${b.check} = ${b.value}`).join('; '));

  // ---- 5. seed the first merchant (fork funds from a real holder; on mainnet the merchant brings its own USDC)
  await rpc('anvil_impersonateAccount', [BASE.usdcHolder]);
  await rpc('anvil_setBalance', [BASE.usdcHolder, '0x56BC75E2D63100000']);
  const holder: any = createWalletClient({ chain, account: BASE.usdcHolder, transport: http(RPC) });
  await sendOk(holder, { address: BASE.usdc, abi: erc20Abi, functionName: 'transfer', args: [merchant.address, 600_000_000n] });
  await rpc('anvil_stopImpersonatingAccount', [BASE.usdcHolder]);
  const m: any = createWalletClient({ chain, account: merchant, transport: http(RPC) });
  const seed = {
    store: await sendOk(m, { address: checkout.checkout, abi: parseAbi(['function registerMerchant(address payout)']), functionName: 'registerMerchant', args: [merchant.address] }),
    terms: await sendOk(m, { address: s.protect, abi: parseAbi(['function setTerms(address arbiter, uint64 window, uint16 penaltyBps, bool bondMode)']), functionName: 'setTerms', args: [s.umaArbiter, 7n * 86_400n, 1_000, true] }),
    minimum: await sendOk(m, { address: s.protect, abi: parseAbi(['function setMinimum(address token, uint256 amount)']), functionName: 'setMinimum', args: [BASE.usdc, 1_000_000n] }),
    approve: await sendOk(m, { address: BASE.usdc, abi: erc20Abi, functionName: 'approve', args: [s.protect, 500_000_000n] }),
    bond: await sendOk(m, { address: s.protect, abi: parseAbi(['function stakeBond(address token, uint256 amount)']), functionName: 'stakeBond', args: [BASE.usdc, 500_000_000n] }),
  };
  const payout = await read(checkout.checkout, 'merchantPayout', 'address', [merchant.address]);
  const bond = await pub.readContract({ address: s.protect, abi: parseAbi(['function bond(address,address) view returns (uint256)']), functionName: 'bond', args: [merchant.address, BASE.usdc] });
  if (!eq(payout, merchant.address) || bond !== 500_000_000n) throw new Error('merchant seed did not land');
  log(`first merchant ${merchant.address}: store registered, terms with UMA as arbiter (7 d, 10%), 1 USDC minimum, 500 USDC bond`);

  // ---- 6. the deployer's real cost at today's Base gas price
  const endBlock: bigint = await pub.getBlockNumber();
  let gasUsed = 0n, txs = 0;
  for (let b = startBlock + 1n; b <= endBlock; b++) {
    const block = await pub.getBlock({ blockNumber: b, includeTransactions: true });
    for (const tx of block.transactions as any[]) {
      if (!eq(tx.from, deployer.address)) continue;
      gasUsed += (await pub.getTransactionReceipt({ hash: tx.hash })).gasUsed; txs++;
    }
  }
  const live: any = createPublicClient({ transport: http(FORK_URL) });
  const gasPrice: bigint = await live.getGasPrice();
  const needWei = (gasUsed * gasPrice * 15n) / 10n;
  log(`deployer: ${txs} transactions, ${gasUsed} gas; at ${formatEther(gasPrice * 1_000_000_000n)} gwei that is ${formatEther(gasUsed * gasPrice)} ETH (fund ${formatEther(needWei)} ETH with a 1.5x margin)`);

  // ---- 7. write the record and the table
  mkdirSync('deployments', { recursive: true });
  const record = { network: 'base-mainnet-fork-dry-run', chainId: 8453, forkedFrom: FORK_URL.replace(/\/\/.*@/, '//'), forkBlock: startBlock, date: new Date().toISOString(), deployer: deployer.address, contracts, verified, seedMerchant: { address: merchant.address, txs: seed }, gas: { transactions: txs, gasUsed, gasPriceWei: gasPrice, costWei: gasUsed * gasPrice, fundWei: needWei } };
  writeFileSync('deployments/8453-dryrun-all.json', jsonBigints(record) + '\n');
  const rows = Object.entries(contracts).map(([n, a]) => `| ${n} | \`${a}\` | pending: needs a funded deployer |`).join('\n');
  writeFileSync('docs/DEPLOYMENT.md', `# Noren on Base: deployment table

Generated by \`pnpm deploy:all:dry\` (scripts/deploy-all.ts) on ${record.date.slice(0, 10)}. Everything was deployed in one run on a
fresh fork of Base mainnet (block ${startBlock}), every constructor argument and cross-contract wire was verified on-chain
(${verified.length}/${verified.length} checks, listed below), and the first merchant was seeded.

**Base mainnet: pending.** It needs a funded deployer (\`NOREN_DEPLOYER_KEY\`) and \`NOREN_BASE_MAINNET_APPROVED=yes\`; the steps are in
[DEPLOY-BASE.md](DEPLOY-BASE.md). No Noren contract is on Base mainnet yet, so the addresses below are the fork rehearsal's,
not live ones.

| Contract | Fork dry run (Base mainnet state) | Base mainnet |
|---|---|---|
${rows}

**Deployer cost, measured:** ${txs} transactions, ${gasUsed} gas, ${formatEther(gasUsed * gasPrice)} ETH at Base's gas price on ${record.date.slice(0, 10)}
(${formatEther(gasPrice * 1_000_000_000n)} gwei). Fund the deployer with ${formatEther(needWei)} ETH (1.5x margin), plus the USDC the lender pool, the
maker and the first merchant's bond need.

**Seeded merchant (dry run):** a store on NorenCheckout; NorenProtect terms with NorenUmaArbiter (UMA's Optimistic Oracle on Base) as
arbiter, a 7-day window and a 10% penalty; a 1 USDC minimum; a 500 USDC refund bond.

<details><summary>The ${verified.length} on-chain checks</summary>

| Check | Value | OK |
|---|---|---|
${verified.map((v) => `| ${v.check} | \`${v.value}\` | ${v.ok ? 'yes' : '**no**'} |`).join('\n')}

</details>

Real Base contracts Noren uses: USDC \`${BASE.usdc}\`, WETH \`${BASE.weth}\`, 1inch Aqua \`${BASE.aqua}\`, Aave V3 Pool \`${BASE.aave}\`,
UMA Optimistic Oracle V3 \`${BASE.umaOov3}\`, L2 sequencer uptime feed \`${BASE.sequencerFeed}\`.
`);
  log('wrote deployments/8453-dryrun-all.json and docs/DEPLOYMENT.md');
} catch (e: any) {
  failed = true;
  console.error('DRY RUN FAILED:', e?.shortMessage ?? e?.message ?? e);
} finally {
  stop();
  process.exit(failed ? 1 : 0);
}
