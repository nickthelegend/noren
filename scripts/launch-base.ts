// Noren's Base mainnet launch as ONE step for Nick: his funded deployer key, his Base Builder Code and his yes.
//   pnpm launch:base --check                                        # what's missing; sends nothing
//   NOREN_BASE_MAINNET_APPROVED=yes pnpm launch:base                # rehearse -> deploy -> verify -> mainnet web build
// It runs, in order and stopping at the first failure:
//   1. pnpm deploy:mainnet:rehearse   the exact mainnet code path on a fork (no spend)
//   2. pnpm deploy:mainnet            Base mainnet, real ETH (its own gates: approval flag, fresh rehearsal, balance)
//   3. sh scripts/verify-basescan.sh  only when ETHERSCAN_API_KEY is set (otherwise listed as a later step)
//   4. the hosted web app for mainnet with the builder code on every transaction (ERC-8021), when VITE_NOREN_API is set
// Keys and the builder code are read from the environment or the gitignored .env.base-deployer; nothing is printed.
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFiles } from './deploy-base.ts';

const CHECK = process.argv.includes('--check');
loadEnvFiles();
const env = process.env;
const missing: string[] = [];
const later: string[] = [];
if (!/^0x[0-9a-fA-F]{64}$/.test(env.NOREN_DEPLOYER_KEY ?? '')) missing.push('NOREN_DEPLOYER_KEY: the funded Base deployer (sh scripts/new-base-deployer.sh makes one and prints the address to fund)');
const code = env.VITE_NOREN_BUILDER_CODE?.trim() ?? '';
if (!code) missing.push('VITE_NOREN_BUILDER_CODE: Noren\'s Base Builder Code (Base Dashboard -> Settings -> Builder Code)');
else if (!/^[\x21-\x7e]+$/.test(code) || code.includes(',') || code.length > 32) missing.push('VITE_NOREN_BUILDER_CODE: printable ASCII, no commas, at most 32 characters');
if (env.NOREN_BASE_MAINNET_APPROVED !== 'yes') missing.push('NOREN_BASE_MAINNET_APPROVED=yes: Nick\'s go for a deploy that spends real ETH');
if (!env.ETHERSCAN_API_KEY) later.push('ETHERSCAN_API_KEY: Basescan source verification (then sh scripts/verify-basescan.sh)');
if (!env.VITE_NOREN_API) later.push('VITE_NOREN_API: the hosted Noren server URL (then pnpm --dir packages/web build:mainnet)');
if (!env.VITE_NOREN_PAYMASTER_URL) later.push('VITE_NOREN_PAYMASTER_URL: a CDP Paymaster URL, so Base Account transactions are sponsored');

const say = (lines: string[]) => lines.forEach((l) => console.log(`  - ${l}`));
if (missing.length) {
  console.log(`${CHECK ? 'Launch check' : 'BLOCKED'}: Base mainnet needs`);
  say(missing);
}
if (later.length) { console.log('Optional, can follow the deploy:'); say(later); }
if (CHECK) { console.log(missing.length ? 'Not ready: nothing was sent.' : 'Ready: NOREN_BASE_MAINNET_APPROVED=yes pnpm launch:base'); process.exit(missing.length ? 1 : 0); }
if (missing.length) process.exit(1);

const run = (label: string, cmd: string, args: string[], extra: Record<string, string> = {}) => {
  console.log(`\n== ${label}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...extra } });
  if (r.status !== 0) { console.error(`\nLaunch stopped at "${label}" (exit ${r.status}). Nothing after it ran.`); process.exit(r.status ?? 1); }
};
run('1/4 rehearsal on a fork of Base mainnet (no spend)', 'pnpm', ['-s', 'deploy:mainnet:rehearse']);
run('2/4 deploy to Base mainnet (real ETH)', 'pnpm', ['-s', 'deploy:mainnet']);
if (env.ETHERSCAN_API_KEY) run('3/4 verify sources on Basescan', 'sh', ['scripts/verify-basescan.sh']);
else console.log('\n== 3/4 Basescan verification: skipped (no ETHERSCAN_API_KEY)');
if (env.VITE_NOREN_API) run('4/4 build the mainnet web app with the builder code', 'pnpm', ['--dir', 'packages/web', 'build:mainnet'], { VITE_NOREN_BUILDER_CODE: code });
else console.log('\n== 4/4 mainnet web build: skipped (no VITE_NOREN_API)');
console.log(`\nLaunched. Proof: docs/proof/mainnet.json${existsSync(resolve('docs/proof/mainnet.json')) ? '' : ' (missing: check the deploy output)'}; the README deployment table is filled.`);
