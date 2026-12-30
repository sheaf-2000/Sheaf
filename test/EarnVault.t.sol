// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IndexVault} from "../src/IndexVault.sol";
import {EarnVault} from "../src/EarnVault.sol";
import {PushOracle} from "../src/PushOracle.sol";
import {TestUSD} from "../src/testnet/TestUSD.sol";
import {TestStock} from "../src/testnet/TestStock.sol";
import {TestExchange} from "../src/testnet/TestExchange.sol";

contract EarnBase is Test {
    TestUSD usd;
    PushOracle oracle;
    TestExchange ex;
    IndexVault mag;
    IndexVault cry;
    EarnVault earn;
    address[] tokens;

    address keeper = makeAddr("keeper");
    address lender = makeAddr("lender");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address bot = makeAddr("bot");

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        usd = new TestUSD();
        oracle = new PushOracle(keeper, 4 days);
        ex = new TestExchange(usd, oracle);
        usd.setExchange(address(ex));
        for (uint256 i; i < 2; i++) tokens.push(address(new TestStock("S", "S", address(ex))));
        prices(1e18);
        uint16[] memory w = new uint16[](2);
        w[0] = w[1] = 5000;
        mag = new IndexVault("Mag", "MAG", IERC20(address(usd)), oracle, ex, address(1), 10, 50, tokens, w);
        cry = new IndexVault("Cry", "CRY", IERC20(address(usd)), oracle, ex, address(1), 10, 50, tokens, w);
        address[] memory ix = new address[](2);
        uint16[] memory b = new uint16[](2);
        uint16[] memory s = new uint16[](2);
        (ix[0], ix[1], b[0], b[1], s[0], s[1]) = (address(mag), address(cry), 5000, 3500, 6500, 5000);
        earn = new EarnVault(IERC20(address(usd)), ix, b, s);

        address[4] memory who = [lender, alice, bob, bot];
        for (uint256 i; i < 4; i++) {
            fund(who[i], 1_000_000e6);
            vm.startPrank(who[i]);
            usd.approve(address(earn), type(uint256).max);
            usd.approve(address(mag), type(uint256).max);
            usd.approve(address(cry), type(uint256).max);
            mag.approve(address(earn), type(uint256).max);
            cry.approve(address(earn), type(uint256).max);
            vm.stopPrank();
        }
        usd.balanceOf(lender);
        vm.prank(bob);
        usd.transfer(address(2), 999_000e6);
        vm.prank(bot);
        usd.transfer(address(2), 1_000_000e6);
    }

    /// every stock at 100 * scale
    function prices(uint256 scale) internal {
        uint256[] memory p = new uint256[](2);
        p[0] = 100 * scale;
        p[1] = 50 * scale;
        vm.prank(keeper);
        oracle.setPrices(tokens, p);
    }

    function fund(address who, uint256 amt) internal {
        vm.prank(address(ex));
        usd.mint(who, amt);
    }

    function lend(uint256 amt) internal {
        vm.prank(lender);
        earn.deposit(amt, lender);
    }

    /// alice buys `amt` of the index and borrows `out` against all of it
    function open(IndexVault ix, uint256 amt, uint256 out) internal returns (uint256 shares) {
        vm.startPrank(alice);
        shares = ix.deposit(amt, 0);
        earn.borrow(address(ix), shares, out);
        vm.stopPrank();
    }
}

contract EarnVaultTest is EarnBase {
    function test_lend_and_withdraw() public {
        lend(10_000e6);
        assertEq(earn.totalAssets(), 10_000e6);
        vm.startPrank(lender);
        earn.withdraw(4_000e6, lender, lender);
        earn.redeem(earn.balanceOf(lender), lender, lender);
        vm.stopPrank();
        assertApproxEqAbs(usd.balanceOf(lender), 1_000_000e6, 1);
    }

    function test_borrow_limit_perIndex() public {
        lend(50_000e6);
        vm.startPrank(alice);
        uint256 s = mag.deposit(10_000e6, 0);
        uint256 v = s * mag.sharePrice() / 1e18 / 1e12;
        vm.expectRevert(EarnVault.OverLimit.selector);
        earn.borrow(address(mag), s, v / 2 + 1e6);
        earn.borrow(address(mag), s, v / 2 - 1);
        s = cry.deposit(10_000e6, 0);
        vm.expectRevert(EarnVault.OverLimit.selector);
        earn.borrow(address(cry), s, 4_000e6);
        earn.borrow(address(cry), s, 3_400e6);
        vm.stopPrank();
        assertEq(earn.loanCount(), 2);
        assertEq(earn.openLoans(0, 10).length, 2);
        assertEq(earn.openLoans(1, 10)[0].index, address(cry));
    }

    function test_interest_goesToLenders_andReserve() public {
        lend(10_000e6);
        open(mag, 20_000e6, 8_000e6); // 80% lent: 8% a year
        assertEq(earn.borrowRateBps(), 800);
        assertEq(earn.lendRateBps(), 576);
        vm.warp(block.timestamp + 365 days);
        assertApproxEqAbs(earn.debtOf(alice, address(mag)), 8_640e6, 2);
        assertApproxEqAbs(earn.reserve(), 64e6, 2);
        assertApproxEqAbs(earn.totalAssets(), 10_576e6, 3);

        vm.startPrank(alice); // prices are a year old here: repaying and leaving still work
        earn.repay(address(mag), type(uint256).max, type(uint256).max);
        vm.stopPrank();
        assertEq(earn.debtOf(alice, address(mag)), 0);
        assertEq(earn.totalScaled(), 0);
        assertEq(earn.loanCount(), 0);
        assertGt(mag.balanceOf(alice), 0);
        vm.startPrank(lender);
        earn.redeem(earn.balanceOf(lender), lender, lender);
        assertApproxEqAbs(usd.balanceOf(lender), 1_000_576e6, 3);
        vm.stopPrank();
    }

    function test_lenders_cannotTakeWhatIsLent() public {
        lend(10_000e6);
        open(mag, 30_000e6, 9_000e6);
        assertEq(earn.maxWithdraw(lender), 1_000e6);
        vm.prank(lender);
        vm.expectRevert();
        earn.withdraw(1_001e6, lender, lender);
        vm.prank(lender);
        earn.withdraw(1_000e6, lender, lender);
        assertEq(earn.borrowRateBps(), 6000);
    }

    function test_stalePrice_blocksBorrowing_notRepaying() public {
        lend(10_000e6);
        uint256 s = open(mag, 10_000e6, 2_000e6);
        vm.warp(block.timestamp + 5 days);
        vm.startPrank(alice);
        vm.expectRevert();
        earn.borrow(address(mag), 0, 100e6);
        vm.expectRevert();
        earn.repay(address(mag), 0, s / 10);
        earn.repay(address(mag), 1_000e6, 0);
        vm.stopPrank();
        vm.expectRevert();
        earn.liquidate(alice, address(mag));
    }

    function test_safeLoan_cannotBeLiquidated() public {
        lend(10_000e6);
        open(mag, 10_000e6, 4_900e6);
        vm.expectRevert(EarnVault.LoanIsSafe.selector);
        earn.liquidate(alice, address(mag));
        prices(0.78e18); // 63%
        vm.expectRevert(EarnVault.LoanIsSafe.selector);
        earn.liquidate(alice, address(mag));
        vm.expectRevert(EarnVault.LoanIsSafe.selector);
        earn.liquidate(bob, address(mag));
    }

    function test_partialLiquidation_makesLoanSafe() public {
        lend(10_000e6);
        uint256 s = open(mag, 10_000e6, 4_900e6);
        prices(0.72e18); // about 68%
        assertTrue(earn.canLiquidate(alice, address(mag)));
        uint256 assets = earn.totalAssets();
        vm.prank(bot);
        uint256 pay = earn.liquidate(alice, address(mag));
        assertEq(usd.balanceOf(bot), pay);
        assertApproxEqRel(pay, 51e6, 0.02e18);
        assertFalse(earn.canLiquidate(alice, address(mag)));
        assertApproxEqRel(earn.debtOf(alice, address(mag)), 2_450e6, 0.01e18);
        assertLt(earn.loanToValueBps(alice, address(mag)), 5600);
        (uint128 locked,) = earn.loans(alice, address(mag));
        assertGt(locked, s / 2);
        assertGt(earn.reserve(), 0);
        assertGe(earn.totalAssets(), assets - 2);
    }

    function test_deepFall_closesAll_andReturnsTheRest() public {
        lend(10_000e6);
        open(mag, 10_000e6, 4_900e6);
        prices(0.55e18); // worth ~5,489 against 4,900: under 115%
        uint256 before = usd.balanceOf(alice);
        vm.prank(bot);
        earn.liquidate(alice, address(mag));
        assertEq(earn.loanCount(), 0);
        assertGt(usd.balanceOf(alice), before);
        assertGe(earn.totalAssets(), 10_000e6 - 2);
    }

    function test_crash_reserveFirst_thenLendersShareTheLoss() public {
        lend(10_000e6);
        open(mag, 10_000e6, 4_900e6);
        prices(0.4e18); // worth ~3,992 against 4,900
        vm.prank(bot);
        earn.liquidate(alice, address(mag));
        assertEq(earn.debtOf(alice, address(mag)), 0);
        assertEq(earn.reserve(), 0);
        // the loss is real and lands on lenders, and what is left can all be withdrawn
        assertApproxEqRel(earn.totalAssets(), 9_004e6, 0.01e18);
        vm.startPrank(lender);
        earn.redeem(earn.balanceOf(lender), lender, lender);
        vm.stopPrank();
        assertLt(usd.balanceOf(address(earn)), 10);
    }

    function test_onlyListedIndexes_andSizes() public {
        lend(10_000e6);
        vm.startPrank(alice);
        vm.expectRevert(EarnVault.NotAccepted.selector);
        earn.borrow(tokens[0], 1, 1);
        uint256 s = mag.deposit(1_000e6, 0);
        vm.expectRevert(EarnVault.LoanTooSmall.selector);
        earn.borrow(address(mag), s, 9e6);
        earn.borrow(address(mag), s, 100e6);
        vm.expectRevert(EarnVault.LoanTooSmall.selector);
        earn.repay(address(mag), 95e6, 0);
        vm.expectRevert(EarnVault.OverLimit.selector);
        earn.repay(address(mag), 0, type(uint256).max);
        vm.stopPrank();
    }

    function test_firstDepositor_cannotStealByDonating() public {
        vm.startPrank(alice);
        earn.deposit(1, alice);
        usd.transfer(address(earn), 10_000e6);
        vm.stopPrank();
        lend(5_000e6);
        uint256 worth = earn.convertToAssets(earn.balanceOf(lender));
        assertGt(worth, 4_980e6);
        assertLt(earn.convertToAssets(earn.balanceOf(alice)), 10_000e6);
    }

    function test_constructor_rejectsUnsafeLimits() public {
        address[] memory ix = new address[](1);
        uint16[] memory b = new uint16[](1);
        uint16[] memory s = new uint16[](1);
        (ix[0], b[0], s[0]) = (address(mag), 6500, 6500);
        vm.expectRevert(EarnVault.BadConfig.selector);
        new EarnVault(IERC20(address(usd)), ix, b, s);
        (b[0], s[0]) = (5000, 8001);
        vm.expectRevert(EarnVault.BadConfig.selector);
        new EarnVault(IERC20(address(usd)), ix, b, s);
    }

    /// Any size, any price: an unsafe loan can always be liquidated, never makes the loan worse
    /// while it is worth more than it owes, and lenders lose nothing unless it was underwater.
    function testFuzz_liquidation(uint256 amt, uint256 ltv, uint256 px, uint256 wait) public {
        amt = bound(amt, 100e6, 500_000e6);
        ltv = bound(ltv, 1500, 4990);
        px = bound(px, 0.05e18, 1e18);
        wait = bound(wait, 0, 4 days);
        lend(400_000e6);
        vm.startPrank(alice);
        uint256 s = mag.deposit(amt, 0);
        uint256 out = s * mag.sharePrice() / 1e30 * ltv / 10_000;
        earn.borrow(address(mag), s, out);
        vm.stopPrank();
        vm.warp(block.timestamp + wait);
        prices(px);
        if (!earn.canLiquidate(alice, address(mag))) return;
        uint256 before = earn.loanToValueBps(alice, address(mag));
        uint256 assets = earn.totalAssets();
        vm.prank(bot);
        earn.liquidate(alice, address(mag));
        uint256 afterLtv = earn.loanToValueBps(alice, address(mag));
        assertLt(afterLtv, before);
        if (before < 9_700) assertGe(earn.totalAssets() + 3, assets, "lenders whole");
        assertLe(earn.reserve(), usd.balanceOf(address(earn)) + earn.totalDebt());
    }
}

/// Random users doing random things while prices move and time passes.
contract Handler is Test {
    EarnVault earn;
    IndexVault[] ix;
    TestUSD usd;
    PushOracle oracle;
    address keeper;
    address[] tokens;
    address[3] who;
    uint256 public lost;
    uint256 public liquidations;

    constructor(EarnVault e, IndexVault[] memory v, TestUSD u, PushOracle o, address k, address[] memory t, address[3] memory w) {
        (earn, ix, usd, oracle, keeper, tokens, who) = (e, v, u, o, k, t, w);
    }

    function lend(uint256 w, uint256 amt) external {
        address u = who[w % 3];
        amt = bound(amt, 0, usd.balanceOf(u) / 4);
        if (amt < 1e6) return;
        vm.prank(u);
        earn.deposit(amt, u);
    }

    function leave(uint256 w, uint256 part) external {
        address u = who[w % 3];
        uint256 s = bound(part, 0, earn.maxRedeem(u));
        if (earn.previewRedeem(s) == 0) return;
        vm.prank(u);
        earn.redeem(s, u, u);
    }

    function borrow(uint256 w, uint256 i, uint256 amt, uint256 ltv) external {
        address u = who[w % 3];
        IndexVault v = ix[i % ix.length];
        amt = bound(amt, 0, usd.balanceOf(u) / 4);
        if (amt < 50e6) return;
        vm.startPrank(u);
        uint256 s = v.deposit(amt, 0);
        (uint16 cap,) = earn.markets(address(v));
        uint256 out = s * v.sharePrice() / 1e30 * bound(ltv, cap / 2, cap - 10) / 10_000;
        if (out > earn.available()) out = earn.available();
        if (out < 10e6) out = 0;
        try earn.borrow(address(v), s, out) {} catch {}
        vm.stopPrank();
    }

    function repay(uint256 w, uint256 i, uint256 amt, bool all) external {
        address u = who[w % 3];
        address v = address(ix[i % ix.length]);
        uint256 debt = earn.debtOf(u, v);
        if (debt == 0) return;
        vm.prank(u);
        try earn.repay(v, all ? type(uint256).max : bound(amt, 1, debt), all ? type(uint256).max : 0) {} catch {}
    }

    function move(uint256 a, uint256 b, uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 3 days));
        uint256[] memory p = new uint256[](tokens.length);
        for (uint256 i; i < p.length; i++) {
            (uint192 cur,) = oracle.entries(tokens[i]);
            p[i] = uint256(cur) * bound(uint256(keccak256(abi.encode(a, b, i))), 60, 145) / 100;
            p[i] = bound(p[i], 1e18, 10_000e18);
        }
        vm.prank(keeper);
        oracle.setPrices(tokens, p);
    }

    function liquidate() external {
        EarnVault.LoanView[] memory all = earn.openLoans(0, 30);
        for (uint256 i; i < all.length; i++) {
            for (uint256 k; k < 6 && earn.canLiquidate(all[i].user, all[i].index); k++) {
                earn.liquidate(all[i].user, all[i].index); // must never revert for an unsafe loan
                liquidations++;
            }
            assertFalse(earn.canLiquidate(all[i].user, all[i].index), "always ends safe or closed");
        }
    }
}

contract EarnInvariants is EarnBase {
    Handler h;

    function _list() internal view virtual returns (IndexVault[] memory v) {
        v = new IndexVault[](2);
        (v[0], v[1]) = (mag, cry);
    }

    function setUp() public virtual override {
        super.setUp();
        fund(bob, 1_000_000e6);
        lend(100_000e6);
        h = new Handler(earn, _list(), usd, oracle, keeper, tokens, [lender, alice, bob]);
        targetContract(address(h));
    }

    /// The random runs above are only worth something if they really do reach liquidations.
    function test_randomRuns_reachLiquidations() public {
        for (uint256 i; i < 400; i++) {
            uint256 r = uint256(keccak256(abi.encode(i)));
            h.borrow(r, r >> 8, r >> 16, r >> 24);
            if (i % 40 == 0) { fund(alice, 200_000e6); fund(bob, 200_000e6); fund(lender, 400_000e6); h.lend(0, type(uint256).max); }
            if (i % 3 == 0) h.move(r >> 32, r >> 40, r >> 48);
            h.liquidate();
            if (i % 5 == 0) h.repay(r >> 3, r >> 9, r >> 17, r % 2 == 0);
        }
        assertGt(h.liquidations(), 10);
        invariant_books();
    }

    /// forge-config: default.invariant.runs = 150
    /// forge-config: default.invariant.depth = 80
    /// forge-config: default.invariant.fail-on-revert = true
    function invariant_books() public view {
        address[3] memory who = [lender, alice, bob];
        IndexVault[] memory all = _list();
        uint256 scaled;
        uint256 debts;
        uint256 worth;
        uint256 count;
        for (uint256 i; i < 3; i++) {
            worth += earn.convertToAssets(earn.balanceOf(who[i]));
            for (uint256 j; j < all.length; j++) {
                address v = address(all[j]);
                (, uint128 sc) = earn.loans(who[i], v);
                scaled += sc;
                debts += earn.debtOf(who[i], v);
                if (sc != 0) count++;
            }
        }
        assertEq(scaled, earn.totalScaled(), "loans add up");
        assertApproxEqAbs(debts, earn.totalDebt(), 3 * all.length, "debts add up");
        assertEq(count, earn.loanCount(), "open list matches");
        assertLe(worth, earn.totalAssets(), "never promises more than it has");
        assertLe(earn.available(), usd.balanceOf(address(earn)), "cash is there");
        // every index token locked by someone is still here
        for (uint256 j; j < all.length; j++) {
            IndexVault v = all[j];
            uint256 sum;
            for (uint256 i; i < 3; i++) {
                (uint128 lk,) = earn.loans(who[i], address(v));
                sum += lk;
            }
            assertGe(v.balanceOf(address(earn)), sum, "locked tokens are here");
        }
    }
}

/// The pool that is live: six indexes, each with its own limits and stocks nobody else holds here,
/// so one can crash while the others stand still.
abstract contract SixIndexes is EarnBase {
    IndexVault[] six;
    //                       Mag 7         Crypto Chips Banks Energy Health
    uint16[6] most = [uint16(5000), 3500, 4000, 5000, 5000, 5500];
    uint16[6] safe = [uint16(6500), 5000, 5500, 6500, 6500, 7000];
    // each one's sharpest fall over five trading days or fewer, 30 Dec 2025 to 29 Dec 2026, in basis points
    uint16[6] week = [uint16(1090), 2630, 2390, 1070, 1090, 800];

    function setUp() public virtual override {
        super.setUp();
        delete tokens;
        for (uint256 i; i < 12; i++) tokens.push(address(new TestStock("S", "S", address(ex))));
        _all(1e18);
        uint16[] memory w = new uint16[](2);
        w[0] = w[1] = 5000;
        address[] memory ix = new address[](6);
        uint16[] memory b = new uint16[](6);
        uint16[] memory s = new uint16[](6);
        for (uint256 i; i < 6; i++) {
            address[] memory pair = new address[](2);
            (pair[0], pair[1]) = (tokens[2 * i], tokens[2 * i + 1]);
            six.push(new IndexVault("Six", "SIX", IERC20(address(usd)), oracle, ex, address(1), 10, 50, pair, w));
            (ix[i], b[i], s[i]) = (address(six[i]), most[i], safe[i]);
        }
        earn = new EarnVault(IERC20(address(usd)), ix, b, s);
        address[3] memory who = [lender, alice, bob];
        for (uint256 i; i < 3; i++) {
            fund(who[i], 1_000_000e6);
            vm.startPrank(who[i]);
            usd.approve(address(earn), type(uint256).max);
            for (uint256 j; j < 6; j++) {
                usd.approve(address(six[j]), type(uint256).max);
                six[j].approve(address(earn), type(uint256).max);
            }
            vm.stopPrank();
        }
    }

    function _set(uint256 i, uint256 scale) internal {
        address[] memory t = new address[](2);
        uint256[] memory p = new uint256[](2);
        (t[0], t[1], p[0], p[1]) = (tokens[2 * i], tokens[2 * i + 1], 100 * scale, 50 * scale);
        vm.prank(keeper);
        oracle.setPrices(t, p);
    }

    function _all(uint256 scale) internal {
        for (uint256 i; i < 6; i++) _set(i, scale);
    }

    /// alice puts $10,000 in index `i` and borrows `bps` of its value
    function _loan(uint256 i, uint256 bps) internal returns (uint256 out) {
        vm.startPrank(alice);
        uint256 s = six[i].deposit(10_000e6, 0);
        out = s * six[i].sharePrice() / 1e30 * bps / 10_000;
        earn.borrow(address(six[i]), s, out);
        vm.stopPrank();
    }

    function _debt(uint256 i) internal view returns (uint256) {
        return earn.debtOf(alice, address(six[i]));
    }

    function _unsafe(uint256 i) internal view returns (bool) {
        return earn.canLiquidate(alice, address(six[i]));
    }
}

contract EarnSixTest is SixIndexes {
    function test_everyIndex_hasItsOwnLimit() public {
        lend(100_000e6);
        assertEq(earn.indexes().length, 6);
        for (uint256 i; i < 6; i++) {
            vm.startPrank(alice);
            uint256 s = six[i].deposit(10_000e6, 0);
            uint256 worth = s * six[i].sharePrice() / 1e30;
            vm.expectRevert(EarnVault.OverLimit.selector);
            earn.borrow(address(six[i]), s, worth * (most[i] + 5) / 10_000);
            earn.borrow(address(six[i]), s, worth * most[i] / 10_000 - 1);
            vm.expectRevert(EarnVault.OverLimit.selector);
            earn.borrow(address(six[i]), 0, 10e6); // nothing more on top, whatever is locked elsewhere
            vm.stopPrank();
        }
        assertEq(earn.loanCount(), 6);
    }

    /// The rule the limits were set by.
    function test_atTheLimit_eachSurvivesItsOwnWorstWeek() public {
        lend(100_000e6);
        for (uint256 i; i < 6; i++) _loan(i, most[i] - 1);
        vm.warp(block.timestamp + 3 days);
        for (uint256 i; i < 6; i++) {
            _set(i, 1e18 * (10_000 - uint256(week[i])) / 10_000);
            assertFalse(_unsafe(i), "worst week at the limit is not a sale");
            _set(i, 1e18 * uint256(most[i]) / safe[i] * 99 / 100);
            assertTrue(_unsafe(i), "past the line it is");
        }
    }

    function test_oneCrash_leavesTheOtherFiveAlone() public {
        lend(100_000e6);
        for (uint256 i; i < 6; i++) _loan(i, most[i] - 1);
        for (uint256 c; c < 6; c++) {
            uint256[6] memory was;
            for (uint256 i; i < 6; i++) was[i] = _debt(i);
            uint256 assets = earn.totalAssets();
            _set(c, 1e18 * uint256(most[c]) / safe[c] * 92 / 100);
            for (uint256 i; i < 6; i++) assertEq(_unsafe(i), i == c, "only the one that fell");
            vm.prank(bot);
            earn.liquidate(alice, address(six[c]));
            assertFalse(_unsafe(c));
            for (uint256 i; i < 6; i++) {
                if (i == c) assertLt(_debt(i), was[i] * 6 / 10);
                else assertEq(_debt(i), was[i], "untouched");
            }
            assertGe(earn.totalAssets() + 3, assets, "lenders whole");
            vm.prank(alice); // out of the way, so the next one is alone again
            earn.repay(address(six[c]), type(uint256).max, type(uint256).max);
            _set(c, 1e18);
            _loan(c, most[c] - 1);
        }
    }

    /// Every loan at its limit, and everything falls 30% at once before anyone can act.
    function test_everythingFallsAtOnce_lendersLoseNothing() public {
        lend(60_000e6);
        for (uint256 i; i < 6; i++) _loan(i, most[i] - 1);
        uint256 assets = earn.totalAssets();
        _all(0.7e18);
        uint256 sold;
        for (uint256 i; i < 6; i++) {
            while (_unsafe(i)) {
                vm.prank(bot);
                earn.liquidate(alice, address(six[i]));
                sold++;
            }
        }
        assertGe(sold, 5);
        assertGe(earn.totalAssets() + 6, assets, "lenders whole");
        assertGt(earn.reserve(), 0);
        assertGt(usd.balanceOf(bot), 0);
    }

    /// Any of the six, any loan, any fall: always sellable, always ends safe or closed, and lenders are
    /// whole unless the loan was worth more than its collateral when it was sold.
    function testFuzz_anyIndex_anyFall(uint256 i, uint256 bps, uint256 px, uint256 wait) public {
        i = bound(i, 0, 5);
        bps = bound(bps, 1000, most[i] - 1);
        px = bound(px, 0.05e18, 1.2e18);
        lend(50_000e6);
        _loan(i, bps);
        vm.warp(block.timestamp + bound(wait, 0, 30 days));
        _all(1e18);
        _set(i, px);
        uint256 at = earn.loanToValueBps(alice, address(six[i]));
        uint256 assets = earn.totalAssets();
        assertEq(_unsafe(i), at > safe[i]);
        for (uint256 k; k < 8 && _unsafe(i); k++) {
            vm.prank(bot);
            earn.liquidate(alice, address(six[i]));
        }
        assertFalse(_unsafe(i), "ends safe or closed");
        if (at < 9_300) assertGe(earn.totalAssets() + 8, assets, "lenders whole");
    }
}

contract EarnSixInvariants is SixIndexes, EarnInvariants {
    function _list() internal view override returns (IndexVault[] memory) {
        return six;
    }

    function setUp() public override(SixIndexes, EarnInvariants) {
        SixIndexes.setUp();
        lend(100_000e6);
        h = new Handler(earn, six, usd, oracle, keeper, tokens, [lender, alice, bob]);
        targetContract(address(h));
    }
}
