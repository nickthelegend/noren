// The on-chain checks every Noren deploy runs before it is called done: the fork dry run (deploy-all.ts), the mainnet
// rehearsal and the mainnet deploy itself (deploy-mainnet.ts). Every constructor argument and cross-contract wire is
// read back from the chain and compared with what it must be; every contract must have code.
import { parseAbi, stringToHex, type Address, type Hex } from 'viem';
import { BASE_USDC } from '@noren/core';

/** The real Base mainnet contracts Noren builds on. */
export const BASE = {
  usdc: BASE_USDC as Address,
  weth: '0x4200000000000000000000000000000000000006' as Address,
  aqua: '0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a' as Address,
  aave: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address,
  umaOov3: '0x2aBf1Bd76655de80eDB3086114315Eec75AF500c' as Address,
  sequencerFeed: '0xBCF85224fc0756B9Fa45aA7892530B47e10b6433' as Address,
  /** Chainlink ETH / USD on Base (8 decimals): prices the deploy in dollars. */
  ethUsdFeed: '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70' as Address,
};

/** The stock contracts as Deploy.s.sol logs them (NOREN_BASE_*). */
export interface StockContracts {
  oracle: Address; vault: Address; gateway: Address; credit: Address; swapRouter: Address; liquidity: Address;
  dutchAuction: Address; reputation: Address; borrow: Address; creditLens: Address; protect: Address; umaArbiter: Address;
  gifts: Address; pots: Address; depositVaults: { asset: Address; vault: Address }[]; forwarder: Address;
}
export interface CheckoutContracts { checkout: Address; entrypoint: Address; pool: Address; withdrawalVerifier: Address; commitmentVerifier: Address }
export type Check = { check: string; value: string; ok: boolean };

/** Parses Deploy.s.sol's console output into addresses (the same lines deploy-fork.sh reads). */
export function parseStockDeploy(out: string, forwarder: Address): StockContracts {
  const pick = (name: string) => {
    const m = [...out.matchAll(new RegExp(`${name}\\s+(0x[0-9a-fA-F]{40})`, 'g'))].at(-1);
    if (!m) throw new Error(`Deploy.s.sol did not log ${name}`);
    return m[1] as Address;
  };
  const depositVaults = [...out.matchAll(/NOREN_BASE_DEPOSIT_VAULT\s+(0x[0-9a-fA-F]{40})\s+(0x[0-9a-fA-F]{40})/g)].map((m) => ({ asset: m[1] as Address, vault: m[2] as Address }));
  return {
    oracle: pick('NOREN_BASE_ORACLE'), vault: pick('NOREN_BASE_VAULT'), gateway: pick('NOREN_BASE_GATEWAY'), credit: pick('NOREN_BASE_CREDIT'),
    swapRouter: pick('NOREN_BASE_SWAPVM_ROUTER'), liquidity: pick('NOREN_BASE_LIQUIDITY'), dutchAuction: pick('NOREN_BASE_DUTCH_AUCTION'),
    reputation: pick('NOREN_BASE_REPUTATION'), borrow: pick('NOREN_BASE_BORROW'), creditLens: pick('NOREN_BASE_CREDIT_LENS'),
    protect: pick('NOREN_BASE_PROTECT'), umaArbiter: pick('NOREN_BASE_UMA_ARBITER'), gifts: pick('NOREN_BASE_GIFTS'), pots: pick('NOREN_BASE_POTS'), depositVaults, forwarder,
  };
}

export function contractTable(c: CheckoutContracts, s: StockContracts, creditLine: Address): Record<string, Address> {
  const contracts: Record<string, Address> = {
    NorenCheckout: c.checkout, Entrypoint: c.entrypoint, 'Privacy pool (USDC)': c.pool, WithdrawalVerifier: c.withdrawalVerifier, CommitmentVerifier: c.commitmentVerifier,
    NorenAssetOracle: s.oracle, NorenVault: s.vault, NorenGateway: s.gateway, NorenCredit: s.credit, 'Noren SwapVM router': s.swapRouter, NorenLiquidity: s.liquidity,
    NorenDutchAuction: s.dutchAuction, NorenReputation: s.reputation, NorenBorrow: s.borrow, NorenCreditLens: s.creditLens, NorenProtect: s.protect, NorenUmaArbiter: s.umaArbiter, NorenGifts: s.gifts, NorenPotFactory: s.pots, NorenCreditLine: creditLine,
  };
  for (const v of s.depositVaults) contracts[`Earn vault (${v.asset.slice(0, 8)}…)`] = v.vault;
  return contracts;
}

/** Reads every argument, wire and code check from the chain. `owner` owns NorenCreditLine; `sequencerFeedSet` says whether the oracle's feed was set in this run. */
export async function verifyDeploy(pub: any, c: CheckoutContracts, s: StockContracts, creditLine: Address, owner: Address, sequencerFeedSet = true): Promise<Check[]> {
  const read = (address: Address, fn: string, out = 'address', args: unknown[] = []) =>
    pub.readContract({ address, abi: parseAbi([`function ${fn}(${args.map(() => 'address').join(',')}) view returns (${out})`]), functionName: fn, args });
  const eq = (a: unknown, b: unknown) => String(a).toLowerCase() === String(b).toLowerCase();
  const checks: [string, () => Promise<unknown>, unknown][] = [
    ['NorenCheckout.entrypoint', () => read(c.checkout, 'entrypoint'), c.entrypoint],
    ['NorenCheckout.pool', () => read(c.checkout, 'pool'), c.pool],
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
    ['NorenPotFactory.usdc', () => read(s.pots, 'usdc'), BASE.usdc],
    ['NorenUmaArbiter.protect', () => read(s.umaArbiter, 'protect'), s.protect],
    ['NorenUmaArbiter.oo', () => read(s.umaArbiter, 'oo'), BASE.umaOov3],
    ['NorenUmaArbiter.currency', () => read(s.umaArbiter, 'currency'), BASE.usdc],
    ['NorenUmaArbiter.liveness (s)', () => read(s.umaArbiter, 'liveness', 'uint64'), 86_400n],
    ['NorenUmaArbiter.identifier', () => read(s.umaArbiter, 'identifier', 'bytes32'), stringToHex('ASSERT_TRUTH2', { size: 32 })],
    ['NorenProtect.RESPOND_WINDOW (s)', () => read(s.protect, 'RESPOND_WINDOW', 'uint64'), 172_800n],
    ['NorenProtect.RULE_WINDOW (s)', () => read(s.protect, 'RULE_WINDOW', 'uint64'), 259_200n],
    ['NorenCreditLine.usdc', () => read(creditLine, 'usdc'), BASE.usdc],
    ['NorenCreditLine.forwarder', () => read(creditLine, 'forwarder'), s.forwarder],
    ['NorenCreditLine.owner', () => read(creditLine, 'owner'), owner],
  ];
  if (sequencerFeedSet) checks.push(['NorenAssetOracle.sequencerUptimeFeed', () => read(s.oracle, 'sequencerUptimeFeed'), BASE.sequencerFeed]);
  const out: Check[] = [];
  for (const [label, get, want] of checks) { const got = await get(); out.push({ check: label, value: String(got), ok: eq(got, want) }); }
  for (const [name, address] of Object.entries(contractTable(c, s, creditLine))) {
    const code: Hex = await pub.getCode({ address });
    out.push({ check: `${name} has code`, value: `${(code?.length ?? 2) / 2 - 1} bytes`, ok: !!code && code.length > 2 });
  }
  return out;
}

/** ETH / USD from Chainlink on Base mainnet (read-only). */
export async function ethUsd(mainnet: any): Promise<{ usd: number; updatedAt: number }> {
  const [, answer, , updatedAt] = await mainnet.readContract({ address: BASE.ethUsdFeed, abi: parseAbi(['function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)']), functionName: 'latestRoundData' });
  return { usd: Number(answer) / 1e8, updatedAt: Number(updatedAt) };
}
