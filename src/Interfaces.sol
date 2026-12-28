// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice USD price of one whole token, scaled by 1e18. Must revert when the price is missing or stale.
interface IPriceOracle {
    function price(address token) external view returns (uint256);
}

/// @notice Where a vault buys and sells its components against the USD stablecoin.
///         On testnet this is TestExchange. On mainnet it would be an adapter to a real venue.
interface ISpotVenue {
    /// @notice Spend `usdIn` of the stablecoin (pulled from msg.sender), send the tokens bought to `to`.
    function buy(address token, uint256 usdIn, address to) external returns (uint256 tokensOut);
    /// @notice Sell `tokensIn` (pulled from msg.sender), send the stablecoin to `to`.
    function sell(address token, uint256 tokensIn, address to) external returns (uint256 usdOut);
}
