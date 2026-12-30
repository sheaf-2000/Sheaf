// Price-history maths, with no page or chart in it: the site and the agent connection share it.
const DAYS = { "1m": 21, "3m": 63, "6m": 126, "1y": Infinity };
/** The last `range` of a series, plus the day before it to measure from. */
export const tail = (arr, range) => (DAYS[range] === Infinity ? arr : arr.slice(-(DAYS[range] + 1)));

/**
 * What an index with these target weights would have done over `hist`, starting at 100.
 * It mirrors the contract: weights drift with prices, and once any one is `driftBps` away from its
 * target the whole bundle is traded back, paying `spreadBps` on what is sold and on what is bought.
 */
export function backtest(hist, comps, driftBps, spreadBps, range = "1y") {
  if (!hist?.dates?.length) return null;
  const len = hist.dates.length;
  const series = comps.map((c) => {
    let last = null;
    return (hist.closes?.[c.ticker] ?? []).map((x) => (last = Number.isFinite(x) && x > 0 ? x : last));
  });
  if (series.some((s) => s.length !== len)) return null;
  let start = Math.max(0, len - 1 - (DAYS[range] ?? Infinity));
  while (start < len && series.some((s) => s[start] == null)) start++;
  if (len - start < 2) return null;

  const w = comps.map((c) => c.targetBps / 10000);
  let units = series.map((s, i) => (100 * w[i]) / s[start]);
  const nav = [];
  let rebalances = 0, cost = 0;
  for (let d = start; d < len; d++) {
    const vals = units.map((u, i) => u * series[i][d]);
    let total = vals.reduce((a, b) => a + b, 0);
    if (d > start && vals.some((v, i) => Math.abs(v / total - w[i]) * 10000 > driftBps)) {
      const moved = vals.reduce((a, v, i) => a + Math.abs(v - total * w[i]), 0); // sold plus bought
      const paid = moved * (spreadBps / 10000);
      cost += paid / total;
      total -= paid;
      units = series.map((s, i) => (total * w[i]) / s[d]);
      rebalances++;
    }
    nav.push(total);
  }
  return { dates: hist.dates.slice(start), nav, rebalances, cost, lines: series.map((s, i) => ({ name: comps[i].ticker, values: s.slice(start) })) };
}

/** Return, deepest fall from a high, and yearly volatility of a daily series. */
export function stats(values) {
  let peak = values[0], dd = 0;
  const rets = [];
  for (let i = 1; i < values.length; i++) {
    peak = Math.max(peak, values[i]);
    dd = Math.min(dd, values[i] / peak - 1);
    rets.push(Math.log(values[i] / values[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1)) * Math.sqrt(252);
  return { ret: values.at(-1) / values[0] - 1, dd, vol };
}

/** The sharpest fall over `days` trading days or fewer, as a share: 0.11 is 11%. */
export function worstFall(values, days) {
  let worst = 0;
  for (let i = 1; i < values.length; i++) for (let k = 1; k <= days && k <= i; k++) worst = Math.max(worst, 1 - values[i] / values[i - k]);
  return worst;
}
/** Take a loan at `borrow` of the value on every day: the share of them that would have passed `safe` by now, with `rate` interest a year. */
export function soldSince(values, borrow, safe, rate = 0) {
  const at = (i) => values[i] / (1 + rate / 252) ** i; // value measured against a loan that keeps growing
  let low = Infinity, sold = 0;
  for (let i = values.length - 1; i > 0; i--) {
    low = Math.min(low, at(i));
    if (low < (at(i - 1) * borrow) / safe) sold++;
  }
  return sold / Math.max(1, values.length - 1);
}
