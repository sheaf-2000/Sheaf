// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IndexVault} from "./IndexVault.sol";
import {IPriceOracle, ISpotVenue} from "./Interfaces.sol";

/// @title BundleFactory
/// @notice Lets anyone make their own index: pick 2 to 20 listed stocks, set their shares, name
///         it, and put in the first dollars. Each one is a plain IndexVault, so it has no owner and
///         nobody, its maker included, can change it afterwards. Its entry and exit fees go to its
///         maker.
///
///         There is no owner here either. The stock list, fee and drift limit are fixed.
contract BundleFactory {
    using SafeERC20 for IERC20;

    struct Bundle {
        address vault;
        address maker;
        uint64 createdAt;
    }

    uint256 public constant MAX_STOCKS = 20;
    /// @notice No stock may be less than 1% of a bundle.
    uint256 public constant MIN_WEIGHT_BPS = 100;
    /// @notice The maker puts in at least this much, so no bundle starts empty ($10).
    uint256 public immutable minSeed;

    IERC20 public immutable usd;
    IPriceOracle public immutable oracle;
    ISpotVenue public immutable venue;
    uint256 public immutable feeBps;
    uint256 public immutable driftBps;

    /// @notice Stocks a bundle may hold. An open list would let someone slip in a token they control.
    mapping(address => bool) public isListed;
    /// @notice The bundle that uses a symbol. Symbols are unique, so one cannot pose as another.
    mapping(string => address) public bySymbol;
    mapping(address => bool) public isBundle;
    address[] internal _stocks;
    Bundle[] internal _bundles;

    event Created(address indexed vault, address indexed maker, string name, string symbol, uint256 usdIn);

    error BadConfig();
    error BadName();
    error BadSymbol();
    error SymbolTaken();
    error NotListed(address token);
    error BadWeight();
    error SeedTooSmall();

    constructor(
        IERC20 usd_,
        IPriceOracle oracle_,
        ISpotVenue venue_,
        uint256 minSeed_,
        uint256 feeBps_,
        uint256 driftBps_,
        address[] memory stocks_,
        string[] memory reserved
    ) {
        if (stocks_.length < 2 || minSeed_ == 0) revert BadConfig();
        usd = usd_;
        oracle = oracle_;
        venue = venue_;
        minSeed = minSeed_;
        feeBps = feeBps_;
        driftBps = driftBps_;
        for (uint256 i; i < stocks_.length; i++) {
            if (stocks_[i] == address(0) || isListed[stocks_[i]]) revert BadConfig();
            isListed[stocks_[i]] = true;
        }
        _stocks = stocks_;
        for (uint256 i; i < reserved.length; i++) bySymbol[reserved[i]] = address(this);
    }

    // ----------------------------------------------------------------- create

    /// @param name       2 to 28 letters, digits, spaces or . + - &, with no space at either end
    /// @param symbol     2 to 8 capital letters or digits
    /// @param tokens     listed stocks, no repeats
    /// @param weightsBps each stock's share in basis points, at least 1% each, 100% in total
    /// @param usdIn      the first deposit, taken from the caller, who gets the index tokens
    /// @param minShares  revert if the first deposit would give fewer tokens than this
    function create(
        string calldata name,
        string calldata symbol,
        address[] calldata tokens,
        uint16[] calldata weightsBps,
        uint256 usdIn,
        uint256 minShares
    ) external returns (address vault) {
        _checkName(bytes(name));
        _checkSymbol(bytes(symbol));
        if (bySymbol[symbol] != address(0)) revert SymbolTaken();
        if (usdIn < minSeed) revert SeedTooSmall();
        if (tokens.length > MAX_STOCKS || tokens.length != weightsBps.length) revert BadConfig();
        for (uint256 i; i < tokens.length; i++) {
            if (!isListed[tokens[i]]) revert NotListed(tokens[i]);
            if (weightsBps[i] < MIN_WEIGHT_BPS) revert BadWeight();
        }

        // The vault itself refuses repeats, fewer than two stocks, or shares that miss 100%.
        IndexVault v = new IndexVault(
            name, symbol, usd, oracle, venue, msg.sender, feeBps, driftBps, tokens, weightsBps
        );
        vault = address(v);
        bySymbol[symbol] = vault;
        isBundle[vault] = true;
        _bundles.push(Bundle(vault, msg.sender, uint64(block.timestamp)));
        emit Created(vault, msg.sender, name, symbol, usdIn);

        usd.safeTransferFrom(msg.sender, address(this), usdIn);
        usd.forceApprove(vault, usdIn);
        uint256 shares = v.deposit(usdIn, minShares);
        IERC20(vault).safeTransfer(msg.sender, shares);
    }

    // ------------------------------------------------------------------ views

    function stocks() external view returns (address[] memory) {
        return _stocks;
    }

    function bundleCount() external view returns (uint256) {
        return _bundles.length;
    }

    /// @notice Bundles from newest to oldest, `skip` of them passed over.
    function bundles(uint256 skip, uint256 count) external view returns (Bundle[] memory list) {
        (uint256 top, uint256 n) = _page(skip, count);
        list = new Bundle[](n);
        for (uint256 i; i < n; i++) list[i] = _bundles[top - 1 - i];
    }

    /// @notice How much of each of those bundles `user` holds, in the same order.
    function holdings(address user, uint256 skip, uint256 count) external view returns (uint256[] memory amounts) {
        (uint256 top, uint256 n) = _page(skip, count);
        amounts = new uint256[](n);
        for (uint256 i; i < n; i++) amounts[i] = IERC20(_bundles[top - 1 - i].vault).balanceOf(user);
    }

    // --------------------------------------------------------------- internal

    function _page(uint256 skip, uint256 count) internal view returns (uint256 top, uint256 n) {
        uint256 len = _bundles.length;
        if (skip >= len) return (0, 0);
        top = len - skip;
        n = count < top ? count : top;
    }

    /// @dev Plain characters only, so a name cannot carry markup or look-alike letters.
    function _checkName(bytes calldata b) internal pure {
        if (b.length < 2 || b.length > 28 || b[0] == " " || b[b.length - 1] == " ") revert BadName();
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == "." || c == "+"
                || c == "-" || c == "&" || (c == " " && b[i - 1] != " ");
            if (!ok) revert BadName();
        }
    }

    function _checkSymbol(bytes calldata b) internal pure {
        if (b.length < 2 || b.length > 8) revert BadSymbol();
        for (uint256 i; i < b.length; i++) {
            if (!((b[i] >= "A" && b[i] <= "Z") || (b[i] >= "0" && b[i] <= "9"))) revert BadSymbol();
        }
    }
}
