// One-time hosted deployment of the contracts. Remove it from the site once it has been used.
//   GET /api/deploy?token=<DEPLOY_TOKEN>            deploy everything
//   GET /api/deploy?token=<DEPLOY_TOKEN>&check=1    only report the deployer's balance
import TestUSD from "./_artifacts/TestUSD.js";
import PushOracle from "./_artifacts/PushOracle.js";
import TestExchange from "./_artifacts/TestExchange.js";
import TestStock from "./_artifacts/TestStock.js";
import IndexVault from "./_artifacts/IndexVault.js";
import { makeClients } from "../agent/clients.js";
import { deployAll, STOCKS } from "../agent/deploy.js";
import { fetchLivePrices } from "../agent/prices.js";

const art = { TestUSD, PushOracle, TestExchange, TestStock, IndexVault };

export default async function handler(req, res) {
  const url = new URL(req.url, "http://x");
  if (!process.env.DEPLOY_TOKEN || url.searchParams.get("token") !== process.env.DEPLOY_TOKEN) {
    return res.status(403).json({ error: "forbidden" });
  }
  try {
    const chainId = Number(process.env.CHAIN_ID ?? 763373);
    const { pub, wallet, account } = makeClients(chainId, process.env.PRIVATE_KEY, process.env.RPC_URL);
    const balance = await pub.getBalance({ address: account.address });
    if (url.searchParams.get("check")) {
      return res.status(200).json({ deployer: account.address, balanceWei: balance.toString(), chainId: await pub.getChainId() });
    }
    if (balance === 0n) return res.status(400).json({ error: "deployer has no ETH", deployer: account.address });

    const live = process.env.PRICE_SOURCE === "sim" ? { prices: [] } : await fetchLivePrices(STOCKS.map((s) => s[0]));
    const out = await deployAll({ pub, wallet, account, art, prices: live.prices, treasury: process.env.TREASURY });
    out.livePrices = live.prices.filter(Boolean).length;
    res.status(200).json(out);
  } catch (e) {
    res.status(500).json({ error: e.shortMessage ?? e.message });
  }
}
