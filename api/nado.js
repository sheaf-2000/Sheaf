// What Nado, the order-book exchange on Ink, says our stocks are worth right now.
// Read-only: it asks Nado's public API, keeps the stocks we list, and sends nothing anywhere.
import dep from "./_deployment.js";

const API = "https://api.prod.nado.xyz";
const get = async (path) => {
  const res = await fetch(API + path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Nado answered ${res.status}`);
  return res.json();
};
const good = (n) => (Number.isFinite(n) && n > 0 ? n : null);

export default async function handler(req, res) {
  try {
    const [perps, pairs] = await Promise.all([get("/archive/v2/contracts"), get("/gateway/v2/pairs").catch(() => [])]);
    const names = new Set(pairs.map((p) => p.ticker_id));
    const found = await Promise.all(dep.stocks.map(async ({ ticker }) => {
      const p = perps[`${ticker}-PERP_USDT0`], price = good(p?.mark_price);
      if (!price) return null;
      const id = `w${ticker}x_USDT0`, book = names.has(id) ? await get(`/gateway/v2/orderbook?ticker_id=${id}&depth=1`).catch(() => null) : null;
      const bid = good(book?.bids?.[0]?.[0]), ask = good(book?.asks?.[0]?.[0]);
      return [ticker, { price, traded: p.quote_volume ?? 0, open: p.open_interest_usd ?? 0, spot: bid && ask ? { bid, ask } : null }];
    }));
    const stocks = Object.fromEntries(found.filter(Boolean));
    if (!Object.keys(stocks).length) return res.status(502).json({ error: "Nado listed none of our stocks" });
    res.setHeader("cache-control", "public, s-maxage=30, stale-while-revalidate=60");
    res.setHeader("access-control-allow-origin", "*");
    res.status(200).json({ stocks, source: "Nado, Ink mainnet", asOf: Math.floor(Date.now() / 1000) });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
