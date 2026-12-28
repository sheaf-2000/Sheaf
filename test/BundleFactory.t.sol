// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IndexVault} from "../src/IndexVault.sol";
import {BundleFactory} from "../src/BundleFactory.sol";
import {PushOracle} from "../src/PushOracle.sol";
import {TestUSD} from "../src/testnet/TestUSD.sol";
import {TestStock} from "../src/testnet/TestStock.sol";
import {TestExchange} from "../src/testnet/TestExchange.sol";

contract BundleFactoryTest is Test {
    TestUSD usd;
    PushOracle oracle;
    TestExchange ex;
    BundleFactory f;
    address[] all;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public {
        vm.warp(1_800_000_000);
        usd = new TestUSD();
        oracle = new PushOracle(address(this), 4 days);
        ex = new TestExchange(usd, oracle);
        usd.setExchange(address(ex));
        uint256[] memory p = new uint256[](40);
        for (uint256 i; i < 40; i++) {
            all.push(address(new TestStock("S", "S", address(ex))));
            p[i] = (20 + i * 31) * 1e18;
        }
        oracle.setPrices(all, p);
        string[] memory reserved = new string[](2);
        (reserved[0], reserved[1]) = ("SMAG7", "AAPL");
        f = new BundleFactory(IERC20(address(usd)), oracle, ex, 10e6, 10, 50, all, reserved);
        address[2] memory who = [alice, bob];
        for (uint256 i; i < 2; i++) {
            vm.startPrank(who[i]);
            usd.drip();
            usd.approve(address(f), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _pick(uint256 n) internal view returns (address[] memory t, uint16[] memory w) {
        t = new address[](n);
        w = new uint16[](n);
        uint256 left = 10_000;
        for (uint256 i; i < n; i++) {
            t[i] = all[i];
            w[i] = uint16(i == n - 1 ? left : 10_000 / n);
            left -= w[i];
        }
    }

    function _make(address who, string memory sym, uint256 n, uint256 usdIn) internal returns (IndexVault) {
        (address[] memory t, uint16[] memory w) = _pick(n);
        vm.prank(who);
        return IndexVault(f.create("Chip Kings", sym, t, w, usdIn, 0));
    }

    function test_create_givesMakerTheTokens() public {
        IndexVault v = _make(alice, "CHIPS", 8, 1_000e6);
        assertEq(v.name(), "Chip Kings");
        assertEq(v.symbol(), "CHIPS");
        assertEq(v.treasury(), alice, "fees go to the maker");
        assertEq(v.components().length, 8);
        assertApproxEqRel(v.balanceOf(alice), 998e18, 1e15);
        assertEq(v.balanceOf(address(f)), 0, "nothing stays in the factory");
        assertEq(usd.balanceOf(address(f)), 0);
        assertEq(f.bySymbol("CHIPS"), address(v));
        assertTrue(f.isBundle(address(v)));
        assertFalse(v.needsRebalance());
    }

    function test_twentyStocks_wholeLifeAndGas() public {
        uint256 g = gasleft();
        IndexVault v = _make(alice, "BIG20", 20, 5_000e6);
        g -= gasleft();
        assertLt(g, 15_000_000, "fits well inside one block");
        // prices move, anyone rebalances
        uint256[] memory p = new uint256[](40);
        for (uint256 i; i < 40; i++) p[i] = (20 + i * 31) * 1e18 * (i % 2 == 0 ? 130 : 80) / 100;
        oracle.setPrices(all, p);
        assertTrue(v.needsRebalance());
        g = gasleft();
        vm.prank(bob);
        v.rebalance();
        assertLt(g - gasleft(), 8_000_000);
        assertFalse(v.needsRebalance());
        // someone else joins, and leaves both ways
        vm.startPrank(bob);
        usd.approve(address(v), 1_000e6);
        uint256 s = v.deposit(1_000e6, 0);
        assertGt(v.redeem(s / 2, 0), 495e6);
        v.redeemInKind(s - s / 2);
        vm.stopPrank();
        for (uint256 i; i < 20; i++) assertGt(IERC20(all[i]).balanceOf(bob), 0);
        assertApproxEqAbs(usd.balanceOf(alice), 10_000e6 - 5_000e6 + 5e6 + 1e6 + 0.5e6, 0.01e6, "maker earned the fees");
    }

    function test_refusesTooManyOrTooFew() public {
        (address[] memory t, uint16[] memory w) = _pick(21);
        vm.startPrank(alice);
        vm.expectRevert(BundleFactory.BadConfig.selector);
        f.create("Too many", "MANY", t, w, 100e6, 0);
        (t, w) = _pick(1);
        vm.expectRevert(IndexVault.BadConfig.selector);
        f.create("Too few", "FEW", t, w, 100e6, 0);
    }

    function test_refusesUnlistedStock() public {
        (address[] memory t, uint16[] memory w) = _pick(3);
        t[1] = address(new TestStock("Evil", "EVIL", address(this)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BundleFactory.NotListed.selector, t[1]));
        f.create("Trap", "TRAP", t, w, 100e6, 0);
    }

    function test_refusesRepeatsAndBadShares() public {
        (address[] memory t, uint16[] memory w) = _pick(4);
        vm.startPrank(alice);
        t[1] = t[0];
        vm.expectRevert(IndexVault.BadConfig.selector);
        f.create("Repeat", "REP", t, w, 100e6, 0);
        t[1] = all[1];
        w[0] = 2499; // adds up to 99.99%
        vm.expectRevert(IndexVault.BadConfig.selector);
        f.create("Short", "SHORT", t, w, 100e6, 0);
        (w[0], w[1]) = (99, 4901); // one share under 1%
        vm.expectRevert(BundleFactory.BadWeight.selector);
        f.create("Dust", "DUST", t, w, 100e6, 0);
    }

    function test_symbolsAreUniqueAndReserved() public {
        _make(alice, "CHIPS", 3, 100e6);
        (address[] memory t, uint16[] memory w) = _pick(3);
        string[3] memory taken = ["CHIPS", "SMAG7", "AAPL"];
        for (uint256 i; i < 3; i++) {
            vm.prank(bob);
            vm.expectRevert(BundleFactory.SymbolTaken.selector);
            f.create("Copycat", taken[i], t, w, 100e6, 0);
        }
    }

    function test_refusesBadNames() public {
        (address[] memory t, uint16[] memory w) = _pick(3);
        string[8] memory bad = ["", "A", " Lead", "Trail ", "Two  gaps", "<img src=x>", unicode"Mаg", "Abcdefghijklmnopqrstuvwxyz123"];
        for (uint256 i; i < bad.length; i++) {
            vm.prank(alice);
            vm.expectRevert(BundleFactory.BadName.selector);
            f.create(bad[i], "OK1", t, w, 100e6, 0);
        }
        string[5] memory badSym = ["", "A", "chips", "TOOLONG99", "A-B"];
        for (uint256 i; i < badSym.length; i++) {
            vm.prank(alice);
            vm.expectRevert(BundleFactory.BadSymbol.selector);
            f.create("Fine name", badSym[i], t, w, 100e6, 0);
        }
        vm.prank(alice);
        f.create("AI & Chips 2.0", "AI2", t, w, 100e6, 0);
    }

    function test_needsASeedAndHonoursMinShares() public {
        (address[] memory t, uint16[] memory w) = _pick(3);
        vm.startPrank(alice);
        vm.expectRevert(BundleFactory.SeedTooSmall.selector);
        f.create("Tiny", "TINY", t, w, 10e6 - 1, 0);
        vm.expectRevert(IndexVault.Slippage.selector);
        f.create("Slip", "SLIP", t, w, 100e6, 100e18);
        assertEq(f.bundleCount(), 0);
        assertEq(f.bySymbol("SLIP"), address(0), "a failed try does not use up the symbol");
        assertEq(usd.balanceOf(alice), 10_000e6);
    }

    function test_pagesNewestFirst() public {
        IndexVault a = _make(alice, "AA", 2, 10e6);
        IndexVault b = _make(bob, "BB", 3, 20e6);
        IndexVault c = _make(alice, "CC", 4, 30e6);
        BundleFactory.Bundle[] memory l = f.bundles(0, 2);
        assertEq(l.length, 2);
        assertEq(l[0].vault, address(c));
        assertEq(l[1].vault, address(b));
        assertEq(l[1].maker, bob);
        l = f.bundles(2, 50);
        assertEq(l.length, 1);
        assertEq(l[0].vault, address(a));
        assertEq(f.bundles(3, 5).length, 0);
        assertEq(f.bundles(0, type(uint256).max).length, 3);
        uint256[] memory h = f.holdings(alice, 0, 10);
        assertGt(h[0], 0);
        assertEq(h[1], 0);
        assertGt(h[2], 0);
    }

    /// Any legal mix of stocks and shares works, and its maker can take everything back out.
    function testFuzz_anyMixWorks(uint256 seed, uint8 nRaw, uint32 usdRaw) public {
        uint256 n = bound(nRaw, 2, 20);
        uint256 usdIn = bound(usdRaw, 10e6, 10_000e6);
        address[] memory t = new address[](n);
        uint16[] memory w = new uint16[](n);
        uint256 left = 10_000 - n * 100;
        uint256 at = seed % 40;
        for (uint256 i; i < n; i++) {
            t[i] = all[(at + i) % 40];
            uint256 extra = i == n - 1 ? left : uint256(keccak256(abi.encode(seed, i))) % (left + 1);
            w[i] = uint16(100 + extra);
            left -= extra;
        }
        vm.startPrank(alice);
        IndexVault v = IndexVault(f.create("Any mix", "MIX", t, w, usdIn, 0));
        assertFalse(v.needsRebalance());
        assertApproxEqRel(v.nav(), usdIn * 1e12, 0.003e18);
        uint256 out = v.redeem(v.balanceOf(alice), 0);
        vm.stopPrank();
        assertApproxEqRel(out, usdIn, 0.005e18);
        assertLe(out, usdIn, "no free money");
    }
}
