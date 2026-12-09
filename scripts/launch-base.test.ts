// The one-step Base launch refuses before anything runs unless Nick's three inputs are there: a funded deployer key, the
// Builder Code and the approval flag. Every case runs the real script with a controlled environment (no env files).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { generatePrivateKey } from 'viem/accounts';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
function run(env: Record<string, string>, ...args: string[]) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NOREN_') && !k.startsWith('VITE_') && k !== 'ETHERSCAN_API_KEY'));
  const r = spawnSync('npx', ['tsx', 'scripts/launch-base.ts', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60_000, env: { ...clean, NOREN_ENV_FILE: '/dev/null', ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('pnpm launch:base', () => {
  it('--check with nothing set lists all three of Nick\'s inputs and sends nothing', () => {
    const r = run({}, '--check');
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/NOREN_DEPLOYER_KEY/);
    expect(r.out).toMatch(/VITE_NOREN_BUILDER_CODE/);
    expect(r.out).toMatch(/NOREN_BASE_MAINNET_APPROVED=yes/);
    expect(r.out).toMatch(/Not ready: nothing was sent/);
  });
  it('refuses a builder code it cannot encode (ERC-8021)', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), VITE_NOREN_BUILDER_CODE: 'bc_a,b', NOREN_BASE_MAINNET_APPROVED: 'yes' }, '--check');
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/printable ASCII, no commas/);
  });
  it('is ready when the key, the code and the yes are there, and lists the optional follow-ups', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), VITE_NOREN_BUILDER_CODE: 'bc_b7k3p9da', NOREN_BASE_MAINNET_APPROVED: 'yes' }, '--check');
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/Ready: NOREN_BASE_MAINNET_APPROVED=yes pnpm launch:base/);
    expect(r.out).toMatch(/ETHERSCAN_API_KEY/);
  });
  it('without the yes, a real launch stops as BLOCKED before running anything', () => {
    const r = run({ NOREN_DEPLOYER_KEY: generatePrivateKey(), VITE_NOREN_BUILDER_CODE: 'bc_b7k3p9da' });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/^BLOCKED: Base mainnet needs/m);
    expect(r.out).not.toMatch(/== 1\/4/);
  });
}, 120_000);
