// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaseFork} from './BaseFork.sol';
import {NorenAssetOracle} from '../src/NorenAssetOracle.sol';
import {IAggregatorV3} from '../src/interfaces/IAggregatorV3.sol';
import {IB20Asset} from '../src/interfaces/IB20Asset.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

contract NorenAssetOracleTest is BaseFork {
  function test_liveFeedsPriceEveryConfiguredAsset() public view {
    address[] memory list = oracle.assets();
    assertEq(list.length, 10);
    for (uint256 i; i < list.length; ++i) {
      (address feed,,,,,) = oracle.assetConfig(list[i]);
      (, int256 answer,, uint256 updatedAt,) = IAggregatorV3(feed).latestRoundData();
      uint8 dec = IAggregatorV3(feed).decimals();
      NorenAssetOracle.Price memory p = oracle.price(list[i]);
      assertEq(p.usd8, uint256(answer) * 1e8 / 10 ** dec, 'normalised to 8 decimals from live decimals()');
      assertEq(p.updatedAt, updatedAt);
      assertGt(p.usd8, 0);
    }
  }

  function test_usdcPriceWithinPegBand() public view {
    uint256 p = oracle.usdcPrice();
    assertGt(p, 0.98e8);
    assertLt(p, 1.02e8);
  }

  /// @dev The Coinbase feed is the total-return value of one raw token (price x multiplier), so the
  /// oracle values raw x answer: applying the B20 multiplier again would count reinvested dividends twice.
  function test_stockValueIsRawTimesTotalReturnFeed() public view {
    uint256 price8 = oracle.price(BM.NVDA).usd8;
    assertEq(oracle.valueUsd8(BM.NVDA, 10e8), 10 * price8, 'value = raw x feed');
    assertEq(oracle.valueUsd8(BM.NVDA, 12_345_678), 12_345_678 * price8 / 1e8, '8-decimal raw amounts');
    assertGt(IB20Asset(BM.NVDA).multiplier(), 1e18, 'the token still carries its share multiplier');
    assertEq(oracle.sharesPerToken(BM.NVDA), IB20Asset(BM.NVDA).multiplier());
    assertEq(oracle.sharesPerToken(BM.WETH), 1e18);
  }

  function test_priceShockChangesCollateralValue() public {
    uint256 before = oracle.valueUsd8(BM.NVDA, 1e8);
    uint256 r = _priceShock(BM.NVDA, FEED_INTC);
    assertApproxEqAbs(oracle.valueUsd8(BM.NVDA, 1e8), before * r / 10_000, before / 10_000 + 1);
  }

  function test_assetForUsd8RoundsUpWithSpread() public view {
    uint256 usd8 = 100e8;
    (uint256 amt, NorenAssetOracle.Price memory p) = oracle.assetForUsd8(BM.WETH, usd8, 30);
    assertGe(oracle.valueUsd8(BM.WETH, amt), usd8 * 10_030 / 10_000 - 1);
    assertEq(p.marketClosed, false, 'ETH trades 24/7');
  }

  function test_staleEthPriceReverts() public {
    (,,, uint256 updatedAt,) = IAggregatorV3(BM.FEED_ETH).latestRoundData();
    vm.warp(updatedAt + BM.MAX_AGE_OPEN + 1);
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.StalePrice.selector, BM.WETH, updatedAt, uint256(BM.MAX_AGE_OPEN)));
    oracle.price(BM.WETH);
  }

  function test_weekendAllowsStaleStockButNotEth() public {
    // A Sunday 12:00 UTC (inside the closed window) chosen from the TSLA round itself, not from the fork's wall clock:
    // the first Sunday noon that is past the open-market limit, so the case holds whatever the feed's age at fork time.
    // The closed window that follows the TSLA round, at the first hour where the round is past the open-market
    // limit but inside the closed-market one (a fork cut during a weekend lands in the current weekend).
    (,,, uint256 tslaUpdated,) = IAggregatorV3(BM.FEED_TSLA).latestRoundData();
    uint256 ts = tslaUpdated + BM.MAX_AGE_OPEN + 1 hours;
    if (ts < block.timestamp) ts = block.timestamp;
    while (!oracle.marketClosed(ts)) ts += 1 hours;
    // From some fork blocks (e.g. Monday before 07:00 UTC, just after a round) no closed-window hour has the round
    // both past the open-market limit and inside the closed-market one before the next weekend: nothing to test then.
    if (ts - tslaUpdated >= BM.MAX_AGE_CLOSED_STOCK) { vm.skip(true); return; }
    vm.warp(ts);
    assertTrue(oracle.marketClosed(block.timestamp));
    NorenAssetOracle.Price memory p = oracle.price(BM.TSLA);
    assertTrue(p.marketClosed);
    assertGt(block.timestamp - p.updatedAt, BM.MAX_AGE_OPEN, 'older than the open-market limit');
    (,,, uint256 ethUpdated,) = IAggregatorV3(BM.FEED_ETH).latestRoundData();
    if (block.timestamp - ethUpdated > BM.MAX_AGE_OPEN) {
      vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.StalePrice.selector, BM.WETH, ethUpdated, uint256(BM.MAX_AGE_OPEN)));
      oracle.price(BM.WETH);
    }
  }

  function test_stockStaleOnceMarketReopens() public {
    // Monday 07:00 UTC: market open again, a Friday price is too old.
    vm.warp(_nextAt(1, 7));
    assertFalse(oracle.marketClosed(block.timestamp));
    (,,, uint256 updatedAt,) = IAggregatorV3(BM.FEED_TSLA).latestRoundData();
    // A fork cut on Monday morning has a round from that morning: it is still fresh at 07:00, nothing to test then.
    if (block.timestamp - updatedAt <= BM.MAX_AGE_OPEN) { vm.skip(true); return; }
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.StalePrice.selector, BM.TSLA, updatedAt, uint256(BM.MAX_AGE_OPEN)));
    oracle.price(BM.TSLA);
  }

  function test_closedWindowCalendar() public view {
    // 2026-11-07 Saturday, 2026-11-08 Sunday, 2026-11-09 Monday, 2026-11-06 Friday (UTC)
    assertTrue(oracle.marketClosed(1794052800)); // Sat 12:00
    assertTrue(oracle.marketClosed(1794139200)); // Sun 12:00
    assertTrue(oracle.marketClosed(1794189600)); // Mon 02:00
    assertFalse(oracle.marketClosed(1794211200)); // Mon 08:00
    assertFalse(oracle.marketClosed(1793966400)); // Fri 12:00
  }

  function test_holidayClosesMarket() public {
    uint256 today = block.timestamp / 1 days;
    vm.prank(owner);
    oracle.setHoliday(today, true);
    assertTrue(oracle.marketClosed(block.timestamp));
    assertTrue(oracle.price(BM.NVDA).marketClosed);
  }

  function test_closedMarketHaircutOnNewRisk() public {
    if (!oracle.marketClosed(block.timestamp)) vm.warp(_nextAt(6, 1)); // Saturday 01:00 UTC (or now, if the fork is in a closed window)
    uint256 v = oracle.valueUsd8(BM.NVDA, 1e8);
    assertEq(oracle.riskValueUsd8(BM.NVDA, 1e8), v * (10_000 - oracle.closedHaircutBps()) / 10_000);
    assertEq(oracle.riskValueUsd8(BM.WETH, 1e18), oracle.valueUsd8(BM.WETH, 1e18), 'no haircut for 24/7 assets');
  }

  function test_usdcDepegGuard() public {
    vm.prank(owner);
    oracle.setRiskParams(0, 500); // zero tolerance: the live 0.9999x USDC price is outside the band
    uint256 live = oracle.price(BM.USDC).usd8;
    if (live != 1e8) {
      vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.UsdcDepeg.selector, live));
      oracle.usdcPrice();
    }
  }

  function test_unsupportedAssetReverts() public {
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.AssetNotSupported.selector, address(0xBEEF)));
    oracle.price(address(0xBEEF));
  }

  /// @notice Audit RH-C-4: disabling an asset stops new risk (isSupported) but keeps it priced, so
  /// positions already holding it can still be valued and liquidated.
  function test_Audit_RHC4_disabledAssetStillPricedButNotAccepted() public {
    uint256 before = oracle.price(BM.MSTR).usd8;
    vm.prank(owner);
    oracle.disableAsset(BM.MSTR);
    assertFalse(oracle.isSupported(BM.MSTR), 'no new risk in a disabled asset');
    assertEq(oracle.price(BM.MSTR).usd8, before, 'still priced for existing positions');
  }

  /// @notice Audit RH-C-5: with Base's real L2 Sequencer Uptime feed set, prices pass while it reports up
  /// past the grace period. A "down" reading can't be produced on a fork, so the real ETH/USD feed stands
  /// in for one (any non-zero answer = down).
  function test_Audit_RHC5_sequencerUpPassesAndDownBlocksPrices() public {
    vm.prank(owner);
    oracle.setSequencerUptimeFeed(BM.SEQUENCER_UPTIME, 1 hours);
    assertGt(oracle.price(BM.NVDA).usd8, 0, 'sequencer up for longer than the grace period');
    vm.expectRevert();
    oracle.setSequencerUptimeFeed(BM.FEED_ETH, 1 hours); // owner only
    vm.prank(owner);
    oracle.setSequencerUptimeFeed(BM.FEED_ETH, 1 hours);
    vm.expectRevert(NorenAssetOracle.SequencerDown.selector);
    oracle.price(BM.NVDA);
    vm.expectRevert(NorenAssetOracle.SequencerDown.selector);
    oracle.usdcPrice();
    vm.prank(owner);
    oracle.setSequencerUptimeFeed(address(0), 0);
    assertGt(oracle.price(BM.USDC).usd8, 0, 'unset = not checked');
  }

  function test_badConfigRejected() public {
    vm.startPrank(owner);
    vm.expectRevert(NorenAssetOracle.BadConfig.selector);
    oracle.setAsset(BM.TSLA, BM.FEED_TSLA, 2 days, 1 days, true, true); // closed < open
    vm.expectRevert(); // not a feed
    oracle.setAsset(BM.TSLA, BM.USDC, 1 days, 1 days, true, true);
    vm.stopPrank();
    vm.expectRevert();
    oracle.setAsset(BM.TSLA, BM.FEED_TSLA, 1 days, 3 days, true, true); // not owner
  }

  /// @dev The issuer's real blocklist (B20 policy 5). The pause branch reads isPaused(TRANSFER) on the live
  /// token; its PAUSE_ROLE holder isn't discoverable from logs, so a paused stock can't be produced on a fork.
  function test_checkTransferableReportsBlocklist() public {
    oracle.checkTransferable(BM.NVDA, customer, address(vault));
    _block(customer);
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.AccountBlocked.selector, BM.NVDA, customer));
    oracle.checkTransferable(BM.NVDA, customer, address(vault));
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.AccountBlocked.selector, BM.NVDA, customer));
    oracle.checkTransferable(BM.NVDA, merchant, customer);
    oracle.checkTransferable(BM.WETH, customer, merchant); // not a B20 stock: no policy check
  }
}
