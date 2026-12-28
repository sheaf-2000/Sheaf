// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceOracle} from "./Interfaces.sol";

/// @notice Prices pushed by a keeper (the agent). Reads revert when a price is missing or older
///         than `maxAge`, so the vault never trades on a stale price.
///         On mainnet this should be replaced by an independent price feed.
contract PushOracle is IPriceOracle {
    address public owner;
    address public keeper;
    uint256 public maxAge;

    struct Entry {
        uint192 price; // USD per whole token, 1e18
        uint64 updatedAt;
    }

    mapping(address => Entry) public entries;

    event PricesSet(address[] tokens, uint256[] prices);
    event KeeperSet(address keeper);
    event MaxAgeSet(uint256 maxAge);
    event OwnerSet(address owner);

    error NotAuthorized();
    error BadInput();
    error NoPrice(address token);
    error StalePrice(address token, uint256 updatedAt);

    constructor(address keeper_, uint256 maxAge_) {
        owner = msg.sender;
        keeper = keeper_;
        maxAge = maxAge_;
    }

    function price(address token) external view returns (uint256) {
        Entry memory e = entries[token];
        if (e.price == 0) revert NoPrice(token);
        if (block.timestamp - e.updatedAt > maxAge) revert StalePrice(token, e.updatedAt);
        return e.price;
    }

    function setPrices(address[] calldata tokens, uint256[] calldata prices) external {
        if (msg.sender != keeper && msg.sender != owner) revert NotAuthorized();
        if (tokens.length != prices.length) revert BadInput();
        for (uint256 i; i < tokens.length; i++) {
            if (prices[i] == 0 || prices[i] > type(uint192).max) revert BadInput();
            entries[tokens[i]] = Entry(uint192(prices[i]), uint64(block.timestamp));
        }
        emit PricesSet(tokens, prices);
    }

    function setKeeper(address keeper_) external {
        if (msg.sender != owner) revert NotAuthorized();
        keeper = keeper_;
        emit KeeperSet(keeper_);
    }

    function setMaxAge(uint256 maxAge_) external {
        if (msg.sender != owner) revert NotAuthorized();
        maxAge = maxAge_;
        emit MaxAgeSet(maxAge_);
    }

    function setOwner(address owner_) external {
        if (msg.sender != owner) revert NotAuthorized();
        owner = owner_;
        emit OwnerSet(owner_);
    }
}
