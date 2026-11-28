/**
 * `pnpm dev:all`: everything Noren needs, locally, in one command, on ONE chain: a fork of Base mainnet (base-anvil).
 *   - The privacy checkout: Privacy Pools + NorenCheckout + ASP postman (8788) + merchant server (8790)   [startStack]
 *   - Stocks: NorenAssetOracle (Chainlink tokenized-equity feeds), NorenGateway (pay with Coinbase stocks), NorenVault,
 *     NorenCredit (credit against stocks, Pay in 3), 1inch Aqua makers, NorenDutchAuction, Earn vaults, NorenBorrow,
 *     NorenReputation (packages/stocks), on real Coinbase tokenized stocks
 *   - NorenCreditLine (packages/credit-line): the line merchants are paid from (Pay later, Pay later privately)
 *   - The credit relay (scripts/dev-credit-relay.ts) between NorenCredit and NorenCreditLine, the underwriter (8791)
 *   - Aubelle, the demo shop (8780)
 * A missing piece is reported as "Setup required" and the rest still starts; nothing is faked in its place.
 */
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Address } from 'viem';
import type { CreditOptions } from '../packages/server/src/server.ts';
import { onStop, PORTS, run, startStack, type BaseContext } from './stack.ts';
import { CREDIT_RELAYER, deployCreditLine, deployStocks, forkLoanMilestone, seedLiquidityMakers, type StocksDeployment } from './dev-stocks.ts';
import { startCreditRelay } from './dev-credit-relay.ts';
import { startSelfRepayFills } from './dev-selfrepay.ts';

// Keys (Reclaim, Privy) from the worktree's .env, else the main checkout's. Loaded before any service starts; never printed.
for (const f of ['.env', mainCheckoutEnv()]) if (f && existsSync(f)) { process.loadEnvFile(f); break; }

const has = (p: string) => existsSync(resolve(p));
const UNDERWRITER_PORT = Number(process.env.NOREN_UNDERWRITER_PORT ?? 8791);

/** Starts a package's HTTP server in this process and registers it for shutdown. */
async function listen(server: import('node:http').Server, port: number) {
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', ok); });
  onStop(() => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()); }));
  return `http://127.0.0.1:${port}`;
}

run(async () => {
  const missing: string[] = [];
  let stocks: StocksDeployment | undefined;
  let relay: ReturnType<typeof startCreditRelay> | undefined;
  let creditLine: Address | undefined, creditLineBlock: bigint | undefined;

  const stack = await startStack({
    mounts: async (base) => {
      // Reclaim (zkTLS): prove one off-chain fact to raise the credit limit. Without RECLAIM_* it answers "Setup required".
      const { createReclaimHandler, missingReclaimEnv } = await import('../packages/server/src/reclaim.ts');
      const reclaimGaps = missingReclaimEnv(process.env);
      if (reclaimGaps.length) missing.push(`Reclaim: ${reclaimGaps.join(', ')} (Nick creates the app at dev.reclaimprotocol.org; docs/RECLAIM.md)`);
      const onchain = stocks?.reputation ? { rpcUrl: base.rpcUrl, reputation: stocks.reputation } : undefined;
      const reclaim = createReclaimHandler({ env: process.env, storeFile: resolve('data/reclaim-proofs.json'), onchain });
      const att = await import('../packages/server/src/attestations.ts');
      const attestations = att.createAttestationHandler({ target: onchain && stocks ? { ...onchain, credit: stocks.credit, borrow: stocks.borrow, fromBlock: BigInt(stocks.deployBlock) } : undefined, storeFile: resolve('data/attestations.json') });
      return [reclaim, attestations];
    },
    credit: async (base: BaseContext): Promise<CreditOptions> => {
      const pub: Record<string, unknown> = { stocksChainId: base.deployment.chainId };
      if (!has('packages/stocks/contracts/script/Deploy.s.sol')) { missing.push('packages/stocks: the stock contracts are missing'); return { public: pub }; }
      try {
        stocks = deployStocks(base.rpcUrl);
        console.log(`Stocks on the Base fork: NorenGateway ${stocks.gateway}, NorenCredit ${stocks.credit}, NorenVault ${stocks.vault}, NorenAssetOracle ${stocks.oracle}`);
        for (const m of await seedLiquidityMakers(base.rpcUrl, stocks).catch((e) => [`Setup required: couldn't seed the extra Aqua makers (${e.message})`])) console.log(`Aqua (fork): ${m}`);
        await forkLoanMilestone(base.rpcUrl, stocks).then(() => console.log('NorenBorrow (fork): a repaid loan counts as a reputation milestone after 15 min')).catch((e) => missing.push(`NorenBorrow fork params: ${e.message}`));
        onStop(startSelfRepayFills(base.rpcUrl, { borrow: stocks.borrow!, liquidity: stocks.liquidity!, demoMaker: stocks.demoMaker!, depositVaults: stocks.depositVaults ?? [], deployBlock: stocks.deployBlock }).stop);
        // Base makes a block every 2 s; an idle Anvil fork makes none, so block.timestamp (and every eth_call or gas
        // estimate) freezes at the last transaction. An empty block every 2 s keeps fork time moving like Base.
        const blockTicker = setInterval(() => { fetch(base.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'evm_mine', params: [] }) }).catch(() => {}); }, 2000);
        onStop(() => clearInterval(blockTicker));
      } catch (e: any) { missing.push(`Stock contracts: ${String(e.message).slice(0, 400)}`); return { public: pub }; }
      if (has('packages/credit-line/src/NorenCreditLine.sol')) {
        try {
          const c = await deployCreditLine(base); creditLine = c.creditLine; creditLineBlock = c.deployBlock;
          console.log(`NorenCreditLine on the Base fork: ${c.creditLine} (pool ${Number(c.poolUsdc) / 1e6} USDC, real USDC moved from a real holder)`);
          relay = startCreditRelay({ rpcUrl: base.rpcUrl, credit: stocks.credit, creditLine: c.creditLine, relayer: CREDIT_RELAYER, fromBlock: BigInt(stocks.deployBlock) });
          onStop(relay.stop);
          console.log(`Credit relay: NorenCredit <-> NorenCreditLine reports from ${CREDIT_RELAYER} (Anvil #8, the forwarder of both on the fork)`);
        } catch (e: any) { missing.push(`NorenCreditLine: ${e.message}`); }
      } else missing.push('packages/credit-line (NorenCreditLine) is missing');
      try {
        Object.assign(process.env, { NOREN_BASE_CREDIT: stocks.credit, NOREN_BASE_RPC: base.rpcUrl, NOREN_BASE_REPUTATION: stocks.reputation ?? '', NOREN_BASE_BORROW: stocks.borrow ?? '', NOREN_BASE_DECISIONS_LOG: resolve('data/underwriter-decisions.jsonl'), NOREN_RECLAIM_STORE: resolve('data/reclaim-proofs.json') });
        const { server } = await import('../packages/stocks/underwriter/src/server.ts' as string);
        pub.underwriterUrl = await listen(server, UNDERWRITER_PORT);
      } catch (e: any) { missing.push(`Underwriter failed to start: ${e.message}`); }
      Object.assign(pub, {
        network: 'base-fork', stocksFromBlock: String(stocks.deployBlock), creditFromBlock: String(creditLineBlock ?? stocks.deployBlock),
        creditLens: stocks.creditLens ?? null, reputation: stocks.reputation ?? null, borrow: stocks.borrow ?? null, depositVaults: stocks.depositVaults ?? [],
        aquaLiquidity: stocks.liquidity ?? null, dutchAuction: stocks.dutchAuction ?? null, aqua: stocks.aqua ?? null, creditContract: stocks.credit,
        gateway: stocks.gateway, vault: stocks.vault, stockOracle: stocks.oracle,
        protect: stocks.protect ?? null, protectDemo: stocks.protectDemo ?? null, gifts: stocks.gifts ?? null, pots: stocks.pots ?? null, umaArbiter: stocks.umaArbiter ?? null,
      });
      return { liquidity: stocks.liquidity, creditLine, fromBlock: creditLineBlock, stocksRpc: base.rpcUrl, gateway: stocks.gateway, stocksFromBlock: BigInt(stocks.deployBlock), bridgeLog: () => relay?.entries() ?? [], public: pub };
    },
  });

  // Aubelle, the demo shop (examples/shop): its own store on this server, its backend + built storefront on :8780.
  if (has('examples/shop/server/index.ts')) {
    try { await startShop(); } catch (e: any) { missing.push(`Demo shop: ${String(e.message).slice(0, 200)}`); }
  }
  for (const m of missing) console.log(`Setup required: ${m}`);
  console.log(`Web: pnpm --filter @noren/web dev  →  http://localhost:${PORTS.web}/#/app`);
  return stack;
});

/** Connects (first run only), builds and starts the demo shop. The store's secret key stays in examples/shop/.env (0600). */
async function startShop() {
  const dir = resolve('examples/shop');
  const server = `http://127.0.0.1:${PORTS.server}`;
  const { spawn } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  if (!existsSync(resolve(dir, 'node_modules'))) execFileSync('pnpm', ['install', '--ignore-workspace', '--prefer-offline'], { cwd: dir, stdio: 'ignore' });
  const env = existsSync(resolve(dir, '.env')) ? readFileSync(resolve(dir, '.env'), 'utf8') : '';
  // Async: the Noren server runs in this process, so a synchronous child calling it would deadlock.
  if (!/^NOREN_SECRET_KEY=/m.test(env) || !env.includes(`NOREN_SERVER=${server}`)) await new Promise<void>((ok, fail) => { const c = spawn('pnpm', ['connect:local'], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'], env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', NOREN_SERVER: server } }); c.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`pnpm connect:local exited ${code}`)))); });
  if (!existsSync(resolve(dir, 'dist/index.html'))) execFileSync('pnpm', ['build'], { cwd: dir, stdio: 'ignore' });
  const shop = spawn('pnpm', ['start'], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'], env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', SHOP_PORT: '8780', NOREN_SERVER: server, NOREN_CHECKOUT_URL: `http://localhost:${process.env.NOREN_WEB_PORT ?? 5190}` } }); // the server URL only; no Noren keys passed on
  onStop(() => { shop.kill('SIGINT'); });
  console.log('Demo shop Aubelle: http://127.0.0.1:8780 (pays through this Noren server)');
}

/** <main checkout>/.env when this is a git worktree (git rev-parse --git-common-dir), else null. */
function mainCheckoutEnv(): string | null {
  try { const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim(); return resolve(common, '..', '.env'); } catch { return null; }
}
