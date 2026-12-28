// Price sources for the agent. All prices are bigint USD scaled by 1e18; null means "no fresh price".
import { parseUnits } from "viem";

const UA = { "user-agent": "Mozilla/5.0 (compatible; SheafAgent/1.0)" };
const toE18 = (n) => (Number.isFinite(n) && n > 0 ? parseUnits(n.toFixed(6), 18) : null);

/** Yahoo Finance chart API: last regular-market price, one request per ticker. */
async function fromYahoo(tickers) {
  return Promise.all(
    tickers.map(async (t) => {
      try {
        const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?interval=1d&range=1d`, { headers: UA });
        if (!res.ok) return null;
        const json = await res.json();
        return toE18(Number(json?.chart?.result?.[0]?.meta?.regularMarketPrice));
      } catch {
        return null;
      }
    }),
  );
}

/** Stooq quote CSV: last close, all tickers in one request. */
async function fromStooq(tickers) {
  const out = tickers.map(() => null);
  try {
    const list = tickers.map((t) => `${t.toLowerCase()}.us`).join(",");
    const res = await fetch(`https://stooq.com/q/l/?s=${list}&f=sd2t2ohlcv&h&e=csv`, { headers: UA });
    if (!res.ok) return out;
    for (const line of (await res.text()).trim().split("\n").slice(1)) {
      const cols = line.split(",");
      const i = tickers.findIndex((t) => `${t}.US` === cols[0]?.trim().toUpperCase());
      if (i >= 0) out[i] = toE18(Number(cols[6]));
    }
  } catch {}
  return out;
}

const SOURCES = [["yahoo", fromYahoo], ["stooq", fromStooq]];

/**
 * Real stock prices for `tickers`, from the first source that answers for most of them.
 * Gaps are filled from the next source. A ticker nobody answers for stays null.
 */
export async function fetchLivePrices(tickers) {
  const prices = tickers.map(() => null);
  const used = [];
  for (const [name, fn] of SOURCES) {
    if (prices.every(Boolean)) break;
    const got = await fn(tickers);
    let filled = 0;
    got.forEach((p, i) => { if (p && !prices[i]) { prices[i] = p; filled++; } });
    if (filled) used.push(`${name}:${filled}`);
  }
  return { prices, source: used.join(",") || "none" };
}

/** Random walk of up to +/-1.5% per pass. For local testing only. */
export function simulatePrices(current) {
  return current.map((p) => {
    const bps = BigInt(Math.round((Math.random() * 2 - 1) * 150));
    return (p * (10_000n + bps)) / 10_000n;
  });
}
