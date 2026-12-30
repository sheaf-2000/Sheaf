// Shared state and small helpers used by every Sheaf page.
import { formatUnits, parseUnits } from "./vendor.js";
import { CHAINS } from "./lib.js";

export const params = new URLSearchParams(location.search);
export const chainId = Number(params.get("chain") ?? 763373);
export const chain = CHAINS[chainId];
export const explorer = chain?.blockExplorers?.default.url;
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The project's own token, on Ink mainnet. Not an index: the vaults here never touch it. */
export const TOKEN = { address: "0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8", url: "https://explorer.inkonchain.com/token/0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8", buy: "https://www.hookit.fun/token/0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8" };

export const blankForm = () => ({ tab: "deposit", mode: "usd", amount: "", msg: "", err: false });
export const state = {
  dep: null, pub: null, wallet: null, user: null, fixed: null,
  vaults: [], prices: [], purse: null, busy: false,
  hist: null,     // { dates, closes } a year of daily closes, or { error: true }
  nado: null,     // what Nado says the same stocks are worth: { stocks, asOf }
  nadoHours: null, // three days of hourly prices there
  hedge: null,    // what can be shorted on Nado's testnet, with prices and rules
  onNado: null,   // what this wallet has there: { free, nonce, shorts, purse }
  proof: null,    // keeper, owner, treasury and limits read from the contracts
  launch: null,   // unix time the contracts were deployed
  made: null,     // bundles people made: { total, count, list }
  earn: null,     // the lending pool and this user's place in it
  earnBefore: [], // earlier pools this user still has something in
  asked: null,    // what a link filled in: { hash, what, spot }
  activity: null, // { events, older, loading }
  form: blankForm(),
  ui: { pane: "holdings", range: "1y", each: false, spec: "1,000", specIdx: 0, filter: "all" },
};

export function route() {
  const [a, b] = location.hash.replace(/^#\/?/, "").split("/");
  if (a === "i" && b) return { name: "index", arg: decodeURIComponent(b), nav: "home" };
  if (a === "s" && b) return { name: "stock", arg: decodeURIComponent(b).toUpperCase(), nav: "stocks" };
  if (a === "activity") return { name: "ledger", nav: "ledger" };
  if (a === "how") return { name: "docs", nav: "docs" };
  if (["stocks", "make", "agents", "earn", "protect", "portfolio", "ledger", "proof", "docs"].includes(a)) return { name: a, nav: a };
  return { name: "home", nav: "home" };
}

// ---------------------------------------------------------------- formatting
export const money = (v, dec = 18, d = 2) => "$" + Number(formatUnits(v, dec)).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const num = (v, dec = 18, d = 2) => Number(formatUnits(v, dec)).toLocaleString("en-US", { maximumFractionDigits: d });
export const usd = (n, d = 2) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (bps, d = 1) => (bps / 100).toFixed(d) + "%";
export const trimPct = (bps) => (bps / 100).toFixed(2).replace(/\.?0+$/, "") + "%";
export const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
export const title = (v) => (v.maker ? v.name : v.name.replace(/^Sheaf /, "")); // a made bundle shows exactly the name it was given
/** Our own indexes, then every made bundle loaded so far. */
export const everyVault = () => [...state.vaults, ...(state.made?.list ?? [])];
export const bySymbol = (s) => everyVault().find((v) => v.symbol === s);
const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
words[20] = "twenty"; words[40] = "forty"; words[50] = "fifty";
export const count = (n) => words[n] ?? String(n);
/** ["a", "b", "c"] -> "a, b or c" */
export const listed = (items, last = "and") => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${last} ${items.at(-1)}`);
export const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** A fraction as a signed percentage: 0.0123 -> "+1.23%". Null shows as a dash. */
export function signed(x, d = 2) {
  if (x == null || !Number.isFinite(x)) return "–";
  const shown = Math.abs(x * 100).toFixed(d);
  return (Number(shown) === 0 ? "" : x > 0 ? "+" : "−") + shown + "%";
}
export const tone = (x) => (x == null || Math.abs(x) < 5e-5 ? "" : x > 0 ? "up" : "down");

export function ago(ts) {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (s < 90) return "just now";
  if (s < 5400) return Math.round(s / 60) + " min ago";
  if (s < 129600) return Math.round(s / 3600) + " hours ago";
  return Math.round(s / 86400) + " days ago";
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-28" -> "28 Dec 2026" */
export const dateLabel = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}${iso.length > 10 ? ", " + iso.slice(11, 16) : ""}`;
export const dayOf = (ts) => dateLabel(new Date(ts * 1000).toISOString().slice(0, 10));

export const addrLink = (a, label) => explorer
  ? `<a href="${explorer}/address/${a}" target="_blank" rel="noopener">${esc(label ?? short(a))}</a>` : esc(label ?? short(a));
export const txLink = (h, label = "View transaction") => explorer ? `<a href="${explorer}/tx/${h}" target="_blank" rel="noopener">${label}</a>` : "";

/** Text typed into an amount box, as base units. Null if it is not a positive number. */
export function parseAmount(text, decimals) {
  const raw = String(text).trim().replace(/,/g, "");
  if (!/^\d*\.?\d+$/.test(raw) || !(Number(raw) > 0)) return null;
  try { return parseUnits(raw, decimals); } catch { return null; }
}

/** True during regular New York trading hours, Monday to Friday. Holidays are not known here. */
export function marketOpen() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hour12: false })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const mins = (Number(p.hour) % 24) * 60 + Number(p.minute);
  return p.weekday !== "Sat" && p.weekday !== "Sun" && mins >= 570 && mins < 960;
}

/** One ticker's daily closes with gaps filled forward, starting at its first real price. */
export function closes(ticker) {
  const h = state.hist, raw = h?.closes?.[ticker];
  if (!raw) return null;
  let last = null;
  const values = [], dates = [];
  raw.forEach((x, i) => {
    if (Number.isFinite(x) && x > 0) last = x;
    if (last != null) { values.push(last); dates.push(h.dates[i]); }
  });
  return values.length > 1 ? { dates, values } : null;
}
/** Change over the last `back` trading days, as a fraction. */
export const change = (c, back) => (c && c.values.length > back ? c.values.at(-1) / c.values.at(-1 - back) - 1 : null);

export function explain(e) {
  const m = e?.shortMessage ?? e?.message ?? String(e);
  if (/User rejected|denied|cancel/i.test(m)) return "You cancelled it in your wallet. Nothing was sent.";
  if (/TooSoon/.test(m)) return "The faucet gives test dollars once an hour. Try again later.";
  if (/Slippage/.test(m)) return "The price moved while you were confirming, so nothing was taken. Try again.";
  if (/StalePrice|NoPrice/.test(m)) return "Stock prices on chain are out of date, so trading is paused. You can still withdraw as stock tokens.";
  if (/FirstDepositTooSmall/.test(m)) return "The first deposit into an index must be more than $1.";
  if (/NoRebalanceNeeded/.test(m)) return "Someone rebalanced it just before you. It is back on target.";
  if (/RebalanceTooCostly/.test(m)) return "That rebalance would cost the index more than its limit, so the contract refused it.";
  if (/SymbolTaken/.test(m)) return "Someone already uses that symbol. Pick another.";
  if (/SeedTooSmall/.test(m)) return "Put in a little more. That is under the minimum to start a bundle.";
  if (/BadName|BadSymbol|BadWeight|BadConfig|NotListed/.test(m)) return "The contract refused that mix. Check the name, symbol and shares.";
  if (/OverLimit/.test(m)) return "That goes past the borrowing limit, so the contract refused it. Prices may have just moved.";
  if (/LoanTooSmall/.test(m)) return "A loan has to be at least $10, or fully repaid.";
  if (/NotEnoughCash|ERC4626ExceededMax/.test(m)) return "Not enough of the pool is free right now. Try a smaller amount.";
  if (/LoanIsSafe/.test(m)) return "That loan is safe again. Nothing to sell.";
  if (/insufficient funds|gas required exceeds/i.test(m)) return "Your wallet needs a little test ETH on Ink Sepolia to pay for gas.";
  return m.length > 180 ? m.slice(0, 180) + "…" : m;
}

let toastTimer;
export function toast(html, cls = "", sticky = false) {
  const el = $("#toast");
  el.className = "toast " + cls;
  el.innerHTML = html;
  el.hidden = false;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => (el.hidden = true), 7000);
}
