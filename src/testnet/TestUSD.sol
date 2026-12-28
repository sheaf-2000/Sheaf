// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TESTNET ONLY. A valueless stand-in for a USD stablecoin, with a public faucet.
contract TestUSD is ERC20 {
    uint256 public constant DRIP = 10_000e6;
    uint256 public constant COOLDOWN = 1 hours;

    address public immutable deployer;
    address public exchange; // may mint and burn, set once
    mapping(address => uint256) public lastDrip;

    error TooSoon(uint256 availableAt);
    error NotAllowed();

    constructor() ERC20("Test USD", "tUSD") {
        deployer = msg.sender;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Anyone can take 10,000 tUSD once an hour.
    function drip() external {
        uint256 next = lastDrip[msg.sender] + COOLDOWN;
        if (lastDrip[msg.sender] != 0 && block.timestamp < next) revert TooSoon(next);
        lastDrip[msg.sender] = block.timestamp;
        _mint(msg.sender, DRIP);
    }

    function setExchange(address exchange_) external {
        if (msg.sender != deployer || exchange != address(0)) revert NotAllowed();
        exchange = exchange_;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != exchange) revert NotAllowed();
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        if (msg.sender != exchange) revert NotAllowed();
        _burn(from, amount);
    }
}
