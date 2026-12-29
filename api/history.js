// A year of real daily closing prices for every stock in the indexes, for the charts on the site.
// Read-only and cached at the edge, so the price sources are asked at most a few times an hour.
import dep from "./_deployment.js";

const UA = { "user-agent": "Mozilla/5.0 (compatible; SheafAgent/1.0)" };
const round = (n) => Math.round(n * 10000) / 10000;

/** Yahoo Finance chart API: one year of daily closes, adjusted for splits and dividends. */
async function fromYahoo(ticker) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1y`, { headers: UA });
  if (!res.ok) return null;
  const r = (await res.json())?.chart?.result?.[0];
  const stamps = r?.timestamp, px = r?.indicators?.adjclose?.[0]?.adjclose ?? r?.indicators?.quote?.[0]?.close;
  if (!stamps?.length || !px) return null;
  const offset = Number(r.meta?.gmtoffset ?? -18000); // seconds from UTC to New York time
  const days = new Map();
  stamps.forEach((t, i) => {
    if (Number.isFinite(px[i]) && px[i] > 0) days.set(new Date((t + offset) * 1000).toISOString().slice(0, 10), round(px[i]));
  });
  return days.size > 1 ? days : null;
}

/** Stooq daily CSV, used when Yahoo does not answer. */
async function fromStooq(ticker) {
  const res = await fetch(`https://stooq.com/q/d/l/?s=${ticker.toLowerCase()}.us&i=d`, { headers: UA });
  if (!res.ok) return null;
  const cut = new Date(Date.now() - 366 * 86400e3).toISOString().slice(0, 10);
  const days = new Map();
  for (const line of (await res.text()).trim().split("\n").slice(1)) {
    const [date, , , , close] = line.split(",");
    if (date >= cut && Number(close) > 0) days.set(date, round(Number(close)));
  }
  return days.size > 1 ? days : null;
}

export default async function handler(req, res) {
  try {
    const tickers = [...dep.stocks.map((s) => s.ticker), "QQQ"]; // the Nasdaq 100 fund, to measure bundles against
    const used = new Set();
    const maps = await Promise.all(tickers.map(async (t) => {
      for (const [name, fn] of [["Yahoo Finance", fromYahoo], ["Stooq", fromStooq]]) {
        try {
          const days = await fn(t);
          if (days) { used.add(name); return days; }
        } catch {}
      }
      return null;
    }));
    if (maps.every((m) => !m)) return res.status(502).json({ error: "no price source answered" });
    const all = new Set();
    for (const m of maps) if (m) for (const d of m.keys()) all.add(d);
    const dates = [...all].sort();
    const closes = Object.fromEntries(tickers.map((t, i) => [t, maps[i] ? dates.map((d) => maps[i].get(d) ?? null) : null]));
    res.setHeader("cache-control", "public, s-maxage=900, stale-while-revalidate=86400");
    res.status(200).json({ dates, closes, source: [...used].join(", "), asOf: Math.floor(Date.now() / 1000) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
