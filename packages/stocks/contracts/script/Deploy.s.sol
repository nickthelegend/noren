// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from 'forge-std/Script.sol';
import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {NorenAssetOracle} from '../src/NorenAssetOracle.sol';
import {NorenVault} from '../src/NorenVault.sol';
import {NorenGateway} from '../src/NorenGateway.sol';
import {NorenCredit} from '../src/NorenCredit.sol';
import {NorenLiquidity} from '../src/NorenLiquidity.sol';
import {NorenDepositVault} from '../src/NorenDepositVault.sol';
import {NorenReputation, INorenCreditHistory} from '../src/NorenReputation.sol';
import {NorenBorrow} from '../src/NorenBorrow.sol';
import {NorenCreditLens} from '../src/NorenCreditLens.sol';
import {NorenProtect} from '../src/NorenProtect.sol';
import {NorenUmaArbiter, IOptimisticOracleV3} from '../src/NorenUmaArbiter.sol';
import {NorenGifts, IAaveV3Pool, IGiftLiquidity} from '../src/NorenGifts.sol';
import {NorenPotFactory} from '../src/NorenPot.sol';
import {INorenReputationLtv} from '../src/NorenCredit.sol';
import {NorenDutchAuction} from '../src/NorenDutchAuction.sol';
import {INorenReceivables} from '../src/interfaces/INorenVault.sol';
import {IAqua, ISwapVMRouter} from '../src/interfaces/IAquaSwapVM.sol';
import {INorenVault} from '../src/interfaces/INorenVault.sol';
import {IWETH} from '../src/interfaces/IWETH.sol';
import {BaseMainnet as BM} from './BaseMainnet.sol';

/// @notice Deploys Noren with CREATE2 (salt "noren-base-v1") so a fork deployment lands on the same
/// addresses every time for the same code and constructor arguments. Also deploys the modified SwapVM
/// router (packages/aqua/swapvm-ext build artifact, LicenseRef-Degensoft-SwapVM-1.1) against the
/// official Aqua registry, NorenLiquidity and NorenDutchAuction, and points the gateway and credit at them.
/// Earn and borrow: NorenReputation, NorenBorrow (a lender-pool module and its receivables source) and
/// one NorenDepositVault per asset (nETH, nNVDA, nTSLA, nAAPL), each with its own Aqua strategy.
/// Env: NOREN_BASE_OWNER, NOREN_BASE_UNDERWRITER, NOREN_BASE_FORWARDER, NOREN_BASE_WORLD_ID_SIGNER,
/// NOREN_BASE_INSTALLMENT_INTERVAL (s), NOREN_BASE_GRACE (s).
contract Deploy is Script {
  bytes32 internal constant SALT = keccak256('noren-base-v1');
  /// @dev Foundry's deterministic CREATE2 deployer (the one `new X{salt: ...}` uses in scripts).
  address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
  address internal constant FORK_WORLD_ID_SIGNER = 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955;

  function run() external {
    require(block.chainid == BM.CHAIN_ID, 'Base mainnet (8453) or a local fork of it only');
    address owner = vm.envAddress('NOREN_BASE_OWNER');
    address underwriter = vm.envAddress('NOREN_BASE_UNDERWRITER');
    address forwarder = vm.envAddress('NOREN_BASE_FORWARDER');
    uint32 interval = uint32(vm.envOr('NOREN_BASE_INSTALLMENT_INTERVAL', uint256(14 days)));
    uint32 grace = uint32(vm.envOr('NOREN_BASE_GRACE', uint256(3 days)));

    // Mainnet (scripts/deploy-mainnet.ts): the key comes from the environment, never the command line.
    // The fork scripts pass --private-key with a published Anvil key instead.
    uint256 deployerKey = vm.envOr('NOREN_DEPLOYER_KEY', uint256(0));
    if (deployerKey != 0) vm.startBroadcast(deployerKey);
    else vm.startBroadcast();
    NorenAssetOracle oracle = new NorenAssetOracle{salt: SALT}(owner, BM.USDC);
    NorenVault vault = new NorenVault{salt: SALT}(owner, IERC20(BM.USDC), oracle);
    NorenGateway gateway =
      new NorenGateway{salt: SALT}(owner, IERC20(BM.USDC), IWETH(BM.WETH), oracle, INorenVault(address(vault)));
    NorenCredit credit = new NorenCredit{salt: SALT}(
      owner,
      IERC20(BM.USDC),
      IWETH(BM.WETH),
      oracle,
      INorenVault(address(vault)),
      gateway,
      underwriter,
      forwarder,
      NorenCredit.Params({
        installmentInterval: interval,
        gracePeriod: grace,
        liquidationThresholdBps: 11_000,
        liquidationBonusBps: 500,
        merchantFeeBps: 300,
        maxLineDuration: 90 days,
        reportSkew: 300
      })
    );
    BM.configureOracle(oracle, owner);
    vault.setModule(address(gateway), true);
    vault.setModule(address(credit), true);
    vault.setCredit(credit);
    gateway.setCredit(address(credit));
    gateway.setSpread(BM.WETH, 30);
    require(BM.AQUA.code.length > 0, 'official Aqua registry missing on this chain');
    ISwapVMRouter router = _deployRouter(owner);
    NorenLiquidity liquidity = new NorenLiquidity{salt: SALT}(owner, IAqua(BM.AQUA), router, oracle);
    gateway.setLiquidity(liquidity, true);
    credit.setLiquidity(liquidity);
    // Partial Dutch-auction liquidations: 0.5% start discount rising to 8% over an hour, keeper takes 25% of the
    // discount, each fill restores health to 1.10 (docs/AQUA.md).
    NorenDutchAuction dutch = new NorenDutchAuction{salt: SALT}(owner, credit, router, 50, 800, 3600, 2500, 11000);
    credit.setDutchAuction(address(dutch));
    address[8] memory stocks = [BM.TSLA, BM.AAPL, BM.NVDA, BM.MSTR, BM.AMZN, BM.MSFT, BM.GOOGL, BM.META];
    for (uint256 i; i < stocks.length; ++i) gateway.setSpread(stocks[i], 50);
    (NorenReputation reputation, NorenBorrow borrow) = _deployEarn(owner, oracle, vault, credit, liquidity);
    // New credit lines are capped at the borrower's on-chain reputation LTV (66 -> 70 -> 75 -> 80%), so the
    // limit rises with recorded attestations. NOREN_BASE_REPUTATION_CAP=0 leaves the attested ratio alone.
    if (vm.envOr('NOREN_BASE_REPUTATION_CAP', uint256(1)) == 1) credit.setReputation(INorenReputationLtv(address(reputation)));
    NorenCreditLens lens = new NorenCreditLens{salt: SALT}(credit);
    // Buyer protection (escrow or merchant bond, 48 h reply, 72 h arbiter); no owner, no admin key.
    NorenProtect protect = new NorenProtect{salt: SALT}();
    // UMA Optimistic Oracle V3 on Base as an arbiter a merchant can name (ASSERT_TRUTH2, USDC bond). Liveness is 24 h:
    // long enough for a buyer to dispute a merchant-side assertion, short enough to settle inside the 72 h ruling window.
    NorenUmaArbiter umaArbiter = new NorenUmaArbiter{salt: SALT}(protect, IOptimisticOracleV3(BM.UMA_OOV3), IERC20(BM.USDC), 24 hours, 'ASSERT_TRUTH2');
    // Gifts: time-lock gifts (USDC earns Aave V3 interest on Base) and Secret Santa circles bought through the Aqua makers.
    NorenGifts gifts = new NorenGifts{salt: SALT}(IERC20(BM.USDC), IAaveV3Pool(BM.AAVE_POOL), IGiftLiquidity(address(liquidity)), oracle);
    // Pots: one NorenPot per group, in USDC; every spend follows the pot's public rules (k-of-n, small-spend limit).
    NorenPotFactory pots = new NorenPotFactory{salt: SALT}(IERC20(BM.USDC));
    vm.stopBroadcast();

    console2.log('NOREN_BASE_ORACLE', address(oracle));
    console2.log('NOREN_BASE_VAULT', address(vault));
    console2.log('NOREN_BASE_GATEWAY', address(gateway));
    console2.log('NOREN_BASE_CREDIT', address(credit));
    console2.log('NOREN_BASE_SWAPVM_ROUTER', address(router));
    console2.log('NOREN_BASE_LIQUIDITY', address(liquidity));
    console2.log('NOREN_BASE_DUTCH_AUCTION', address(dutch));
    console2.log('NOREN_BASE_REPUTATION', address(reputation));
    console2.log('NOREN_BASE_BORROW', address(borrow));
    console2.log('NOREN_BASE_CREDIT_LENS', address(lens));
    console2.log('NOREN_BASE_PROTECT', address(protect));
    console2.log('NOREN_BASE_UMA_ARBITER', address(umaArbiter));
    console2.log('NOREN_BASE_GIFTS', address(gifts));
    console2.log('NOREN_BASE_POTS', address(pots));
    NorenDepositVault[] memory vs = borrow.vaults();
    for (uint256 i; i < vs.length; ++i) console2.log('NOREN_BASE_DEPOSIT_VAULT', vs[i].asset(), address(vs[i]));
  }

  function _deployEarn(address owner, NorenAssetOracle oracle, NorenVault vault, NorenCredit credit, NorenLiquidity liquidity)
    internal
    returns (NorenReputation reputation, NorenBorrow borrow)
  {
    // Unset: Anvil's published account #7, the fork stand-in for the World ID server key (owner can
    // change it with setWorldIdSigner). Set NOREN_BASE_WORLD_ID_SIGNER to the address of NOREN_WORLD_ATTESTER_KEY.
    address worldSigner = vm.envOr('NOREN_BASE_WORLD_ID_SIGNER', FORK_WORLD_ID_SIGNER);
    if (worldSigner == FORK_WORLD_ID_SIGNER) console2.log('NOREN_BASE_WORLD_ID_SIGNER fork default (Anvil #7)', worldSigner);
    reputation = new NorenReputation{salt: SALT}(owner, INorenCreditHistory(address(credit)), worldSigner);
    borrow = new NorenBorrow{salt: SALT}(
      owner, IERC20(BM.USDC), oracle, INorenVault(address(vault)), INorenReceivables(address(credit)), reputation, liquidity
    );
    reputation.setBorrow(borrow);
    // No unsecured starter line on Base: the ETHGlobal build granted it on Arc through a CRE workflow; nothing grants it here.
    reputation.setStarter(0);
    vault.setModule(address(borrow), true);
    vault.setCredit(borrow); // lender-pool NAV = Pay-in-3 receivables + loans
    address[4] memory assets = [BM.WETH, BM.NVDA, BM.TSLA, BM.AAPL];
    string[4] memory sym = ['ETH', 'NVDA', 'TSLA', 'AAPL'];
    for (uint256 i; i < assets.length; ++i) {
      NorenDepositVault v = new NorenDepositVault{salt: SALT}(
        owner,
        IERC20(assets[i]),
        oracle,
        liquidity,
        assets[i] == BM.WETH,
        string.concat('Noren ', sym[i], ' deposit'),
        string.concat('n', sym[i])
      );
      // WETH: bid 25 / ask 40 bps; stocks: bid 40 / ask 60 bps, +300 bps while US markets are closed.
      bool eth = assets[i] == BM.WETH;
      v.shipStrategy(NorenLiquidity.PegTerms(eth ? 25 : 40, eth ? 40 : 60, eth ? 0 : 300, 0, 0, 0));
      v.setHarvester(address(borrow)); // loans repaid by the collateral's realised fees (harvestToRepay)
      borrow.addVault(v);
      // The same shares can back an Arc credit line; their yield repays it (harvestLineToRepay).
      v.setHarvesterAllowed(address(credit), true);
      credit.setShareCollateral(address(v), true);
    }
  }

  /// @dev CREATE2 from the build artifact, so this MIT script never compiles SwapVM source.
  function _deployRouter(address owner) internal returns (ISwapVMRouter router) {
    bytes memory initcode = abi.encodePacked(
      vm.getCode(BM.NOREN_ROUTER_ARTIFACT),
      abi.encode(BM.AQUA, BM.WETH, owner, BM.NOREN_ROUTER_NAME, BM.NOREN_ROUTER_VERSION)
    );
    address predicted = vm.computeCreate2Address(SALT, keccak256(initcode), CREATE2_DEPLOYER);
    if (predicted.code.length == 0) {
      (bool ok,) = CREATE2_DEPLOYER.call(abi.encodePacked(SALT, initcode));
      require(ok && predicted.code.length > 0, 'router deploy failed');
    }
    router = ISwapVMRouter(predicted);
  }
}
