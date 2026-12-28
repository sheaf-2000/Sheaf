// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IndexVault} from "../src/IndexVault.sol";
import {EarnVault} from "../src/EarnVault.sol";
import {BundleFactory} from "../src/BundleFactory.sol";
import {PushOracle} from "../src/PushOracle.sol";
import {TestUSD} from "../src/testnet/TestUSD.sol";
import {TestStock} from "../src/testnet/TestStock.sol";
import {TestExchange} from "../src/testnet/TestExchange.sol";

/// @notice Deploys the whole Sheaf testnet stack and writes web/deployments.<chainId>.json.
///
///   Ink Sepolia: forge script script/Deploy.s.sol --rpc-url ink_sepolia --account <KEYSTORE> --broadcast
///   Local anvil: forge script script/Deploy.s.sol --rpc-url local --private-key <ANVIL_KEY> --broadcast
///
///   Optional env: KEEPER (address that pushes prices, default deployer), TREASURY (fee wallet, default deployer)
contract Deploy is Script {
    struct Stock {
        string ticker; // real ticker, used by the agent to find the price feed
        string name;
        uint256 seedPrice; // placeholder USD price (1e18); the agent overwrites it on its first run
    }

    uint256 constant FEE_BPS = 10; // 0.10% on deposit and on redeem
    uint256 constant DRIFT_BPS = 50; // testnet: rebalance when a weight is 0.5% off target
    uint256 constant MIN_SEED = 10e6; // the first dollars in a bundle someone makes: $10
    uint256 constant MAX_PRICE_AGE = 4 days; // covers a long weekend with markets closed

    function run() external {
        require(block.chainid == 763373 || block.chainid == 31337, "testnet or local only");

        Stock[40] memory s = [
            Stock("AAPL", "Apple", 250e18),
            Stock("MSFT", "Microsoft", 480e18),
            Stock("NVDA", "Nvidia", 180e18),
            Stock("GOOGL", "Alphabet", 300e18),
            Stock("AMZN", "Amazon", 230e18),
            Stock("META", "Meta", 650e18),
            Stock("TSLA", "Tesla", 400e18),
            Stock("COIN", "Coinbase", 250e18),
            Stock("HOOD", "Robinhood", 110e18),
            Stock("MSTR", "Strategy", 170e18),
            Stock("CRCL", "Circle", 90e18),
            Stock("AVGO", "Broadcom", 400e18),
            Stock("AMD", "AMD", 480e18),
            Stock("TSM", "TSMC", 345e18),
            Stock("INTC", "Intel", 58e18),
            Stock("ORCL", "Oracle", 117e18),
            Stock("NFLX", "Netflix", 65e18),
            Stock("PLTR", "Palantir", 207e18),
            Stock("CRM", "Salesforce", 156e18),
            Stock("UBER", "Uber", 61e18),
            Stock("SHOP", "Shopify", 174e18),
            Stock("RDDT", "Reddit", 112e18),
            Stock("SPOT", "Spotify", 619e18),
            Stock("JPM", "JPMorgan", 311e18),
            Stock("V", "Visa", 447e18),
            Stock("MA", "Mastercard", 683e18),
            Stock("BAC", "Bank of America", 47e18),
            Stock("PYPL", "PayPal", 57e18),
            Stock("WMT", "Walmart", 124e18),
            Stock("COST", "Costco", 1054e18),
            Stock("KO", "Coca-Cola", 95e18),
            Stock("MCD", "McDonald's", 289e18),
            Stock("NKE", "Nike", 34e18),
            Stock("SBUX", "Starbucks", 108e18),
            Stock("DIS", "Disney", 135e18),
            Stock("LLY", "Eli Lilly", 1349e18),
            Stock("JNJ", "Johnson and Johnson", 260e18),
            Stock("PFE", "Pfizer", 27e18),
            Stock("XOM", "ExxonMobil", 161e18),
            Stock("CVX", "Chevron", 213e18)
        ];

        vm.startBroadcast();
        address deployer = msg.sender;
        address keeper = vm.envOr("KEEPER", deployer);
        address treasury = vm.envOr("TREASURY", deployer);

        TestUSD usd = new TestUSD();
        PushOracle oracle = new PushOracle(keeper, MAX_PRICE_AGE);
        TestExchange exchange = new TestExchange(usd, oracle);
        usd.setExchange(address(exchange));

        address[] memory tokens = new address[](s.length);
        uint256[] memory prices = new uint256[](s.length);
        for (uint256 i; i < s.length; i++) {
            tokens[i] = address(
                new TestStock(string.concat("Test ", s[i].name), string.concat("t", s[i].ticker), address(exchange))
            );
            prices[i] = s[i].seedPrice;
        }
        oracle.setPrices(tokens, prices);

        // Index 1: the seven largest US tech names, equal weight
        address[] memory magTokens = new address[](7);
        uint16[] memory magWeights = new uint16[](7);
        for (uint256 i; i < 7; i++) {
            magTokens[i] = tokens[i];
            magWeights[i] = i == 6 ? 1432 : 1428;
        }
        IndexVault mag = new IndexVault(
            "Sheaf Mag 7 Index", "sMAG7", IERC20(address(usd)), oracle, exchange, treasury, FEE_BPS, DRIFT_BPS, magTokens, magWeights
        );

        // Index 2: listed crypto companies, equal weight
        address[] memory cTokens = new address[](4);
        uint16[] memory cWeights = new uint16[](4);
        for (uint256 i; i < 4; i++) {
            cTokens[i] = tokens[7 + i];
            cWeights[i] = 2500;
        }
        IndexVault crypto = new IndexVault(
            "Sheaf Crypto Equities Index", "sCRYPTO", IERC20(address(usd)), oracle, exchange, treasury, FEE_BPS, DRIFT_BPS, cTokens, cWeights
        );

        // Lending against both. The crypto index moves more, so its limits are tighter.
        address[] memory ix = new address[](2);
        uint16[] memory borrowBps = new uint16[](2);
        uint16[] memory safetyBps = new uint16[](2);
        (ix[0], ix[1]) = (address(mag), address(crypto));
        (borrowBps[0], borrowBps[1]) = (5000, 3500);
        (safetyBps[0], safetyBps[1]) = (6500, 5000);
        EarnVault earn = new EarnVault(IERC20(address(usd)), ix, borrowBps, safetyBps);
        usd.drip(); // test dollars, so there is something to borrow from the start
        usd.approve(address(earn), 8_000e6);
        earn.deposit(8_000e6, deployer);

        // Where anyone makes their own. Real tickers and our own symbols are kept back.
        string[] memory reserved = new string[](s.length + 4);
        for (uint256 i; i < s.length; i++) reserved[i] = s[i].ticker;
        (reserved[s.length], reserved[s.length + 1], reserved[s.length + 2], reserved[s.length + 3]) = ("SMAG7", "SCRYPTO", "SHEAF", "TUSD");
        BundleFactory factory = new BundleFactory(IERC20(address(usd)), oracle, exchange, MIN_SEED, FEE_BPS, DRIFT_BPS, tokens, reserved);
        vm.stopBroadcast();

        // ---- write the address book the web app and the agent read ----
        string memory stocksJson = "";
        for (uint256 i; i < s.length; i++) {
            stocksJson = string.concat(
                stocksJson,
                i == 0 ? "" : ",",
                '{"ticker":"', s[i].ticker, '","name":"', s[i].name, '","address":"', vm.toString(tokens[i]), '"}'
            );
        }
        string memory json = string.concat(
            '{"chainId":', vm.toString(block.chainid),
            ',"deployBlock":', vm.toString(block.number),
            ',"usd":"', vm.toString(address(usd)),
            '","oracle":"', vm.toString(address(oracle)),
            '","exchange":"', vm.toString(address(exchange)),
            '","earn":"', vm.toString(address(earn)),
            '","factory":"', vm.toString(address(factory)),
            '","vaults":["', vm.toString(address(mag)), '","', vm.toString(address(crypto)),
            '"],"stocks":[', stocksJson, "]}"
        );
        string memory path = string.concat("web/deployments.", vm.toString(block.chainid), ".json");
        vm.writeFile(path, json);

        console2.log("tUSD      ", address(usd));
        console2.log("Oracle    ", address(oracle));
        console2.log("Exchange  ", address(exchange));
        console2.log("sMAG7     ", address(mag));
        console2.log("sCRYPTO   ", address(crypto));
        console2.log("Wrote", path);
    }
}
