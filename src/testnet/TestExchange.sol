// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceOracle, ISpotVenue} from "../Interfaces.sol";
import {TestUSD} from "./TestUSD.sol";
import {TestStock} from "./TestStock.sol";

/// @notice TESTNET ONLY. Stands in for a real spot venue: it sells and buys test stock tokens
///         for tUSD at the oracle price, minus a fixed spread, by minting and burning both sides.
contract TestExchange is ISpotVenue {
    uint256 public constant SPREAD_BPS = 10; // 0.10% each way, to make trading cost realistic
    uint256 internal constant BPS = 10_000;

    TestUSD public immutable usd;
    IPriceOracle public immutable oracle;

    event Trade(address indexed trader, address indexed token, bool isBuy, uint256 usdAmount, uint256 tokenAmount);

    constructor(TestUSD usd_, IPriceOracle oracle_) {
        usd = usd_;
        oracle = oracle_;
    }

    function buy(address token, uint256 usdIn, address to) external returns (uint256 tokensOut) {
        uint256 p = oracle.price(token);
        usd.burn(msg.sender, usdIn);
        // tUSD has 6 decimals, stocks 18: value(1e18) = usdIn * 1e12
        tokensOut = usdIn * 1e12 * 1e18 / p * (BPS - SPREAD_BPS) / BPS;
        TestStock(token).mint(to, tokensOut);
        emit Trade(msg.sender, token, true, usdIn, tokensOut);
    }

    function sell(address token, uint256 tokensIn, address to) external returns (uint256 usdOut) {
        uint256 p = oracle.price(token);
        TestStock(token).burn(msg.sender, tokensIn);
        usdOut = tokensIn * p / 1e18 / 1e12 * (BPS - SPREAD_BPS) / BPS;
        usd.mint(to, usdOut);
        emit Trade(msg.sender, token, false, usdOut, tokensIn);
    }
}
