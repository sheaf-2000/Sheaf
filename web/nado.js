// Our prices beside Nado's. Nado trades these stocks day and night on Ink; ours follow New York.
// We compare with its perps, which are priced per share. Its spot tokens also carry reinvested dividends.
import { formatUnits } from "./vendor.js";
import { state, esc, money, usd, signed, tone, ago, count, marketOpen } from "./core.js";
import { logo } from "./logos.js";

export const APART = 0.02, APART_BUNDLE = 0.01;
const app = `<a href="https://app.nado.xyz" target="_blank" rel="noopener">Nado</a>`;
const fresh = () => state.nado?.stocks && Date.now() / 1000 - state.nado.asOf < 600;
/** Nado's view of one stock, and how far it is from our price on chain. Null when it does not list it. */
export function onNado(ticker) {
  const n = fresh() ? state.nado.stocks[ticker] : null, ours = n && state.prices.find((s) => s.ticker === ticker);
  return ours?.price ? { ...n, gap: n.price / Number(formatUnits(ours.price, 18)) - 1 } : null;
}
/** How far a whole bundle is from what Nado would say. `all` is false when Nado lists only some of it. */
export function bundleGap(v) {
  let gap = 0, seen = 0;
  for (const c of v.components) { const n = onNado(c.ticker); if (n) { seen++; gap += (n.gap * c.currentBps) / 10000; } }
  return { gap, seen, all: seen === v.components.length };
}
const side = (g) => (g > 0 ? "higher" : "lower");
const size = (g) => signed(Math.abs(g), 1).replace("+", "");
const why = () => (marketOpen() ? "Our price may be a few minutes behind." : "New York is closed, so ours is the last price from there.");

/** Shown by the deposit form, only when the difference is worth knowing about. */
export function nadoWarning(v) {
  const b = bundleGap(v);
  return b.all && Math.abs(b.gap) >= APART_BUNDLE ? `<p class="heed" role="note"><b>Nado has these stocks ${size(b.gap)} ${side(b.gap)}.</b> ${why()}</p>` : "";
}
/** Each stock's distance from Nado, as bars either side of zero. */
function bars(list) {
  const max = Math.max(APART, ...list.map((x) => Math.abs(x.gap)));
  return `<ul class="balance nado">${list.map(({ ticker, price, gap }) => `<li><a href="#/s/${ticker}">${logo(ticker, "mini")}<b>${esc(ticker)}</b></a><i><u class="${tone(gap)}" style="${gap < 0 ? "right" : "left"}:50%;width:${Math.max(0.8, (Math.abs(gap) / max) * 50).toFixed(1)}%"></u></i><span>${usd(price)}</span><span class="${Math.abs(gap) >= APART ? tone(gap) : "mute"}">${signed(gap, 1)}</span></li>`).join("")}</ul>`;
}
const top = (h, p) => `<header class="sec-head hold"><div><h2>${h}</h2><p class="mute">${p}</p></div><span class="chip live">24/7</span></header>`;
const stamp = () => `<p class="mute by">From ${app}’s perps on Ink, ${ago(state.nado.asOf)}.</p>`;

/** On a bundle's page. */
export function nadoBundle(v) {
  const b = bundleGap(v);
  if (!b.seen) return "";
  const list = v.components.map((c) => ({ ticker: c.ticker, ...onNado(c.ticker) })).filter((x) => x.price);
  const at = (v.sharePrice * BigInt(Math.round((1 + b.gap) * 1e6))) / 1000000n;
  return `<section class="card">${top("Against Nado", b.all ? "The same stocks, on Ink’s order-book exchange." : `Nado lists ${count(b.seen)} of these ${count(v.components.length)}.`)}
    ${b.all ? `<dl class="pair">${rowOf("Ours", money(v.sharePrice, 18, 4))}${rowOf("At Nado’s prices", `${money(at, 18, 4)} <small class="${tone(b.gap)}">${signed(b.gap)}</small>`)}</dl>` : ""}${bars(list)}${stamp()}</section>`;
}
const rowOf = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
/** On a stock's page. */
export function nadoStock(ticker) {
  const n = onNado(ticker), ours = state.prices.find((s) => s.ticker === ticker);
  if (!n) return "";
  return `<section class="card">${top("Against Nado", "It trades this stock day and night.")}
    <dl class="pair">${rowOf("Ours", money(ours.price))}${rowOf("Nado", `${usd(n.price)} <small class="${tone(n.gap)}">${signed(n.gap)}</small>`)}</dl>
    ${Math.abs(n.gap) >= APART ? `<p class="heed" role="note"><b>${size(n.gap)} apart.</b> ${why()}</p>` : ""}
    <dl class="terms">${rowOf("Traded there in a day", usd(n.traded, 0))}${rowOf("Open positions", usd(n.open, 0))}${n.spot ? rowOf(`Stock token w${esc(ticker)}x`, `${usd(n.spot.bid)} to sell, ${usd(n.spot.ask)} to buy`) : ""}</dl>
    ${stamp()}${n.spot ? `<p class="mute">The token also holds reinvested dividends, so it can sit above one share.</p>` : ""}</section>`;
}
/** On the stocks page: every stock both of us price. */
export function nadoAll() {
  const list = state.prices.map((s) => ({ ticker: s.ticker, ...onNado(s.ticker) })).filter((x) => x.price).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  if (!list.length) return "";
  return `<section class="card">${top("Against Nado", `${list.length} of our stocks also trade on Ink, all night long. Furthest from ours first.`)}${bars(list)}${stamp()}</section>`;
}
