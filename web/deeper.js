// More to look at under a bundle or a stock: the last days on Nado, what moved today, and the year by month.
import { state, esc, usd, signed, tone, closes, change } from "./core.js";
import { backtest, stats, lineChart, tail } from "./charts.js";
import { logo } from "./logos.js";
import { row, name, day } from "./views.js";

const head = (h, p = "") => `<header class="sec-head"><div><h2>${h}</h2>${p ? `<p class="mute">${p}</p>` : ""}</div></header>`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Hour by hour on Nado, nights and weekends included. `parts` are [ticker, share] and shares add up to 1. */
export function aroundTheClock(title, parts) {
  const h = state.nadoHours;
  if (!h?.times?.length || parts.some(([t]) => !h.closes[t])) return "";
  const line = h.times.map((_, i) => parts.reduce((s, [t, w]) => s + (w * h.closes[t][i]) / h.closes[t][0], 0) * 100), move = line.at(-1) / line[0] - 1;
  return `<section class="card">${head("Around the clock", "The last three days on Nado, nights included. Times are UTC.")}<p class="big ${tone(move)}">${signed(move)}</p>${lineChart("clock", h.times, [{ name: title, values: line, main: true }], "pct", `${title} on Nado over three days: ${signed(move)}`)}</section>`;
}
/** Which stocks carried the bundle today, and which held it back. */
export function carried(v) {
  const list = v.components.map((c) => ({ t: c.ticker, add: ((day(c.ticker) ?? NaN) * c.currentBps) / 10000 })).filter((x) => Number.isFinite(x.add)).sort((a, b) => b.add - a.add);
  if (list.length < 2) return "";
  const most = Math.max(...list.map((x) => Math.abs(x.add)), 1e-6), up = list.filter((x) => x.add > 0).length;
  return `<section class="card">${head("What moved it today", `${up} up, ${list.length - up} down or flat. Each bar is that stock’s part of the day.`)}<ul class="balance nado carry">${list.map((x) => `<li><a href="#/s/${x.t}">${logo(x.t, "mini")}<b>${esc(x.t)}</b></a><i><u class="${tone(x.add)}" style="${x.add < 0 ? "right" : "left"}:50%;width:${Math.max(0.8, (Math.abs(x.add) / most) * 50).toFixed(1)}%"></u></i><span class="${tone(day(x.t))}">${signed(day(x.t), 1)}</span><span>${signed(x.add)}</span></li>`).join("")}</ul></section>`;
}
/** A year of months, each as a bar. */
export function months(dates, values) {
  if (!dates || dates.length < 40) return "";
  const out = [];
  let from = values[0];
  dates.forEach((d, i) => { if (i === dates.length - 1 || dates[i + 1].slice(0, 7) !== d.slice(0, 7)) { out.push({ m: MON[d.slice(5, 7) - 1], r: values[i] / from - 1 }); from = values[i]; } });
  const list = out.slice(-12), most = Math.max(...list.map((x) => Math.abs(x.r)), 0.01), good = list.filter((x) => x.r > 0).length, sorted = [...list].sort((a, b) => b.r - a.r);
  return `<section class="card">${head("Month by month", `${good} of the last ${list.length} went up. Best ${sorted[0].m}, worst ${sorted.at(-1).m}.`)}<ol class="months">${list.map((x) => `<li><span><i class="${tone(x.r)}" style="${x.r < 0 ? "top" : "bottom"}:50%;height:${Math.max(1, (Math.abs(x.r) / most) * 46).toFixed(1)}%"></i></span><b class="${tone(x.r)}">${signed(x.r, 0)}</b><small>${x.m}</small></li>`).join("")}</ol></section>`;
}
/** What $1,000 would be today, from four starting points. */
export function thousand(values, note = "Simulated from real closing prices. The past does not predict the future.") {
  const spans = [["1m", "a month ago"], ["3m", "3 months ago"], ["6m", "6 months ago"], ["1y", "a year ago"]];
  const moves = values.slice(1).map((x, i) => x / values[i] - 1), s = stats(values);
  return `<section class="card">${head("If you had put in $1,000")}<dl class="facts four">${spans.map(([k, t]) => { const x = tail(values, k), r = x.at(-1) / x[0] - 1; return row(t, `${usd(1000 * (1 + r), 0)} <small class="${tone(r)}">${signed(r, 1)}</small>`); }).join("")}</dl>
    <dl class="terms">${row("Best day of the year", `<span class="up">${signed(Math.max(...moves))}</span>`)}${row("Worst day", `<span class="down">${signed(Math.min(...moves))}</span>`)}${row("Deepest fall from a high", signed(s.dd, 1))}${row("Days it went up", `${((moves.filter((m) => m > 0).length / moves.length) * 100).toFixed(0)}%`)}</dl><p class="mute by">${note}</p></section>`;
}
/** A stock against the Nasdaq 100 over the year. */
export function besideNasdaq(ticker) {
  const a = closes(ticker), b = closes("QQQ");
  if (!a || !b) return "";
  const n = Math.min(a.values.length, b.values.length), x = a.values.slice(-n), y = b.values.slice(-n), rx = x.at(-1) / x[0] - 1, ry = y.at(-1) / y[0] - 1;
  return `<section class="card">${head("Beside the Nasdaq 100", `${esc(ticker)} ${rx >= ry ? "beat" : "trailed"} it by ${Math.abs((rx - ry) * 100).toFixed(0)} points this year.`)}<div class="keys"><span class="k2">${esc(ticker)}</span><span>Nasdaq 100</span></div>${lineChart("beside", a.dates.slice(-n), [{ name: ticker, values: x, main: true }, { name: "Nasdaq 100", values: y }], "pct", `${ticker} ${signed(rx)}, Nasdaq 100 ${signed(ry)}`)}</section>`;
}
