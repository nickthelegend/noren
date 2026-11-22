// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from 'forge-std/Vm.sol';
import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {BaseFork} from './BaseFork.sol';
import {NorenAssetOracle} from '../src/NorenAssetOracle.sol';
import {NorenGateway} from '../src/NorenGateway.sol';
import {IAggregatorV3} from '../src/interfaces/IAggregatorV3.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

contract NorenGatewayTest is BaseFork {
  bytes32 internal constant INV = keccak256('inv-1');
  uint128 internal constant AMOUNT = 250e6; // 250 USDC

  function setUp() public override {
    super.setUp();
    _invoice(INV, AMOUNT);
  }

  function test_payWithUsdcGoesStraightToMerchant() public {
    _fund(BM.USDC, customer, AMOUNT);
    vm.startPrank(customer);
    usdc.approve(address(gateway), AMOUNT);
    uint256 paid = gateway.pay(INV, merchant, BM.USDC, AMOUNT);
    vm.stopPrank();
    assertEq(paid, AMOUNT);
    assertEq(usdc.balanceOf(merchant), AMOUNT);
    assertEq(uint8(gateway.invoice(merchant, INV).status), uint8(NorenGateway.Status.Paid));
  }

  function test_payWithUsdcPermit() public {
    _fund(BM.USDC, customer, AMOUNT);
    uint256 deadline = block.timestamp + 10 minutes;
    (uint8 v, bytes32 r, bytes32 s) = _permitSig(customerKey, BM.USDC, address(gateway), AMOUNT, deadline);
    vm.prank(customer);
    gateway.payWithPermit(INV, merchant, BM.USDC, AMOUNT, deadline, v, r, s);
    assertEq(usdc.balanceOf(merchant), AMOUNT);
  }

  function test_payWithStockTokenVaultBuysAtOraclePlusSpread() public {
    _requireMarketOpen();
    (uint256 q, uint256 price8,) = gateway.quote(merchant, INV, BM.NVDA);
    _fund(BM.NVDA, customer, q);
    uint256 vaultIdle = vault.idleUsdc();
    vm.startPrank(customer);
    nvda.approve(address(gateway), q);
    vm.recordLogs();
    uint256 paid = gateway.pay(INV, merchant, BM.NVDA, q);
    vm.stopPrank();
    assertEq(paid, q);
    assertEq(usdc.balanceOf(merchant), AMOUNT, 'merchant receives full invoice in USDC');
    assertEq(nvda.balanceOf(address(vault)), q, 'vault keeps the stock');
    assertEq(vault.idleUsdc(), vaultIdle - AMOUNT);
    // value received >= invoice USD * (1 + 50 bps spread)
    uint256 invoiceUsd8 = oracle.usdcToUsd8(AMOUNT, _ceil());
    assertGe(oracle.valueUsd8(BM.NVDA, q), invoiceUsd8 * 10_050 / 10_000 - 1);
    assertLe(oracle.valueUsd8(BM.NVDA, q), invoiceUsd8 * 10_051 / 10_000);
    assertEq(price8, oracle.price(BM.NVDA).usd8);
    Vm.Log[] memory logs = vm.getRecordedLogs();
    bool seen;
    for (uint256 i; i < logs.length; ++i) {
      if (logs[i].topics[0] == NorenGateway.InvoicePaid.selector) seen = true;
    }
    assertTrue(seen, 'InvoicePaid emitted');
  }

  function test_payWithStockTokenPermit() public {
    (uint256 q,,) = gateway.quote(merchant, INV, BM.TSLA);
    _fund(BM.TSLA, customer, q);
    uint256 deadline = block.timestamp + 10 minutes;
    (uint8 v, bytes32 r, bytes32 s) = _permitSig(customerKey, BM.TSLA, address(gateway), q, deadline);
    vm.prank(customer);
    gateway.payWithPermit(INV, merchant, BM.TSLA, q, deadline, v, r, s);
    assertEq(tsla.balanceOf(address(vault)), q);
  }

  function test_payWithNativeEthRefundsExcess() public {
    (uint256 q,,) = gateway.quote(merchant, INV, address(0));
    vm.deal(customer, 1 ether);
    vm.prank(customer);
    gateway.pay{value: q + 0.01 ether}(INV, merchant, address(0), q + 0.01 ether);
    assertEq(customer.balance, 1 ether - q, 'excess refunded');
    assertEq(weth.balanceOf(address(vault)), q);
    assertEq(usdc.balanceOf(merchant), AMOUNT);
  }

  function test_slippageGuard() public {
    (uint256 q,,) = gateway.quote(merchant, INV, BM.NVDA);
    _fund(BM.NVDA, customer, q);
    vm.startPrank(customer);
    nvda.approve(address(gateway), q);
    vm.expectRevert(abi.encodeWithSelector(NorenGateway.Slippage.selector, q, q - 1));
    gateway.pay(INV, merchant, BM.NVDA, q - 1);
    vm.stopPrank();
  }

  function test_replayPaidInvoiceReverts() public {
    _fund(BM.USDC, customer, 2 * uint256(AMOUNT));
    vm.startPrank(customer);
    usdc.approve(address(gateway), 2 * uint256(AMOUNT));
    gateway.pay(INV, merchant, BM.USDC, AMOUNT);
    vm.expectRevert(abi.encodeWithSelector(NorenGateway.InvoiceNotOpen.selector, NorenGateway.Status.Paid));
    gateway.pay(INV, merchant, BM.USDC, AMOUNT);
    vm.stopPrank();
  }

  function test_expiredInvoiceReverts() public {
    vm.warp(vm.getBlockTimestamp() + 1 days + 1);
    vm.expectRevert();
    gateway.pay(INV, merchant, BM.USDC, AMOUNT);
  }

  function test_cancelledInvoiceReverts() public {
    vm.prank(merchant);
    gateway.cancelInvoice(INV);
    vm.expectRevert(abi.encodeWithSelector(NorenGateway.InvoiceNotOpen.selector, NorenGateway.Status.Cancelled));
    gateway.pay(INV, merchant, BM.USDC, AMOUNT);
  }

  function test_duplicateInvoiceIdRejected() public {
    vm.prank(merchant);
    vm.expectRevert(NorenGateway.InvoiceExists.selector);
    gateway.createInvoice(INV, 1e6, uint64(block.timestamp + 1 hours));
  }

  function test_blockedPayerGetsReadableError() public {
    (uint256 q,,) = gateway.quote(merchant, INV, BM.NVDA);
    _fund(BM.NVDA, customer, q);
    vm.prank(customer);
    nvda.approve(address(gateway), q);
    _block(customer);
    vm.prank(customer);
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.AccountBlocked.selector, BM.NVDA, customer));
    gateway.pay(INV, merchant, BM.NVDA, q);
  }

  /// @dev The receiving side of the B20 policy: if the issuer blocks the vault that would hold the stock,
  /// the payer gets a readable error naming the vault instead of a bare token revert.
  function test_blockedReceivingVaultRejected() public {
    (uint256 q,,) = gateway.quote(merchant, INV, BM.NVDA);
    _fund(BM.NVDA, customer, q);
    vm.prank(customer);
    nvda.approve(address(gateway), q);
    _block(address(vault));
    vm.prank(customer);
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.AccountBlocked.selector, BM.NVDA, address(vault)));
    gateway.pay(INV, merchant, BM.NVDA, q);
  }

  function test_unsupportedAssetRejected() public {
    vm.expectRevert(abi.encodeWithSelector(NorenGateway.AssetNotAccepted.selector, address(0xBEEF)));
    gateway.quote(merchant, INV, address(0xBEEF));
  }

  function test_staleUsdcPriceBlocksPayment() public {
    (,,, uint256 updatedAt,) = IAggregatorV3(BM.FEED_USDC).latestRoundData();
    vm.warp(updatedAt + BM.MAX_AGE_OPEN + 1);
    vm.prank(merchant);
    gateway.createInvoice(keccak256('late'), AMOUNT, uint64(block.timestamp + 1 hours));
    vm.deal(customer, 1 ether);
    vm.prank(customer);
    vm.expectRevert(abi.encodeWithSelector(NorenAssetOracle.StalePrice.selector, BM.USDC, updatedAt, uint256(BM.MAX_AGE_OPEN)));
    gateway.pay{value: 1 ether}(keccak256('late'), merchant, address(0), 1 ether);
  }

  function test_weekendPaymentAddsClosedMarketHaircut() public {
    _requireMarketOpen();
    (uint256 weekday,,) = gateway.quote(merchant, INV, BM.NVDA);
    _allowFrozen247Feeds();
    vm.warp(_nextAt(6, 1)); // Saturday 01:00 UTC
    vm.prank(merchant);
    gateway.createInvoice(keccak256('sat'), AMOUNT, uint64(block.timestamp + 1 hours));
    (uint256 saturday,, bool closed) = gateway.quote(merchant, keccak256('sat'), BM.NVDA);
    assertTrue(closed);
    assertApproxEqRel(saturday, weekday * 10_550 / 10_050, 1e14, 'spread + 5% haircut on the same price');
  }

  function test_onlyCreditCanSettle() public {
    vm.expectRevert(NorenGateway.NotCredit.selector);
    gateway.settleByCredit(merchant, INV, customer);
  }

  function test_ethValueRejectedForTokenPayments() public {
    vm.deal(customer, 1 ether);
    vm.prank(customer);
    vm.expectRevert(NorenGateway.BadValue.selector);
    gateway.pay{value: 1}(INV, merchant, BM.USDC, AMOUNT);
  }

  function _ceil() internal pure returns (Math.Rounding) {
    return Math.Rounding.Ceil;
  }
}

import {Math} from '@oz/utils/math/Math.sol';

contract NorenGatewayUsdcNoFeedTest is BaseFork {
  function test_usdcPaymentDoesNotNeedAFreshFeed() public {
    (,,, uint256 updatedAt,) = IAggregatorV3(BM.FEED_USDC).latestRoundData();
    vm.warp(updatedAt + BM.MAX_AGE_OPEN + 1);
    vm.prank(merchant);
    gateway.createInvoice(keccak256('direct'), 10e6, uint64(vm.getBlockTimestamp() + 1 hours));
    _fund(BM.USDC, customer, 10e6);
    vm.startPrank(customer);
    usdc.approve(address(gateway), 10e6);
    gateway.pay(keccak256('direct'), merchant, BM.USDC, 10e6);
    vm.stopPrank();
    assertEq(usdc.balanceOf(merchant), 10e6);
  }
}
