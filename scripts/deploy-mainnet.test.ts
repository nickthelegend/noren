// The mainnet deploy's gates. Every case runs the real script with a controlled environment (no env files) and must
// stop with its reason before anything is sent: none of these environments can reach a broadcast.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { generatePrivateKey } from 'viem/accounts';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const ANVIL0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const REAL_LOOKING = { NOREN_BASE_UNDERWRITER: '0x1111111111111111111111111111111111111111', NOREN_BASE_FORWARDER: '0x2222222222222222222222222222222222222222', NOREN_BASE_WORLD_ID_SIGNER: '0x3333333333333333333333333333333333333333' };

function run(env: Record<string, string>, ...args: string[]) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NOREN_')));
  const r = spawnSync('npx', ['tsx', 'scripts/deploy-mainnet.ts', ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000,
    // NOREN_ENV_FILE=/dev/null and a cwd without .env files: only what the test passes is set.
    env: { ...clean, NOREN_ENV_FILE: '/dev/null', NOREN_BASE_MAINNET_RPC: 'https://mainnet.base.org', ...env },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('pnpm deploy:mainnet refuses before sending anything', () => {
  it('asks for a mode', () => {
    expect(run({}).out).toMatch(/Usage: pnpm deploy:mainnet:rehearse/);
  });
  it('without a deployer key', () => {
    const r = run({ NOREN_BASE_MAINNET_APPROVED: 'yes', ...REAL_LOOKING }, '--broadcast');
    expect(r.status).not.toBe(0);
    expect(r.out).toMatch(/Setup required: NOREN_DEPLOYER_KEY/);
  });
  it('without Nick\'s approval flag', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), ...REAL_LOOKING }, '--broadcast');
    expect(r.out).toMatch(/BLOCKED: a Base mainnet deploy spends real ETH and needs Nick's approval/);
  });
  it('without the three role addresses: they default to the deployer, and the next gate (the rehearsal) still stops it', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), NOREN_BASE_MAINNET_APPROVED: 'yes' }, '--broadcast');
    expect(r.status).not.toBe(0);
    expect(r.out).not.toMatch(/Setup required: NOREN_BASE_UNDERWRITER/);
    expect(r.out).toMatch(/rehearse/i);
    expect(r.out).not.toMatch(/checkout {2}|wrote deployments\/8453\.json/);
  });
  it('with a fork stand-in as a role', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), NOREN_BASE_MAINNET_APPROVED: 'yes', ...REAL_LOOKING, NOREN_BASE_FORWARDER: '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f' }, '--broadcast');
    expect(r.out).toMatch(/forwarder is a published fork stand-in/);
  });
  it('with Anvil\'s published key', () => {
    const r = run({ NOREN_DEPLOYER_KEY: ANVIL0, NOREN_BASE_MAINNET_APPROVED: 'yes', ...REAL_LOOKING }, '--broadcast');
    expect(r.out).toMatch(/Anvil's published key; it can never deploy to mainnet/);
  });
  it('without a rehearsal from the same deployer', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), NOREN_BASE_MAINNET_APPROVED: 'yes', ...REAL_LOOKING }, '--broadcast');
    expect(r.out).toMatch(/rehearse/i);
    expect(r.out).not.toMatch(/checkout {2}|wrote deployments\/8453\.json/);
  });
}, 120_000);
