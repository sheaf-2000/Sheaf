// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Local tests only: free money and a place to put it, at the addresses Nado uses on Ink Sepolia.
contract StandInMoney is ERC20 {
    constructor() ERC20("Stand-in", "USDT0") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract StandInEndpoint {
    mapping(address => uint256) public put;

    function depositCollateral(bytes12 name, uint32 productId, uint128 amount) external {
        require(name == bytes12("default") && productId == 0 && amount >= 5e6, "DTS");
        require(ERC20(0x60F50F902b2E91aef7D6c700Eb22599e297fa86F).transferFrom(msg.sender, address(this), amount), "TF");
        put[msg.sender] += amount;
    }
}
