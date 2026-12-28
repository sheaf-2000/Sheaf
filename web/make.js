// Make your own bundle: pick stocks, set shares, name it, put in the first dollars.
import { createBundle, quoteDeposit } from "./lib.js";
import { state, $, esc, num, money, pct, signed, tone, short, count, plural, parseAmount, toast, bySymbol } from "./core.js";
import { stats, spark } from "./charts.js";
import { faqHtml } from "./docs.js";
import { logo } from "./logos.js";
import { row, vhref, day, dayMove, past } from "./views.js";

export const MAX = 20, MIN = 2;
const SECTORS = {
  Tech: ["AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "ORCL", "NFLX", "PLTR", "CRM", "UBER", "SHOP", "RDDT", "SPOT"], Chips: ["NVDA", "AVGO", "AMD", "TSM", "INTC"],
  Crypto: ["COIN", "HOOD", "MSTR", "CRCL"], Money: ["JPM", "V", "MA", "BAC", "PYPL"], Brands: ["WMT", "COST", "KO", "MCD", "NKE", "SBUX", "DIS"], Health: ["LLY", "JNJ", "PFE"], Energy: ["XOM", "CVX"],
};
const STARTS = [
  ["Chip makers", ["NVDA", "AVGO", "AMD", "TSM", "INTC"]], ["Everyday brands", ["COST", "WMT", "KO", "MCD", "NKE", "SBUX", "DIS"]], ["Cards and banks", ["V", "MA", "JPM", "BAC", "PYPL"]],
  ["A bit of everything", ["AAPL", "NVDA", "AMZN", "JPM", "V", "COST", "KO", "LLY", "JNJ", "XOM", "COIN", "NFLX"]],
];
const M = () => (state.ui.make ??= { picks: [], q: "", sector: "All", name: "", symbol: "", ownSymbol: false, usd: "100", shown: 12 });
const priced = () => state.prices.filter((s) => s.price > 0n);

// -------------------------------------------------------------------- shares
/** Shares as basis points. A share someone typed stays put; the others split what is left evenly. */
export function split(picks) {
  const typed = picks.map((p) => (p.raw == null ? null : /^\d*\.?\d*$/.test(p.raw.trim()) && p.raw.trim() ? Math.round(Number(p.raw) * 100) : NaN));
  const used = typed.reduce((s, b) => s + (b || 0), 0), free = typed.filter((b) => b === null).length;
  const each = free ? Math.floor((10000 - used) / free) : 0;
  let spare = free ? 10000 - used - each * free : 0; // 0.01% crumbs, one each
  const bps = typed.map((b) => (b !== null ? b : Math.max(0, each) + (each > 0 && spare-- > 0 ? 1 : 0)));
  const total = bps.reduce((s, b) => s + (b || 0), 0);
  return { bps, total, ok: total === 10000 && bps.every((b) => b >= 100) };
}
/** What stops this bundle from being made, or nothing. */
function problem() {
  const m = M(), s = split(m.picks), a = parseAmount(m.usd, 6), min = state.fixed.make.minSeed;
  if (m.picks.length < MIN) return m.picks.length ? "Pick at least one more stock." : "Pick some stocks to start.";
  if (s.bps.some(Number.isNaN)) return "Shares must be numbers.";
  if (s.total !== 10000) return `Shares add up to ${pct(s.total, 2).replace(/\.?0+%/, "%")}. They need to make 100%.`;
  if (!s.ok) return "Every stock needs at least 1%.";
  if (!/^[A-Za-z0-9.+&-]+( [A-Za-z0-9.+&-]+)*$/.test(m.name.trim()) || m.name.trim().length < 2) return m.name.trim() ? "Names can use letters, numbers, spaces and . + - &" : "Give it a name.";
  if (!/^[A-Z0-9]{2,8}$/.test(symbolOf(m))) return "The symbol needs 2 to 8 letters or numbers.";
  if (reserved(symbolOf(m))) return "That symbol is taken. Pick another.";
  if (a == null || a < min) return `Start it with at least ${money(min, 6, 0)}.`;
  if (state.purse && a > state.purse.usd) return `You have ${num(state.purse.usd, 6)} test dollars.`;
  return "";
}
const reserved = (s) => ["SMAG7", "SCRYPTO", "SHEAF", "TUSD"].includes(s) || state.prices.some((p) => p.ticker === s) || !!bySymbol(s);
/** A symbol from the name, until someone types their own. "Chip Kings" becomes CHIPKING. */
const symbolOf = (m) => (m.ownSymbol ? m.symbol : m.name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8));

/** The bundle as it would be, shaped like a real one so every chart and quote works on it. */
export function draft() {
  const m = M(), s = split(m.picks), f = state.fixed.make;
  const components = m.picks.map((p, i) => {
    const x = state.prices.find((k) => k.ticker === p.t);
    return { ...x, targetBps: s.bps[i] || 0, currentBps: s.bps[i] || 0, driftBps: 0 };
  });
  return { address: "draft:" + components.map((c) => c.ticker + c.targetBps).join(), name: m.name.trim() || "Your bundle", symbol: symbolOf(m) || "tokens", maker: state.user ?? "0x", components, feeBps: f.feeBps, driftBps: f.driftBps, sharePrice: 10n ** 18n, ok: s.ok };
}

// --------------------------------------------------------------------- pieces
function tiles() {
  const m = M(), q = m.q.trim().toLowerCase();
  const list = priced().filter((s) => (q ? s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) : m.sector === "All" || SECTORS[m.sector].includes(s.ticker)));
  if (!list.length) return `<p class="empty">No stock like that here yet.</p>`;
  return list.map((s) => {
    const on = m.picks.some((p) => p.t === s.ticker), d = day(s.ticker);
    return `<button type="button" class="tile" data-mk="pick:${esc(s.ticker)}" aria-pressed="${on}" title="${esc(s.name)}">${logo(s.ticker)}<b>${esc(s.ticker)}</b><small class="${tone(d)}">${d == null ? money(s.price) : signed(d, 1)}</small></button>`;
  }).join("");
}
function sharesHtml() {
  const m = M(), s = split(m.picks);
  if (!m.picks.length) return `<div class="empty">Tap a stock and it lands here.</div>`;
  return `<ul class="mix">${m.picks.map((p, i) => `<li>${logo(p.t)}<span class="nm"><b>${esc(p.t)}</b><small>${esc(state.prices.find((x) => x.ticker === p.t)?.name ?? "")}</small></span>
      <button type="button" class="step" data-mk="less:${i}" aria-label="Less ${esc(p.t)}">−</button>
      <label class="pc"><input id="mk-w${i}" data-mkin="${i}" inputmode="decimal" autocomplete="off" aria-label="${esc(p.t)} share" value="${esc(p.raw ?? show(s.bps[i]))}"><span>%</span></label>
      <button type="button" class="step" data-mk="more:${i}" aria-label="More ${esc(p.t)}">+</button>
      <button type="button" class="step x" data-mk="drop:${i}" aria-label="Remove ${esc(p.t)}">×</button></li>`).join("")}</ul>`;
}
const show = (bps) => (bps / 100).toFixed(2).replace(/\.?0+$/, "");
function totalHtml() {
  const m = M(), s = split(m.picks);
  if (!m.picks.length) return "";
  return `<div class="bar ${s.total === 10000 ? "" : "off"}" aria-hidden="true">${m.picks.map((p, i) => `<i style="flex:${Math.max(0, s.bps[i] || 0)} 0 0"></i>`).join("")}${s.total < 10000 ? `<em style="flex:${10000 - s.total} 0 0"></em>` : ""}</div>
    <div class="row"><span class="${s.total === 10000 ? "mute" : "down"}">Adds up to ${show(s.total)}%</span>${m.picks.some((p) => p.raw != null) ? `<button type="button" class="quiet" data-mk="equal">Make equal</button>` : ""}</div>`;
}
function pastHtml() {
  const v = draft();
  if (v.components.length < MIN || !v.ok) return `<p class="mute">Pick at least two stocks to see how your mix would have done.</p>`;
  const b = past(v, "1y");
  if (!b) return `<p class="mute">${state.hist ? "Price history is not available right now." : "Reading a year of prices…"}</p>`;
  const s = stats(b.nav);
  return `<div class="row"><div><p class="mute">Past year, simulated</p><p class="big ${tone(s.ret)}">${signed(s.ret, 1)}</p></div>${spark(b.nav, tone(s.ret))}</div>
    <dl class="facts tight">${row("Today", `<span class="${tone(dayMove(v))}">${signed(dayMove(v))}</span>`)}${row("Deepest fall", signed(s.dd, 1))}${row("Yearly swing", (s.vol * 100).toFixed(0) + "%")}</dl>
    <p class="mute">From real closing prices. The past does not predict the future.</p>`;
}
function outHtml() {
  const v = draft(), a = parseAmount(M().usd, 6), no = problem();
  if (no || a == null) return `<p class="mute" id="mk-why">${esc(no)}</p>`;
  return `<dl class="quote">${row("You get about", `${num(quoteDeposit(v, a, state.fixed.spreadBps).shares, 18, 2)} ${esc(v.symbol)}`)}${row("You earn", `${pct(v.feeBps, 2)} each time someone goes in or out`)}${row("After that", "Nobody can change it, not even you")}</dl>`;
}
function goHtml() {
  if (!state.user) return `<button type="button" class="btn wide" data-do="connect">Connect wallet</button>`;
  return `<button class="btn wide" ${state.busy || problem() ? "disabled" : ""}>Make my bundle</button>`;
}

/** Bundles people made, as cards. */
export function madeCards(list) {
  return `<div class="picks made">${list.map((v) => {
    const d = dayMove(v), more = v.components.length - 7;
    return `<article class="card pick"><div class="show">${v.components.slice(0, more > 1 ? 7 : 8).map((c) => logo(c.ticker)).join("")}${more > 1 ? `<i class="logo">+${more}</i>` : ""}</div>
      <h2><a href="${vhref(v)}">${esc(v.name)}</a></h2>
      <p class="mute">${esc(v.symbol)}, ${plural(v.components.length, "stock")}, by ${v.maker.toLowerCase() === state.user?.toLowerCase() ? "you" : short(v.maker)}</p>
      <dl class="pair">${row("Inside", money(v.nav, 18, 0))}${row("Today", `<span class="${tone(d)}">${signed(d)}</span>`)}</dl></article>`;
  }).join("")}</div>`;
}
/** The newest ones only: older bundles the visitor holds are loaded too, for the portfolio. */
const newest = (n) => (state.made?.list ?? []).filter((v) => v.createdAt).slice(0, n);

const QA = () => [
  ["What can I put in it?", `Any 2 to ${MAX} of the ${state.prices.length} stocks here, at least 1% each.`],
  ["What do I earn?", `${pct(state.fixed.make.feeBps, 2)} of every deposit, and of every withdrawal to dollars, goes straight to the wallet that made the bundle. Leaving with the stocks themselves is free, so that pays nothing.`],
  ["Can I change it later?", "No, and nobody else can. People who buy it know the mix will never be swapped. If you want a different mix, make a new one."],
  ["Who can buy it?", "Anyone. It appears here and has its own page to share. It is a normal token, so it can be sent around too."],
  ["Can people borrow against it?", "Not yet. Earn only takes our two indexes, because a brand new mix has not been judged for risk."],
];

// ---------------------------------------------------------------------- page
export function makeView() {
  if (!state.dep.factory) return `<div class="blank">Making bundles is not available right now.</div>`;
  const m = M(), n = m.picks.length;
  return `<div class="page-head mk-head"><h1>Make your own bundle</h1><p class="lede">Pick up to ${count(MAX)} stocks. Get one token that holds them all.</p></div>
    ${n >= MIN ? `<div class="stage-slot"></div>` : `<div class="starts"><p class="mute">Start from scratch below, or from one of these</p>${STARTS.map(([l, t], i) => `<button type="button" data-mk="start:${i}">${t.slice(0, 4).map((x) => logo(x, "mini")).join("")}<span>${l}</span></button>`).join("")}</div>`}
    <form data-mkform class="maker" novalidate>
      <section class="card"><header class="sec-head"><div><h2>Stocks</h2></div><p class="mute">${n} of ${MAX}</p></header>
        <input class="find" id="mk-q" data-mkin="q" type="search" autocomplete="off" placeholder="Search ${state.prices.length} stocks" aria-label="Search stocks" value="${esc(m.q)}">
        <div class="chips left" role="group" aria-label="Kind of company">${["All", ...Object.keys(SECTORS)].map((s) => `<button type="button" data-mk="sector:${s}" aria-pressed="${!m.q && m.sector === s}">${s}</button>`).join("")}</div>
        <div class="tiles" id="mk-tiles">${tiles()}</div></section>
      <div class="side">
        <section class="card"><header class="sec-head"><div><h2>Shares</h2></div>${n ? `<button type="button" class="quiet" data-mk="clear">Clear</button>` : ""}</header>
          ${sharesHtml()}<div id="mk-total">${totalHtml()}</div></section>
        <section class="card" id="mk-past">${pastHtml()}</section>
        <section class="card named"><h2>Name it</h2>
          <label for="mk-name">Name</label><input id="mk-name" data-mkin="name" maxlength="28" autocomplete="off" placeholder="Chip Kings" value="${esc(m.name)}">
          <label for="mk-sym">Symbol</label><input id="mk-sym" data-mkin="symbol" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CHIPS" value="${esc(symbolOf(m))}">
          <label for="mk-usd">Your first deposit</label><div class="amount"><input id="mk-usd" data-mkin="usd" inputmode="decimal" autocomplete="off" value="${esc(m.usd)}"><span>tUSD</span></div>
          ${state.user ? `<p class="mute">${state.purse ? num(state.purse.usd, 6) : "…"} available${state.purse?.usd === 0n ? `. <a href="#/portfolio">Get test dollars</a>` : ""}</p>` : ""}
          <div id="mk-out">${outHtml()}</div><div id="mk-go">${goHtml()}</div></section>
      </div>
    </form>
    <section class="sec"><header class="sec-head"><div><h2>Made by people</h2><p class="mute">Anyone can make one and call it what they like. Look inside before you buy.</p></div></header>
      ${newest(m.shown).length ? madeCards(newest(m.shown)) : `<div class="card empty">${state.made ? "None yet. Yours could be the first." : "Reading the chain…"}</div>`}
      ${state.made && state.made.total > m.shown && m.shown < 200 ? `<button class="quiet more" data-mk="older">Show more</button>` : ""}</section>
    <section class="sec"><header class="sec-head"><div><h2>Good to know</h2></div></header>${faqHtml(QA())}</section>`;
}
/** The invitation on the home page. */
export function makeTeaser() {
  if (!state.dep.factory) return "";
  const some = newest(2);
  return `<section class="sec"><header class="sec-head"><div><h2>Or make your own</h2><p class="mute">Pick 2 to ${MAX} stocks from ${state.prices.length}. Name it, share it, and earn when others buy in.</p></div><a class="btn" href="#/make">Make a bundle</a></header>
    ${some.length ? madeCards(some) : `<a class="card wall" href="#/make" aria-label="Make a bundle">${state.prices.map((s) => logo(s.ticker)).join("")}</a>`}</section>`;
}

// -------------------------------------------------------------------- actions
/** Typing: change only what follows from it, so the keyboard never closes. */
export function makeInput(el) {
  const m = M(), k = el.dataset.mkin;
  if (k === "q") { m.q = el.value; $("#mk-tiles").innerHTML = tiles(); return; }
  if (k === "name") { m.name = el.value; if (!m.ownSymbol) $("#mk-sym").value = symbolOf(m); }
  else if (k === "symbol") {
    const at = el.selectionStart;
    el.value = m.symbol = el.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    m.ownSymbol = !!m.symbol;
    el.setSelectionRange(at, at);
  } else if (k === "usd") m.usd = el.value;
  else {
    m.picks[Number(k)].raw = el.value;
    const s = split(m.picks);
    m.picks.forEach((p, i) => { if (p.raw == null) $(`#mk-w${i}`).value = show(s.bps[i]); });
    $("#mk-total").innerHTML = totalHtml();
    $("#mk-past").innerHTML = pastHtml();
  }
  $("#mk-out").innerHTML = outHtml();
  $("#mk-go").innerHTML = goHtml();
}
export function makeClick(what, render, more) {
  const m = M(), [act, arg] = what.split(":"), i = Number(arg);
  if (act === "pick") {
    const at = m.picks.findIndex((p) => p.t === arg);
    if (at >= 0) m.picks.splice(at, 1);
    else if (m.picks.length >= MAX) return toast(`${MAX} is the most one bundle can hold. Remove one first.`, "err");
    else m.picks.push({ t: arg, raw: null });
  }
  if (act === "drop") m.picks.splice(i, 1);
  if (act === "start") m.picks = STARTS[i][1].filter((t) => priced().some((s) => s.ticker === t)).map((t) => ({ t, raw: null }));
  if (act === "clear") m.picks = [];
  if (act === "equal") for (const p of m.picks) p.raw = null;
  if (act === "less" || act === "more") {
    const now = split(m.picks).bps[i] || 0, next = act === "more" ? Math.floor(now / 100) * 100 + 100 : Math.ceil(now / 100) * 100 - 100;
    m.picks[i].raw = show(Math.min(9900, Math.max(100, next)));
  }
  if (act === "sector") { m.sector = arg; m.q = ""; }
  if (act === "older") { m.shown += 12; more(m.shown); }
  render();
}
export function makeSubmit(act) {
  const m = M(), no = problem();
  if (no) return toast(esc(no), "err");
  const v = draft(), usdIn = parseAmount(m.usd, 6), { minShares } = quoteDeposit(v, usdIn, state.fixed.spreadBps);
  const mix = v.components.map((c) => ({ address: c.address, bps: c.targetBps }));
  return act(`Making ${v.name}…`, async (step) => {
    const hash = await createBundle(state.pub, state.wallet, state.dep, { name: v.name, symbol: v.symbol, mix, usdIn, minShares }, step);
    state.ui.make = undefined;
    state.after = vhref(v); // open it once it has loaded
    return hash;
  }, `${v.name} is live. You hold the first ${v.symbol}.`);
}
