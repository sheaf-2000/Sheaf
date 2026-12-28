// Price-history maths and charts. A chart is an SVG stretched to its box with HTML labels on top,
// so lines stay hairline-sharp and text stays readable at any width.
import { esc, dateLabel } from "./core.js";

const DAYS = { "1m": 21, "3m": 63, "6m": 126, "1y": Infinity };
export const RANGES = [["1m", "the past month"], ["3m", "the past 3 months"], ["6m", "the past 6 months"], ["1y", "the past year"]];
export const rangeLabel = (k) => RANGES.find((r) => r[0] === k)?.[1] ?? "";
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

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const registry = new Map();
function niceStep(span) {
  const raw = span / 4, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999) ?? raw;
}
const fmtPct = (t, d) => (Math.abs(t) < 1e-9 ? "" : t > 0 ? "+" : "−") + Math.abs(t).toFixed(d) + "%";
const fmtUsd = (t, d) => "$" + t.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * lines: [{ name, values, main }], all the same length as `dates`.
 * mode "pct" plots each line as change from its own first value; mode "usd" plots the values.
 */
export function lineChart(id, dates, lines, mode = "pct", summary = "") {
  const data = lines.map((l) => ({ name: l.name, main: !!l.main, pts: mode === "pct" ? l.values.map((v) => (v / l.values[0] - 1) * 100) : l.values }));
  let lo = Math.min(...data.flatMap((l) => l.pts)), hi = Math.max(...data.flatMap((l) => l.pts));
  if (mode === "pct") { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const step = niceStep(hi - lo || 1);
  lo = Math.floor(lo / step + 1e-9) * step;
  hi = Math.ceil(hi / step - 1e-9) * step;
  if (hi === lo) hi = lo + step;
  const n = dates.length;
  const x = (i) => (i / (n - 1)) * 1000, y = (v) => 1000 - ((v - lo) / (hi - lo)) * 1000;
  const path = (pts) => pts.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join("");
  const ticks = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.abs(t) < step / 1e6 ? 0 : t);
  const dec = step < 1 ? 1 : 0;
  const lab = (t) => (mode === "pct" ? fmtPct(t, dec) || "0%" : fmtUsd(t, step < 1 ? 2 : 0));
  const months = [];
  dates.forEach((d, i) => { if (i && d.slice(0, 7) !== dates[i - 1].slice(0, 7)) months.push([i, d]); });
  let marks = months.length >= 2
    ? months.filter((_, k) => k % Math.ceil(months.length / 6) === 0).map(([i, d]) => [i, MON[d.slice(5, 7) - 1] + (d.slice(5, 7) === "01" ? " " + d.slice(0, 4) : "")])
    : [0, Math.floor(n / 2), n - 1].map((i) => [i, `${Number(dates[i].slice(8))} ${MON[dates[i].slice(5, 7) - 1]}`]);
  marks = marks.filter(([i]) => x(i) > 30 && x(i) < 970);
  const main = data.find((l) => l.main) ?? data[0];
  registry.set(id, { dates, data, mode, lo, hi, main });
  return `<div class="chart" data-chart="${esc(id)}" role="img" aria-label="${esc(summary)}">
    <div class="plot">
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        ${ticks.map((t) => `<line${t === 0 && mode === "pct" ? ' class="zero"' : ""} x1="0" x2="1000" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/>`).join("")}
        <path class="area" d="${path(main.pts)}L1000 1000L0 1000Z"/>
        ${data.filter((l) => !l.main).map((l) => `<path class="thin" d="${path(l.pts)}"/>`).join("")}
        <path class="main" d="${path(main.pts)}"/>
      </svg>
      <i class="cross" hidden></i><b class="dot" hidden></b><div class="tip" hidden></div>
    </div>
    <div class="yax" aria-hidden="true">${ticks.map((t) => `<span style="top:${(y(t) / 10).toFixed(2)}%">${lab(t)}</span>`).join("")}</div>
    <div class="xax" aria-hidden="true">${marks.map(([i, text]) => `<span style="left:${(x(i) / 10).toFixed(2)}%">${text}</span>`).join("")}</div>
  </div>`;
}

/** A small trend line with no axes. */
export function spark(values, cls = "") {
  if (!values || values.length < 2) return "";
  const every = Math.max(1, Math.floor(values.length / 48));
  const v = values.filter((_, i) => i % every === 0 || i === values.length - 1);
  const lo = Math.min(...v), hi = Math.max(...v), n = v.length;
  const d = v.map((p, i) => (i ? "L" : "M") + ((i / (n - 1)) * 100).toFixed(1) + " " + (26 - ((p - lo) / (hi - lo || 1)) * 24).toFixed(1)).join("");
  return `<svg class="spark ${cls}" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
}

function clear(except) {
  document.querySelectorAll(".plot.on").forEach((p) => {
    if (p === except) return;
    p.classList.remove("on");
    for (const el of p.querySelectorAll(".cross,.dot,.tip")) el.hidden = true;
  });
}
function hover(ev) {
  const plot = ev.target.closest?.(".plot");
  clear(plot);
  const c = plot && registry.get(plot.parentElement.dataset.chart);
  if (!c) return;
  const box = plot.getBoundingClientRect(), n = c.dates.length;
  const i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - box.left) / box.width) * (n - 1))));
  const px = (i / (n - 1)) * 100;
  const [cross, dot, tip] = [".cross", ".dot", ".tip"].map((s) => plot.querySelector(s));
  cross.style.left = dot.style.left = px + "%";
  dot.style.top = 100 - ((c.main.pts[i] - c.lo) / (c.hi - c.lo)) * 100 + "%";
  const rows = [...c.data].sort((a, b) => b.main - a.main || b.pts[i] - a.pts[i]);
  tip.innerHTML = `<b>${dateLabel(c.dates[i])}</b>` + rows.map((l) =>
    `<span${l.main ? ' class="is-main"' : ""}>${esc(l.name)}<em>${c.mode === "pct" ? fmtPct(l.pts[i], 2) || "0.00%" : fmtUsd(l.pts[i], 2)}</em></span>`).join("");
  tip.style.left = px > 55 ? "auto" : `calc(${px}% + 12px)`;
  tip.style.right = px > 55 ? `calc(${100 - px}% + 12px)` : "auto";
  plot.classList.add("on");
  cross.hidden = dot.hidden = tip.hidden = false;
}
/** Call once: shows the crosshair and values for whichever chart the pointer is over. */
export function bindCharts() {
  document.addEventListener("pointermove", hover);
  document.addEventListener("pointerdown", hover);
  document.addEventListener("scroll", () => clear(), { passive: true });
}
