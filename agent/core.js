// One agent pass: refresh on-chain prices if they moved, then rebalance any drifted index
// and sell down any loan that has become unsafe.
// Shared by the command-line agent (agent/agent.js) and the hosted endpoint (api/agent.js).
import { parseAbi } from "viem";
import { vaultAbi, oracleAbi, earnAbi, factoryAbi } from "../web/abi.js";
import { fetchLivePrices, simulatePrices } from "./prices.js";

const VAULT = parseAbi(vaultAbi);
const ORACLE = parseAbi(oracleAbi);
const EARN = parseAbi(earnAbi);
const FACTORY = parseAbi(factoryAbi);
const MAX_MADE = 6; // bundles people made that one pass may rebalance
const MOVE_BPS = 20n; // push when any price moved 0.20%
const HEARTBEAT_SEC = 6 * 3600; // or when the last push is this old

/**
 * @param minGapSec  skip the pass if prices were pushed more recently than this (rate limit)
 * @returns {{ skipped?: string, pushed: boolean, reason?: string, prices?: object, rebalanced: string[], liquidated: string[], txs: string[] }}
 */
export async function runPass({ pub, wallet, dep, source = "live", minGapSec = 0, log = () => {} }) {
  const write = async (request) => {
    const hash = await wallet.writeContract(request);
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`reverted: ${hash}`);
    return hash;
  };
  const out = { pushed: false, rebalanced: [], liquidated: [], txs: [] };

  // 1. what is on chain now
  const onchain = await Promise.all(
    dep.stocks.map((s) => pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [s.address] })),
  );
  const current = onchain.map((e) => e[0]);
  const stamps = onchain.map((e) => Number(e[1]));
  const now = Date.now() / 1000;
  if (minGapSec && now - Math.max(...stamps) < minGapSec) return { ...out, skipped: "prices were pushed moments ago" };

  // 2. fresh prices (a ticker with no fresh price keeps its on-chain one)
  const tickers = dep.stocks.map((s) => s.ticker);
  let fresh;
  if (source === "sim") fresh = simulatePrices(current);
  else {
    const live = await fetchLivePrices(tickers);
    fresh = live.prices;
    out.source = live.source;
  }
  const next = current.map((p, i) => fresh[i] ?? p);
  const known = dep.stocks.map((s, i) => [s.address, next[i]]).filter(([, p]) => p > 0n); // a stock nobody has priced yet is left out

  // 3. push if something moved enough, or the heartbeat is due
  const moved = next.some((p, i) => {
    const d = p > current[i] ? p - current[i] : current[i] - p;
    return current[i] === 0n ? p > 0n : (d * 10_000n) / current[i] >= MOVE_BPS;
  });
  const stale = now - Math.min(...stamps.filter(Boolean)) > HEARTBEAT_SEC;
  if (known.length && (moved || stale)) {
    const hash = await write({ address: dep.oracle, abi: ORACLE, functionName: "setPrices", args: [known.map((k) => k[0]), known.map((k) => k[1])] });
    out.pushed = true;
    out.reason = moved ? "moved" : "heartbeat";
    out.prices = Object.fromEntries(tickers.map((t, i) => [t, Number(next[i]) / 1e18]));
    out.txs.push(hash);
    log(`prices pushed (${out.reason})`, tickers.map((t, i) => `${t} ${(Number(next[i]) / 1e18).toFixed(2)}`).join("  "), hash);
  } else {
    log("prices unchanged");
  }

  // 4. rebalance whatever has drifted past its threshold
  const made = dep.factory ? (await pub.readContract({ address: dep.factory, abi: FACTORY, functionName: "bundles", args: [0n, 100n] })).map((b) => b.vault) : [];
  const drifted = await Promise.all([...dep.vaults, ...made].map((address) => pub.readContract({ address, abi: VAULT, functionName: "needsRebalance" }).catch(() => false)));
  const due = [...dep.vaults.filter((_, i) => drifted[i]), ...made.filter((_, i) => drifted[dep.vaults.length + i]).slice(0, MAX_MADE)];
  for (const address of due) {
    try {
      const hash = await write({ address, abi: VAULT, functionName: "rebalance" });
      out.rebalanced.push(address);
      out.txs.push(hash);
      log("rebalanced", address, hash);
    } catch (e) {
      log("rebalance failed", address, e.shortMessage ?? e.message);
    }
  }

  // 5. repay lenders out of any loan past its safety limit; one sale may not be enough
  for (const pool of [dep.earn, ...(dep.earnBefore ?? [])].filter(Boolean)) {
    const earn = { address: pool, abi: EARN };
    const n = await pub.readContract({ ...earn, functionName: "loanCount" });
    const loans = n ? await pub.readContract({ ...earn, functionName: "openLoans", args: [0n, n > 300n ? 300n : n] }) : [];
    for (const l of loans) {
      for (let i = 0; i < 5; i++) {
        try {
          if (!(await pub.readContract({ ...earn, functionName: "canLiquidate", args: [l.user, l.index] }))) break;
          const hash = await write({ ...earn, functionName: "liquidate", args: [l.user, l.index] });
          out.liquidated.push(l.user);
          out.txs.push(hash);
          log("liquidated", l.user, l.index, hash);
        } catch (e) {
          log("liquidation failed", l.user, e.shortMessage ?? e.message);
          break;
        }
      }
    }
  }
  return out;
}
