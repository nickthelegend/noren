// MIT
// The hosted Noren merchant server: one Base RPC (Base mainnet, or a Base fork node the operator runs for a demo) with
// the privacy checkout (deployments/<chain>.json) and the stock contracts (deployments/<chain>-stocks.json) on it.
// No dev endpoints. The stock faucet is enabled only when the RPC is the named fork node (NOREN_BASE_FORK_RPC). Every key
// is a hot key that exists only in the server's .env; see docs/DEPLOY-BASE.md.
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, http, type Address, type Hex } from 'viem';
import { BASE_CHAIN_ID, BASE_RPC } from '@noren/core';
import { readDeployment } from '@noren/core/node';
import { createMerchantServer, type CreditOptions } from './server.ts';

const env = (name: string) => { const v = process.env[name]?.trim(); if (!v) throw new Error(`Setup required: ${name} is not set`); return v; };
const key = (name: string) => { const v = env(name); if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new Error(`Setup required: ${name} must be a 32-byte hex key`); return v as Hex; };

const rpcUrl = process.env.NOREN_RPC_URL ?? BASE_RPC;
const deployment = await readDeployment(Number(process.env.NOREN_CHAIN_ID ?? BASE_CHAIN_ID));
const chain = await createPublicClient({ transport: http(rpcUrl) }).getChainId();
if (chain !== deployment.chainId) throw new Error(`NOREN_RPC_URL reports chain ${chain}, expected ${deployment.chainId}`);
const fork = !!process.env.NOREN_BASE_FORK_RPC && process.env.NOREN_BASE_FORK_RPC === rpcUrl;

let credit: CreditOptions | undefined;
const stocksFile = process.env.NOREN_STOCKS_DEPLOYMENT ?? `deployments/${deployment.chainId}-stocks.json`;
if (existsSync(stocksFile)) {
  const d = JSON.parse(readFileSync(stocksFile, 'utf8'));
  const pub: Record<string, unknown> = {
    stocksFromBlock: String(d.deployBlock), stocksChainId: deployment.chainId, network: fork ? 'base-fork' : 'base-mainnet',
    creditLens: d.creditLens ?? null, reputation: d.reputation ?? null, borrow: d.borrow ?? null, depositVaults: d.depositVaults ?? [], aquaLiquidity: d.liquidity ?? null,
    dutchAuction: d.dutchAuction ?? null, aqua: d.aqua ?? null, creditContract: d.credit, gateway: d.gateway, vault: d.vault, stockOracle: d.oracle, creditLine: d.creditLine ?? null,
    protect: d.protect ?? null, gifts: d.gifts ?? null, pots: d.pots ?? null, umaArbiter: d.umaArbiter ?? null,
  };
  credit = { liquidity: d.liquidity as Address | undefined, creditLine: d.creditLine as Address | undefined, stocksRpc: rpcUrl, gateway: d.gateway as Address, stocksFromBlock: BigInt(d.deployBlock), public: pub };
  console.log(`Stocks on Base: NorenGateway ${d.gateway}, NorenCredit ${d.credit}, NorenVault ${d.vault}`);
} else console.log(`Setup required: ${stocksFile} not found; stock and credit features answer Setup required`);

const mounts: ((req: any, res: any) => Promise<boolean>)[] = [];
// Reclaim (zkTLS) answers "Setup required" until RECLAIM_APP_ID / RECLAIM_APP_SECRET are set.
try {
  const { createReclaimHandler } = await import('./reclaim.ts');
  mounts.push(createReclaimHandler({ env: process.env, storeFile: (process.env.NOREN_DATA_DIR ?? '/data') + '/reclaim-proofs.json' }) as any);
} catch (e: any) { console.error(`Reclaim routes not mounted: ${String(e?.message ?? e).slice(0, 200)}`); }

const server = createMerchantServer({
  deployment, rpcUrl,
  merchantKey: key('NOREN_MERCHANT_KEY'), merchantToken: env('NOREN_MERCHANT_TOKEN'),
  dataFile: (process.env.NOREN_DATA_DIR ?? '/data') + '/invoices.json',
  privateRelay: { relayerKey: key('NOREN_RELAYER_KEY') },
  credit, mounts,
  hosted: {
    aspUrl: env('NOREN_ASP_URL'),
    stocksRpcPublic: process.env.NOREN_RPC_URL_PUBLIC,
    storeFunderKey: key('NOREN_STORE_FUNDER_KEY'),
    storeGasWei: BigInt(process.env.NOREN_STORE_GAS_WEI ?? '200000000000000'),
    maxStores: Number(process.env.NOREN_MAX_STORES ?? 25),
    stockFaucet: !!credit && fork,
  },
});
server.listen(Number(process.env.PORT ?? 8790), process.env.HOST ?? '0.0.0.0', () => console.log('Noren hosted merchant server ready'));
