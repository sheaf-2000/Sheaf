// Hosted agent pass. Called once a day by a cron job and whenever someone opens the site, so
// prices stay fresh without a server. Anyone may call it: it only ever pushes real prices and
// triggers rebalances the contract already allows, and it skips if it ran in the last minute.
import { makeClients } from "../agent/clients.js";
import { runPass } from "../agent/core.js";
import bundled from "./_deployment.js";

let dep = bundled;

export default async function handler(req, res) {
  try {
    const chainId = Number(process.env.CHAIN_ID ?? 763373);
    if (!process.env.PRIVATE_KEY) return res.status(500).json({ error: "PRIVATE_KEY is not set" });
    if (!dep) {
      const base = process.env.SITE_URL ?? `https://${req.headers.host}`;
      const r = await fetch(`${base}/deployments.${chainId}.json`);
      if (!r.ok) return res.status(503).json({ error: "contracts are not deployed yet" });
      dep = await r.json();
    }
    const { pub, wallet } = makeClients(chainId, process.env.PRIVATE_KEY, process.env.RPC_URL);
    const out = await runPass({ pub, wallet, dep, source: process.env.PRICE_SOURCE ?? "live", minGapSec: Number(process.env.AGENT_MIN_GAP_SEC ?? 60), log: console.log });
    res.setHeader("cache-control", "no-store");
    res.status(200).json(out);
  } catch (e) {
    res.status(500).json({ error: e.shortMessage ?? e.message });
  }
}
