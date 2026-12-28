// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IndexVault} from "../src/IndexVault.sol";
import {PushOracle} from "../src/PushOracle.sol";
import {TestUSD} from "../src/testnet/TestUSD.sol";
import {TestStock} from "../src/testnet/TestStock.sol";
import {TestExchange} from "../src/testnet/TestExchange.sol";

contract IndexVaultTest is Test {
    TestUSD usd;
    PushOracle oracle;
    TestExchange ex;
    IndexVault vault;
    TestStock[3] stocks;
    address[] tokens;

    address keeper = makeAddr("keeper");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    uint256 constant FEE = 10; // 0.10%
    uint256 constant DRIFT = 200; // 2%

    function setUp() public {
        vm.warp(1_800_000_000);
        usd = new TestUSD();
        oracle = new PushOracle(keeper, 1 days);
        ex = new TestExchange(usd, oracle);
        usd.setExchange(address(ex));

        string[3] memory names = ["A", "B", "C"];
        for (uint256 i; i < 3; i++) {
            stocks[i] = new TestStock(names[i], names[i], address(ex));
            tokens.push(address(stocks[i]));
        }
        _setPrices(100e18, 250e18, 40e18);

        uint16[] memory w = new uint16[](3);
        w[0] = 5000;
        w[1] = 3000;
        w[2] = 2000;
        vault = new IndexVault("Test Index", "TIDX", IERC20(address(usd)), oracle, ex, treasury, FEE, DRIFT, tokens, w);

        _fund(alice, 100_000e6);
        _fund(bob, 100_000e6);
        vm.prank(alice);
        usd.approve(address(vault), type(uint256).max);
        vm.prank(bob);
        usd.approve(address(vault), type(uint256).max);
    }

    // ------------------------------------------------------------ deposit

    function test_deposit_buysAtTargetWeights() public {
        vm.prank(alice);
        uint256 shares = vault.deposit(10_000e6, 0);

        uint256[] memory w = vault.currentWeightsBps();
        assertApproxEqAbs(w[0], 5000, 1);
        assertApproxEqAbs(w[1], 3000, 1);
        assertApproxEqAbs(w[2], 2000, 1);
        assertEq(usd.balanceOf(address(vault)), 0, "no idle cash");
        assertEq(usd.balanceOf(treasury), 10e6, "0.10% fee");
        // value in = 10,000 - 0.1% fee - 0.1% spread  ~= 9,980
        assertApproxEqRel(vault.nav(), 9_980.01e18, 1e12);
        assertApproxEqRel(vault.sharePrice(), 1e18, 1e12);
        assertEq(vault.balanceOf(alice), shares);
        assertFalse(vault.needsRebalance());
    }

    function test_secondDepositorPaysOwnCost() public {
        vm.prank(alice);
        uint256 a = vault.deposit(10_000e6, 0);
        uint256 priceBefore = vault.sharePrice();
        vm.prank(bob);
        uint256 b = vault.deposit(10_000e6, 0);
        // bob's deposit does not dilute alice
        assertApproxEqAbs(vault.sharePrice(), priceBefore, 1e6);
        assertApproxEqRel(a, b, 1e12);
    }

    function test_deposit_slippageGuard() public {
        vm.prank(alice);
        vm.expectRevert(IndexVault.Slippage.selector);
        vault.deposit(10_000e6, 10_000e18);
    }

    function test_firstDepositTooSmall() public {
        vm.prank(alice);
        vm.expectRevert(IndexVault.FirstDepositTooSmall.selector);
        vault.deposit(1e6, 0);
    }

    /// Donating tokens to an empty vault must not let the first depositor steal from the second.
    function test_noInflationAttack() public {
        vm.startPrank(alice);
        vault.deposit(2e6, 0);
        // alice donates a large amount directly to the vault to pump the share price
        ex.buy(tokens[0], 50_000e6, address(vault));
        vm.stopPrank();

        vm.prank(bob);
        uint256 bobShares = vault.deposit(10_000e6, 0);
        vm.prank(bob);
        uint256 out = vault.redeem(bobShares, 0);
        // bob only loses fees + spread (about 0.4%), not his deposit
        assertGt(out, 9_950e6);
    }

    // ------------------------------------------------------------- redeem

    function test_redeem_roundTripCost() public {
        vm.startPrank(alice);
        uint256 shares = vault.deposit(10_000e6, 0);
        uint256 out = vault.redeem(shares, 0);
        vm.stopPrank();
        // 0.1% fee + 0.1% spread in, 0.1% spread + 0.1% fee out  ~= 0.4%
        assertApproxEqRel(out, 9_960.06e6, 1e14);
        assertEq(vault.balanceOf(alice), 0);
    }

    function test_redeem_slippageGuard() public {
        vm.startPrank(alice);
        uint256 shares = vault.deposit(10_000e6, 0);
        vm.expectRevert(IndexVault.Slippage.selector);
        vault.redeem(shares, 10_000e6);
        vm.stopPrank();
    }

    function test_redeem_tracksPrices() public {
        vm.prank(alice);
        uint256 shares = vault.deposit(10_000e6, 0);
        // every component +10%
        _setPrices(110e18, 275e18, 44e18);
        assertApproxEqRel(vault.sharePrice(), 1.1e18, 1e12);
        vm.prank(alice);
        uint256 out = vault.redeem(shares, 0);
        assertApproxEqRel(out, 10_956e6, 1e15);
    }

    function test_redeemInKind_worksWithStaleOracle() public {
        vm.prank(alice);
        uint256 shares = vault.deposit(10_000e6, 0);
        vm.warp(block.timestamp + 30 days); // prices are now stale

        vm.prank(alice);
        vm.expectRevert();
        vault.redeem(shares, 0);

        uint256 vaultA = stocks[0].balanceOf(address(vault));
        vm.prank(alice);
        vault.redeemInKind(shares);
        // alice gets essentially everything (dead shares keep a dust slice)
        assertApproxEqRel(stocks[0].balanceOf(alice), vaultA, 1e12);
        assertGt(stocks[1].balanceOf(alice), 0);
        assertGt(stocks[2].balanceOf(alice), 0);
    }

    // ---------------------------------------------------------- rebalance

    function test_rebalance_onlyWhenDrifted() public {
        vm.prank(alice);
        vault.deposit(10_000e6, 0);
        vm.expectRevert(IndexVault.NoRebalanceNeeded.selector);
        vault.rebalance();

        // small move: A +3% => weight 50.75%, inside the 2% band
        _setPrices(103e18, 250e18, 40e18);
        assertFalse(vault.needsRebalance());
    }

    function test_rebalance_restoresTargets_anyoneCanCall() public {
        vm.prank(alice);
        vault.deposit(10_000e6, 0);
        // A +30%: weight goes to ~56.5%
        _setPrices(130e18, 250e18, 40e18);
        assertTrue(vault.needsRebalance());
        uint256 navBefore = vault.nav();

        vm.prank(bob); // a stranger
        vault.rebalance();

        uint256[] memory w = vault.currentWeightsBps();
        assertApproxEqAbs(w[0], 5000, 3);
        assertApproxEqAbs(w[1], 3000, 3);
        assertApproxEqAbs(w[2], 2000, 3);
        assertFalse(vault.needsRebalance());
        // cost: spread on the traded slice only, far below 1%
        assertGt(vault.nav(), navBefore * 9990 / 10_000);
        assertLt(usd.balanceOf(address(vault)), 1e6, "cash fully redeployed");
    }

    function test_rebalance_afterCrash() public {
        vm.prank(alice);
        vault.deposit(10_000e6, 0);
        _setPrices(100e18, 250e18, 12e18); // C -70%
        assertTrue(vault.needsRebalance());
        vault.rebalance();
        uint256[] memory w = vault.currentWeightsBps();
        assertApproxEqAbs(w[2], 2000, 3);
    }

    // ------------------------------------------------------------- config

    function test_constructor_rejectsBadConfig() public {
        uint16[] memory w = new uint16[](3);
        w[0] = 5000;
        w[1] = 3000;
        w[2] = 1000; // sums to 9000
        vm.expectRevert(IndexVault.BadConfig.selector);
        new IndexVault("x", "x", IERC20(address(usd)), oracle, ex, treasury, FEE, DRIFT, tokens, w);

        w[2] = 2000;
        vm.expectRevert(IndexVault.BadConfig.selector); // fee above the 1% cap
        new IndexVault("x", "x", IERC20(address(usd)), oracle, ex, treasury, 101, DRIFT, tokens, w);

        address[] memory dup = new address[](3);
        dup[0] = tokens[0];
        dup[1] = tokens[0];
        dup[2] = tokens[2];
        vm.expectRevert(IndexVault.BadConfig.selector);
        new IndexVault("x", "x", IERC20(address(usd)), oracle, ex, treasury, FEE, DRIFT, dup, w);
    }

    function test_oracle_access() public {
        uint256[] memory p = new uint256[](3);
        p[0] = p[1] = p[2] = 1e18;
        vm.prank(alice);
        vm.expectRevert(PushOracle.NotAuthorized.selector);
        oracle.setPrices(tokens, p);
    }

    function test_faucet() public {
        address carol = makeAddr("carol");
        vm.startPrank(carol);
        usd.drip();
        assertEq(usd.balanceOf(carol), 10_000e6);
        vm.expectRevert();
        usd.drip();
        vm.warp(block.timestamp + 1 hours);
        usd.drip();
        assertEq(usd.balanceOf(carol), 20_000e6);
        vm.stopPrank();
    }

    // --------------------------------------------------------------- fuzz

    /// Whatever the deposits, price moves and rebalances, a holder can always get out, and never
    /// gets out more than the vault is worth to them.
    function testFuzz_solvency(uint256 a, uint256 b, uint256 pa, uint256 pb, uint256 pc, bool doRebalance) public {
        a = bound(a, 10e6, 90_000e6);
        b = bound(b, 10e6, 90_000e6);
        vm.prank(alice);
        uint256 sa = vault.deposit(a, 0);
        vm.prank(bob);
        uint256 sb = vault.deposit(b, 0);

        _setPrices(bound(pa, 10e18, 1000e18), bound(pb, 25e18, 2500e18), bound(pc, 4e18, 400e18));
        if (doRebalance && vault.needsRebalance()) vault.rebalance();

        uint256 nav = vault.nav();
        uint256 supply = vault.totalSupply();
        uint256 aliceValue = nav * sa / supply / 1e12;

        vm.prank(alice);
        uint256 outA = vault.redeem(sa, 0);
        assertLe(outA, aliceValue, "never more than her share");
        assertApproxEqRel(outA, aliceValue * 9980 / 10_000, 1e15, "share minus fee and spread");

        vm.prank(bob);
        uint256 outB = vault.redeem(sb, 0);
        assertGt(outB, 0);
        // only the locked dead shares' dust is left
        assertLt(vault.nav(), 1e15);
    }

    // ------------------------------------------------------------ helpers

    function _setPrices(uint256 a, uint256 b, uint256 c) internal {
        uint256[] memory p = new uint256[](3);
        p[0] = a;
        p[1] = b;
        p[2] = c;
        vm.prank(keeper);
        oracle.setPrices(tokens, p);
    }

    function _fund(address who, uint256 amount) internal {
        vm.prank(address(ex));
        usd.mint(who, amount);
    }
}
