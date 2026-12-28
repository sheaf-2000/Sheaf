// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPriceOracle, ISpotVenue} from "./Interfaces.sol";

/// @title IndexVault
/// @notice One token that holds a fixed-weight basket of tokenized stocks.
///
///         - deposit():       pay stablecoin, the vault buys every component at its target weight,
///                            you receive index shares.
///         - redeem():        burn shares, the vault sells your slice of every component, you
///                            receive stablecoin.
///         - redeemInKind():  burn shares, receive your slice of every component directly.
///                            Needs no oracle and no venue, so it always works.
///         - rebalance():     anyone may call it, but only when a component has drifted more than
///                            `driftBps` from its target. It trades back to the target weights.
///
///         There is no owner and no admin function. Components, weights, fee, drift threshold,
///         oracle and venue are fixed at deployment.
contract IndexVault is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Component {
        IERC20 token;
        uint16 weightBps; // target share of the basket, in basis points
        uint8 decimals;
    }

    uint256 internal constant BPS = 10_000;
    /// @notice Hard cap on the mint/redeem fee: 1%.
    uint256 public constant MAX_FEE_BPS = 100;
    /// @notice A rebalance may not cost the vault more than this share of its value.
    uint256 public constant MAX_REBALANCE_LOSS_BPS = 100;
    /// @dev Shares locked forever on the first deposit, so the share price cannot be manipulated
    ///      by donating tokens to an almost-empty vault.
    uint256 internal constant DEAD_SHARES = 1e12;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IERC20 public immutable usd;
    uint256 internal immutable usdScale; // multiplies stablecoin units up to 1e18
    IPriceOracle public immutable oracle;
    ISpotVenue public immutable venue;
    address public immutable treasury;
    uint256 public immutable feeBps;
    uint256 public immutable driftBps;

    Component[] internal _components;

    event Deposited(address indexed user, uint256 usdIn, uint256 fee, uint256 sharesOut);
    event Redeemed(address indexed user, uint256 sharesIn, uint256 usdOut, uint256 fee);
    event RedeemedInKind(address indexed user, uint256 sharesIn);
    event Rebalanced(address indexed caller, uint256 navBefore, uint256 navAfter);

    error BadConfig();
    error ZeroAmount();
    error Slippage();
    error FirstDepositTooSmall();
    error NoRebalanceNeeded();
    error RebalanceTooCostly();

    constructor(
        string memory name_,
        string memory symbol_,
        IERC20 usd_,
        IPriceOracle oracle_,
        ISpotVenue venue_,
        address treasury_,
        uint256 feeBps_,
        uint256 driftBps_,
        address[] memory tokens,
        uint16[] memory weightsBps
    ) ERC20(name_, symbol_) {
        uint256 n = tokens.length;
        if (n < 2 || n > 20 || n != weightsBps.length) revert BadConfig();
        if (feeBps_ > MAX_FEE_BPS || driftBps_ == 0 || driftBps_ >= BPS) revert BadConfig();
        if (treasury_ == address(0)) revert BadConfig();

        uint256 total;
        for (uint256 i; i < n; i++) {
            if (weightsBps[i] == 0 || tokens[i] == address(usd_)) revert BadConfig();
            for (uint256 j; j < i; j++) {
                if (tokens[j] == tokens[i]) revert BadConfig();
            }
            _components.push(
                Component(IERC20(tokens[i]), weightsBps[i], IERC20Metadata(tokens[i]).decimals())
            );
            total += weightsBps[i];
            IERC20(tokens[i]).forceApprove(address(venue_), type(uint256).max);
        }
        if (total != BPS) revert BadConfig();

        usd = usd_;
        usdScale = 10 ** (18 - IERC20Metadata(address(usd_)).decimals());
        oracle = oracle_;
        venue = venue_;
        treasury = treasury_;
        feeBps = feeBps_;
        driftBps = driftBps_;
        usd_.forceApprove(address(venue_), type(uint256).max);
    }

    // ------------------------------------------------------------------ views

    function components() external view returns (Component[] memory) {
        return _components;
    }

    /// @notice USD value (1e18) of each component held, plus idle stablecoin as the last entry.
    function holdingsValue() public view returns (uint256[] memory values, uint256 total) {
        uint256 n = _components.length;
        values = new uint256[](n + 1);
        for (uint256 i; i < n; i++) {
            Component memory c = _components[i];
            uint256 bal = c.token.balanceOf(address(this));
            if (bal != 0) values[i] = bal * oracle.price(address(c.token)) / (10 ** c.decimals);
            total += values[i];
        }
        values[n] = usd.balanceOf(address(this)) * usdScale;
        total += values[n];
    }

    /// @notice Total USD value of the vault, scaled by 1e18.
    function nav() public view returns (uint256 total) {
        (, total) = holdingsValue();
    }

    /// @notice USD value of one whole share, scaled by 1e18. 1e18 before the first deposit.
    function sharePrice() external view returns (uint256) {
        uint256 supply = totalSupply();
        return supply == 0 ? 1e18 : nav() * 1e18 / supply;
    }

    /// @notice Current weight of each component in basis points of the vault's value.
    function currentWeightsBps() public view returns (uint256[] memory w) {
        (uint256[] memory values, uint256 total) = holdingsValue();
        uint256 n = _components.length;
        w = new uint256[](n);
        if (total == 0) return w;
        for (uint256 i; i < n; i++) {
            w[i] = values[i] * BPS / total;
        }
    }

    /// @notice True when any component is more than `driftBps` away from its target weight.
    function needsRebalance() public view returns (bool) {
        if (totalSupply() == 0) return false;
        uint256[] memory w = currentWeightsBps();
        for (uint256 i; i < w.length; i++) {
            uint256 target = _components[i].weightBps;
            uint256 diff = w[i] > target ? w[i] - target : target - w[i];
            if (diff > driftBps) return true;
        }
        return false;
    }

    // ------------------------------------------------------------- user flows

    /// @param usdAmount  stablecoin to deposit (in the stablecoin's own decimals)
    /// @param minShares  revert if fewer shares than this would be minted
    function deposit(uint256 usdAmount, uint256 minShares) external nonReentrant returns (uint256 shares) {
        if (usdAmount == 0) revert ZeroAmount();
        uint256 navBefore = nav();
        uint256 supply = totalSupply();

        usd.safeTransferFrom(msg.sender, address(this), usdAmount);
        uint256 fee = usdAmount * feeBps / BPS;
        if (fee != 0) usd.safeTransfer(treasury, fee);
        _buyAtTargetWeights(usdAmount - fee);

        // Shares are priced on the value that actually arrived, so the depositor, not the
        // existing holders, pays the trading cost of their own deposit.
        uint256 added = nav() - navBefore;
        if (supply == 0) {
            if (added <= DEAD_SHARES * 1e6) revert FirstDepositTooSmall(); // needs about $1
            _mint(DEAD, DEAD_SHARES);
            shares = added - DEAD_SHARES;
        } else {
            shares = added * supply / navBefore;
        }
        if (shares == 0 || shares < minShares) revert Slippage();
        _mint(msg.sender, shares);
        emit Deposited(msg.sender, usdAmount, fee, shares);
    }

    /// @param shares     index shares to burn
    /// @param minUsdOut  revert if less stablecoin than this would be paid out
    function redeem(uint256 shares, uint256 minUsdOut) external nonReentrant returns (uint256 usdOut) {
        if (shares == 0) revert ZeroAmount();
        uint256 supply = totalSupply();
        uint256 gross = usd.balanceOf(address(this)) * shares / supply; // slice of idle stablecoin
        _burn(msg.sender, shares);

        uint256 n = _components.length;
        for (uint256 i; i < n; i++) {
            IERC20 t = _components[i].token;
            uint256 slice = t.balanceOf(address(this)) * shares / supply;
            if (slice != 0) gross += venue.sell(address(t), slice, address(this));
        }

        uint256 fee = gross * feeBps / BPS;
        usdOut = gross - fee;
        if (usdOut < minUsdOut) revert Slippage();
        if (fee != 0) usd.safeTransfer(treasury, fee);
        usd.safeTransfer(msg.sender, usdOut);
        emit Redeemed(msg.sender, shares, usdOut, fee);
    }

    /// @notice Burn shares and receive your slice of every asset the vault holds. No fee, no
    ///         oracle, no venue: this exit cannot be blocked by a stale price or a broken venue.
    function redeemInKind(uint256 shares) external nonReentrant {
        if (shares == 0) revert ZeroAmount();
        uint256 supply = totalSupply();
        _burn(msg.sender, shares);
        uint256 n = _components.length;
        for (uint256 i; i < n; i++) {
            IERC20 t = _components[i].token;
            uint256 slice = t.balanceOf(address(this)) * shares / supply;
            if (slice != 0) t.safeTransfer(msg.sender, slice);
        }
        uint256 usdSlice = usd.balanceOf(address(this)) * shares / supply;
        if (usdSlice != 0) usd.safeTransfer(msg.sender, usdSlice);
        emit RedeemedInKind(msg.sender, shares);
    }

    // -------------------------------------------------------------- rebalance

    /// @notice Trade the basket back to its target weights. Open to anyone, but only when
    ///         needsRebalance() is true, and only if it costs the vault at most 1% of its value.
    function rebalance() external nonReentrant {
        if (!needsRebalance()) revert NoRebalanceNeeded();
        (uint256[] memory values, uint256 navBefore) = holdingsValue();
        uint256 n = _components.length;

        // 1. sell whatever is above target
        for (uint256 i; i < n; i++) {
            Component memory c = _components[i];
            uint256 target = navBefore * c.weightBps / BPS;
            if (values[i] > target) {
                uint256 bal = c.token.balanceOf(address(this));
                uint256 amount = bal * (values[i] - target) / values[i];
                if (amount != 0) venue.sell(address(c.token), amount, address(this));
            }
        }

        // 2. spend all idle stablecoin on what is below target, in proportion to each shortfall
        uint256 cash = usd.balanceOf(address(this));
        uint256 totalShort;
        uint256[] memory short_ = new uint256[](n);
        for (uint256 i; i < n; i++) {
            uint256 target = navBefore * _components[i].weightBps / BPS;
            if (values[i] < target) {
                short_[i] = target - values[i];
                totalShort += short_[i];
            }
        }
        if (cash != 0 && totalShort != 0) {
            uint256 left = cash;
            uint256 lastIdx;
            for (uint256 i; i < n; i++) {
                if (short_[i] != 0) lastIdx = i;
            }
            for (uint256 i; i < n; i++) {
                if (short_[i] == 0) continue;
                uint256 spend = i == lastIdx ? left : cash * short_[i] / totalShort;
                left -= spend;
                if (spend != 0) venue.buy(address(_components[i].token), spend, address(this));
            }
        }

        uint256 navAfter = nav();
        if (navAfter < navBefore * (BPS - MAX_REBALANCE_LOSS_BPS) / BPS) revert RebalanceTooCostly();
        emit Rebalanced(msg.sender, navBefore, navAfter);
    }

    // --------------------------------------------------------------- internal

    function _buyAtTargetWeights(uint256 usdAmount) internal {
        uint256 n = _components.length;
        uint256 left = usdAmount;
        for (uint256 i; i < n; i++) {
            uint256 spend = i == n - 1 ? left : usdAmount * _components[i].weightBps / BPS;
            left -= spend;
            if (spend != 0) venue.buy(address(_components[i].token), spend, address(this));
        }
    }
}
