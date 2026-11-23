import type { Address } from 'viem'

/** Base mainnet. Stocks are Coinbase tokenized stocks (B20 Asset precompiles, 8 decimals) from
 *  https://api.coinbase.com/v1/tokenized-stocks; prices are Chainlink's tokenized-equity feeds on Base. */
export const CHAIN_ID = 8453
export const BASE_RPC = 'https://mainnet.base.org'
export const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address
export const WETH = '0x4200000000000000000000000000000000000006' as Address
export const NATIVE_ETH = '0x0000000000000000000000000000000000000000' as Address
export const STOCKS = {
  NVDA: '0xb20000000000000000000078ee7ce2fE4908108C',
  TSLA: '0xb2000000000000000000001e800a7f5189430cD0',
  AAPL: '0xb200000000000000000000C2e324d24d7eEcd1fb',
  GOOGL: '0xb2000000000000000000002D0BA3164cc74f58B7',
  META: '0xb2000000000000000000008bC8786B856E61707C',
  MSFT: '0xB200000000000000000000Ab99cFa739E253872B',
  AMZN: '0xb200000000000000000000d9192b6B456483C2E8',
  MSTR: '0xb2000000000000000000004884b426556b92883d',
} as const satisfies Record<string, Address>
/** The real Chainlink feeds (NorenAssetOracle reads each stock through a NorenRiskFeed over these). */
export const FEEDS = {
  NVDA: '0x04689a41629776563E6822F76f2e57D148d28513',
  TSLA: '0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4',
  AAPL: '0x787f13dEa48Db0897CbCDD985de77809D837F988',
  GOOGL: '0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2',
  META: '0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D',
  MSFT: '0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c',
  AMZN: '0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295',
  MSTR: '0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a',
  ETH: '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70',
  USDC: '0x7e860098F58bBFC8648a4311b374B1D669a2bc6B',
} as const satisfies Record<string, Address>
export interface NorenAddresses {
  oracle: Address
  vault: Address
  gateway: Address
  credit: Address
  usdc: Address
  weth: Address
  /** NorenLiquidity (Aqua maker registry and SwapVM routing). */
  liquidity?: Address
  /** NorenAquaSwapVMRouter: SwapVM v1.0.2 AquaSwapVMRouter + NorenOraclePeg, redeployed on Base. */
  swapRouter?: Address
  /** Official 1inch Aqua registry. */
  aqua?: Address
  /** NorenDutchAuction: partial Dutch-auction liquidations (needs the router with NorenDutchDecay, opcode 35). */
  dutchAuction?: Address
  /** NorenCreditLens: maxCreditLimit (collateral x tier LTV) and live share-line yield. */
  creditLens?: Address
  /** NorenProtect: buyer protection (escrow or bond, 48 h merchant reply, 72 h arbiter). */
  protect?: Address
  /** NorenGifts: time-lock gifts (Aave interest on USDC) and Secret Santa circles. */
  gifts?: Address
  /** NorenReputation: tiers, private attestations (attestationsOf). */
  reputation?: Address
  deployBlock?: number
  chainId?: number
  rpcUrl?: string
}
