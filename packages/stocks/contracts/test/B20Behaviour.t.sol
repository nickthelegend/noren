// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {IERC20Metadata} from '@oz/token/ERC20/extensions/IERC20Metadata.sol';
import {BaseFork, IPolicyAdmin, IPermitToken} from './BaseFork.sol';
import {IB20Asset} from '../src/interfaces/IB20Asset.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

/// @notice Observes the real Base token behaviour Noren has to handle: USDC, WETH and the Coinbase
/// tokenized stocks, which are B20 Asset precompiles (8 decimals, a share multiplier, an issuer blocklist).
contract B20BehaviourTest is BaseFork {
  function test_usdcSupportsEip2612Permit() public {
    _fund(BM.USDC, customer, 50e6);
    uint256 nonce = IPermitToken(BM.USDC).nonces(customer);
    uint256 deadline = block.timestamp + 1 hours;
    (uint8 v, bytes32 r, bytes32 s) = _permitSig(customerKey, BM.USDC, merchant, 25e6, deadline);
    IPermitToken(BM.USDC).permit(customer, merchant, 25e6, deadline, v, r, s);
    assertEq(usdc.allowance(customer, merchant), 25e6, 'permit allowance');
    assertEq(IPermitToken(BM.USDC).nonces(customer), nonce + 1, 'nonce bumped');
  }

  function test_stockTokenSupportsEip2612Permit() public {
    uint256 deadline = block.timestamp + 1 hours;
    (uint8 v, bytes32 r, bytes32 s) = _permitSig(customerKey, BM.TSLA, merchant, 1e8, deadline);
    IPermitToken(BM.TSLA).permit(customer, merchant, 1e8, deadline, v, r, s);
    assertEq(tsla.allowance(customer, merchant), 1e8);
  }

  function test_everyStockIsAnEightDecimalB20OnPolicy5() public view {
    address[8] memory s = BM.stocks();
    for (uint256 i; i < s.length; ++i) {
      assertEq(IERC20Metadata(s[i]).decimals(), 8, 'Coinbase stocks have 8 decimals');
      assertEq(s[i].code.length, 1, 'a B20 precompile has no EVM bytecode');
      assertEq(IB20Asset(s[i]).policyId(keccak256('TRANSFER_SENDER_POLICY')), STOCK_POLICY);
      assertEq(IB20Asset(s[i]).policyId(keccak256('TRANSFER_RECEIVER_POLICY')), STOCK_POLICY);
      assertEq(IB20Asset(s[i]).policyId(keccak256('TRANSFER_EXECUTOR_POLICY')), STOCK_POLICY);
      assertFalse(IB20Asset(s[i]).isPaused(0), 'transfers live');
      assertGt(oracle.price(s[i]).usd8, 0, 'priced by its Chainlink feed');
    }
  }

  function test_blockedAccountCannotSendOrReceiveStock() public {
    _fund(BM.NVDA, customer, 2e8);
    _block(customer);
    assertFalse(IPolicyAdmin(BM.POLICY_REGISTRY).isAuthorized(STOCK_POLICY, customer));
    vm.prank(customer);
    vm.expectRevert();
    nvda.transfer(merchant, 1e8);
    vm.prank(BM.STOCK_HOLDER);
    vm.expectRevert();
    nvda.transfer(customer, 1e8);
    vm.expectRevert(); // the oracle names the reason before a contract moves the token
    oracle.checkTransferable(BM.NVDA, customer, merchant);
    _unblock(customer);
    vm.prank(customer);
    nvda.transfer(merchant, 1e8);
    assertEq(nvda.balanceOf(merchant), 1e8);
  }

  /// @dev balanceOf is the raw balance; scaledBalanceOf = raw x multiplier (shares). The feed already
  /// prices one raw token, so the oracle values raw x answer and multiplier() stays 1e18.
  function test_multiplierScalesSharesNotRawBalance() public {
    _fund(BM.NVDA, customer, 10e8);
    uint256 m = IB20Asset(BM.NVDA).multiplier();
    assertGt(m, 1e18, 'NVDA multiplier above 1 after reinvested dividends');
    assertEq(nvda.balanceOf(customer), 10e8, 'raw balance');
    assertApproxEqAbs(IB20Asset(BM.NVDA).scaledBalanceOf(customer), 10e8 * m / 1e18, 1, 'shares = raw x multiplier');
    assertEq(oracle.sharesPerToken(BM.NVDA), m);
    assertEq(oracle.multiplier(BM.NVDA), 1e18, 'valuation uses the total-return feed only');
    assertEq(oracle.valueUsd8(BM.NVDA, 10e8), oracle.price(BM.NVDA).usd8 * 10, 'value = raw x feed');
  }

  function test_stocksMoveIntoContractsAndByTransferFrom() public {
    _fund(BM.TSLA, customer, 3e8);
    vm.prank(customer);
    tsla.approve(merchant, 2e8);
    vm.prank(merchant);
    tsla.transferFrom(customer, address(vault), 2e8);
    assertEq(tsla.balanceOf(address(vault)), 2e8, 'a contract can hold a B20 stock');
  }

  function test_wethWrapsNativeEth() public {
    vm.deal(customer, 1 ether);
    vm.prank(customer);
    weth.deposit{value: 0.4 ether}();
    assertEq(weth.balanceOf(customer), 0.4 ether);
  }
}
