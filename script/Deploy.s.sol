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

    TestUSD usd;
    PushOracle oracle;
    TestExchange exchange;
    address treasury;
    address[] tokens;
    address[] indexes;

    /// @dev An index of the stocks at these places in the list, in equal shares. The last takes the crumbs.
    function _even(string memory name, string memory symbol, uint8[] memory picks) internal {
        uint256 n = picks.length;
        address[] memory t = new address[](n);
        uint16[] memory w = new uint16[](n);
        for (uint256 i; i < n; i++) {
            t[i] = tokens[picks[i]];
            w[i] = uint16(i == n - 1 ? 10_000 - (10_000 / n) * (n - 1) : 10_000 / n);
        }
        indexes.push(
            address(new IndexVault(name, symbol, IERC20(address(usd)), oracle, exchange, treasury, FEE_BPS, DRIFT_BPS, t, w))
        );
    }

    /// Lending against all six. The more an index moves, the less can be borrowed against it: at the
    /// limit, each one has room for its own worst week of the past year before any of it is sold.
    function _lending(TestUSD usd) internal returns (EarnVault) {
        //                          Mag 7         Crypto Chips Banks Energy Health
        uint16[6] memory most = [uint16(5000), 3500, 4000, 5000, 5000, 5500];
        uint16[6] memory safe = [uint16(6500), 5000, 5500, 6500, 6500, 7000];
        address[] memory ix = new address[](6);
        uint16[] memory borrowBps = new uint16[](6);
        uint16[] memory safetyBps = new uint16[](6);
        for (uint256 i; i < 6; i++) (ix[i], borrowBps[i], safetyBps[i]) = (indexes[i], most[i], safe[i]);
        return new EarnVault(IERC20(address(usd)), ix, borrowBps, safetyBps);
    }

    function run() external {
        require(block.chainid == 763373 || block.chainid == 31337, "testnet or local only");

        Stock[50] memory s = [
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
            Stock("CVX", "Chevron", 213e18),
            Stock("QCOM", "Qualcomm", 163e18),
            Stock("MU", "Micron", 712e18),
            Stock("WFC", "Wells Fargo", 79e18),
            Stock("GS", "Goldman Sachs", 814e18),
            Stock("MS", "Morgan Stanley", 167e18),
            Stock("COP", "ConocoPhillips", 140e18),
            Stock("SLB", "SLB", 48e18),
            Stock("OXY", "Occidental", 53e18),
            Stock("UNH", "UnitedHealth", 354e18),
            Stock("ABBV", "AbbVie", 295e18)
        ];

        vm.startBroadcast();
        address deployer = msg.sender;
        address keeper = vm.envOr("KEEPER", deployer);
        treasury = vm.envOr("TREASURY", deployer);

        usd = new TestUSD();
        oracle = new PushOracle(keeper, MAX_PRICE_AGE);
        exchange = new TestExchange(usd, oracle);
        usd.setExchange(address(exchange));

        uint256[] memory prices = new uint256[](s.length);
        for (uint256 i; i < s.length; i++) {
            tokens.push(
                address(new TestStock(string.concat("Test ", s[i].name), string.concat("t", s[i].ticker), address(exchange)))
            );
            prices[i] = s[i].seedPrice;
        }
        oracle.setPrices(tokens, prices);

        // Six indexes, each in equal shares.
        uint8[] memory p = new uint8[](7);
        for (uint8 i; i < 7; i++) p[i] = i;
        _even("Sheaf Mag 7 Index", "sMAG7", p);
        p = new uint8[](4);
        (p[0], p[1], p[2], p[3]) = (7, 8, 9, 10);
        _even("Sheaf Crypto Equities Index", "sCRYPTO", p);
        p = new uint8[](7);
        (p[0], p[1], p[2], p[3], p[4], p[5], p[6]) = (2, 11, 12, 13, 14, 40, 41);
        _even("Sheaf Chips Index", "sCHIPS", p);
        p = new uint8[](5);
        (p[0], p[1], p[2], p[3], p[4]) = (23, 26, 42, 43, 44);
        _even("Sheaf Banks Index", "sBANKS", p);
        (p[0], p[1], p[2], p[3], p[4]) = (38, 39, 45, 46, 47);
        _even("Sheaf Energy Index", "sENERGY", p);
        (p[0], p[1], p[2], p[3], p[4]) = (35, 36, 37, 48, 49);
        _even("Sheaf Health Index", "sHEALTH", p);

        EarnVault earn = _lending(usd);
        usd.drip(); // test dollars, so there is something to borrow from the start
        usd.approve(address(earn), 8_000e6);
        earn.deposit(8_000e6, deployer);

        // Where anyone makes their own. Real tickers and our own symbols are kept back.
        string[8] memory ours = ["SMAG7", "SCRYPTO", "SCHIPS", "SBANKS", "SENERGY", "SHEALTH", "SHEAF", "TUSD"];
        string[] memory reserved = new string[](s.length + ours.length);
        for (uint256 i; i < s.length; i++) reserved[i] = s[i].ticker;
        for (uint256 i; i < ours.length; i++) reserved[s.length + i] = ours[i];
        BundleFactory factory = new BundleFactory(IERC20(address(usd)), oracle, exchange, MIN_SEED, FEE_BPS, DRIFT_BPS, tokens, reserved);
        vm.stopBroadcast();

        // ---- write the address book the web app and the agent read ----
        string memory vaultsJson = "";
        for (uint256 i; i < indexes.length; i++) {
            vaultsJson = string.concat(vaultsJson, i == 0 ? '"' : ',"', vm.toString(indexes[i]), '"');
        }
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
            '","vaults":[', vaultsJson, '],"stocks":[', stocksJson, "]}"
        );
        string memory path = string.concat("web/deployments.", vm.toString(block.chainid), ".json");
        vm.writeFile(path, json);

        console2.log("tUSD      ", address(usd));
        console2.log("Oracle    ", address(oracle));
        console2.log("Exchange  ", address(exchange));
        console2.log("Indexes   ", indexes.length);
        console2.log("Wrote", path);
    }
}
