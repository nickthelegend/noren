// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Math} from '@oz/utils/math/Math.sol';
import {BaseFork} from './BaseFork.sol';
import {NorenVault} from '../src/NorenVault.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

contract NorenVaultTest is BaseFork {
  function test_lpDepositAndRedeemAtPar() public view {
    assertEq(vault.totalAssets(), 100_000e6);
    assertEq(vault.convertToAssets(vault.balanceOf(lp)), 100_000e6);
    assertEq(vault.decimals(), 12, 'USDC 6 + 6 decimals of virtual-share offset');
  }

  function test_depositWithUsdcPermit() public {
    _fund(BM.USDC, customer, 1_000e6);
    uint256 deadline = block.timestamp + 1 hours;
    (uint8 v, bytes32 r, bytes32 s) = _permitSig(customerKey, BM.USDC, address(vault), 1_000e6, deadline);
    vm.prank(customer);
    uint256 shares = vault.depositWithPermit(1_000e6, customer, deadline, v, r, s);
    assertGt(shares, 0);
    assertEq(usdc.balanceOf(customer), 0);
  }

  function test_onlyModulesDisburse() public {
    vm.expectRevert(abi.encodeWithSelector(NorenVault.NotModule.selector, address(this)));
    vault.disburse(address(this), 1e6);
  }

  function test_disburseCappedByIdle() public {
    vm.prank(address(gateway));
    vm.expectRevert(abi.encodeWithSelector(NorenVault.InsufficientLiquidity.selector, 100_001e6, 100_000e6));
    vault.disburse(merchant, 100_001e6);
  }

  function test_navCountsStockInventoryAtOraclePrice() public {
    _fund(BM.NVDA, address(vault), 10e8);
    uint256 inv = oracle.usd8ToUsdc(oracle.valueUsd8(BM.NVDA, 10e8), Math.Rounding.Floor);
    assertEq(vault.inventoryUsdc(), inv);
    assertEq(vault.totalAssets(), 100_000e6 + inv);
  }

  function test_withdrawLimitedToIdleUsdc() public {
    // Pay out 60k so only 40k USDC is idle while the rest is stock inventory.
    _fund(BM.NVDA, address(vault), 400e8);
    vm.prank(address(gateway));
    vault.disburse(merchant, 60_000e6);
    assertEq(vault.maxWithdraw(lp), 40_000e6);
    vm.prank(lp);
    vm.expectRevert();
    vault.withdraw(40_001e6, lp, lp);
    vm.prank(lp);
    vault.withdraw(40_000e6, lp, lp);
  }

  function test_buyInventoryAtOraclePlusSpread() public {
    _requireMarketOpen();
    _fund(BM.NVDA, address(vault), 5e8);
    uint256 usd8 = oracle.valueUsd8(BM.NVDA, 2e8);
    uint256 expected = oracle.usd8ToUsdc(Math.mulDiv(usd8, 10_050, 10_000, Math.Rounding.Ceil), Math.Rounding.Ceil);
    _fund(BM.USDC, customer, expected);
    vm.startPrank(customer);
    usdc.approve(address(vault), expected);
    vm.expectRevert(abi.encodeWithSelector(NorenVault.Slippage.selector, expected, expected - 1));
    vault.buyInventory(BM.NVDA, 2e8, expected - 1);
    uint256 paid = vault.buyInventory(BM.NVDA, 2e8, expected);
    vm.stopPrank();
    assertEq(paid, expected);
    assertEq(nvda.balanceOf(customer), 2e8);
    assertEq(nvda.balanceOf(address(vault)), 3e8);
  }

  function test_cannotBuyUsdcAsInventory() public {
    vm.expectRevert(abi.encodeWithSelector(NorenVault.NotInventory.selector, BM.USDC));
    vault.buyInventory(BM.USDC, 1e6, 1e6);
  }

  function test_adminOnly() public {
    vm.expectRevert();
    vault.setModule(address(this), true);
    vm.prank(owner);
    vm.expectRevert(NorenVault.BadConfig.selector);
    vault.setInventorySpread(1_001);
  }
}
