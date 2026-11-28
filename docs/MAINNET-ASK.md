# Noren on Base mainnet: the ask

Measured by `pnpm deploy:mainnet:rehearse` on 2026-11-28: the exact mainnet code path (scripts/deploy-mainnet.ts) on a fresh
fork of Base mainnet at block 63569217, from Anvil's published #0 (no NOREN_DEPLOYER_KEY set yet).
All 53 on-chain argument, wire and code checks passed, and the hosted merchant server (packages/server/src/hosted.ts)
booted on the deployment files the run wrote, served the deployed contracts from /config and finished its NorenProtect index.

## Cost
- **89 transactions, 83054578 gas.**
- At Base's gas price today (0.006 gwei): **0.000498327468 ETH, about $0.82** (Chainlink ETH/USD 1642.06).
- **Fund the deployer with 0.000747491202 ETH (about $1.23)**, a 1.5x margin for gas moving.

## What Nick provides
In `.env.base-deployer` (gitignored, never printed):
- `NOREN_DEPLOYER_KEY`: a new key for the deployer, funded with the ETH above on Base.
- `NOREN_BASE_UNDERWRITER`: the address that signs credit approvals (the underwriter service's key).
- `NOREN_BASE_FORWARDER`: the Chainlink CRE forwarder on Base that reports into NorenCreditLine.
- `NOREN_BASE_WORLD_ID_SIGNER`: the address of the World ID attester key.
- Optional `NOREN_BASE_OWNER`: a Safe to own the contracts (default: the deployer).

## The command
```bash
pnpm deploy:mainnet:rehearse                                  # again, from the funded key (no spend)
NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet           # Base mainnet, real ETH
```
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
  ASP postman and the underwriter then run as in docs/DEPLOY-BASE.md, and the web app builds with `VITE_NOREN_MAINNET=1`.

## Contracts (rehearsal addresses; mainnet addresses are written to deployments/8453.json)
- NorenCheckout: `0xa13dd94aa2e8f58ee1937a039fa5affb8da34122`
- Entrypoint: `0x67cef7b111b3892ebfc335e8861ca6f918767bcb`
- Privacy pool (USDC): `0x7f9c61b6ea4a4c2c361bc4ad14ff0d6e28627d92`
- WithdrawalVerifier: `0x800703a540e944e17305fa8db1473ee5459f4d18`
- CommitmentVerifier: `0xd5e65761db2ce2a84d4a244b1c62c747ac2bd46b`
- NorenAssetOracle: `0x389F19c118D59EA6Bd5f7eb9210E08514897c301`
- NorenVault: `0xC0579cE347320BaAaDa5f3f93eEF2310c72BBfcD`
- NorenGateway: `0xBd999bab2Faa32e71A2aF8BEbb398EeC21E76850`
- NorenCredit: `0x860FBa15E91a5207D9bC8197b324FF139A14eA29`
- Noren SwapVM router: `0x3CDed2316b67199Ec21ddc18230B615af8DeE008`
- NorenLiquidity: `0x72c59d5e5a04451AAed4103c22A68Fdba31e0441`
- NorenDutchAuction: `0x559186A17711042915C56742320BE71330145b67`
- NorenReputation: `0xd6bA7A085746D424860B1fDA4Fdc172Ea6A634c1`
- NorenBorrow: `0x4D3126DfdE026b7A3316F9C32eeF5651cfF20b3F`
- NorenCreditLens: `0x87053e83166B47E0aBfCe4f7d80511c915953c83`
- NorenProtect: `0x625094118a9Fcdb1cdd02ebf5D91eD035A02ab19`
- NorenUmaArbiter: `0x06eaCdD3258a907e18517783Ca880205379dFC99`
- NorenGifts: `0x52eb7206Aee5F73D7e70b3d6d67219fA06bAd86E`
- NorenPotFactory: `0x9b3C874e7a69174604eE2B905aF28c32428a673e`
- NorenCreditLine: `0xf76f9a0c1ca54b3b241ea3d7e22f7bdf839d41d7`
- Earn vault (0x420000…): `0xEac86F94912b9Af64d863f474A49dC83e600BAa0`
- Earn vault (0xb20000…): `0x08585a55CBAFdb809a608a8C29D19FA9359F6e2C`
