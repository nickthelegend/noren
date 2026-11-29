// Noren on Base mainnet: the real deploy, and its rehearsal with the identical code path.
//
//   pnpm deploy:mainnet:rehearse
//       A fresh base-anvil fork of Base mainnet. Uses NOREN_DEPLOYER_KEY when it is set (signing on the fork only, so
//       the cost is measured from the real deployer's own nonce and address), else Anvil's published #0. Writes
//       deployments/8453-rehearsal.json and docs/MAINNET-ASK.md: the deployer, the ETH and USD to fund, the command.
//       It then boots the hosted merchant server (packages/server/src/hosted.ts) on the rehearsal's own deployment
//       files and checks /config and the NorenProtect index, so what is deployed is what the server can run.
//   NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet
//       Base MAINNET, real ETH. Runs only with Nick's yes in NOREN_BASE_MAINNET_APPROVED=yes, the key and the three role
//       addresses below (env, .env or .env.base-deployer, never printed), a rehearsal from the same deployer in the last
//       24 hours, and a deployer balance that covers the rehearsal's measured cost. Writes the two files the hosted
//       server reads (deployments/8453.json: the checkout; deployments/8453-stocks.json: the stock contracts), the full
//       record (deployments/8453-record.json) and docs/DEPLOYMENT-MAINNET.md.
//
// Steps (both modes):
//   1. the privacy checkout: verifiers, Entrypoint, the USDC pool, NorenCheckout (deploy-base.ts deployStack);
//   2. the stock contracts: Deploy.s.sol (oracle, vault, gateway, credit, Aqua router, liquidity, Dutch auction,
//      reputation, borrow, Earn vaults, lens, NorenProtect, NorenUmaArbiter, NorenGifts), the key read from the env;
//   3. NorenCreditLine;
//   4. the oracle's L2 sequencer uptime feed (when the deployer is the owner);
//   5. every argument, wire and code check (deploy-checks.ts) read back from the chain.
// Not in this script: USDC for the lender pool, the Aqua makers' liquidity and the first merchant's bond. Those are
// funding steps with real USDC, each its own decision.
//
// Settings: NOREN_DEPLOYER_KEY; NOREN_BASE_UNDERWRITER (the credit underwriter's signer), NOREN_BASE_FORWARDER (the
// Chainlink CRE forwarder that reports into NorenCreditLine), NOREN_BASE_WORLD_ID_SIGNER (the World ID attester);
// optional NOREN_BASE_OWNER (default: the deployer), NOREN_BASE_MAINNET_RPC (default https://mainnet.base.org),
// NOREN_BASE_SWEEP_TO (where the deployer's leftover ETH goes at the end; default the owner when it isn't the deployer).
// Proof: the rehearsal writes docs/proof/mainnet-dryrun.json (deploy, checks, cost, the server check and the e2e on the
// fresh deployment); the broadcast writes docs/proof/mainnet.json and fills the README deployment table.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer as createNetServer } from 'node:net';
import { createPublicClient, createWalletClient, encodeDeployData, formatEther, http, isAddress, parseAbi, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { BASE_EXPLORER, BASE_RPC, jsonBigints, localFork } from '@noren/core';
import { baseAnvil, deployStack, isLocal, loadEnvFiles } from './deploy-base.ts';
import { BASE, contractTable, ethUsd, parseStockDeploy, verifyDeploy } from './deploy-checks.ts';
import { rehearsalE2e } from './mainnet-e2e.ts';

const args = new Set(process.argv.slice(2));
const REHEARSE = args.has('--rehearse');
const BROADCAST = args.has('--broadcast');
if (REHEARSE === BROADCAST) { console.error('Usage: pnpm deploy:mainnet:rehearse | NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet'); process.exit(2); }

const ANVIL0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex; // published dev key, fork only
// Fork stand-ins (Anvil #9, #8, #7) for the three roles when the rehearsal runs without them.
const FORK_ROLES = { underwriter: '0xa0Ee7A142d267C1f36714E4a8F75612F20a79720', forwarder: '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f', worldId: '0x14dC79964da2C08b23698B3D3cc7Ca32193d9955' } as const;
const PORT = Number(process.env.NOREN_REHEARSAL_PORT ?? 8707);
const t0 = Date.now();
const log = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${m}`);
const fail = (m: string): never => { throw new Error(m); };

loadEnvFiles();
const rawKey = process.env.NOREN_DEPLOYER_KEY;
if (rawKey !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(rawKey)) fail('NOREN_DEPLOYER_KEY is set but is not a 0x-prefixed 32-byte hex key');
const key = (rawKey as Hex | undefined) ?? (REHEARSE ? ANVIL0 : fail('Setup required: NOREN_DEPLOYER_KEY (the funded Base deployer)'));
const deployer = privateKeyToAccount(key);
// The three roles default to the deployer's own address (Nick, Nov 29: "underwriter, CRE forwarder and World ID signer
// = the deployer address for now"). Setting the env variable overrides it; a published fork stand-in is still refused.
const defaultedRoles: string[] = [];
const role = (name: string) => {
  const v = process.env[name];
  if (v !== undefined && v !== '' && !isAddress(v)) fail(`${name} is not an address`);
  if (v) return v as Address;
  defaultedRoles.push(name);
  return deployer.address;
};
const roles = {
  owner: (process.env.NOREN_BASE_OWNER && isAddress(process.env.NOREN_BASE_OWNER) ? process.env.NOREN_BASE_OWNER : deployer.address) as Address,
  underwriter: role('NOREN_BASE_UNDERWRITER'),
  forwarder: role('NOREN_BASE_FORWARDER'),
  worldIdSigner: role('NOREN_BASE_WORLD_ID_SIGNER'),
};
if (BROADCAST) {
  if (process.env.NOREN_BASE_MAINNET_APPROVED !== 'yes') fail('BLOCKED: a Base mainnet deploy spends real ETH and needs Nick\'s approval (NOREN_BASE_MAINNET_APPROVED=yes). Run pnpm deploy:mainnet:rehearse first.');
  for (const [k, v] of Object.entries(roles)) if ((Object.values(FORK_ROLES) as string[]).some((f) => f.toLowerCase() === v.toLowerCase())) fail(`${k} is a published fork stand-in (${v}); set the real address`);
  if (deployer.address.toLowerCase() === privateKeyToAccount(ANVIL0).address.toLowerCase()) fail('NOREN_DEPLOYER_KEY is Anvil\'s published key; it can never deploy to mainnet');
}
const UPSTREAM = process.env.NOREN_BASE_MAINNET_RPC ?? BASE_RPC;
if (isLocal(UPSTREAM)) fail('NOREN_BASE_MAINNET_RPC points at localhost');
const mainnet: any = createPublicClient({ transport: http(UPSTREAM, { timeout: 60_000 }) });

let anvil: ChildProcess | null = null;
const stop = () => { try { anvil?.kill(); } catch { /* gone */ } };
process.on('exit', stop);

async function main() {
  let RPC = UPSTREAM;
  if (REHEARSE) {
    RPC = `http://127.0.0.1:${PORT}`;
    anvil = spawn(baseAnvil(), ['--silent', '--host', '127.0.0.1', '--port', String(PORT), '--fork-url', UPSTREAM], { stdio: ['ignore', 'ignore', 'pipe'] });
    const call = async (method: string, params: unknown[] = []) => { const r: any = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json(); if (r.error) throw new Error(`${method}: ${r.error.message}`); return r.result; };
    for (let i = 0; i < 90; i++) { try { if (Number(await call('eth_chainId')) === 8453) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); }
    // Fork-only state: a plain EOA (Base gives Anvil's published accounts an EIP-7702 delegation) with gas.
    await call('anvil_setCode', [deployer.address, '0x']);
    await call('anvil_setBalance', [deployer.address, '0x56BC75E2D63100000']);
  }
  const chain = localFork(RPC);
  const pub: any = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }), cacheTime: 0 });
  if (Number(await pub.getChainId()) !== 8453) fail('the RPC is not Base (8453)');
  log(`${REHEARSE ? `rehearsal on a fork of Base mainnet (${RPC})` : 'BASE MAINNET'} · deployer ${deployer.address}${rawKey ? '' : ' (Anvil #0: no NOREN_DEPLOYER_KEY set)'}`);
  if (defaultedRoles.length) log(`roles     ${defaultedRoles.join(', ')} = the deployer ${deployer.address} (its key signs credit approvals, CRE reports and World ID attestations)`);

  let fundWei = 0n;
  if (BROADCAST) {
    const file = resolve('deployments/8453-rehearsal.json');
    if (!existsSync(file)) fail('Run pnpm deploy:mainnet:rehearse first (same deployer)');
    const r = JSON.parse(readFileSync(file, 'utf8'));
    if (String(r.deployer).toLowerCase() !== deployer.address.toLowerCase()) fail(`The rehearsal was for ${r.deployer}, not this deployer; rehearse again`);
    if (Date.now() - Date.parse(r.date) > 24 * 3600_000) fail('The rehearsal is older than 24 hours; rehearse again');
    fundWei = BigInt(r.gas.fundWei);
    const have: bigint = await pub.getBalance({ address: deployer.address });
    if (have < fundWei) fail(`Setup required: fund ${deployer.address} with ${formatEther(fundWei)} ETH on Base (has ${formatEther(have)}); nothing was sent`);
    if (existsSync('deployments/8453.json')) fail('deployments/8453.json already exists: Noren is already deployed on Base mainnet');
  }
  const startBlock: bigint = await pub.getBlockNumber();

  // 1. privacy checkout
  const checkout = (await deployStack(RPC, deployer.address, { key, minBalanceWei: BROADCAST ? fundWei : undefined, log: (l) => log(`checkout  ${l}`) })).deployment;

  // 2. stock contracts (the key goes to forge through the environment, never argv)
  const forge = execFileSync('sh', ['-c', '. packages/stocks/scripts/base-foundry.sh && printf %s "$BASE_FORGE"'], { encoding: 'utf8' }).trim();
  execFileSync(forge, ['build'], { cwd: resolve('packages/aqua/swapvm-ext'), stdio: ['ignore', 'ignore', 'inherit'] });
  const env = { ...process.env, NOREN_DEPLOYER_KEY: key, NOREN_BASE_OWNER: roles.owner, NOREN_BASE_UNDERWRITER: roles.underwriter, NOREN_BASE_FORWARDER: roles.forwarder, NOREN_BASE_WORLD_ID_SIGNER: roles.worldIdSigner };
  let out: string;
  try {
    out = execFileSync(forge, ['script', 'script/Deploy.s.sol:Deploy', '--rpc-url', RPC, '--broadcast', '--slow'], { cwd: resolve('packages/stocks/contracts'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  } catch (e: any) { fail(`Deploy.s.sol failed: ${String(e.stdout ?? '').split('\n').filter((l: string) => /Error|revert|fail/i.test(l)).slice(-5).join(' | ') || e.message}`); }
  const s = parseStockDeploy(out!, roles.forwarder);
  log(`stocks    ${Object.keys(s).length - 2} core contracts + ${s.depositVaults.length} Earn vaults`);

  // 3. NorenCreditLine
  execFileSync(forge, ['build'], { cwd: resolve('packages/credit-line'), stdio: ['ignore', 'ignore', 'inherit'] });
  const art = JSON.parse(readFileSync(resolve('packages/credit-line/out/NorenCreditLine.sol/NorenCreditLine.json'), 'utf8'));
  const wallet: any = createWalletClient({ chain, account: deployer, transport: http(RPC) });
  const lineHash = await wallet.sendTransaction({ data: encodeDeployData({ abi: art.abi, bytecode: art.bytecode.object as Hex, args: [BASE.usdc, roles.forwarder, roles.owner] }) });
  const lineR = await pub.waitForTransactionReceipt({ hash: lineHash, timeout: 180_000 });
  if (lineR.status !== 'success' || !lineR.contractAddress) fail(`NorenCreditLine deploy reverted: ${lineHash}`);
  const creditLine = lineR.contractAddress as Address;
  log(`line      NorenCreditLine ${creditLine}`);

  // 4. the sequencer uptime feed (owner-only)
  const ownerIsDeployer = roles.owner.toLowerCase() === deployer.address.toLowerCase();
  if (ownerIsDeployer) {
    const h = await wallet.writeContract({ address: s.oracle, abi: parseAbi(['function setSequencerUptimeFeed(address feed, uint32 gracePeriod)']), functionName: 'setSequencerUptimeFeed', args: [BASE.sequencerFeed, 3600], chain });
    if ((await pub.waitForTransactionReceipt({ hash: h, timeout: 180_000 })).status !== 'success') fail('setSequencerUptimeFeed reverted');
    log('oracle    L2 sequencer uptime feed set (1 h grace)');
  } else log(`oracle    the owner ${roles.owner} must call setSequencerUptimeFeed(${BASE.sequencerFeed}, 3600)`);

  // 5. verify
  const verified = await verifyDeploy(pub, checkout as any, s, creditLine, roles.owner, ownerIsDeployer);
  const bad = verified.filter((v) => !v.ok);
  log(`verified  ${verified.length - bad.length}/${verified.length} arguments, wires and code checks`);
  if (bad.length) fail('verification failed: ' + bad.map((b) => `${b.check} = ${b.value}`).join('; '));

  // cost: every deployer transaction since the start, priced at Base's live gas price and Chainlink's ETH/USD
  const endBlock: bigint = await pub.getBlockNumber();
  let gasUsed = 0n, paidWei = 0n, txs = 0;
  for (let b = startBlock + 1n; b <= endBlock; b++) {
    const block = await pub.getBlock({ blockNumber: b, includeTransactions: true });
    for (const tx of block.transactions as any[]) {
      if (String(tx.from).toLowerCase() !== deployer.address.toLowerCase()) continue;
      const r = await pub.getTransactionReceipt({ hash: tx.hash });
      gasUsed += r.gasUsed; paidWei += r.gasUsed * r.effectiveGasPrice; txs++;
    }
  }
  const gasPrice: bigint = await mainnet.getGasPrice();
  const costWei = BROADCAST ? paidWei : gasUsed * gasPrice;
  const fund = (gasUsed * gasPrice * 15n) / 10n;
  const px = await ethUsd(mainnet);
  const usd = (wei: bigint) => (Number(formatEther(wei)) * px.usd).toFixed(2);
  log(`cost      ${txs} transactions, ${gasUsed} gas = ${formatEther(costWei)} ETH ($${usd(costWei)} at ETH/USD ${px.usd.toFixed(2)}); fund ${formatEther(fund)} ETH ($${usd(fund)}) with a 1.5x margin`);

  const contracts = contractTable(checkout as any, s, creditLine);
  const date = new Date().toISOString();
  const gas = { transactions: txs, gasUsed, gasPriceWei: gasPrice, costWei, fundWei: fund, ethUsd: px.usd, costUsd: usd(costWei), fundUsd: usd(fund) };
  // The two files hosted.ts reads, in the shapes deploy-base.ts and deploy-fork.sh write.
  const serverFiles = (root: string) => {
    mkdirSync(resolve(root, 'deployments'), { recursive: true });
    writeFileSync(resolve(root, 'deployments/8453.json'), jsonBigints({ ...checkout, deployer: deployer.address, postman: deployer.address, rpcUrl: BROADCAST ? UPSTREAM : RPC, explorer: BASE_EXPLORER }) + '\n');
    writeFileSync(resolve(root, 'deployments/8453-stocks.json'), jsonBigints({
      network: BROADCAST ? 'base-mainnet' : 'base-mainnet-fork-rehearsal', chainId: 8453, deployBlock: Number(startBlock) + 1,
      oracle: s.oracle, vault: s.vault, gateway: s.gateway, credit: s.credit, liquidity: s.liquidity, dutchAuction: s.dutchAuction,
      reputation: s.reputation, borrow: s.borrow, creditLens: s.creditLens, protect: s.protect, gifts: s.gifts, pots: s.pots, umaArbiter: s.umaArbiter,
      depositVaults: s.depositVaults, swapRouter: s.swapRouter, creditLine, aqua: BASE.aqua, usdc: BASE.usdc, weth: BASE.weth,
      owner: roles.owner, underwriter: roles.underwriter, forwarder: roles.forwarder, worldIdSigner: roles.worldIdSigner,
    }) + '\n');
  };
  mkdirSync('deployments', { recursive: true });
  if (REHEARSE) {
    // The ask is written only once the hosted server has booted on what was deployed.
    await serverCheck(RPC, serverFiles, { checkout: checkout.checkout as Address, protect: s.protect, gateway: s.gateway, creditLine });
    writeFileSync('deployments/8453-rehearsal.json', jsonBigints({ network: 'base-mainnet-fork-rehearsal', chainId: 8453, date, forkBlock: startBlock, deployer: deployer.address, realKey: !!rawKey, roles, contracts, verified, gas }) + '\n');
    writeFileSync('docs/MAINNET-ASK.md', ask({ date, startBlock, txs, gasUsed, gasPrice, costWei, fund, px: px.usd, usd, verified: verified.length, contracts }));
    log('wrote deployments/8453-rehearsal.json and docs/MAINNET-ASK.md');
    // The e2e on what was just deployed (fork only: throwaway wallets, a real holder's USDC, clock moves).
    const e2e = await rehearsalE2e(RPC, { protect: s.protect, gifts: s.gifts, pots: s.pots, oracle: s.oracle, liquidity: s.liquidity, usdc: BASE.usdc });
    for (const x of e2e) log(`e2e       ${x.ok ? 'ok ' : 'BAD'} ${x.step}: ${x.detail}`);
    // The sweep step, exercised on the fork: the leftover goes to a throwaway address unless NOREN_BASE_SWEEP_TO is set.
    const to = sweepTarget() ?? privateKeyToAccount(generatePrivateKey()).address;
    const swept = await sweep(pub, wallet, chain, to);
    log(`sweep     ${swept.detail}`);
    mkdirSync('docs/proof', { recursive: true });
    writeFileSync('docs/proof/mainnet-dryrun.json', jsonBigints({
      kind: 'Base mainnet fork dry run of pnpm deploy:mainnet (the exact mainnet code path) plus the e2e on the fresh deployment',
      date, upstream: UPSTREAM.replace(/\/\/[^@/]*@/, '//'), forkBlock: startBlock, deployer: deployer.address, realKey: !!rawKey, roles,
      contracts, checks: { passed: verified.length, of: verified.length }, gas, server: 'hosted.ts booted on the deployment files; /config and the NorenProtect index matched',
      e2e, sweep: swept, seconds: Math.round((Date.now() - t0) / 1000),
    }) + '\n');
    log('wrote docs/proof/mainnet-dryrun.json');
  } else {
    serverFiles('.');
    writeFileSync('deployments/8453-record.json', jsonBigints({ network: 'base-mainnet', chainId: 8453, date, deployBlock: startBlock + 1n, deployer: deployer.address, roles, contracts, verified, gas, explorer: BASE_EXPLORER }) + '\n');
    const rows = Object.entries(contracts).map(([n, a]) => `| ${n} | [\`${a}\`](${BASE_EXPLORER}/address/${a}) |`).join('\n');
    writeFileSync('docs/DEPLOYMENT-MAINNET.md', `# Noren on Base mainnet\n\nDeployed ${date.slice(0, 10)} from \`${deployer.address}\` (${txs} transactions, ${formatEther(costWei)} ETH). ${verified.length}/${verified.length} on-chain checks passed.\n\n| Contract | Address |\n|---|---|\n${rows}\n`);
    log('wrote deployments/8453.json and 8453-stocks.json (what the hosted server reads), 8453-record.json and docs/DEPLOYMENT-MAINNET.md');
    const to = sweepTarget();
    const swept = to ? await sweep(pub, wallet, chain, to) : { to: null, detail: `no sweep: set NOREN_BASE_SWEEP_TO to move the deployer's leftover ETH off this Mac's key` };
    log(`sweep     ${swept.detail}`);
    mkdirSync('docs/proof', { recursive: true });
    writeFileSync('docs/proof/mainnet.json', jsonBigints({ network: 'base-mainnet', chainId: 8453, date, deployBlock: startBlock + 1n, deployer: deployer.address, roles, contracts, checks: { passed: verified.length, of: verified.length }, gas, sweep: swept, explorer: BASE_EXPLORER }) + '\n');
    fillReadme(contracts);
    log('wrote docs/proof/mainnet.json and filled the README deployment table');
  }
}

/** Where the deployer's leftover ETH goes: NOREN_BASE_SWEEP_TO, else the owner when the owner isn't the deployer. */
function sweepTarget(): Address | null {
  const v = process.env.NOREN_BASE_SWEEP_TO;
  if (v !== undefined && v !== '' && !isAddress(v)) fail('NOREN_BASE_SWEEP_TO is not an address');
  if (v) return v as Address;
  return roles.owner.toLowerCase() !== deployer.address.toLowerCase() ? roles.owner : null;
}

/** Sends the deployer's balance, less a reserve for this transfer's L2 and L1 fees, to `to`. */
async function sweep(pub: any, wallet: any, chain: any, to: Address) {
  const balance: bigint = await pub.getBalance({ address: deployer.address });
  const gasPrice: bigint = await pub.getGasPrice();
  const reserve = 21_000n * gasPrice * 3n + 2_000_000_000_000n; // L2 gas with margin + up to 0.000002 ETH of L1 data fee
  if (balance <= reserve) return { to, sentWei: 0n, detail: `nothing to sweep (${formatEther(balance)} ETH left, under the ${formatEther(reserve)} ETH reserve)` };
  const value = balance - reserve;
  const before: bigint = await pub.getBalance({ address: to });
  const hash = await wallet.sendTransaction({ to, value, chain });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== 'success') fail(`sweep reverted: ${hash}`);
  const got = (await pub.getBalance({ address: to })) - before;
  if (got !== value) fail(`sweep: ${to} received ${got}, expected ${value}`);
  return { to, sentWei: value, tx: hash, detail: `${formatEther(value)} ETH swept to ${to} (${hash})` };
}

/** Puts the mainnet address, with its Basescan link, into the README deployment table. */
function fillReadme(contracts: Record<string, Address>) {
  const file = resolve('README.md');
  let md = readFileSync(file, 'utf8');
  for (const [name, addr] of Object.entries(contracts)) {
    md = md.replace(`| ${name} | pending: needs a funded deployer |`, `| ${name} | [\`${addr}\`](${BASE_EXPLORER}/address/${addr}) |`);
  }
  writeFileSync(file, md);
}

function freePort(): Promise<number> {
  return new Promise((ok, bad) => { const s = createNetServer(); s.once('error', bad); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
}

/** Boots the hosted merchant server on the rehearsal's deployment files (fork-only throwaway keys) and checks what it serves. */
async function serverCheck(rpc: string, write: (root: string) => void, want: { checkout: Address; protect: Address; gateway: Address; creditLine: Address }) {
  const root = resolve('.rehearsal');
  rmSync(root, { recursive: true, force: true });
  write(root);
  // A port the OS says is free (8797 can be taken, e.g. by Docker), unless NOREN_REHEARSAL_SERVER_PORT names one.
  const port = process.env.NOREN_REHEARSAL_SERVER_PORT ? Number(process.env.NOREN_REHEARSAL_SERVER_PORT) : await freePort();
  const server = spawn(process.execPath, ['--import', 'tsx', resolve('packages/server/src/hosted.ts')], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NOREN_RPC_URL: rpc, PORT: String(port), HOST: '127.0.0.1', NOREN_DATA_DIR: resolve(root, 'data'), NOREN_ASP_URL: 'http://127.0.0.1:9/asp',
      NOREN_MERCHANT_KEY: generatePrivateKey(), NOREN_MERCHANT_TOKEN: generatePrivateKey().slice(2, 34), NOREN_RELAYER_KEY: generatePrivateKey(), NOREN_STORE_FUNDER_KEY: generatePrivateKey() },
  });
  let logs = '';
  server.stdout?.on('data', (d) => (logs += d)); server.stderr?.on('data', (d) => (logs += d));
  mkdirSync(resolve(root, 'data'), { recursive: true });
  try {
    const get = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).json() as Promise<any>;
    for (let i = 0; i < 90 && !/hosted merchant server ready/.test(logs); i++) { if (server.exitCode !== null) break; await new Promise((r) => setTimeout(r, 1000)); }
    if (!/hosted merchant server ready/.test(logs)) fail(`the hosted server did not start on the rehearsal deployment: ${logs.split('\n').filter(Boolean).slice(-3).join(' | ')}`);
    const cfg = await get('/config');
    const eq = (a: unknown, b: unknown) => String(a).toLowerCase() === String(b).toLowerCase();
    if (cfg.chainId !== 8453 || !eq(cfg.deployment?.checkout, want.checkout)) fail(`/config serves checkout ${cfg.deployment?.checkout}, expected ${want.checkout}`);
    if (!eq(cfg.credit?.protect, want.protect) || !eq(cfg.credit?.gateway, want.gateway) || !eq(cfg.credit?.creditLine, want.creditLine)) fail('/config serves other stock contracts than the rehearsal deployed');
    let st: any = {};
    for (let i = 0; i < 60 && !st.ready; i++) { st = await get('/protect/status').catch(() => ({})); if (!st.ready) await new Promise((r) => setTimeout(r, 1000)); }
    if (!st.ready) fail(`the NorenProtect index did not finish: ${JSON.stringify(st)}`);
    log(`server    hosted.ts booted on the rehearsal's deployments/8453.json + 8453-stocks.json: /config serves NorenCheckout, NorenProtect, NorenGateway and NorenCreditLine as deployed; the NorenProtect index is ready at block ${st.block}`);
  } finally {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  }
}

function ask(a: { date: string; startBlock: bigint; txs: number; gasUsed: bigint; gasPrice: bigint; costWei: bigint; fund: bigint; px: number; usd: (w: bigint) => string; verified: number; contracts: Record<string, Address> }) {
  return `# Noren on Base mainnet: the ask

Measured by \`pnpm deploy:mainnet:rehearse\` on ${a.date.slice(0, 10)}: the exact mainnet code path (scripts/deploy-mainnet.ts) on a fresh
fork of Base mainnet at block ${a.startBlock}, from ${rawKey ? 'the real deployer key' : "Anvil's published #0 (no NOREN_DEPLOYER_KEY set yet)"}.
All ${a.verified} on-chain argument, wire and code checks passed, and the hosted merchant server (packages/server/src/hosted.ts)
booted on the deployment files the run wrote, served the deployed contracts from /config and finished its NorenProtect index.

## Cost
- **${a.txs} transactions, ${a.gasUsed} gas.**
- At Base's gas price today (${formatEther(a.gasPrice * 1_000_000_000n)} gwei): **${formatEther(a.costWei)} ETH, about $${a.usd(a.costWei)}** (Chainlink ETH/USD ${a.px.toFixed(2)}).
- **Fund the deployer with ${formatEther(a.fund)} ETH (about $${a.usd(a.fund)})**, a 1.5x margin for gas moving.

## What Nick provides
In \`.env.base-deployer\` (gitignored, never printed):
- \`NOREN_DEPLOYER_KEY\`: a new key for the deployer, funded with the ETH above on Base.
- \`NOREN_BASE_UNDERWRITER\`: the address that signs credit approvals (the underwriter service's key).
- \`NOREN_BASE_FORWARDER\`: the Chainlink CRE forwarder on Base that reports into NorenCreditLine.
- \`NOREN_BASE_WORLD_ID_SIGNER\`: the address of the World ID attester key.
- Optional \`NOREN_BASE_OWNER\`: a Safe to own the contracts (default: the deployer).

## The command
\`\`\`bash
pnpm deploy:mainnet:rehearse                                  # again, from the funded key (no spend)
NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet           # Base mainnet, real ETH
\`\`\`
It refuses to run without the approval flag, a rehearsal from the same deployer in the last 24 hours, a balance that
covers the measured cost, and real role addresses (the fork stand-ins are rejected).

## What is live afterwards
- **Pay with USDC and privately:** NorenCheckout and the USDC privacy pool, for any merchant that registers.
- **Buyer protection:** NorenProtect with UMA's Optimistic Oracle as the neutral arbiter (24 h liveness), 48 h merchant
  reply, 72 h ruling.
- **Gifts:** time-lock (Aave V3 interest), market-lock, group stockings and Secret Santa (NorenGifts).
- **The credit contracts:** NorenCredit, NorenBorrow, NorenCreditLine, the Earn vaults.

Not live until each is funded, a separate decision with real USDC:
- **Pay with stocks and market-lock gifts** need a maker's USDC behind the Aqua strategies (SeedMakers).
- **Credit and pay later** need USDC in the lender vault.
- **A merchant's refund bond** comes from that merchant.
- The deploy writes the two files the hosted server reads (deployments/8453.json and 8453-stocks.json); the server, the
  ASP postman and the underwriter then run as in docs/DEPLOY-BASE.md, and the web app builds with \`VITE_NOREN_MAINNET=1\`.

## Contracts (rehearsal addresses; mainnet addresses are written to deployments/8453.json)
${Object.entries(a.contracts).map(([n, x]) => `- ${n}: \`${x}\``).join('\n')}
`;
}

main().then(() => { stop(); process.exit(0); }).catch((e) => { console.error(`${REHEARSE ? 'REHEARSAL' : 'MAINNET DEPLOY'} FAILED:`, e?.shortMessage ?? e?.message ?? e); stop(); process.exit(1); });
