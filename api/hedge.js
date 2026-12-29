// The way to Nado's testnet for the Protect page. It holds no key.
//   GET                 the markets we can short, with live prices and rules
//   GET ?wallet=0x...   what that wallet has on Nado: free dollars and open shorts
//   POST                passes on an order or a withdrawal that the wallet has already signed
import dep from "./_deployment.js";

const API = "https://api.test.nado.xyz";
const NAME = "64656661756c740000000000";
const ask = async (path, init) => {
  const res = await fetch(API + path, { ...init, headers: { accept: "application/json", "content-type": "application/json" }, signal: AbortSignal.timeout(9000) });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`Nado answered ${res.status}`); }
};
const n18 = (v) => Number(v) / 1e18;
const LIST = [...dep.stocks.map((s) => s.ticker), "QQQ"];

async function markets() {
  const [rules, live] = await Promise.all([ask("/gateway/v1/query?type=symbols&product_type=perp"), ask("/archive/v2/contracts")]);
  const out = await Promise.all(LIST.map(async (ticker) => {
    const r = rules.data?.symbols?.[`${ticker}-PERP`], c = live[`${ticker}-PERP_USDT0`];
    if (!r || !c) return null;
    const book = await ask(`/gateway/v2/orderbook?ticker_id=${ticker}-PERP_USDT0&depth=20`).catch(() => null);
    const bid = book?.bids?.[0]?.[0], best = book?.asks?.[0]?.[0];
    const deep = (side) => (side ?? []).reduce((a, [p, q]) => a + p * q, 0);
    return [ticker, {
      id: r.product_id, price: c.mark_price, bid: bid ?? null, ask: best ?? null, depth: Math.round(Math.min(deep(book?.bids), deep(book?.asks))),
      tick: r.price_increment_x18, step: r.size_increment, min: n18(r.min_size), taker: n18(r.taker_fee_rate_x18),
      wi: 2 - n18(r.long_weight_initial_x18), wm: 2 - n18(r.long_weight_maintenance_x18),
      funding: c.funding_rate, open: c.open_interest_usd, traded: c.quote_volume, live: r.trading_status === "live" && bid > 0 && best > 0,
    }];
  }));
  return Object.fromEntries(out.filter(Boolean));
}
async function holdings(wallet) {
  const who = (wallet + NAME).toLowerCase();
  const [info, own, nonces] = await Promise.all([
    ask(`/gateway/v1/query?type=subaccount_info&subaccount=${who}`), ask(`/gateway/v1/query?type=isolated_positions&subaccount=${who}`), ask(`/gateway/v1/query?type=nonces&address=${wallet}`),
  ]);
  return {
    free: info.data?.spot_balances?.find((b) => b.product_id === 0)?.balance.amount ?? "0", nonce: nonces.data?.tx_nonce ?? "0",
    shorts: (own.data?.isolated_positions ?? []).filter((p) => p.base_balance.balance.amount !== "0").map((p) => ({
      id: p.base_balance.product_id, size: p.base_balance.balance.amount, cost: p.base_balance.balance.v_quote_balance, margin: p.quote_balance.balance.amount,
      price: p.base_product.oracle_price_x18, worth: p.healths[2].health, spare: p.healths[1].health,
    })),
  };
}

export default async function handler(req, res) {
  try {
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const kinds = Object.keys(body ?? {}).filter((k) => k !== "spot_leverage");
      if (kinds.length !== 1 || !["place_order", "withdraw_collateral"].includes(kinds[0]) || JSON.stringify(body).length > 4000) return res.status(400).json({ error: "Only a signed order or withdrawal can pass." });
      res.setHeader("cache-control", "no-store");
      const out = await ask("/gateway/v1/execute", { method: "POST", body: JSON.stringify(body) });
      return res.status(200).json(out.status === "success" ? { ok: true, id: out.data?.digest ?? null } : { error: out.error ?? "Nado refused it.", code: out.error_code ?? null });
    }
    const wallet = new URL(req.url, "http://x").searchParams.get("wallet");
    if (wallet != null) {
      if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return res.status(400).json({ error: "That is not a wallet address." });
      res.setHeader("cache-control", "no-store");
      return res.status(200).json(await holdings(wallet));
    }
    res.setHeader("cache-control", "public, s-maxage=10, stale-while-revalidate=30");
    res.status(200).json({ markets: await markets(), asOf: Math.floor(Date.now() / 1000) });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
