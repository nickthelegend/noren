// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from 'forge-std/Test.sol';
import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {NorenAssetOracle} from '../src/NorenAssetOracle.sol';
import {NorenRiskFeed} from '../src/NorenRiskFeed.sol';
import {NorenVault} from '../src/NorenVault.sol';
import {NorenGateway} from '../src/NorenGateway.sol';
import {NorenCredit} from '../src/NorenCredit.sol';
import {NorenLiquidity} from '../src/NorenLiquidity.sol';
import {IAqua, ISwapVMRouter} from '../src/interfaces/IAquaSwapVM.sol';
import {INorenVault} from '../src/interfaces/INorenVault.sol';
import {IWETH} from '../src/interfaces/IWETH.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

/// @dev Base's B20 PolicyRegistry admin calls (the stock blocklist is policy 5).
interface IPolicyAdmin {
  function updateBlocklist(uint64 policyId, bool blocked, address[] calldata accounts) external;
  function isAuthorized(uint64 policyId, address account) external view returns (bool);
}

interface IPermitToken {
  function nonces(address) external view returns (uint256);
  function DOMAIN_SEPARATOR() external view returns (bytes32);
  function permit(address, address, uint256, uint256, uint8, bytes32, bytes32) external;
}

/// @notice Shared fixture. Runs only against a fork of Base mainnet (chain 8453) served by Base's Foundry
/// build (base-anvil), which runs the B20 precompiles: real USDC, WETH, Coinbase tokenized stocks and
/// Chainlink feeds. Balances come from impersonating a real holder (the Uniswap v4 PoolManager for USDC
/// and WETH, a real stock holder for the stocks), never from deal() on a token.
abstract contract BaseFork is Test {
  bytes32 internal constant PERMIT_TYPEHASH =
    keccak256('Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)');

  NorenAssetOracle internal oracle;
  NorenVault internal vault;
  NorenGateway internal gateway;
  NorenCredit internal credit;
  /// @dev NorenAquaSwapVMRouter (modified SwapVM) redeployed on the fork against the official Aqua.
  ISwapVMRouter internal swapRouter;
  NorenLiquidity internal liquidity;
  IAqua internal aqua = IAqua(BM.AQUA);

  IERC20 internal usdc = IERC20(BM.USDC);
  IWETH internal weth = IWETH(BM.WETH);
  IERC20 internal nvda = IERC20(BM.NVDA);
  IERC20 internal tsla = IERC20(BM.TSLA);

  address internal owner = makeAddr('owner');
  address internal lp = makeAddr('lp');
  address internal merchant = makeAddr('merchant');
  address internal liquidator = makeAddr('liquidator');
  address internal forwarder = makeAddr('creForwarder');
  address internal customer;
  uint256 internal customerKey;
  address internal underwriter;
  uint256 internal underwriterKey;

  uint32 internal constant INTERVAL = 15 minutes; // production deploy uses 14 days
  uint32 internal constant GRACE = 15 minutes; // production deploy uses 3 days

  function setUp() public virtual {
    require(block.chainid == BM.CHAIN_ID, 'Run against the Base mainnet fork: sh scripts/test-fork.sh');
    (customer, customerKey) = makeAddrAndKey('customer');
    (underwriter, underwriterKey) = makeAddrAndKey('underwriter');

    oracle = new NorenAssetOracle(owner, BM.USDC);
    vault = new NorenVault(owner, usdc, oracle);
    gateway = new NorenGateway(owner, usdc, weth, oracle, INorenVault(address(vault)));
    credit = new NorenCredit(
      owner, usdc, weth, oracle, INorenVault(address(vault)), gateway, underwriter, forwarder, _params(INTERVAL, GRACE)
    );

    require(BM.AQUA.code.length > 0, 'official Aqua registry missing on this fork');
    swapRouter = ISwapVMRouter(
      deployCode(BM.NOREN_ROUTER_ARTIFACT, abi.encode(BM.AQUA, BM.WETH, owner, BM.NOREN_ROUTER_NAME, BM.NOREN_ROUTER_VERSION))
    );
    vm.startPrank(owner);
    BM.configureOracle(oracle, owner);
    liquidity = new NorenLiquidity(owner, aqua, swapRouter, oracle);
    gateway.setLiquidity(liquidity, true);
    credit.setLiquidity(liquidity);
    vault.setModule(address(gateway), true);
    vault.setModule(address(credit), true);
    vault.setCredit(credit);
    gateway.setCredit(address(credit));
    gateway.setSpread(BM.WETH, 30);
    gateway.setSpread(BM.NVDA, 50);
    gateway.setSpread(BM.TSLA, 50);
    gateway.setSpread(BM.AAPL, 50);
    vm.stopPrank();

    _fund(BM.USDC, lp, 200_000e6);
    vm.startPrank(lp);
    usdc.approve(address(vault), type(uint256).max);
    vault.deposit(100_000e6, lp);
    vm.stopPrank();
  }

  /// @dev A maker funds its own wallet with real USDC, approves Aqua once, ships a NorenOraclePeg
  /// strategy to the router and registers it with NorenLiquidity.
  function _shipMaker(address maker, address asset, uint256 usdcAmount, uint16 bidBps, uint16 askBps, uint64 salt)
    internal
    returns (bytes32 strategyHash)
  {
    NorenLiquidity.PegTerms memory t = NorenLiquidity.PegTerms({
      bidSpreadBps: bidBps,
      askSpreadBps: askBps,
      closedExtraBps: 300,
      minPriceUsd8: 0,
      maxPriceUsd8: 0,
      salt: salt
    });
    if (usdc.balanceOf(maker) < usdcAmount) _fund(BM.USDC, maker, usdcAmount - usdc.balanceOf(maker));
    (ISwapVMRouter.Order memory o,) = liquidity.buildOrder(maker, asset, t);
    address[] memory tokens = new address[](2);
    tokens[0] = BM.USDC;
    tokens[1] = asset;
    uint256[] memory amounts = new uint256[](2);
    amounts[0] = usdcAmount;
    vm.startPrank(maker);
    usdc.approve(BM.AQUA, type(uint256).max);
    aqua.ship(address(swapRouter), abi.encode(o), tokens, amounts);
    strategyHash = liquidity.register(asset, t);
    vm.stopPrank();
  }

  function _params(uint32 interval, uint32 grace) internal pure returns (NorenCredit.Params memory) {
    return NorenCredit.Params({
      installmentInterval: interval,
      gracePeriod: grace,
      liquidationThresholdBps: 11_000,
      liquidationBonusBps: 500,
      merchantFeeBps: 300,
      maxLineDuration: 90 days,
      reportSkew: 300
    });
  }

  /// @dev The B20 transfer policy every Coinbase stock on Base uses (sender, receiver and executor).
  uint64 internal constant STOCK_POLICY = 5;
  /// @dev Real Coinbase tokenized-equity feeds on Base used as lower prices by _priceShock (Nov 22 2026:
  /// NVDA 129.82, ANT 87.59, MSTR 79.37, INTC 52.91, CRCL 48.80; TSLA 350.45, GOOGL 269.72, AMZN 250.88).
  address internal constant FEED_ANT = 0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA;
  address internal constant FEED_INTC = 0xAB657C39bac0D5886250D70849e2E3E008F2EECB;
  address internal constant FEED_CRCL = 0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33;

  /// @dev Move real tokens from a real holder on the fork.
  function _fund(address token, address to, uint256 amount) internal {
    vm.prank(BM.holderOf(token));
    IERC20(token).transfer(to, amount);
  }

  function _invoice(bytes32 id, uint128 amount) internal {
    vm.prank(merchant);
    gateway.createInvoice(id, amount, uint64(block.timestamp + 1 days));
  }

  function _attest(address borrower, uint8 tier, uint256 limit, uint16 ratio) internal {
    NorenCredit.Attestation memory a = NorenCredit.Attestation({
      borrower: borrower,
      tier: tier,
      limitUsdc: limit,
      collateralRatioBps: ratio,
      nonce: credit.attestationNonce(borrower),
      expiry: uint64(block.timestamp + 30 days)
    });
    credit.applyAttestation(a, _sign(underwriterKey, a));
  }

  function _sign(uint256 key, NorenCredit.Attestation memory a) internal view returns (bytes memory) {
    (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, credit.hashAttestation(a));
    return abi.encodePacked(r, s, v);
  }

  function _permitSig(uint256 key, address token, address spender, uint256 value, uint256 deadline)
    internal
    view
    returns (uint8 v, bytes32 r, bytes32 s)
  {
    address holder = vm.addr(key);
    bytes32 structHash =
      keccak256(abi.encode(PERMIT_TYPEHASH, holder, spender, value, IPermitToken(token).nonces(holder), deadline));
    bytes32 digest = keccak256(abi.encodePacked('\x19\x01', IPermitToken(token).DOMAIN_SEPARATOR(), structHash));
    return vm.sign(key, digest);
  }

  /// @dev The stocks' real blocklist (B20 policy 5), changed by its real admin, impersonated on the fork.
  function _block(address account) internal {
    _setBlocked(account, true);
  }

  function _unblock(address account) internal {
    _setBlocked(account, false);
  }

  function _setBlocked(address account, bool blocked) internal {
    address[] memory list = new address[](1);
    list[0] = account;
    vm.prank(BM.STOCK_POLICY_ADMIN);
    IPolicyAdmin(BM.POLICY_REGISTRY).updateBlocklist(STOCK_POLICY, blocked, list);
  }

  /// @dev An exact value move on a fork, through the stock's NorenRiskFeed (the owner risk factor that the
  /// oracle and the Aqua makers both read): Chainlink answers are frozen at the fork block and are never
  /// mocked. `factorWad` is absolute (1e18 = the Chainlink price). On Base oracle.multiplier() is always
  /// 1e18, so the Robinhood suite's "multiplier x k" expressions (its Stock Token multiplier-admin path)
  /// carry over unchanged as factors.
  function _setMultiplier(address asset, uint256 factorWad) internal {
    NorenRiskFeed rf = _riskFeed(asset); // read before the prank: vm.prank applies to the next call only
    vm.prank(owner);
    rf.setFactor(factorWad);
  }

  /// @dev Sets `asset`'s factor so `amount` of it is worth `ratioBps` of `debtUsd8` (from a factor of 1e18),
  /// whatever the fork's day: a weekend fork opens positions with more collateral (closed-market haircut).
  function _setValueRatio(address asset, uint256 amount, uint256 debtUsd8, uint256 ratioBps) internal {
    _setMultiplier(asset, 1e18);
    _setMultiplier(asset, debtUsd8 * ratioBps * 1e18 / (10_000 * oracle.valueUsd8(asset, amount)));
  }

  function _riskFeed(address asset) internal view returns (NorenRiskFeed) {
    (address feed,,,,,) = oracle.assetConfig(asset);
    return NorenRiskFeed(feed);
  }

  /// @dev A price move on a fork. Chainlink answers are frozen at the fork block and cannot be moved
  /// without mocking, so a test that needs a lower price re-points the asset (an owner call on the real
  /// oracle) at another real Coinbase tokenized-equity feed with a lower answer. Returns the new / old
  /// price ratio in bps so assertions follow the real prices.
  function _priceShock(address asset, address lowerFeed) internal returns (uint256 ratioBps) {
    uint256 before = oracle.price(asset).usd8;
    (, uint32 ageOpen, uint32 ageClosed, bool marketHours, bool b20,) = oracle.assetConfig(asset);
    vm.prank(owner);
    oracle.setAsset(asset, lowerFeed, ageOpen, ageClosed, marketHours, b20);
    ratioBps = oracle.price(asset).usd8 * 10_000 / before;
    assertLt(ratioBps, 10_000, 'shock feed must price lower');
  }

  /// @dev Next timestamp at `hourUtc` on weekday `dow` (0 = Sunday) strictly after now.
  function _nextAt(uint256 dow, uint256 hourUtc) internal view returns (uint256 ts) {
    uint256 day = block.timestamp / 1 days;
    for (uint256 i; i < 8; ++i) {
      uint256 d = day + i;
      ts = d * 1 days + hourUtc * 1 hours;
      if ((d + 4) % 7 == dow && ts > block.timestamp) return ts;
    }
    revert('no slot');
  }

  /// @dev A fork freezes every feed at the fork block, so a test that jumps days ahead cannot see
  /// the next USDC/ETH heartbeat. Widen only the 24/7 assets' max age (an owner config call on the
  /// real feeds) for tests that exercise the stock-market calendar.
  function _allowFrozen247Feeds() internal {
    vm.startPrank(owner);
    oracle.setAsset(BM.USDC, BM.FEED_USDC, 60 days, 60 days, false, false);
    oracle.setAsset(BM.WETH, BM.FEED_ETH, 60 days, 60 days, false, false);
    vm.stopPrank();
  }

  /// @dev Keep a weekday test inside the open-market window; skip when the fork itself was cut inside the closed window.
  function _requireMarketOpen() internal {
    if (oracle.marketClosed(block.timestamp)) {
      vm.skip(true);
    }
  }
}
