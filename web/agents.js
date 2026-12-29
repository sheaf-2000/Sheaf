// The Agents page: connect your own AI agent, or see what it would get.
import { state, esc, usd, signed, tone, short, plural } from "./core.js";
import { faqHtml } from "./docs.js";
import { logo } from "./logos.js";

const url = () => `${location.origin}/api/mcp`;
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const APPS = [
  ["Claude", () => [[`Open ${link("https://claude.ai/customize/connectors", "Connectors")}, press Add, then choose Custom and Web.`], ["Paste this address and press Continue.", url()], ["Start a chat and ask about Sheaf."]]],
  ["ChatGPT", () => [[`On the web, open ${link("https://chatgpt.com/plugins", "Plugins")}, press the plus, then Add custom MCP server. Some plans do not have this yet.`], ["Paste this address, and choose No authentication.", url()], ["Install it, then ask about Sheaf."]]],
  ["Cursor", () => [["Put this in the file .cursor/mcp.json in your home folder.", JSON.stringify({ mcpServers: { sheaf: { url: url() } } }, null, 2)], ["Ask the agent about Sheaf."]]],
  ["Claude Code", () => [["Run this in a terminal.", `claude mcp add --transport http sheaf ${url()}`], ["Ask about Sheaf."]]],
  ["Other", () => [["In any app that takes a remote MCP server, add this address. It needs no key and no sign-in.", url()]]],
];

/** Questions to try here. Each one makes the same call an agent would make. */
const ASKS = [
  { q: "Make me a chip bundle with $200.", tool: "prepare_bundle", args: { name: "My Chips", symbol: () => "CHIP" + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, "X"), stocks: ["NVDA", "AVGO", "AMD", "TSM", "INTC"].map((stock) => (stock === "NVDA" ? { stock, percent: 40 } : { stock })), amount: 200 },
    say: (r) => `Ready. ${mixLine(r.mix)}${r.past ? ` This mix would have made <b class="${tone(r.past.result_percent)}">${signed(r.past.result_percent / 100, 1)}</b> over the past year, simulated.` : ""} Nothing has happened yet.` },
  { q: "What is inside Mag 7, and how did it do?", tool: "get_bundle", args: { symbol: "sMAG7" },
    say: (r) => `${plural(r.inside.length, "stock")}: ${r.inside.map((s) => esc(s.stock)).join(", ")}, about ${r.inside[0].target_percent.toFixed(0)}% each.${r.past ? ` Over the past year it would have made <b class="${tone(r.past.result_percent)}">${signed(r.past.result_percent / 100, 1)}</b>, with a worst fall of ${signed(r.past.deepest_fall_percent / 100, 1)}.` : ""}` },
  { q: "Half Coca-Cola, half Nvidia. Good year?", tool: "backtest_mix", args: { stocks: [{ stock: "KO", percent: 50 }, { stock: "NVDA", percent: 50 }] },
    say: (r) => `It would have made <b class="${tone(r.result_percent)}">${signed(r.result_percent / 100, 1)}</b> in a year, simulated. The worst fall on the way was ${signed(r.deepest_fall_percent / 100, 1)}.` },
  { q: "Put $500 into Mag 7 for me.", tool: "prepare_deposit", args: { symbol: "sMAG7", amount: 500 },
    say: (r) => `Ready. You would get about ${r.you_get_about_tokens.toLocaleString("en-US", { maximumFractionDigits: 1 })} sMAG7, and it costs ${usd(r.costs_usd)}. I cannot sign it, so nothing has happened yet.` },
];
const mixLine = (mix) => `${mix.map((m) => `${esc(m.stock)} ${m.percent}%`).join(", ")}.`;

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
  const a = ASKS[i], args = Object.fromEntries(Object.entries(a.args).map(([k, v]) => [k, typeof v === "function" ? v() : v]));
  const mine = (state.ui.asked = { i, args });
  render();
  try { mine.out = await ask(a.tool, args); } catch (e) { mine.error = e.message; }
  if (state.ui.asked === mine) render(true);
}

function chat() {
  const now = state.ui.asked, a = now && ASKS[now.i];
  const talk = !a ? `<p class="him wait">Pick a question. The answer comes live from the same connection your agent would use.</p>`
    : `<p class="you">${a.q}</p><p class="did"><i></i>${now.out || now.error ? "Used" : "Using"} <code>${a.tool}</code></p>
      ${now.error ? `<p class="him">${esc(now.error)}</p>` : now.out ? `<div class="him"><p>${a.say(now.out)}</p>${now.out.review_link ? `<a class="btn small" href="${esc(new URL(now.out.review_link).hash)}">Review it</a>` : ""}</div>` : `<p class="him dots" aria-label="Working"><i></i><i></i><i></i></p>`}`;
  return `<section class="card talk" aria-label="Try it"><div class="lines" aria-live="polite">${talk}</div>
    <div class="asks">${ASKS.map((x, i) => `<button type="button" data-ask="${i}" aria-pressed="${now?.i === i}">${x.q}</button>`).join("")}</div></section>`;
}
function connect() {
  const at = state.ui.app ?? 0;
  return `<section class="card plug"><h2>Connect yours</h2>
    <div class="chips left" role="group" aria-label="Your app">${APPS.map(([n], i) => `<button type="button" data-app="${i}" aria-pressed="${i === at}">${n}</button>`).join("")}</div>
    <ol>${APPS[at][1]().map(([text, code]) => `<li><p>${text}</p>${code ? `<div class="paste"><pre><code>${esc(code)}</code></pre><button type="button" class="copy" data-copy="${esc(code)}">Copy</button></div>` : ""}</li>`).join("")}</ol></section>`;
}
const QA = () => [
  ["Can it spend my money?", "No. The connection holds no key and cannot send anything. It fills in the form and gives you a link. You press the button and sign in your own wallet, or you close the page."],
  ["What can it see?", "What anyone can see on the chain. If you tell your agent your public address, it can look up what that wallet holds. Never give an agent, or anyone, your private key or seed phrase."],
  ["Can the agent get it wrong?", "Yes. An AI can misread you. That is why every step stops at a page where you check the numbers first."],
  ["Does it cost anything?", "Not from Sheaf. Your AI app may have its own limits. A signed step still needs a little test ETH for gas."],
  ["Can my own bot use it?", `Yes. It is a standard MCP server at <code>/api/mcp</code>, open to anyone. The code is on <a href="https://github.com/sheaf-2000/Sheaf" target="_blank" rel="noopener">GitHub</a>.`],
];
export function agentsView() {
  return `<div class="page-head"><h1>Ask your agent. Sign it yourself.</h1><p class="lede">Connect your own AI agent. It reads Sheaf live and fills in the form. Only your wallet can send it.</p></div>
    <div class="agents">${chat()}${connect()}</div>
    <section class="sec"><header class="sec-head"><div><h2>What it can do</h2></div></header>
      <div class="can"><article class="card"><h3>Look things up</h3><ul><li>Any bundle, stock or live price</li><li>How a mix would have done</li><li>What a wallet holds</li><li>Lending rates and loans</li></ul></article>
      <article class="card"><h3>Get a step ready</h3><ul><li>Deposit or withdraw</li><li>Make a new bundle</li><li>Lend, borrow or repay</li><li>Collect test dollars</li></ul></article>
      <article class="card never"><h3>Never</h3><ul><li>Sign or send anything</li><li>Hold your money</li><li>Ask for your key</li></ul></article></div></section>
    <section class="sec"><header class="sec-head"><div><h2>Good to know</h2></div></header>${faqHtml(QA())}</section>`;
}
/** The invitation on the home page. */
export const agentsTeaser = () => `<section class="sec"><a class="card ask-home" href="#/agents"><div><h2>Or just ask your AI agent</h2><p class="mute">It finds the numbers and fills in the form. You sign.</p></div>
    <p class="you">Make me a chip bundle with $200.</p><p class="him"><span class="show">${["NVDA", "AVGO", "AMD", "TSM", "INTC"].map((t) => logo(t, "mini")).join("")}</span>Ready to review</p></a></section>`;
