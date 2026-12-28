// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice The parts of an IndexVault this contract relies on.
interface IIndex is IERC20 {
    function sharePrice() external view returns (uint256);
    function redeem(uint256 shares, uint256 minUsdOut) external returns (uint256 usdOut);
}

/// @title EarnVault
/// @notice Lenders deposit the stablecoin and earn interest. Borrowers lock index tokens and
///         borrow the stablecoin against them, without selling.
///
///         - deposit() / withdraw() / redeem(): standard ERC-4626 for lenders.
///         - borrow():    lock index tokens and/or take stablecoin, up to the index's borrow limit.
///         - repay():     give stablecoin back and/or take index tokens out.
///         - liquidate(): anyone, once a loan passes its safety limit. The vault itself sells
///                        part of the locked index tokens, repays lenders, and pays the caller.
///
///         Each loan is one user against one index; loans never mix. Interest rises with how much
///         of the pool is lent out. A tenth of interest, and the liquidation fee, build a reserve
///         that absorbs losses before lenders do; it is never paid to anyone.
///
///         There is no owner and no admin function. Everything is fixed at deployment.
contract EarnVault is ERC4626, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Math for uint256;
    using EnumerableSet for EnumerableSet.Bytes32Set;

    struct Market {
        uint16 borrowBps; // most that can be borrowed, as a share of the locked value
        uint16 safetyBps; // above this share the loan can be liquidated. 0 means not accepted.
    }

    struct Loan {
        uint128 locked; // index tokens held here
        uint128 scaled; // debt divided by the interest index
    }

    struct LoanView {
        address user;
        address index;
        uint256 locked;
        uint256 debt;
    }

    uint256 internal constant BPS = 10_000;
    uint256 internal constant RAY = 1e27;
    uint256 internal constant YEAR = 365 days;

    uint256 public constant BASE_RATE_BPS = 200; // 2% a year when nothing is lent
    uint256 public constant KINK_RATE_BPS = 800; // 8% at the kink
    uint256 public constant MAX_RATE_BPS = 6000; // 60% when everything is lent
    uint256 public constant KINK_BPS = 8000;
    uint256 public constant RESERVE_BPS = 1000; // share of interest kept as a loss reserve

    uint256 public constant CALLER_BPS = 200; // liquidation: 2% of the sale to the caller
    uint256 public constant PENALTY_BPS = 300; // and 3% to the reserve
    uint256 public constant CLOSE_ALL_BPS = 11_500; // sell everything once locked value < 115% of debt
    uint256 public constant SMALL_LOAN = 100e6; // loans this small are closed in one go
    uint256 public constant MIN_LOAN = 10e6;
    uint256 public constant MIN_SALE_BPS = 9500; // a sale must fetch at least 95% of oracle value

    uint256 internal immutable usdScale;

    mapping(address index => Market) public markets;
    address[] internal _indexes;
    mapping(address user => mapping(address index => Loan)) public loans;
    EnumerableSet.Bytes32Set internal _open;
    mapping(bytes32 key => LoanKey) internal _keys;

    struct LoanKey {
        address user;
        address index;
    }

    uint256 public totalScaled; // sum of every loan's `scaled`
    uint256 internal _interestIndex = RAY;
    uint256 internal _reserve;
    uint256 public lastAccrual;

    event Borrowed(address indexed user, address indexed index, uint256 locked, uint256 usdOut);
    event Repaid(address indexed user, address indexed index, uint256 usdIn, uint256 unlocked);
    event Liquidated(address indexed user, address indexed index, address indexed caller, uint256 sold, uint256 repaid, uint256 lost);

    error BadConfig();
    error NotAccepted();
    error NothingToDo();
    error OverLimit();
    error LoanTooSmall();
    error NotEnoughCash();
    error LoanIsSafe();

    constructor(IERC20 usd_, address[] memory indexes_, uint16[] memory borrowBps_, uint16[] memory safetyBps_)
        ERC20("Sheaf Earn", "seUSD")
        ERC4626(usd_)
    {
        uint256 n = indexes_.length;
        if (n == 0 || n != borrowBps_.length || n != safetyBps_.length) revert BadConfig();
        for (uint256 i; i < n; i++) {
            // the gap below 100% has to cover the sale's costs and a fast fall in price
            if (borrowBps_[i] == 0 || borrowBps_[i] >= safetyBps_[i] || safetyBps_[i] > 8000) revert BadConfig();
            if (markets[indexes_[i]].safetyBps != 0 || indexes_[i] == address(usd_)) revert BadConfig();
            markets[indexes_[i]] = Market(borrowBps_[i], safetyBps_[i]);
            _indexes.push(indexes_[i]);
        }
        usdScale = 10 ** (18 - ERC20(address(usd_)).decimals());
        lastAccrual = block.timestamp;
    }

    // ------------------------------------------------------------------ views

    function indexes() external view returns (address[] memory) {
        return _indexes;
    }

    /// @notice Everything lent out, with interest up to now.
    function totalDebt() public view returns (uint256) {
        (uint256 idx,) = _accrued();
        return totalScaled.mulDiv(idx, RAY);
    }

    /// @notice Set aside to absorb losses. Part of the vault's money, but not of lenders' shares.
    function reserve() public view returns (uint256 r) {
        (, r) = _accrued();
    }

    /// @notice Stablecoin here that can be withdrawn or borrowed right now.
    function available() public view returns (uint256) {
        return _cash().saturatingSub(reserve());
    }

    /// @notice What lenders own: cash plus loans, minus the reserve.
    function totalAssets() public view override returns (uint256) {
        return (_cash() + totalDebt()).saturatingSub(reserve());
    }

    /// @notice Share of lenders' money that is lent out, in basis points.
    function utilizationBps() public view returns (uint256) {
        return _utilization(totalDebt(), reserve());
    }

    /// @notice Yearly interest borrowers pay now, in basis points.
    function borrowRateBps() public view returns (uint256) {
        return _rate(utilizationBps());
    }

    /// @notice Yearly interest lenders earn now, in basis points.
    function lendRateBps() external view returns (uint256) {
        uint256 u = utilizationBps();
        return _rate(u) * u * (BPS - RESERVE_BPS) / (BPS * BPS);
    }

    function debtOf(address user, address index) public view returns (uint256) {
        (uint256 idx,) = _accrued();
        return _debt(loans[user][index].scaled, idx);
    }

    /// @notice Debt as a share of the locked value, in basis points. Needs fresh prices.
    function loanToValueBps(address user, address index) public view returns (uint256) {
        return _ltv(loans[user][index].locked, debtOf(user, index), index);
    }

    function canLiquidate(address user, address index) public view returns (bool) {
        uint256 debt = debtOf(user, index);
        return debt != 0 && _ltv(loans[user][index].locked, debt, index) > markets[index].safetyBps;
    }

    function loanCount() external view returns (uint256) {
        return _open.length();
    }

    /// @notice A page of the loans that are open now, so anyone can watch for unsafe ones.
    function openLoans(uint256 from, uint256 count) external view returns (LoanView[] memory page) {
        uint256 n = _open.length();
        if (from >= n) return page;
        uint256 size = Math.min(count, n - from);
        page = new LoanView[](size);
        for (uint256 i; i < size; i++) {
            LoanKey memory k = _keys[_open.at(from + i)];
            page[i] = LoanView(k.user, k.index, loans[k.user][k.index].locked, debtOf(k.user, k.index));
        }
    }

    // ---------------------------------------------------------------- lenders

    /// @dev Six extra decimals make the first-depositor share-price attack pointless.
    function _decimalsOffset() internal pure override returns (uint8) {
        return 6;
    }

    function maxWithdraw(address owner) public view override returns (uint256) {
        return Math.min(super.maxWithdraw(owner), available());
    }

    function maxRedeem(address owner) public view override returns (uint256) {
        uint256 shares = balanceOf(owner);
        uint256 cash = available();
        return previewRedeem(shares) <= cash ? shares : Math.min(shares, _convertToShares(cash, Math.Rounding.Floor));
    }

    function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override nonReentrant {
        if (assets == 0 || shares == 0) revert NothingToDo();
        _accrue();
        super._deposit(caller, receiver, assets, shares);
    }

    function _withdraw(address caller, address receiver, address owner, uint256 assets, uint256 shares)
        internal
        override
        nonReentrant
    {
        _accrue();
        if (assets > available()) revert NotEnoughCash();
        super._withdraw(caller, receiver, owner, assets, shares);
    }

    // -------------------------------------------------------------- borrowers

    /// @param index   index token to borrow against
    /// @param lock    index tokens to add to the loan (may be 0)
    /// @param usdOut  stablecoin to take (may be 0, to only add safety)
    function borrow(address index, uint256 lock, uint256 usdOut) external nonReentrant {
        Market memory m = markets[index];
        if (m.safetyBps == 0) revert NotAccepted();
        if (lock == 0 && usdOut == 0) revert NothingToDo();
        _accrue();

        Loan memory l = loans[msg.sender][index];
        l.locked += _u128(lock);
        if (usdOut != 0) {
            if (usdOut > available()) revert NotEnoughCash();
            uint256 add = usdOut.mulDiv(RAY, _interestIndex, Math.Rounding.Ceil);
            l.scaled += _u128(add);
            totalScaled += add;
            uint256 debt = _debt(l.scaled, _interestIndex);
            if (debt < MIN_LOAN) revert LoanTooSmall();
            if (_ltv(l.locked, debt, index) > m.borrowBps) revert OverLimit();
        }
        _store(msg.sender, index, l);

        if (lock != 0) IERC20(index).safeTransferFrom(msg.sender, address(this), lock);
        if (usdOut != 0) IERC20(asset()).safeTransfer(msg.sender, usdOut);
        emit Borrowed(msg.sender, index, lock, usdOut);
    }

    /// @param index   the loan's index token
    /// @param usdIn   stablecoin to give back; anything above the debt is not taken
    /// @param unlock  index tokens to take out; use type(uint256).max for all of them
    /// @dev Repaying, and unlocking once nothing is owed, never need a price.
    function repay(address index, uint256 usdIn, uint256 unlock) external nonReentrant {
        _accrue();
        Loan memory l = loans[msg.sender][index];
        uint256 debt = _debt(l.scaled, _interestIndex);
        if (usdIn > debt) usdIn = debt;
        if (unlock == type(uint256).max) unlock = l.locked;
        if (usdIn == 0 && unlock == 0) revert NothingToDo();

        if (usdIn != 0) {
            IERC20(asset()).safeTransferFrom(msg.sender, address(this), usdIn);
            _reduce(l, usdIn, debt);
            debt = _debt(l.scaled, _interestIndex);
            if (debt != 0 && debt < MIN_LOAN) revert LoanTooSmall();
        }
        if (unlock != 0) {
            if (unlock > l.locked) revert OverLimit();
            l.locked -= uint128(unlock);
            if (debt != 0 && _ltv(l.locked, debt, index) > markets[index].borrowBps) revert OverLimit();
        }
        _store(msg.sender, index, l);
        if (unlock != 0) IERC20(index).safeTransfer(msg.sender, unlock);
        emit Repaid(msg.sender, index, usdIn, unlock);
    }

    // ------------------------------------------------------------ liquidation

    /// @notice Sell part of an unsafe loan's index tokens and repay lenders. Open to anyone and
    ///         needs no money: the caller is paid 2% of the sale. Half the debt is repaid at a
    ///         time; all of it when the loan is small or nearly worth less than it owes.
    function liquidate(address user, address index) external nonReentrant returns (uint256 callerPay) {
        _accrue();
        Loan memory l = loans[user][index];
        uint256 debt = _debt(l.scaled, _interestIndex);
        if (debt == 0 || _ltv(l.locked, debt, index) <= markets[index].safetyBps) revert LoanIsSafe();

        uint256 price = IIndex(index).sharePrice();
        uint256 value = uint256(l.locked).mulDiv(price, 1e18) / usdScale; // in stablecoin units
        uint256 sell = l.locked;
        if (debt > SMALL_LOAN && value * BPS >= debt * CLOSE_ALL_BPS) {
            // enough to repay half, pay both fees, and cover the cost of selling
            uint256 want = debt.mulDiv(BPS + CALLER_BPS + PENALTY_BPS + 100, 2 * BPS);
            sell = Math.min(sell, uint256(l.locked).mulDiv(want, value, Math.Rounding.Ceil));
        }

        uint256 minOut = sell.mulDiv(price, 1e18) / usdScale * MIN_SALE_BPS / BPS;
        uint256 got = IIndex(index).redeem(sell, minOut);
        l.locked -= uint128(sell);

        callerPay = got * CALLER_BPS / BPS;
        uint256 left = got - callerPay;
        uint256 repaid;
        uint256 toUser;
        uint256 lost;
        if (l.locked == 0) {
            // everything was sold: lenders first, then the reserve, then the borrower
            repaid = Math.min(left, debt);
            left -= repaid;
            uint256 toReserve = Math.min(left, repaid * PENALTY_BPS / BPS);
            _reserve += toReserve;
            toUser = left - toReserve;
            lost = debt - repaid;
            totalScaled -= l.scaled;
            l.scaled = 0;
            // the reserve takes the loss first; the rest shows up as fewer assets for lenders
            _reserve -= Math.min(lost, _reserve);
        } else {
            uint256 toReserve = left * PENALTY_BPS / BPS;
            _reserve += toReserve;
            repaid = Math.min(left - toReserve, debt);
            toUser = left - toReserve - repaid;
            _reduce(l, repaid, debt);
        }
        _store(user, index, l);

        IERC20 usd = IERC20(asset());
        if (callerPay != 0) usd.safeTransfer(msg.sender, callerPay);
        if (toUser != 0) usd.safeTransfer(user, toUser);
        emit Liquidated(user, index, msg.sender, sell, repaid, lost);
    }

    // --------------------------------------------------------------- internal

    function _cash() internal view returns (uint256) {
        return IERC20(asset()).balanceOf(address(this));
    }

    function _debt(uint256 scaled, uint256 idx) internal pure returns (uint256) {
        return scaled.mulDiv(idx, RAY, Math.Rounding.Ceil);
    }

    /// @dev Debt over locked value, rounded against the borrower.
    function _ltv(uint256 locked, uint256 debt, address index) internal view returns (uint256) {
        if (debt == 0) return 0;
        uint256 value = locked.mulDiv(IIndex(index).sharePrice(), 1e18);
        return value == 0 ? type(uint256).max : (debt * usdScale).mulDiv(BPS, value, Math.Rounding.Ceil);
    }

    /// @dev Take `paid` off a loan. Paying the whole debt clears it exactly, with no dust.
    function _reduce(Loan memory l, uint256 paid, uint256 debt) internal {
        uint256 cut = paid == debt ? l.scaled : Math.min(l.scaled, paid.mulDiv(RAY, _interestIndex));
        l.scaled -= uint128(cut);
        totalScaled -= cut;
    }

    function _store(address user, address index, Loan memory l) internal {
        loans[user][index] = l;
        bytes32 key = keccak256(abi.encode(user, index));
        if (l.scaled != 0) {
            if (_open.add(key)) _keys[key] = LoanKey(user, index);
        } else if (_open.remove(key)) {
            delete _keys[key];
        }
    }

    function _utilization(uint256 debt, uint256 res) internal view returns (uint256) {
        if (debt == 0) return 0;
        uint256 assets = (_cash() + debt).saturatingSub(res);
        return assets <= debt ? BPS : debt * BPS / assets;
    }

    function _rate(uint256 u) internal pure returns (uint256) {
        if (u <= KINK_BPS) return BASE_RATE_BPS + (KINK_RATE_BPS - BASE_RATE_BPS) * u / KINK_BPS;
        return KINK_RATE_BPS + (MAX_RATE_BPS - KINK_RATE_BPS) * (u - KINK_BPS) / (BPS - KINK_BPS);
    }

    /// @dev Interest index and reserve as they stand now, without storing them.
    function _accrued() internal view returns (uint256 idx, uint256 res) {
        idx = _interestIndex;
        res = _reserve;
        uint256 dt = block.timestamp - lastAccrual;
        if (dt == 0 || totalScaled == 0) return (idx, res);
        uint256 before = totalScaled.mulDiv(idx, RAY);
        idx += idx.mulDiv(_rate(_utilization(before, res)) * dt, BPS * YEAR);
        res += (totalScaled.mulDiv(idx, RAY) - before) * RESERVE_BPS / BPS;
    }

    function _accrue() internal {
        (_interestIndex, _reserve) = _accrued();
        lastAccrual = block.timestamp;
    }

    function _u128(uint256 x) internal pure returns (uint128) {
        if (x > type(uint128).max) revert OverLimit();
        return uint128(x);
    }
}
