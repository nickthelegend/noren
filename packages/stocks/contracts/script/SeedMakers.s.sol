// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from 'forge-std/Script.sol';
import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {NorenLiquidity} from '../src/NorenLiquidity.sol';
import {IAqua, ISwapVMRouter} from '../src/interfaces/IAquaSwapVM.sol';
import {BaseMainnet as BM} from './BaseMainnet.sol';

/// @notice Fork demo: the broadcaster (a maker, e.g. a merchant with idle USDC) approves Aqua once and
/// ships one NorenOraclePeg strategy per asset, then registers each with NorenLiquidity.
/// USDC stays in the maker's wallet; Aqua only records virtual balances.
/// Env: NOREN_BASE_LIQUIDITY, NOREN_AQUA_MAKER_USDC (per strategy, 6 decimals, default 10,000 USDC),
/// NOREN_AQUA_MAKER_STOCK (optional, per stock strategy, 8 decimals, default 0): stock the maker can sell from day one,
/// so stock gifts and Secret Santa picks are delivered as stock before any customer has sold stock to the maker.
/// Only stocks the maker's wallet holds that much of get inventory (the rest are logged as skipped); WETH stays USDC-only.
contract SeedMakers is Script {
  function run() external {
    NorenLiquidity liquidity = NorenLiquidity(vm.envAddress('NOREN_BASE_LIQUIDITY'));
    uint256 perStrategy = vm.envOr('NOREN_AQUA_MAKER_USDC', uint256(10_000e6));
    uint256 stockPerStrategy = vm.envOr('NOREN_AQUA_MAKER_STOCK', uint256(0));
    address router = address(liquidity.router());
    // Every Stock Token with a Chainlink feed in NorenAssetOracle, plus WETH: each payable through its own maker.
    address[9] memory assets = [BM.NVDA, BM.TSLA, BM.AAPL, BM.MSTR, BM.MSFT, BM.AMZN, BM.GOOGL, BM.META, BM.WETH];
    uint16[9] memory bids = [uint16(50), 50, 50, 50, 50, 50, 50, 50, 30];
    uint16[9] memory asks = [uint16(80), 80, 80, 80, 80, 80, 80, 80, 50];

    vm.startBroadcast();
    IERC20(BM.USDC).approve(BM.AQUA, type(uint256).max);
    for (uint256 i; i < assets.length; ++i) {
      IERC20(assets[i]).approve(BM.AQUA, type(uint256).max); // lets the strategy resell inventory
      NorenLiquidity.PegTerms memory t = NorenLiquidity.PegTerms({
        bidSpreadBps: bids[i],
        askSpreadBps: asks[i],
        closedExtraBps: assets[i] == BM.WETH ? 0 : 300,
        minPriceUsd8: 0,
        maxPriceUsd8: 0,
        salt: 0
      });
      (ISwapVMRouter.Order memory o, bytes32 h) = liquidity.buildOrder(msg.sender, assets[i], t);
      address[] memory tokens = new address[](2);
      tokens[0] = BM.USDC;
      tokens[1] = assets[i];
      uint256[] memory amounts = new uint256[](2);
      amounts[0] = perStrategy;
      if (stockPerStrategy > 0 && assets[i] != BM.WETH) {
        // Only stocks the maker actually holds get inventory; the rest stay USDC-only (buy side) and are logged.
        if (IERC20(assets[i]).balanceOf(msg.sender) >= stockPerStrategy) amounts[1] = stockPerStrategy;
        else console2.log('NOREN_AQUA_STOCK_SKIPPED (maker holds less than NOREN_AQUA_MAKER_STOCK)', assets[i]);
      }
      IAqua(BM.AQUA).ship(router, abi.encode(o), tokens, amounts);
      liquidity.register(assets[i], t);
      console2.log('NOREN_AQUA_STRATEGY', assets[i], vm.toString(h));
    }
    vm.stopBroadcast();
  }
}
