// What Nado, the order-book exchange on Ink, says our stocks are worth right now.
// Read-only: it asks Nado's public API, keeps the stocks we list, and sends nothing anywhere.
import dep from "./_deployment.js";

const API = "https://api.prod.nado.xyz";
const get = async (path, body) => {
  const res = await fetch(API + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { accept: "application/json", "content-type": "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Nado answered ${res.status}`);
  return res.json();
};
const good = (n) => (Number.isFinite(n) && n > 0 ? n : null);

/** Every stock's price at each of the last 72 hours. An hour without a trade keeps the price before it. */
async function hours() {
  const pairs = await get("/gateway/v2/pairs"), last = Math.floor(Date.now() / 3600e3) * 3600, times = Array.from({ length: 73 }, (_, i) => last - (72 - i) * 3600);
  const found = await Promise.all(dep.stocks.map(async ({ ticker }) => {
    const id = pairs.find((p) => p.ticker_id === `${ticker}-PERP_USDT0`)?.product_id;
    if (!id) return null;
    const { candlesticks } = await get("/archive/v1", { candlesticks: { product_id: id, granularity: 3600, limit: 150 } }).catch(() => ({}));
    if (!candlesticks?.length) return null;
    const list = candlesticks.map((c) => [Number(c.timestamp), Number(c.open_x18) / 1e18, Number(c.close_x18) / 1e18]).sort((a, b) => a[0] - b[0]);
    let at = list.filter((c) => c[0] < times[0]).at(-1)?.[2] ?? list[0][1];
    return [ticker, times.map((t) => (at = list.find((c) => c[0] === t)?.[2] ?? at)).map((x) => Math.round(x * 100) / 100)];
  }));
  return { times: times.map((t) => new Date(t * 1000).toISOString().slice(0, 16)), closes: Object.fromEntries(found.filter(Boolean)) };
}

export default async function handler(req, res) {
  try {
    if (new URL(req.url, "http://x").searchParams.has("hours")) {
      res.setHeader("cache-control", "public, s-maxage=600, stale-while-revalidate=3600");
      return res.status(200).json(await hours());
    }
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
