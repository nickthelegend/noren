// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {NorenAssetOracle} from '../src/NorenAssetOracle.sol';
import {NorenRiskFeed} from '../src/NorenRiskFeed.sol';
import {IAggregatorV3} from '../src/interfaces/IAggregatorV3.sol';

/// @notice Base mainnet (chain 8453) addresses, verified over RPC on 2026-11-22.
/// Stocks are Coinbase tokenized stocks: B20 Asset tokens (Base's native token precompile, 8 decimals),
/// listed by https://api.coinbase.com/v1/tokenized-stocks. A B20 token has no EVM bytecode (its code is the
/// single byte 0xef), so stock Foundry cannot run it; forks and tests use Base's Foundry build (base-anvil,
/// base-forge), which runs the B20 precompiles against forked state.
library BaseMainnet {
  uint256 internal constant CHAIN_ID = 8453;

  address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
  address internal constant WETH = 0x4200000000000000000000000000000000000006;
  address internal constant NVDA = 0xb20000000000000000000078ee7ce2fE4908108C; // NVDAc
  address internal constant TSLA = 0xb2000000000000000000001e800a7f5189430cD0; // TSLAc
  address internal constant AAPL = 0xb200000000000000000000C2e324d24d7eEcd1fb; // AAPLc
  address internal constant GOOGL = 0xb2000000000000000000002D0BA3164cc74f58B7; // GOOGLc
  address internal constant META = 0xb2000000000000000000008bC8786B856E61707C; // METAc
  address internal constant MSFT = 0xB200000000000000000000Ab99cFa739E253872B; // MSFTc
  address internal constant AMZN = 0xb200000000000000000000d9192b6B456483C2E8; // AMZNc
  address internal constant MSTR = 0xb2000000000000000000004884b426556b92883d; // MSTRc

  /// @dev Chainlink tokenized-equity feeds for Coinbase stocks ("Coinbase NVDA" etc., us_equities_24/5,
  /// 8 decimals). The answer is the total-return value of one token (share price x the token's multiplier),
  /// so a raw token amount is valued as amount x answer with no further multiplier.
  address internal constant FEED_NVDA = 0x04689a41629776563E6822F76f2e57D148d28513;
  address internal constant FEED_TSLA = 0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4;
  address internal constant FEED_AAPL = 0x787f13dEa48Db0897CbCDD985de77809D837F988;
  address internal constant FEED_GOOGL = 0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2;
  address internal constant FEED_META = 0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D;
  address internal constant FEED_MSFT = 0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c;
  address internal constant FEED_AMZN = 0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295;
  address internal constant FEED_MSTR = 0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a;
  address internal constant FEED_ETH = 0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70; // ETH / USD
  address internal constant FEED_USDC = 0x7e860098F58bBFC8648a4311b374B1D669a2bc6B; // USDC / USD
  /// @dev Chainlink L2 sequencer uptime feed on Base.
  address internal constant SEQUENCER_UPTIME = 0xBCF85224fc0756B9Fa45aA7892530B47e10b6433;

  /// @dev B20 PolicyRegistry precompile. All eight stocks use blocklist policy 5 for sender, receiver and
  /// executor; its admin is impersonated on forks only, to test a blocked account.
  address internal constant POLICY_REGISTRY = 0x8453000000000000000000000000000000000002;
  address internal constant STOCK_POLICY_ADMIN = 0xEC0F05C174e54FBf0Fe16ad930a8AFEbCe612812;
  /// @dev Fork funding sources (real holders, impersonated on forks only; never deal()).
  /// Uniswap v4 PoolManager on Base: the largest holder of USDC and WETH.
  /// @dev Aave V3 Pool on Base (USDC reserve, aBasUSDC 0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB), checked 2026-11-23.
  /// @dev UMA Optimistic Oracle V3 on Base (USDC whitelisted as bond, min 500 USDC; ASSERT_TRUTH2 supported), checked 2026-11-23.
  address internal constant UMA_OOV3 = 0x2aBf1Bd76655de80eDB3086114315Eec75AF500c;
  address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
  address internal constant POOL_MANAGER = 0x498581fF718922c3f8e6A244956aF099B2652b2b;
  /// @dev A contract that holds hundreds of each of the eight Coinbase stocks (found from Transfer logs).
  address internal constant STOCK_HOLDER = 0x51C72848c68a965f66FA7a88855F9f7784502a7F;

  /// @dev Aerodrome v2 volatile NVDAc/USDC pool (real; about $0.01 of liquidity on Nov 22 2026).
  address internal constant AERODROME_NVDA_USDC = 0x2e39A9018330c8784956998185D23D9dB503d1F7;

  /// @dev Official 1inch deployments on Base (same addresses as every chain in github.com/1inch/aqua).
  address internal constant AQUA = 0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a;
  address internal constant SWAPVM_ROUTER = 0x111111338c5091E8440b67B168bAe16a668AC0De;
  /// @dev Build artifact of the modified router (packages/aqua/swapvm-ext, LicenseRef-Degensoft-SwapVM-1.1),
  /// deployed from bytecode so Noren's MIT contracts never compile SwapVM source.
  string internal constant NOREN_ROUTER_ARTIFACT =
    '../../aqua/swapvm-ext/out/NorenAquaSwapVMRouter.sol/NorenAquaSwapVMRouter.json';
  string internal constant NOREN_ROUTER_NAME = 'Noren SwapVM';
  string internal constant NOREN_ROUTER_VERSION = '1.0.2-noren.1';

  /// @dev Chainlink heartbeat is 86 400 s; allow one extra hour. The 24/5 stock feeds hold the last
  /// value while US markets are closed, so they get three days inside the weekend/holiday window.
  uint32 internal constant MAX_AGE_OPEN = 86_400 + 3_600;
  uint32 internal constant MAX_AGE_CLOSED_STOCK = 3 days;

  function stocks() internal pure returns (address[8] memory) {
    return [NVDA, TSLA, AAPL, GOOGL, META, MSFT, AMZN, MSTR];
  }

  /// @dev The real holder a fork moves `token` from.
  function holderOf(address token) internal pure returns (address) {
    return token == USDC || token == WETH ? POOL_MANAGER : STOCK_HOLDER;
  }

  /// @notice Configures the ten assets. Each stock is read through its own NorenRiskFeed (owned by
  /// `riskOwner`) over the real Chainlink feed, so the oracle and the Aqua makers see one price.
  function configureOracle(NorenAssetOracle o, address riskOwner) internal {
    o.setAsset(USDC, FEED_USDC, MAX_AGE_OPEN, MAX_AGE_OPEN, false, false);
    o.setAsset(WETH, FEED_ETH, MAX_AGE_OPEN, MAX_AGE_OPEN, false, false);
    address[8] memory s = stocks();
    address[8] memory f = [FEED_NVDA, FEED_TSLA, FEED_AAPL, FEED_GOOGL, FEED_META, FEED_MSFT, FEED_AMZN, FEED_MSTR];
    for (uint256 i; i < s.length; ++i) {
      NorenRiskFeed rf = new NorenRiskFeed(IAggregatorV3(f[i]), riskOwner);
      o.setAsset(s[i], address(rf), MAX_AGE_OPEN, MAX_AGE_CLOSED_STOCK, true, true);
    }
  }
}
