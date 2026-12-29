// Every page of Sheaf, as functions from state to HTML. The rule here: one idea per block, few words.
import { quoteDeposit, quoteRedeem, quoteInKind } from "./lib.js";
import {
  state, chain, esc, money, num, usd, pct, trimPct, short, title, signed, tone, ago, dayOf,
  TOKEN, addrLink, txLink, parseAmount, marketOpen, closes, change, bySymbol, everyVault,
} from "./core.js";
import { backtest, stats, lineChart, spark, tail, RANGES, rangeLabel } from "./charts.js";
import { docsView } from "./docs.js";
import { logo } from "./logos.js";
import { earnView, earnHeld, earnNet } from "./earn.js";
import { makeView } from "./make.js";
import { agentsView } from "./agents.js";
import { protectView, protectTeaser } from "./protect.js";
import { aroundTheClock, carried, months, thousand, besideNasdaq } from "./deeper.js";
import { nadoWarning, nadoBundle, nadoStock, nadoAll } from "./nado.js";
import { strip, marketTable, facts, homeMore, indexMore, pickIndex } from "./home.js";

const E18 = 10n ** 18n;
export const vhref = (v) => `#/i/${encodeURIComponent(v.symbol)}`;
export const shref = (t) => `#/s/${encodeURIComponent(t)}`;
export const name = (v) => (v.maker ? v.name : title(v).replace(/ Index$/, ""));
export const picked = () => state.vaults[state.ui.specIdx] ?? state.vaults[0];
export const day = (ticker) => change(closes(ticker), 1);
export const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
const copyable = (a) => `<span class="addr">${addrLink(a, short(a))}</span><button class="copy" data-copy="${a}">Copy</button>`;
const ranges = () => `<div class="seg sm" role="group" aria-label="Period">${RANGES.map(([k, l]) =>
  `<button data-range="${k}" aria-pressed="${state.ui.range === k}" title="${l}">${k.toUpperCase()}</button>`).join("")}</div>`;

export const stock = (s) => `<a class="who" href="${shref(s.ticker)}">${logo(s.ticker)}<span><b>${esc(s.ticker)}</b><small>${esc(s.name)}</small></span></a>`;

const tests = new Map();
/** The simulated past of an index over a period, worked out once per price history. */
export function past(v, range = state.ui.range) {
  const h = state.hist;
  if (!h?.dates) return null;
  const key = v.address + range + h.dates.at(-1) + h.dates.length;
  if (!tests.has(key)) tests.set(key, backtest(h, v.components, v.driftBps, state.fixed.spreadBps, range));
  return tests.get(key);
}
/** Today's move of the whole bundle: its stocks' moves, by weight. */
export function dayMove(v) {
  let sum = 0;
  for (const c of v.components) {
    const d = day(c.ticker);
    if (d == null) return null;
    sum += (d * c.currentBps) / 10000;
  }
  return sum;
}

// ---------------------------------------------------------- the live bundle
/** What the 3D bundle should show for an index: each stock and its move today. */
export const rodsOf = (v) => v.components.map((c) => {
  const d = day(c.ticker);
  return { ticker: esc(c.ticker), logo: logo(c.ticker, "mini"), move: d, text: d == null ? money(c.price) : signed(d), dir: tone(d) };
});
/** A drawn stand-in for browsers without 3D graphics: the same rods, side by side. */
export function flatStage() {
  const el = document.createElement("div");
  el.className = "stage flat";
  return {
    el, resize() {}, pulse() {}, theme() {},
    set(list) {
      el.classList.toggle("many", list.length > 9);
      const max = Math.max(0.01, ...list.map((r) => Math.abs(r.move ?? 0)));
      el.innerHTML = list.map((r) => `<a href="#/s/${r.ticker}">${r.logo}<b>${r.ticker}</b><span class="${r.dir}">${r.text}</span><i style="height:${(56 + ((r.move ?? 0) / max) * 24).toFixed(1)}%"></i></a>`).join("");
    },
  };
}

// --------------------------------------------------------------------- home
/** The answer beside the amount box, kept up to date as you type. */
export function specOut() {
  const v = picked(), amount = parseAmount(state.ui.spec, 6);
  if (!v) return "";
  if (amount == null || amount > 10n ** 18n) return "Type an amount";
  return `<b>${num(quoteDeposit(v, amount, state.fixed.spreadBps).shares, 18, 2)}</b> ${esc(v.symbol)}`;
}
function homeView() {
  const v = picked(), loose = state.ui.loose;
  return `<section class="hero">
      <h1>Many stocks. One token.</h1>
      <p class="lede">Hold a ready-made index, or make your own from ${state.prices.length} stocks. Untie it any time.</p>
      ${pickIndex()}
      <div class="stage-slot"></div>
      <div class="buy">
        <label for="spec-amt">$</label><input id="spec-amt" inputmode="decimal" autocomplete="off" aria-label="Amount in dollars" value="${esc(state.ui.spec)}">
        <span id="spec-out" aria-live="polite"></span>
        <a class="btn" href="${vhref(v)}" data-carry>Deposit</a>
      </div>
      <button class="quiet" data-loose aria-pressed="${!!loose}">${loose ? "Tie it back up" : "Untie the bundle"}</button>
    </section>
    ${strip()}
    <section class="picks" aria-label="Indexes">
      ${state.vaults.map((x, i) => {
        const y = past(x, "1y"), r = y && stats(y.nav).ret, d = dayMove(x);
        return `<article class="card pick">
          <button class="show" data-spec="${i}" aria-pressed="${x === v}" aria-label="Show ${esc(name(x))} above">${x.components.map((c) => logo(c.ticker)).join("")}</button>
          <h2><a href="${vhref(x)}">${esc(name(x))}</a></h2>
          <p class="mute">${x.components.map((c) => esc(c.ticker)).join(", ")}</p>
          <dl class="pair">${row("Today", `<span class="${tone(d)}">${signed(d)}</span>`)}${row("Past year, simulated", `<span class="${tone(r)}">${signed(r, 1)}</span>`)}</dl>
          ${y ? spark(y.nav, tone(r)) : ""}
        </article>`;
      }).join("")}
    </section>${homeMore()}`;
}

// -------------------------------------------------------------------- index
function holdingsPane(v) {
  const worst = [...v.components].sort((a, b) => Math.abs(b.driftBps) - Math.abs(a.driftBps))[0];
  const top = Math.max(...v.components.map((c) => c.currentBps), 1);
  return `<table><thead><tr><th>Stock</th><th class="num">Price</th><th class="num">Today</th><th class="num">Share</th></tr></thead><tbody>
    ${v.components.map((c) => `<tr><td>${stock(c)}</td><td class="num">${money(c.price)}</td><td class="num ${tone(day(c.ticker))}">${signed(day(c.ticker))}</td>
      <td class="num share"><span class="gauge hide-s"><i style="width:${((c.currentBps * 100) / top).toFixed(1)}%"></i></span>${pct(c.currentBps)}</td></tr>`).join("")}
    </tbody></table>
    ${v.needsRebalance ? `<div class="due"><span>${esc(worst.ticker)} has drifted ${pct(Math.abs(worst.driftBps), 2)}.</span>
      <button class="btn small" data-do="rebalance" ${state.user && !state.busy ? "" : "disabled"}>${state.user ? "Rebalance" : "Connect to rebalance"}</button></div>` : ""}`;
}
function performancePane(v) {
  const b = past(v);
  if (!b) return `<div class="empty">${state.hist ? "Price history is not available right now." : "Reading a year of prices…"}</div>`;
  const s = stats(b.nav);
  return `<div class="row"><p class="big ${tone(s.ret)}">${signed(s.ret, 1)}</p>${ranges()}</div>
    ${lineChart("perf", b.dates, [...b.lines, { name: v.symbol, values: b.nav, main: true }], "pct", `${title(v)} over ${rangeLabel(state.ui.range)}: ${signed(s.ret)}, simulated from daily closing prices.`)}
    <dl class="facts tight">${row("Deepest fall", signed(s.dd, 1))}${row("Yearly swing", (s.vol * 100).toFixed(0) + "%")}${row("Rebalanced", `${b.rebalances} ${b.rebalances === 1 ? "time" : "times"}`)}</dl>
    <p class="mute">Simulated from real closing prices. The index is new, and the past does not predict the future.</p>`;
}
function detailsPane(v) {
  const p = state.proof, f = state.fixed;
  return `<dl class="terms">
    ${row("Fee", `${trimPct(v.feeBps)} in, ${trimPct(v.feeBps)} out. Free as stock tokens.`)}
    ${row("Trading cost", `About ${trimPct(f.spreadBps)} each way`)}
    ${row("Rebalance", `Anyone, once a stock drifts ${trimPct(v.driftBps)}`)}
    ${row("Weights", v.components.map((c) => `${esc(c.ticker)} ${pct(c.targetBps, 2)}`).join(", "))}
    ${row("Owner", "None. Nothing can be changed.")}
    ${v.maker ? row("Fees go to", `Its maker, ${addrLink(v.maker)}`) : p ? row("Fees go to", addrLink(p.treasury)) : ""}
    ${row("Tokens issued", num(v.supply, 18, 2))}
    ${row("Contract", copyable(v.address))}
    ${state.user ? row("Wallet", `<button class="link" data-watch="${v.address}" data-symbol="${esc(v.symbol)}">Add ${esc(v.symbol)}</button>`) : ""}
  </dl>`;
}
function couponHtml(v) {
  const f = state.form, dep = f.tab === "deposit", have = state.purse;
  const opt = (k, l) => `<label><input type="radio" name="mode" value="${k}" ${f.mode === k ? "checked" : ""}><span>${l}</span></label>`;
  return `<aside class="card coupon" aria-label="Deposit or withdraw">
    <div class="seg" role="tablist">
      <button role="tab" aria-selected="${dep}" data-tab="deposit">Deposit</button>
      <button role="tab" aria-selected="${!dep}" data-tab="withdraw">Withdraw</button>
    </div>
    <form id="trade" novalidate>
      <div class="amount"><input id="amt" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${dep ? "Amount to deposit" : "Amount to withdraw"}" value="${esc(f.amount)}"><span>${dep ? "tUSD" : esc(v.symbol)}</span></div>
      ${state.user ? `<button type="button" class="have" data-do="max">${dep ? `${have ? num(have.usd, 6) : "…"} tUSD` : `${num(v.userShares, 18, 4)} ${esc(v.symbol)}`} available</button>` : ""}
      ${dep ? "" : `<fieldset class="choice"><legend class="skip">Receive</legend>${opt("usd", "As dollars")}${opt("kind", "As stock tokens")}</fieldset>`}
      <dl class="quote" id="quote"></dl>
      ${f.mode === "kind" && !dep ? "" : nadoWarning(v)}
      ${state.user
        ? `<button class="btn wide" id="go" ${state.busy ? "disabled" : ""}>${dep ? "Deposit" : "Withdraw"}</button>`
        : `<button type="button" class="btn wide" data-do="connect">Connect wallet</button>`}
      <p class="msg ${f.err ? "err" : ""}" id="msg" role="alert">${esc(f.msg)}</p>
      ${dep && state.user && have?.usd === 0n ? `<p class="mute"><a href="#/portfolio">Get test dollars first</a></p>` : ""}
      ${state.earn && !v.maker && v.userShares ? `<p class="mute"><a href="#/earn">Borrow against it without selling</a></p>` : ""}
    </form>
  </aside>`;
}
/** The rows under the amount box: what comes back, and what it costs. */
export function quoteHtml(v) {
  const f = state.form, sp = state.fixed.spreadBps, dep = f.tab === "deposit";
  const amount = parseAmount(f.amount, dep ? 6 : 18);
  if (amount == null) return "";
  if (dep) {
    const q = quoteDeposit(v, amount, sp);
    return row("You get about", `${num(q.shares, 18, 4)} ${esc(v.symbol)}`) + row("Costs", `${num(q.fee + q.tradingCost, 6)} tUSD`) + row("Or cancels below", num(q.minShares, 18, 4));
  }
  if (f.mode === "kind") return quoteInKind(v, amount).map((p) => row(`t${esc(p.ticker)}`, num(p.amount, 18, 5))).join("");
  const q = quoteRedeem(v, amount, sp);
  return row("You get about", `${num(q.usdOut, 6)} tUSD`) + row("Costs", `${num(q.fee + q.tradingCost, 6)} tUSD`) + row("Or cancels below", num(q.minUsdOut, 6));
}
const PANES = [["holdings", "Holdings", holdingsPane], ["performance", "Performance", performancePane], ["details", "Details", detailsPane]];
function indexView(r) {
  const v = bySymbol(r.arg);
  if (!v && state.dep.factory && state.missing !== r.arg) return `<div class="blank">Looking for ${esc(r.arg)}…</div>`;
  if (!v) return `<div class="blank">No index called ${esc(r.arg)}. <a href="#/">See them all.</a></div>`;
  const d = dayMove(v), pane = PANES.find((p) => p[0] === state.ui.pane) ?? PANES[0];
  return `<div class="detail">
      <div class="top"><h1>${esc(name(v))}</h1>
        <p class="price">${money(v.sharePrice, 18, 4)} <span class="${tone(d)}">${signed(d)}</span></p>
        ${v.maker ? `<p class="by">Made by ${v.maker.toLowerCase() === state.user?.toLowerCase() ? "you" : addrLink(v.maker)}, not by Sheaf</p>` : ""}
        <div class="stage-slot"></div></div>
      ${couponHtml(v)}
      <div class="main">
        <dl class="pair">${row("In the index", money(v.nav, 18, 0))}${row("Yours", state.user ? money(v.userValue) : "–")}</dl>
        <div class="seg panes" role="tablist" aria-label="About this index">${PANES.map(([k, l]) => `<button role="tab" aria-selected="${pane[0] === k}" data-pane="${k}">${l}</button>`).join("")}</div>
        <section class="card pane-${pane[0]}">${pane[2](v)}</section>
        ${carried(v)}
        ${nadoBundle(v)}
        ${aroundTheClock(name(v), v.components.map((c) => [c.ticker, c.currentBps / v.components.reduce((s, x) => s + x.currentBps, 0)]))}
        ${past(v, "1y") ? months(past(v, "1y").dates, past(v, "1y").nav) + thousand(past(v, "1y").nav) : ""}
        ${protectTeaser(v)}
        ${indexMore(v)}
      </div>
    </div>`;
}

// ------------------------------------------------------------------- stocks
function stocksView() {
  return `<div class="page-head"><h1>Stocks</h1><p class="lede">Real prices, copied on chain.</p></div>${facts()}${nadoAll()}<section class="card">${marketTable()}</section>`;
}
function stockView(r) {
  const s = state.prices.find((p) => p.ticker === r.arg);
  if (!s) return `<div class="blank">No stock called ${esc(r.arg)}. <a href="#/stocks">See them all.</a></div>`;
  const c = closes(s.ticker), d = change(c, 1);
  const inside = everyVault().filter((v) => v.components.some((k) => k.ticker === s.ticker)).slice(0, 8);
  let chart = `<div class="empty">${state.hist ? "Price history is not available right now." : "Reading a year of prices…"}</div>`;
  if (c) {
    const values = tail(c.values, state.ui.range), ret = values.at(-1) / values[0] - 1;
    chart = `<div class="row"><p class="big ${tone(ret)}">${signed(ret, 1)}</p>${ranges()}</div>
      ${lineChart("stock", tail(c.dates, state.ui.range), [{ name: s.ticker, values, main: true }], "usd", `${s.name} daily closing price over ${rangeLabel(state.ui.range)}: ${signed(ret)}.`)}`;
  }
  return `<div class="page-head">${logo(s.ticker, "large")}<h1>${esc(s.name)}</h1><p class="price">${money(s.price)} <span class="${tone(d)}">${signed(d)}</span></p></div>
    <section class="card">${chart}</section>
    ${c ? `<dl class="facts">${row("Past month", `<span class="${tone(change(c, 21))}">${signed(change(c, 21), 1)}</span>`)}${row("Year low", usd(Math.min(...c.values)))}${row("Year high", usd(Math.max(...c.values)))}${row("Below its high", signed(c.values.at(-1) / Math.max(...c.values) - 1, 1))}</dl>` : ""}
    ${nadoStock(s.ticker)}
    ${aroundTheClock(s.ticker, [[s.ticker, 1]])}
    ${c ? besideNasdaq(s.ticker) + months(c.dates, c.values) + thousand(c.values, "From real closing prices. The past does not predict the future.") : ""}
    <section class="card"><dl class="terms">
      ${inside.map((v) => row(`Share of <a href="${vhref(v)}">${esc(name(v))}</a>`, pct(v.components.find((k) => k.ticker === s.ticker).currentBps))).join("") || row("Held by", "No index")}
      ${row("Price written", ago(s.updatedAt))}
      ${row(`Test token t${esc(s.ticker)}`, copyable(s.address))}
    </dl></section>`;
}

// ---------------------------------------------------------------- portfolio
function portfolioView() {
  if (!state.user) return `<div class="page-head"><h1>Your portfolio</h1><p class="lede">Connect to see your bundles and get test dollars.</p><p><button class="btn" data-do="connect">Connect wallet</button></p></div>
    <ol class="steps card"><li><b>Connect</b><span>It adds Ink Sepolia for you.</span></li><li><b>Get test ETH</b><span>For gas, from the <a href="https://inkonchain.com/faucet" target="_blank" rel="noopener">Ink faucet</a>.</span></li><li><b>Get 10,000 test dollars</b><span>Free, right here.</span></li><li><b>Pick a bundle</b><span>${state.vaults.map((v) => `<a href="${vhref(v)}">${esc(name(v))}</a>`).join(" or ")}.</span></li></ol>`;
  const p = state.purse, held = everyVault().filter((v) => v.userShares > 0n);
  const wait = p && p.nextDripAt > Date.now() / 1000;
  const priceOf = Object.fromEntries(state.prices.map((s) => [s.address.toLowerCase(), s.price]));
  return `<div class="page-head"><h1>${money(held.reduce((s, v) => s + v.userValue, 0n) + earnNet())}</h1><p class="mute">${earnHeld() ? "in bundles and Earn, after loans" : "in bundles"}</p></div>
    <section class="card purse">
      <div><dt>Test dollars</dt><dd>${p ? num(p.usd, 6) : "…"}</dd><button class="btn small" data-do="drip" ${wait || state.busy ? "disabled" : ""}>${wait ? `More in ${Math.ceil((p.nextDripAt - Date.now() / 1000) / 60)} min` : "Get 10,000"}</button></div>
      <div><dt>Test ETH</dt><dd>${p ? num(p.eth, 18, 4) : "…"}</dd><a class="btn small line" href="https://inkonchain.com/faucet" target="_blank" rel="noopener">Get more</a></div>
    </section>
    <section class="card">${held.length ? `<table><thead><tr><th>Index</th><th class="num">Tokens</th><th class="num">Value</th></tr></thead><tbody>
      ${held.map((v) => `<tr><td><a href="${vhref(v)}"><b>${esc(name(v))}</b></a></td><td class="num">${num(v.userShares, 18, 4)}</td><td class="num">${money(v.userValue)}</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">Nothing here yet. <a href="#/">Pick a bundle</a> or <a href="#/make">make one</a>.</div>`}</section>
    ${earnHeld()}
    ${p?.stocks.length ? `<section class="card"><h2>Stock tokens</h2><table><tbody>
      ${p.stocks.map((s) => `<tr><td>${stock(s)}</td><td class="num">${num(s.balance, 18, 5)}</td><td class="num">${money((s.balance * (priceOf[s.address.toLowerCase()] ?? 0n)) / E18)}</td></tr>`).join("")}</tbody></table></section>` : ""}`;
}

// ------------------------------------------------------------------- ledger
const KINDS = {
  Deposited: ["Deposit", (a) => `+${num(a.usdIn, 6)} tUSD`],
  Created: ["New bundle", (a) => `${esc(a.symbol)}, started with ${num(a.usdIn, 6)} tUSD`],
  Deposit: ["Lent", (a) => `+${num(a.assets, 6)} tUSD`],
  Withdraw: ["Lender withdrew", (a) => `−${num(a.assets, 6)} tUSD`],
  Borrowed: ["Borrowed", (a) => (a.usdOut ? `${num(a.usdOut, 6)} tUSD` : "added safety")],
  Repaid: ["Repaid", (a) => (a.usdIn ? `${num(a.usdIn, 6)} tUSD` : "took tokens back")],
  Liquidated: ["Loan sold down", (a) => `${num(a.repaid, 6)} tUSD repaid`],
  Redeemed: ["Withdrawal", (a) => `−${num(a.usdOut, 6)} tUSD`],
  RedeemedInKind: ["Withdrawal", (a, s) => `${num(a.sharesIn, 18, 2)} ${esc(s)} as stock tokens`],
  Rebalanced: ["Rebalance", (a) => `cost ${money(a.navBefore > a.navAfter ? a.navBefore - a.navAfter : 0n)}`],
};
const FILTERS = [["all", "All"], ["Deposited", "Deposits"], ["Redeemed", "Withdrawals"], ["Rebalanced", "Rebalances"], ["Created", "New bundles"], ["earn", "Earn"], ["mine", "Mine"]];
const inEarn = (e) => e.vault.toLowerCase() === state.dep.earn?.toLowerCase();
/** On-chain events as a table. */
export const eventRows = (list) => `<table><tbody>${list.map((e) => {
  const v = everyVault().find((x) => x.address.toLowerCase() === (e.args.index ?? e.args.vault ?? e.vault).toLowerCase()), [kind, what] = KINDS[e.type];
  return `<tr><td><b class="kind">${kind}</b><small>${esc(v ? name(v) : e.args.name ?? "Earn")}</small></td><td class="num">${what(e.args, v?.symbol ?? "")}</td><td class="num hide-s who-did mute">${addrLink(e.account)}</td><td class="num mute">${txLink(e.tx, ago(e.time)) || ago(e.time)}</td></tr>`;
}).join("")}</tbody></table>`;
function ledgerView() {
  const a = state.activity, f = state.ui.filter;
  let body;
  if (!a || (a.loading && !a.events.length)) body = `<div class="empty">Reading the chain…</div>`;
  else if (a.error) body = `<div class="empty">Could not read events: ${esc(a.error)}</div>`;
  else {
    const list = a.events.filter((e) => f === "all" || (f === "earn" ? inEarn(e) : f === "mine" ? e.account?.toLowerCase() === state.user?.toLowerCase() : e.type.startsWith(f)));
    body = list.length ? eventRows(list) : `<div class="empty">Nothing in the blocks read so far.</div>`;
    if (a.older !== null) body += `<button class="quiet" data-do="older" ${a.loading ? "disabled" : ""}>${a.loading ? "Loading…" : "Load older"}</button>`;
  }
  return `<div class="page-head"><h1>Ledger</h1></div>
    <div class="chips" role="group" aria-label="Show">${FILTERS.filter(([k]) => k !== "mine" || state.user).map(([k, l]) => `<button data-filter="${k}" aria-pressed="${f === k}">${l}</button>`).join("")}</div>
    <section class="card">${body}</section>`;
}

// -------------------------------------------------------------------- proof
function proofView() {
  const d = state.dep, f = state.fixed, p = state.proof, days = Math.round(f.maxAge / 86400);
  const oldest = Math.min(...state.prices.map((s) => s.updatedAt)), fresh = oldest + f.maxAge > Date.now() / 1000;
  const low = p && p.keeperEth < 5n * 10n ** 14n;
  return `<div class="page-head"><h1>Proof</h1><p class="lede">Check any of it yourself. Prices and limits are read live from the chain.</p></div>
    <section class="card"><h2>$SHEAF</h2><p class="whole"><a href="${TOKEN.url}" target="_blank" rel="noopener">${TOKEN.address}</a><button class="copy" data-copy="${TOKEN.address}">Copy</button></p><dl class="terms">
      ${row("Network", "Ink mainnet")}
      ${row("What it is", "The project’s token. Not an index, and it holds no stocks.")}
      ${row("Needed to use Sheaf", "No. The vaults work without it.")}
      ${row("Other SHEAF tokens", "Not ours")}
      ${row("To be sure", "Match the whole address")}
    </dl></section>
    <section class="card"><h2>Prices</h2><dl class="terms">
      ${row("Status", `<span class="chip ${fresh ? "" : "bad"}">${fresh ? "In date" : "Out of date"}</span>`)}
      ${row("Oldest price", ago(oldest))}
      ${row("New York market", marketOpen() ? "Open" : "Closed")}
      ${row("Source", "Yahoo Finance, then Stooq")}
      ${state.nado?.stocks ? row("Compared with", `<a href="https://app.nado.xyz" target="_blank" rel="noopener">Nado</a>, ${ago(state.nado.asOf)}`) : ""}
      ${row("Trading pauses after", `${days} days without a price`)}
      ${row("Written by", p ? addrLink(p.keeper) : "…")}
      ${row("Its gas left", p ? `<span class="${low ? "down" : ""}">${num(p.keeperEth, 18, 5)} ETH${low ? ", running low" : ""}</span>` : "…")}
      ${row("Can replace it", p ? addrLink(p.owner) : "…")}
    </dl></section>
    <section class="card"><h2>Contracts</h2><dl class="terms">
      ${state.vaults.map((x) => row(esc(name(x)), copyable(x.address))).join("")}
      ${d.earn ? row("Earn", copyable(d.earn)) : ""}${d.factory ? row("Bundle maker", copyable(d.factory)) : ""}${row("Prices", copyable(d.oracle))}${row("Exchange", copyable(d.exchange))}${row("Test dollar", copyable(d.usd))}
      ${row("Stock tokens", d.stocks.map((s) => addrLink(s.address, "t" + s.ticker)).join(", "))}
      ${row("Source code", '<a href="https://github.com/sheaf-2000/Sheaf" target="_blank" rel="noopener">GitHub</a>')}
      ${state.launch ? row("Deployed", dayOf(state.launch)) : ""}
    </dl></section>
    <section class="card"><h2>What you still trust</h2><dl class="terms">
      ${row("One price writer", "A wrong price would be used until corrected.")}
      ${d.earn ? row("Slow selling", "Unsafe loans wait until someone, or the agent, sells them.") : ""}
      ${row("The code", "Not audited, and not yet verified on the explorer.")}
      ${row("Test tokens", "Anyone can mint them. They have no value.")}
    </dl></section>`;
}

export const VIEWS = { home: homeView, index: indexView, stocks: stocksView, stock: stockView, make: makeView, agents: agentsView, earn: earnView, protect: protectView, portfolio: portfolioView, ledger: ledgerView, proof: proofView, docs: docsView };
export function pageTitle(r) {
  const v = r.name === "index" && bySymbol(r.arg);
  const s = r.name === "stock" && state.prices.find((x) => x.ticker === r.arg);
  const page = v ? title(v) : s ? s.name : { stocks: "Stocks", make: "Make a bundle", agents: "Agents", earn: "Earn", protect: "Protect", portfolio: "Portfolio", ledger: "Ledger", proof: "Proof", docs: "How it works" }[r.name];
  return page ? `${page} · Sheaf` : "Sheaf: stock indexes in one token, on Ink";
}
