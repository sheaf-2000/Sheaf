// The Agents page: connect your own AI agent, or see what it would get.
import { state, esc, usd, money, pct, signed, tone, plural, count } from "./core.js";
import { backtest, stats, lineChart, spark } from "./charts.js";
import { faqHtml } from "./docs.js";
import { logo } from "./logos.js";
import { SECTORS } from "./sectors.js";
import { row, name, day, past } from "./views.js";

const url = () => `${location.origin}/api/mcp`;
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const APPS = [
  ["Claude", () => [[`Open ${link("https://claude.ai/customize/connectors", "Connectors")}, press Add, then choose Custom and Web.`], ["Paste this address and press Continue.", url()], ["Start a chat and ask about Sheaf."]]],
  ["ChatGPT", () => [[`On the web, open ${link("https://chatgpt.com/plugins", "Plugins")}, press the plus, then Add custom MCP server. Some plans do not have this yet.`], ["Paste this address, and choose No authentication.", url()], ["Install it, then ask about Sheaf."]]],
  ["Cursor", () => [["Put this in the file .cursor/mcp.json in your home folder.", JSON.stringify({ mcpServers: { sheaf: { url: url() } } }, null, 2)], ["Ask the agent about Sheaf."]]],
  ["Claude Code", () => [["Run this in a terminal.", `claude mcp add --transport http sheaf ${url()}`], ["Ask about Sheaf."]]],
  ["Other", () => [["In any app that takes a remote MCP server, add this address. It needs no key and no sign-in.", url()]]],
];

const head = (h, p = "") => `<header class="sec-head"><div><h2>${h}</h2>${p ? `<p class="mute">${p}</p>` : ""}</div></header>`;
const logos = (list) => `<span class="show">${list.map((t) => logo(t, "mini")).join("")}</span>`;
const moved = (percent) => `<b class="${tone(percent / 100)}">${signed(percent / 100, 1)}</b>`;
/** A mix from {stock, percent} rows, run over the past year. Null until price history is in. */
const yearOf = (mix) => backtest(state.hist, mix.map((m) => ({ ticker: m.stock, targetBps: Math.round(m.percent * 100) })), state.fixed.make?.driftBps ?? 50, state.fixed.spreadBps, "1y");
const even = (list) => list.map((stock) => ({ stock, percent: 100 / list.length }));

// ------------------------------------------------- what an answer looks like
const shares = (mix) => `<ul class="split">${mix.map((m) => `<li>${logo(m.stock, "mini")}<b>${esc(m.stock)}</b><i><u style="width:${((m.percent / Math.max(...mix.map((x) => x.percent))) * 100).toFixed(1)}%"></u></i><span>${m.percent.toFixed(m.percent % 1 ? 1 : 0)}%</span></li>`).join("")}</ul>`;
function yearChart(mix, label) {
  const b = yearOf(mix), v = state.vaults[0], m = b && past(v, "1y"), same = m && label !== name(v) && m.nav.length === b.nav.length;
  return b ? `<div class="keys"><span class="k2">${esc(label)}</span>${same ? `<span>${esc(name(v))}</span>` : ""}</div>${lineChart("ask", b.dates, [{ name: label, values: b.nav, main: true }, ...(same ? [{ name: name(v), values: m.nav }] : [])], "pct", `${label} over the past year`)}` : "";
}
const terms = (rows) => `<dl class="terms">${rows.map(([k, v]) => row(k, v)).join("")}</dl>`;

/** Questions to try here. Each one makes the same call an agent would make. */
const CHIPS = [{ stock: "NVDA", percent: 40 }, ...["AVGO", "AMD", "TSM", "INTC"].map((stock) => ({ stock }))];
const freeSymbol = () => "CHIP" + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, "X");
const ASKS = [
  { q: "Make me a chip bundle with $200.", tool: "prepare_bundle", args: { name: "My Chips", symbol: freeSymbol, stocks: CHIPS, amount: 200 },
    say: (r) => `Ready. ${r.mix.map((m) => `${esc(m.stock)} ${m.percent}%`).join(", ")}.${r.past ? ` This mix would have made ${moved(r.past.result_percent)} over the past year, simulated.` : ""} Nothing has happened yet.`,
    see: (r) => shares(r.mix) + yearChart(r.mix, "Your mix") },
  { q: "What is inside Mag 7, and how did it do?", tool: "get_bundle", args: { symbol: "sMAG7" },
    say: (r) => `${plural(r.inside.length, "stock")}, about ${r.inside[0].target_percent.toFixed(0)}% each.${r.past ? ` Over the past year it would have made ${moved(r.past.result_percent)}, with a worst fall of ${signed(r.past.deepest_fall_percent / 100, 1)}.` : ""}`,
    see: (r) => shares(r.inside.map((s) => ({ stock: s.stock, percent: s.now_percent }))) + yearChart(r.inside.map((s) => ({ stock: s.stock, percent: s.target_percent })), "Mag 7") },
  { q: "Half Coca-Cola, half Nvidia. Good year?", tool: "backtest_mix", args: { stocks: [{ stock: "KO", percent: 50 }, { stock: "NVDA", percent: 50 }] },
    say: (r) => `It would have made ${moved(r.result_percent)} in a year, simulated. The worst fall on the way was ${signed(r.deepest_fall_percent / 100, 1)}.`,
    see: (r) => shares(r.mix) + yearChart(r.mix, "Your mix") },
  { q: "Put $500 into Mag 7 for me.", tool: "prepare_deposit", args: { symbol: "sMAG7", amount: 500 },
    say: () => "Ready. I cannot sign it, so nothing has happened yet. Open it, check it, and sign.",
    see: (r) => terms([["You put in", "$500.00"], ["You get about", `${r.you_get_about_tokens.toLocaleString("en-US", { maximumFractionDigits: 1 })} sMAG7`], ["It costs", usd(r.costs_usd)]]) },
  { q: "Which health stocks can I pick from?", tool: "list_stocks", args: { kind: "Health" },
    say: (r) => `${plural(r.count, "stock")}, at live prices.`,
    see: (r) => `<table class="found"><thead><tr><th>Stock</th><th class="num">Price</th><th class="num">Today</th><th class="num">Year</th></tr></thead><tbody>${r.stocks.map((s) => `<tr><td><span class="who">${logo(s.stock)}<span><b>${esc(s.stock)}</b><small>${esc(s.company)}</small></span></span></td><td class="num">${usd(s.price_usd)}</td><td class="num ${tone((s.today_percent ?? 0) / 100)}">${signed(s.today_percent == null ? null : s.today_percent / 100)}</td><td class="num ${tone((s.year_percent ?? 0) / 100)}">${signed(s.year_percent == null ? null : s.year_percent / 100, 1)}</td></tr>`).join("")}</tbody></table>` },
  { q: "Is lending my dollars worth it now?", tool: "get_earn", args: {},
    say: (r) => `Lenders earn ${r.lenders_earn_percent_a_year}% a year right now. It moves with how much is borrowed, and it is not guaranteed.`,
    see: (r) => terms([["In the pool", usd(r.in_the_pool_usd)], ["Lent out", usd(r.lent_out_usd)], ["Free to borrow", usd(r.free_to_borrow_usd)], ["Borrowers pay", `${r.borrowers_pay_percent_a_year}% a year`]]) },
];

/** One call to the connection, in the form the newest agent apps use. */
async function ask(name, args) {
  const version = "2026-07-28", key = "io.modelcontextprotocol/";
  const res = await fetch("/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": version, "mcp-method": "tools/call", "mcp-name": name },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, _meta: { [key + "protocolVersion"]: version, [key + "clientCapabilities"]: {}, [key + "clientInfo"]: { name: "sheaf-site", version: "1.0.0" } } } }),
  });
  const out = (await res.json()).result;
  if (!out || out.isError) throw new Error(out?.content?.[0]?.text ?? "No answer.");
  return out.structuredContent;
}
export async function agentAsk(i, render) {
  const a = ASKS[i], args = filled(a.args);
  const mine = (state.ui.asked = { i, args });
  render();
  try { mine.out = await ask(a.tool, args); } catch (e) { mine.error = e.message; }
  if (state.ui.asked === mine) render(true);
}

function chat() {
  const now = state.ui.asked, a = ASKS[now?.i ?? 0], out = now?.out;
  const reply = now?.error ? `<p class="him">${esc(now.error)}</p>`
    : out ? `<div class="him"><p>${a.say(out)}</p>${a.see(out)}${out.review_link ? `<a class="btn small" href="${esc(new URL(out.review_link).hash)}">Review it</a>` : ""}</div>`
      : `<p class="him dots" aria-label="Working"><i></i><i></i><i></i></p>`;
  return `<section class="card talk" aria-label="Try it">
    <div class="asks"><h2>Try one</h2><p class="mute">Live answers, from the connection your agent would use.</p><div class="row">${ASKS.map((x, i) => `<button type="button" data-ask="${i}" aria-pressed="${(now?.i ?? 0) === i}">${x.q}</button>`).join("")}</div></div>
    <div class="lines" aria-live="polite"><p class="you">${a.q}</p><p class="did"><i></i>${out || now?.error ? "Used" : "Using"} <code>${a.tool}</code></p>${reply}</div></section>`;
}
const numbers = () => `<dl class="facts six">${row("Tools it gets", TOOLS.length)}${row("Stocks it can read", state.prices.length)}${row("Steps it can get ready", TOOLS.filter(([id]) => id.startsWith("prepare")).length)}${row("Keys it holds", "0")}</dl>`;

// ---------------------------------------------------------- from words to a signature
function moves() {
  const live = CHIPS.slice(0, 3).map(({ stock }) => { const s = state.prices.find((p) => p.ticker === stock); return s ? `<li>${logo(stock, "mini")}<span>${esc(stock)} price</span><b>${money(s.price)}</b></li>` : ""; }).join("");
  const tick = (what, value) => `<li><em></em><span>${what}</span><b>${value}</b></li>`;
  return `<div class="moves">
    <article class="card"><div class="scene"><p class="you">Chips, mostly Nvidia. $200.</p><p class="you">Call it My Chips.</p></div><h3>You say it</h3><p class="mute">In your own words, in the app you already use.</p></article>
    <article class="card"><div class="scene"><ul class="checks">${live}${tick("Shares add up to", "100%")}${tick("Smallest start", money(state.fixed.make?.minSeed ?? 0n, 6, 0))}</ul></div><h3>It checks the chain</h3><p class="mute">Prices, limits, fees, and whether the name is free.</p></article>
    <article class="card"><div class="scene"><div class="slip"><b>My Chips</b>${logos(CHIPS.map((c) => c.stock))}<dl>${row("First deposit", "$200.00")}${row("Waiting for", "you")}</dl><span>Sign in your wallet</span></div></div><h3>You sign it</h3><p class="mute">Or close the page, and nothing happened.</p></article></div>`;
}

// ------------------------------------------------------------------ connect
const SAY = ["What can you do with Sheaf?", "Here is my public address. What do I hold?", "Get me some test dollars."];
const copy = (text) => `<button type="button" class="copy" data-copy="${esc(text)}">Copy</button>`;
function connect() {
  const at = state.ui.app ?? 0;
  return `<section class="sec" id="plug">${head("Connect yours", "No key and no sign-up with Sheaf.")}<div class="agents"><div class="card plug">
    <div class="chips left" role="group" aria-label="Your app">${APPS.map(([n], i) => `<button type="button" data-app="${i}" aria-pressed="${i === at}">${n}</button>`).join("")}</div>
    <ol>${APPS[at][1]().map(([text, code]) => `<li><p>${text}</p>${code ? `<div class="paste"><pre><code>${esc(code)}</code></pre>${copy(code)}</div>` : ""}</li>`).join("")}</ol></div>
    <div class="card first"><h3>Then say</h3>${SAY.map((t) => `<div class="paste"><p>${t}</p>${copy(t)}</div>`).join("")}<p class="mute">It only needs your public address. Never give it a private key or seed phrase.</p></div></div></section>`;
}

// ------------------------------------------------------------- things to use it for
function uses() {
  const brands = SECTORS.Brands, b = yearOf(even(brands)), made = b && stats(b.nav).ret;
  const years = state.vaults.map((v) => ({ n: name(v), r: past(v, "1y") })).filter((x) => x.r).map((x) => ({ n: x.n, r: stats(x.r.nav).ret }));
  const most = Math.max(0.01, ...years.map((y) => Math.abs(y.r)));
  const movers = state.prices.map((s) => ({ t: s.ticker, d: day(s.ticker) })).filter((x) => x.d != null).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 3);
  const e = state.earn, loan = e?.loans?.[0], v = state.vaults[0], wait = `<span class="mute">Reading…</span>`;
  const cards = [
    ["Build a theme", "Make a bundle of everyday brands, equal shares, $100.", b ? `${logos(brands)}${spark(b.nav, tone(made))}<p><b class="${tone(made)}">${signed(made, 1)}</b> past year, simulated</p>` : wait],
    ["Compare", "Which of Sheaf’s indexes had the best year?", years.length ? `<ul class="split two-up">${years.sort((a, b) => b.r - a.r).slice(0, 3).map((y) => `<li><b>${esc(y.n)}</b><i><u class="${tone(y.r)}" style="width:${((Math.abs(y.r) / most) * 100).toFixed(1)}%"></u></i><span class="${tone(y.r)}">${signed(y.r, 1)}</span></li>`).join("")}</ul>` : wait],
    ["Catch the day", "What moved most today, and do I hold any of it?", movers.length ? `<ul class="checks">${movers.map((m) => `<li>${logo(m.t, "mini")}<span>${esc(m.t)}</span><b class="${tone(m.d)}">${signed(m.d)}</b></li>`).join("")}</ul>` : wait],
    ["Use idle dollars", "Lend $250 if the rate is above 3%. If not, tell me.", e ? `<p class="big">${pct(e.lendBps, 2)}</p><p>what lenders earn a year, right now</p>` : wait],
    ["Watch a loan", "How far can prices fall before my loan is sold?", loan ? `<div class="meter near"><i style="width:${loan.maxBps / 100}%"></i><em class="end-mark" style="left:${loan.safeBps / 100}%"></em></div><div class="scale"><span>Borrow up to ${pct(loan.maxBps, 0)}</span><span>Sold past ${pct(loan.safeBps, 0)}</span></div>` : wait],
    ["Leave with the stocks", `Take half my ${esc(name(v))} out as the stocks themselves.`, `${logos(v.components.map((c) => c.ticker))}<p>${count(v.components.length)} stock tokens, no fee</p>`],
  ];
  return `<div class="uses">${cards.map(([h, say, look]) => `<article class="card"><div class="look">${look}</div><h3>${h}</h3><p class="quote-me">${say}</p>${copy(say.replace(/&amp;/g, "&"))}</article>`).join("")}</div>`;
}

// ------------------------------------------------------------------ every tool
const someone = () => state.user ?? state.vaults.find((v) => v.maker)?.maker ?? state.dep.vaults[0];
const TOOLS = [
  ["sheaf_overview", "What Sheaf is", "Fees, limits and how much is in it."],
  ["list_bundles", "List bundles", "Sheaf’s own, then the ones people made.", { limit: 5 }],
  ["get_bundle", "Look inside one", "What it holds, its price and how it did.", { symbol: "sCHIPS" }],
  ["list_stocks", "Find a stock", "Search by name, ticker or kind.", { kind: "Energy" }],
  ["backtest_mix", "Test a mix", "Any 2 to 20 stocks, on real past prices.", { stocks: [{ stock: "KO" }, { stock: "PFE" }, { stock: "XOM" }], period: "6m" }],
  ["compare_with_nado", "Compare with Nado", "Our prices beside Ink’s 24/7 exchange.", { symbol: "sMAG7" }],
  ["get_earn", "Look at Earn", "Rates, limits and what is free to borrow."],
  ["get_wallet", "Look at a wallet", "What a public address holds here.", { wallet: someone }],
  ["get_activity", "Recent activity", "The latest deposits, loans and rebalances.", { limit: 5 }],
  ["prepare_test_dollars", "Get test dollars", "10,000 free, once an hour."],
  ["prepare_deposit", "Deposit", "Dollars into any bundle.", { symbol: "sCRYPTO", amount: 50 }],
  ["prepare_withdraw", "Withdraw", "Back to dollars, or as the stocks.", { symbol: "sMAG7", tokens: 5, receive: "stocks" }],
  ["prepare_bundle", "Make a bundle", "Name, symbol, shares and a first deposit.", { name: "My Chips", symbol: freeSymbol, stocks: [{ stock: "NVDA" }, { stock: "AMD" }], amount: 25 }],
  ["prepare_lend", "Lend", "Dollars into the Earn pool.", { amount: 100 }],
  ["prepare_take_back_lent", "Take back lent dollars", "Whatever is not lent out.", { amount: 10 }],
  ["prepare_borrow", "Borrow", "Dollars against a bundle, without selling it.", { symbol: "sMAG7", lock_tokens: 40, borrow_percent: 30 }],
  ["prepare_repay", "Repay", "Some of a loan, or all of it.", { symbol: "sMAG7", amount: 20 }],
];
const filled = (args = {}) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === "function" ? v() : v]));
function tools() {
  const at = state.ui.tool?.i ?? 0, now = state.ui.tool, [id, , about, args] = TOOLS[at];
  const reads = TOOLS.findIndex(([id]) => id.startsWith("prepare"));
  const list = (from, to) => TOOLS.slice(from, to).map(([, label], k) => `<button type="button" data-tool="${from + k}" aria-pressed="${from + k === at}">${label}</button>`).join("");
  return `<div class="card bench"><div class="tool-list"><p>Look things up</p>${list(0, reads)}<p>Get a step ready</p>${list(reads)}</div>
    <div class="reply"><h3>${esc(TOOLS[at][1])}</h3><p class="mute">${about}</p>
      <p class="tag2">Your agent sends</p><pre><code>${esc(id)} ${esc(JSON.stringify(now?.args ?? filled(args), null, 1).replace(/\n\s*/g, " "))}</code></pre>
      <p class="tag2">Sheaf answers</p><pre class="out" tabindex="0" aria-live="polite"><code>${now?.error ? esc(now.error) : now?.out ? esc(JSON.stringify(now.out, null, 2)) : "…"}</code></pre></div></div>`;
}
export async function agentTool(i, render) {
  const args = filled(TOOLS[i][3]), mine = (state.ui.tool = { i, args });
  render();
  try { mine.out = await ask(TOOLS[i][0], args); } catch (e) { mine.error = e.message; }
  if (state.ui.tool === mine) render(true);
}
/** The page opens with one question answered and one tool run, so there is something to look at. */
export function agentsStart(render) {
  if (!state.ui.asked) agentAsk(0, render);
  if (!state.ui.tool) agentTool(0, render);
}

// ------------------------------------------------------------- where it stops
const CAN = [["Read prices, bundles and rates", 1, 1], ["Look up a public address", 1, 1], ["Fill in the form", 1, 1], ["Sign and send", 0, 1], ["Move money", 0, 1], ["Change a bundle after it is made", 0, 0]];
const limits = () => `<div class="card scroll"><table class="versus line"><thead><tr><th></th><th>You</th><th>Your agent</th></tr></thead><tbody>${CAN.map(([what, agent, you]) => `<tr><th scope="row">${what}</th>${[you, agent].map((ok) => `<td><i class="yn ${ok ? "yes" : ""}"></i>${ok ? "Yes" : "No"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const QA = () => [
  ["Can it spend my money?", "No. The connection holds no key and cannot send anything. It fills in the form and gives you a link. You press the button and sign in your own wallet, or you close the page."],
  ["What can it see?", "What anyone can see on the chain. If you tell your agent your public address, it can look up what that wallet holds. Never give an agent, or anyone, your private key or seed phrase."],
  ["Can the agent get it wrong?", "Yes. An AI can misread you. That is why every step stops at a page where you check the numbers first."],
  ["Does it cost anything?", "Not from Sheaf. Your AI app may have its own limits. A signed step still needs a little test ETH for gas."],
  ["Can my own bot use it?", `Yes. It is a standard MCP server at <code>/api/mcp</code>, open to anyone. The code is on <a href="https://github.com/sheaf-2000/Sheaf" target="_blank" rel="noopener">GitHub</a>.`],
];
export function agentsView() {
  return `<div class="page-head"><h1>Ask your agent. Sign it yourself.</h1><p class="lede">Connect your own AI agent. It reads Sheaf live and fills in the form. Only your wallet can send it.</p>
      <p class="go"><button type="button" class="btn" data-do="plug">Connect yours</button></p></div>
    ${chat()}${numbers()}
    <section class="sec">${head("From a sentence to a signature")}${moves()}</section>
    ${connect()}
    <section class="sec">${head("Things to hand it", "Copy one, or say it your way.")}${uses()}</section>
    <section class="sec">${head(`All ${count(TOOLS.length)} tools, live`, "Pick one to see what goes out and what comes back.")}${tools()}</section>
    <section class="sec">${head("Where it stops")}${limits()}</section>
    <section class="sec">${head("Good to know")}${faqHtml(QA())}</section>`;
}
/** The invitation on the home page. */
export const agentsTeaser = () => `<section class="sec"><a class="card ask-home" href="#/agents"><div><h2>Or just ask your AI agent</h2><p class="mute">It finds the numbers and fills in the form. You sign.</p></div>
    <p class="you">Make me a chip bundle with $200.</p><p class="him"><span class="show">${["NVDA", "AVGO", "AMD", "TSM", "INTC"].map((t) => logo(t, "mini")).join("")}</span>Ready to review</p></a></section>`;
