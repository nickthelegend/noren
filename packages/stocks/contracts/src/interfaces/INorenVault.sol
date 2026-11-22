// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface INorenVault {
  function disburse(address to, uint256 amountUsdc) external;
}

interface INorenReceivables {
  /// @notice USDC (6 decimals) owed to the vault by open Pay-in-3 plans and liquidations in flight.
  function receivablesUsdc() external view returns (uint256);
}
