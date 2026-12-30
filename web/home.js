// Everything on the home page below the bundle: live tables, a calculator, and the short answers.
import { quoteDeposit, quoteInKind } from "./lib.js";
import { state, esc, money, num, usd, pct, trimPct, signed, tone, ago, count, addrLink, short, TOKEN, closes, change, dateLabel } from "./core.js";
import { backtest, stats, lineChart, spark, tail } from "./charts.js";
import { questions, faqHtml } from "./docs.js";
import { logo } from "./logos.js";
import { earnTeaser, lendable } from "./earn.js";
import { makeTeaser } from "./make.js";
import { agentsTeaser } from "./agents.js";
import { protectTeaser, against } from "./protect.js";
import { row, stock, name, vhref, shref, day, dayMove, past, picked, eventRows } from "./views.js";

const E18 = 10n ** 18n;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const pickIndex = () => `<div class="seg sm${state.vaults.length > 3 ? " many" : ""}" role="group" aria-label="Index">${state.vaults.map((v, i) =>
  `<button data-spec="${i}" aria-pressed="${v === picked()}">${esc(name(v))}</button>`).join("")}</div>`;
const head = (h, p = "", right = "") => `<header class="sec-head"><div><h2>${h}</h2>${p ? `<p class="mute">${p}</p>` : ""}</div>${right}</header>`;

// ------------------------------------------------------------- the price strip
export function strip() {
  const items = state.prices.map((s) => `<a href="${shref(s.ticker)}">${logo(s.ticker, "mini")}<b>${esc(s.ticker)}</b> ${money(s.price)} <span class="${tone(day(s.ticker))}">${signed(day(s.ticker))}</span></a>`).join("");
  return `<div class="strip" aria-label="Live prices"><div id="strip" style="animation-duration:${state.prices.length * 5}s">${items}<span aria-hidden="true" inert>${items}</span></div></div>`;
}

// ------------------------------------------------------ the ready-made indexes
/** One card for each, with its stocks, its day and its year. */
export function readyMade() {
  const at = picked();
  return `<section class="sec ready">${head(`${cap(count(state.vaults.length))} ready-made indexes`, "Equal shares of every stock inside. The same fee and the same rules for all of them.")}
    <div class="picks">${state.vaults.map((x, i) => {
      const y = past(x, "1y"), r = y && stats(y.nav).ret, d = dayMove(x);
      return `<article class="card pick">
        <button class="show" data-spec="${i}" aria-pressed="${x === at}" aria-label="Show ${esc(name(x))} above">${x.components.map((c) => logo(c.ticker)).join("")}</button>
        <h3><a href="${vhref(x)}">${esc(name(x))}</a></h3>
        <p class="mute">${x.components.map((c) => esc(c.ticker)).join(", ")}</p>
        <dl class="pair">${row("Today", `<span class="${tone(d)}">${signed(d)}</span>`)}${row(`Past year<span class="hide-s">, simulated</span>`, `<span class="${tone(r)}">${signed(r, 1)}</span>`)}</dl>
        ${y ? spark(y.nav, tone(r)) : ""}</article>`;
    }).join("")}</div></section>${sideBySide()}`;
}
/** All of them over the same year, best first, with the picked one in gold. */
function sideBySide() {
  const at = picked(), all = state.vaults.map((x) => ({ x, b: past(x, "1y") }));
  if (all.length < 3 || all.some(({ b }) => !b)) return "";
  const n = Math.min(...all.map(({ b }) => b.nav.length)); // the same days for each
  const rows = all.map(({ x, b }) => ({ x, nav: b.nav.slice(-n), ...stats(b.nav.slice(-n)), step: against(x)?.fit })).sort((a, b) => b.ret - a.ret);
  return `<section class="sec">${head("Side by side", "The same year for each. Pick one to light it up.", pickIndex())}
    <div class="card racing">${lineChart("side", all[0].b.dates.slice(-n), rows.map((r) => ({ name: name(r.x), values: r.nav, main: r.x === at })), "pct", `The past year, simulated: ${rows.map((r) => `${name(r.x)} ${signed(r.ret, 0)}`).join(", ")}`)}
    <table class="race"><thead><tr><th>Index</th><th class="num">Past year</th><th class="num">Deepest fall</th><th class="num hide-s">Yearly swing</th><th class="num">In step<span class="hide-s"> with the Nasdaq 100</span></th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="${r.x === at ? "main" : ""}"><td><a href="${vhref(r.x)}"><b>${esc(name(r.x))}</b></a></td><td class="num ${tone(r.ret)}">${signed(r.ret, 1)}</td><td class="num">${signed(r.dd, 1)}</td><td class="num hide-s">${(r.vol * 100).toFixed(0)}%</td>
        <td class="num"><span class="gauge hide-s"><i style="width:${Math.max(0, (r.step ?? 0) * 100).toFixed(0)}%"></i></span><span class="pcent">${r.step == null ? "–" : signed(r.step, 0).replace("+", "")}</span></td></tr>`).join("")}</tbody></table>
    <p class="mute by">In step is how closely its days follow the Nasdaq 100: 100% is move for move, 0% is no link, and below that it leans the other way. Simulated from real closing prices. The past does not predict the future.</p></div></section>`;
}

// ----------------------------------------------------------- the market table
/** Where today's price sits between the month's low and high. */
function monthBar(ticker) {
  const c = closes(ticker);
  if (!c) return "–";
  const m = tail(c.values, "1m"), lo = Math.min(...m), hi = Math.max(...m), at = ((m.at(-1) - lo) / (hi - lo || 1)) * 100;
  return `<span class="month"><small>${usd(lo, 0)}</small><i><b style="left:${at.toFixed(1)}%"></b></i><small>${usd(hi, 0)}</small></span>`;
}
export function marketTable(most = Infinity) {
  return `<table class="market"><thead><tr><th>Stock</th><th class="num">Price</th><th class="num">Today</th><th class="num hide-s">Year</th><th class="hide-m">Month, low to high</th><th class="hide-m">In</th><th class="hide-s"></th></tr></thead><tbody>
    ${state.prices.slice(0, most).map((s) => {
      const c = closes(s.ticker), d = change(c, 1), y = c ? c.values.at(-1) / c.values[0] - 1 : null;
      const inside = state.vaults.filter((v) => v.components.some((k) => k.ticker === s.ticker));
      return `<tr><td>${stock(s)}</td><td class="num">${money(s.price)}</td><td class="num ${tone(d)}">${signed(d)}</td><td class="num hide-s ${tone(y)}">${signed(y, 1)}</td>
        <td class="hide-m">${monthBar(s.ticker)}</td><td class="hide-m">${inside.map((v) => `<a href="${vhref(v)}">${esc(name(v))}</a>`).join(", ")}</td><td class="hide-s end">${c ? spark(c.values, tone(y)) : ""}</td></tr>`;
    }).join("")}</tbody></table>`;
}
export function facts() {
  const all = state.vaults.reduce((s, v) => s + v.nav, 0n);
  const near = state.vaults.flatMap((v) => v.components.map((c) => ({ t: c.ticker, d: Math.abs(c.driftBps), max: v.driftBps }))).sort((a, b) => b.d - a.d)[0];
  const oldest = Math.min(...state.prices.map((s) => s.updatedAt));
  return `<dl class="facts">${row("In the indexes", money(all, 18, 0))}${row("Stocks tracked", state.prices.length)}
    ${row("Furthest from its share", `${esc(near.t)} <small>${pct(near.d, 2)} of ${trimPct(near.max)}</small>`)}${row("Prices written", ago(oldest))}</dl>`;
}

// --------------------------------------------------------------- how it works
/** Each stock's share now against its target, with the line where a rebalance is allowed. */
export function balance(v) {
  const max = v.driftBps * 1.25;
  return `<ul class="balance">${v.components.map((c) => {
    const w = Math.min(50, (Math.abs(c.driftBps) / max) * 50);
    return `<li><b>${esc(c.ticker)}</b><i><em class="lim a"></em><em class="lim b"></em><u style="${c.driftBps < 0 ? "right" : "left"}:50%;width:${Math.max(0.8, w).toFixed(1)}%"></u></i><span>${c.driftBps > 0 ? "+" : c.driftBps < 0 ? "−" : ""}${pct(Math.abs(c.driftBps), 2)}</span></li>`;
  }).join("")}</ul>`;
}
const STEPS = [
  ["Put dollars in", () => "One deposit, any size."],
  ["It buys every stock", (v) => `All ${count(v.components.length)}, at their set shares.`],
  ["It stays balanced", (v) => `Drift past ${trimPct(v.driftBps)} and anyone can reset it.`],
  ["Untie it", () => "Leave with dollars, or with the stocks."],
];
function stepPane(v, i) {
  const usdIn = 1000n * 10n ** 6n, q = quoteDeposit(v, usdIn, state.fixed.spreadBps), f = state.fixed;
  if (i === 0) return `<p class="mute">You put in</p><p class="big">$1,000</p><dl class="terms">${row("You get", `${num(q.shares, 18, 2)} ${esc(v.symbol)}`)}${row("Entry fee", trimPct(v.feeBps))}${row("Trading cost", `about ${trimPct(f.spreadBps)}`)}${row("Yearly fee", "None")}</dl>`;
  if (i === 1) return `<p class="mute">Your $1,000 becomes</p><ul class="alloc">${v.components.map((c) => `<li style="flex-grow:${c.targetBps}"><b>${esc(c.ticker)}</b><span>${usd((c.targetBps / 10), 0)}</span></li>`).join("")}</ul><p class="mute">Before the cost of going in.</p>`;
  if (i === 2) return `<p class="mute">Distance from target, right now</p>${balance(v)}<p class="mute">The marks are the ${trimPct(v.driftBps)} limit.</p>`;
  return `<p class="mute">${num(q.shares, 18, 2)} ${esc(v.symbol)} unties into</p><dl class="terms two">${quoteInKind(v, q.shares).map((p) => row(`t${esc(p.ticker)}`, num(p.amount, 18, 4))).join("")}</dl><p class="mute">Taking the stocks is free. Taking dollars costs ${trimPct(v.feeBps)}, plus trading.</p>`;
}
function steps() {
  const v = picked(), at = state.ui.step ?? 1;
  return `<section class="sec">${head("How a bundle works", "", pickIndex())}
    <div class="walk"><ol>${STEPS.map(([t, d], i) => `<li><button data-step="${i}" aria-pressed="${i === at}"><b>${t}</b><span>${d(v)}</span></button></li>`).join("")}</ol>
    <div class="card pane-step">${stepPane(v, at)}</div></div></section>`;
}

// ------------------------------------------------------------ the time machine
/** The answer to "what if I had", redrawn as the sliders move. */
export function machineOut() {
  const v = picked(), h = state.hist, amt = Number(state.ui.tmAmt ?? 1000), back = Number(state.ui.tmBack ?? 12);
  if (!h?.dates) return `<div class="empty">${h ? "Price history is not available right now." : "Reading a year of prices…"}</div>`;
  const from = new Date(h.dates.at(-1) + "T00:00:00Z");
  from.setUTCMonth(from.getUTCMonth() - back);
  const i = Math.max(0, h.dates.findIndex((d) => d >= from.toISOString().slice(0, 10)));
  const cut = { dates: h.dates.slice(i), closes: Object.fromEntries(Object.entries(h.closes).map(([k, a]) => [k, a.slice(i)])) };
  const b = backtest(cut, v.components, v.driftBps, state.fixed.spreadBps, "1y");
  if (!b) return `<div class="empty">Price history is not available right now.</div>`;
  const inCost = (1 - v.feeBps / 10000) * (1 - state.fixed.spreadBps / 10000);
  const worth = amt * inCost * (b.nav.at(-1) / b.nav[0]), ret = worth / amt - 1;
  const single = b.lines.map((l) => ({ t: l.name, w: amt * (l.values.at(-1) / l.values[0]) })).sort((x, y) => y.w - x.w);
  return `<div class="row"><div><p class="mute">Worth now</p><p class="huge">${usd(worth, 0)}</p></div><p class="big ${tone(ret)}">${signed(ret, 1)}</p></div>
    ${lineChart("tm", b.dates, [{ name: v.symbol, main: true, values: b.nav.map((n) => (amt * inCost * n) / b.nav[0]) }], "usd", `$${amt} put into ${name(v)} on ${b.dates[0]} would be ${usd(worth)} now, simulated.`)}
    <dl class="facts tight">${row("Bought", dateLabel(b.dates[0]))}${row(`All in ${esc(single[0].t)}, the best`, usd(single[0].w, 0))}${row(`All in ${esc(single.at(-1).t)}, the worst`, usd(single.at(-1).w, 0))}${row("Rebalanced", `${b.rebalances} ${b.rebalances === 1 ? "time" : "times"}`)}</dl>`;
}
export const tmLabels = () => [usd(Number(state.ui.tmAmt ?? 1000), 0), `${state.ui.tmBack ?? 12} ${Number(state.ui.tmBack ?? 12) === 1 ? "month" : "months"} ago`];
function machine() {
  const [a, b] = tmLabels();
  return `<section class="sec">${head("What if you’d bought earlier?", "", pickIndex())}
    <div class="card tm"><div class="dials">
      <label for="tm-amt"><span>You put in</span><output id="tm-a">${a}</output></label><input type="range" id="tm-amt" min="100" max="10000" step="100" value="${state.ui.tmAmt ?? 1000}">
      <label for="tm-back"><span>Starting</span><output id="tm-b">${b}</output></label><input type="range" id="tm-back" min="1" max="12" step="1" value="${state.ui.tmBack ?? 12}">
      <p class="mute">Simulated from real closing prices, after the cost of going in. The past doesn’t predict the future.</p>
      <a class="btn" href="${vhref(picked())}">Open ${esc(name(picked()))}</a></div>
    <div id="tm-out">${machineOut()}</div></div></section>`;
}

// ----------------------------------------------------------------- why bundle
function spreadOut() {
  const v = picked(), b = past(v, "1y");
  if (!b) return "";
  const all = [...b.lines.map((l) => ({ t: l.name, r: l.values.at(-1) / l.values[0] - 1 })), { t: name(v), r: stats(b.nav).ret, main: true }].sort((x, y) => y.r - x.r);
  const lo = Math.min(0, ...all.map((x) => x.r)), hi = Math.max(0, ...all.map((x) => x.r)), span = hi - lo || 1, zero = (-lo / span) * 100;
  return `<section class="sec">${head("Skip picking the winner", `One year of every stock in ${esc(name(v))}, and the bundle among them.`, pickIndex())}
    <ul class="bars card">${all.map((x) => `<li class="${x.main ? "main" : ""}"><b>${esc(x.t)}</b><i><u style="left:${(x.r < 0 ? zero + (x.r / span) * 100 : zero).toFixed(1)}%;width:${Math.max(0.5, (Math.abs(x.r) / span) * 100).toFixed(1)}%"></u></i><span class="${tone(x.r)}">${signed(x.r, 0)}</span></li>`).join("")}</ul></section>`;
}

// ----------------------------------------------------------- built in, compare
function builtIn() {
  const v = state.vaults[0], days = Math.round(state.fixed.maxAge / 86400);
  const list = [["0%", "Yearly fee", `${trimPct(v.feeBps)} in, ${trimPct(v.feeBps)} out. Nothing in between.`], ["Free", "To take the stocks", "Swap your token for every stock inside it."],
    ["No owner", "On any index", "Nobody can pause it or change the shares."], ["Anyone", "Can rebalance", `Only once a stock drifts ${trimPct(v.driftBps)}.`],
    [`${days} days`, "Price safety stop", "Older prices pause dollar trades. Taking stocks still works."], ["ERC-20", "Send it anywhere", "It moves like any other token."]];
  return `<section class="sec">${head("Built into the contract")}<ul class="built">${list.map(([b, t, d]) => `<li><b>${b}</b><strong>${t}</strong><span>${d}</span></li>`).join("")}</ul></section>`;
}
function compare() {
  const lent = lendable().length, rows = [["One purchase", "Yes", "One per stock", "Yes"], ["Yearly fee", "None", "None", "Usually"], ["Rebalancing", "Anyone, by rule", "You do it", "The fund does it"],
    ["Take the stocks out", "Yes", "You hold them", "Rarely"], ["Borrow against it", lent && lent < state.vaults.length ? `On ${count(lent)} of ${count(state.vaults.length)}` : "Yes", "Through a broker", "Through a broker"], ["Rules can change", "No", "Up to you", "Yes"], ["Real money today", "No, testnet", "Yes", "Yes"]];
  return `<section class="sec">${head("Three ways to own a bundle")}<div class="card scroll"><table class="versus"><thead><tr><th></th><th>Sheaf</th><th>Buy each one</th><th>A typical fund</th></tr></thead><tbody>
    ${rows.map(([k, ...c]) => `<tr><th scope="row">${k}</th>${c.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>`;
}

// ------------------------------------------------------------ live, code, end
function live() {
  const a = state.activity, p = state.proof, oldest = Math.min(...state.prices.map((s) => s.updatedAt)), fresh = oldest + state.fixed.maxAge > Date.now() / 1000;
  return `<section class="sec halves"><div class="card">${head("Latest on chain", "", `<a class="btn small line" href="#/ledger">Ledger</a>`)}
      ${a?.events?.length ? eventRows(a.events.slice(0, 5)) : `<div class="empty">${a?.error ? "Could not read the chain just now." : a && !a.loading ? "Quiet so far. Be the first to deposit." : "Reading the chain…"}</div>`}</div>
    <div class="card">${head("Check it yourself", "", `<a class="btn small line" href="#/proof">Proof</a>`)}<dl class="terms">
      ${row("Prices", `<span class="chip ${fresh ? "" : "bad"}">${fresh ? "In date" : "Out of date"}</span>`)}${row("Price source", "Yahoo Finance")}${p ? row("Written by", addrLink(p.keeper)) : ""}
      ${state.vaults.map((v) => row(esc(name(v)), addrLink(v.address))).join("")}${row("Code", '<a href="https://github.com/sheaf-2000/Sheaf" target="_blank" rel="noopener">GitHub</a>')}${row("$SHEAF, on Ink mainnet", `<a href="${TOKEN.url}" target="_blank" rel="noopener">${short(TOKEN.address)}</a>`)}${row("Official X account", '<a href="https://x.com/Sheaf_Index" target="_blank" rel="noopener">@Sheaf_Index</a>')}${row("Audited", "Not yet")}</dl></div></section>`;
}
const CODE = [
  ["Prices", () => `curl ${location.origin}/api/history\n\n# a year of daily closes, free, no key\n# { "dates": [ … ], "closes": { "AAPL": [ … ] } }`],
  ["Deposit", (v) => `// ${name(v)} on Ink Sepolia\nconst vault = getContract({ abi, client,\n  address: "${v.address}" });\n\nawait vault.write.deposit([usdAmount, minShares]);`],
  ["Untie", () => `// dollars\nawait vault.write.redeem([shares, minUsdOut]);\n\n// or every stock inside, free\nawait vault.write.redeemInKind([shares]);`],
];
function code() {
  const at = state.ui.code ?? 0;
  return `<section class="sec">${head("Build on it", 'Open prices, four contract calls, and all the code on <a href="https://github.com/sheaf-2000/Sheaf" target="_blank" rel="noopener">GitHub</a>.', `<div class="seg sm" role="group" aria-label="Example">${CODE.map(([l], i) => `<button data-code="${i}" aria-pressed="${i === at}">${l}</button>`).join("")}</div>`)}
    <pre class="card"><code>${esc(CODE[at][1](state.vaults[0]))}</code></pre></section>`;
}
const end = () => `<section class="sec finale"><h2>Hold them all in one.</h2><p>Test dollars are free. Try it with 10,000.</p>
    <div><a class="btn" href="#/portfolio">Get test dollars</a><a class="btn line" href="#/docs">How it works</a></div>
    <i aria-hidden="true">${[62, 88, 74, 100, 80, 92, 66].map((h) => `<b style="height:${h}%"></b>`).join("")}</i></section>`;

export function homeMore() {
  return `<section class="sec">${head(`${cap(count(state.prices.length))} stocks, priced live`)}${facts()}<div class="card">${marketTable(11)}${state.prices.length > 11 ? `<a class="quiet all" href="#/stocks">See all ${state.prices.length}</a>` : ""}</div></section>
    ${makeTeaser()}${agentsTeaser()}${steps()}${machine()}${spreadOut()}${earnTeaser()}${protectTeaser(state.vaults[0], true)}${builtIn()}${compare()}${live()}${code()}
    <section class="sec">${head("Questions")}${faqHtml(questions())}</section>${end()}`;
}
/** Under an index: how far it has drifted, and what has happened to it. */
export function indexMore(v) {
  const ev = (state.activity?.events ?? []).filter((e) => e.vault.toLowerCase() === v.address.toLowerCase()).slice(0, 5);
  return `<section class="card">${head("Balance", `Each stock’s distance from its target. Past ${trimPct(v.driftBps)}, anyone can rebalance.`)}${balance(v)}</section>
    <section class="card">${head("Latest", "", `<a class="btn small line" href="#/ledger">Ledger</a>`)}${ev.length ? eventRows(ev) : `<div class="empty">${state.activity && !state.activity.loading ? "Nothing in the blocks read so far." : "Reading the chain…"}</div>`}</section>`;
}
