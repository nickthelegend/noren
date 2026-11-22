// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The parts of a Base B20 Asset token (Coinbase tokenized stocks) that Noren reads.
/// Signatures follow Base's interface in github.com/base/base-std (src/interfaces/IB20.sol, IB20Asset.sol).
interface IB20Asset {
  /// @dev B20 pausable features: TRANSFER = 0, MINT = 1, BURN = 2, SEIZE = 3.
  function isPaused(uint8 feature) external view returns (bool);
  /// @notice The policy id for a scope such as keccak256("TRANSFER_SENDER_POLICY").
  function policyId(bytes32 scope) external view returns (uint64);
  /// @notice 1e18-scaled shares per raw token (moves with reinvested dividends and corporate actions).
  function multiplier() external view returns (uint256);
  function scaledBalanceOf(address account) external view returns (uint256);
}

/// @notice Base's B20 PolicyRegistry precompile (0x8453000000000000000000000000000000000002).
interface IB20PolicyRegistry {
  function isAuthorized(uint64 policyId, address account) external view returns (bool);
}
