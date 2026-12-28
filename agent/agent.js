// Sheaf agent: keeps on-chain prices fresh and rebalances any index that has drifted.
//
//   PRIVATE_KEY=0x... node agent/agent.js            run forever
//   PRIVATE_KEY=0x... node agent/agent.js --once     one pass, then exit
//
// Env:
//   PRIVATE_KEY    key of the oracle keeper (use a fresh testnet-only wallet)
//   CHAIN_ID       763373 (Ink Sepolia, default) or 31337 (local anvil)
//   RPC_URL        override the chain's default RPC
//   PRICE_SOURCE   "live" (real stock prices, default) or "sim" (random walk, for local testing)
//   INTERVAL_SEC   seconds between passes (default 60)
import { readFileSync } from "node:fs";
import { makeClients } from "./clients.js";
import { runPass } from "./core.js";

const chainId = Number(process.env.CHAIN_ID ?? 763373);
const source = process.env.PRICE_SOURCE ?? "live";
const interval = Number(process.env.INTERVAL_SEC ?? 60) * 1000;
const once = process.argv.includes("--once");
const log = (...a) => console.log(new Date().toISOString(), ...a);

if (!process.env.PRIVATE_KEY) {
  console.error("Set PRIVATE_KEY to the oracle keeper's key.");
  process.exit(1);
}
const dep = JSON.parse(readFileSync(new URL(`../web/deployments.${chainId}.json`, import.meta.url), "utf8"));
const { pub, wallet, account } = makeClients(chainId, process.env.PRIVATE_KEY, process.env.RPC_URL);

log(`Sheaf agent: chain ${chainId}, keeper ${account.address}, prices from ${source}`);
do {
  try {
    await runPass({ pub, wallet, dep, source, log });
  } catch (e) {
    log("pass failed:", e.shortMessage ?? e.message);
    if (once) process.exit(1);
  }
  if (!once) await new Promise((r) => setTimeout(r, interval));
} while (!once);
