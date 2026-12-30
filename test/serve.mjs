// Local stand-in for the hosted site: serves web/ and answers /api/history with made-up prices,
// so the charts can be checked without reaching a real price source. HISTORY=<file> serves saved real ones instead.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createPublicClient, formatUnits, http, parseAbi, recoverTypedDataAddress } from "viem";
import { toNodeHandler } from "@modelcontextprotocol/node";

const ROOT = new URL("../web/", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };
const TICKERS = JSON.parse(await readFile(join(ROOT, "deployments.763373.json"), "utf8")).stocks.map((s) => s.ticker).concat("QQQ");

function history() {
  let seed = 42;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const dates = [];
  for (let t = Date.now() - 365 * 86400e3; t <= Date.now(); t += 86400e3) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) dates.push(d.toISOString().slice(0, 10));
  }
  const closes = {};
  TICKERS.forEach((t, k) => {
    let p = 60 + (k % 11) * 45;
    closes[t] = dates.map((_, i) => (t === "CRCL" && i < 20 ? null : Math.round((p *= 1 + (rand() - 0.47) * 0.045) * 100) / 100));
  });
  const big = ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO"]; // an index that moves with its largest stocks
  closes.QQQ = dates.map((_, i) => Math.round(big.reduce((x, t) => x + closes[t][i] / closes[t][0], 0) * 7500) / 100);
  return { dates, closes, source: "made up for local testing", asOf: Math.floor(Date.now() / 1000) };
}

/** The agent connection against the local chain. Made on first use, once the contracts are deployed. */
let mcp;
async function agents(req, res) {
  if (!mcp) {
    const { sheafMcp } = await import("../agent/mcp.js");
    mcp = toNodeHandler(sheafMcp({ dep: JSON.parse(await readFile(join(ROOT, "deployments.31337.json"), "utf8")), chainId: 31337, base: "http://127.0.0.1:5173" }));
  }
  return mcp(req, res);
}

/** Stand-in for Nado: the local chain's own prices, each a little off, for the stocks it lists. */
async function nado() {
  const { CHAINS, readPrices } = await import("../web/lib.js");
  const dep = JSON.parse(await readFile(join(ROOT, "deployments.31337.json"), "utf8"));
  const list = await readPrices(createPublicClient({ chain: CHAINS[31337], transport: http() }), dep);
  const spot = ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA"], listed = [...spot, "AMD", "AVGO", "INTC", "MSTR", "CRCL", "LLY", "ORCL", "MU"];
  const stocks = Object.fromEntries(list.filter((s) => listed.includes(s.ticker)).map((s, i) => {
    const price = Number(formatUnits(s.price, 18)) * (1 + [0.031, 0.012, -0.004, 0.018, 0.034, -0.026, 0.021][i % 7]);
    return [s.ticker, { price, traded: 41250.4 * (i + 1), open: 131214 + i * 9000, spot: spot.includes(s.ticker) ? { bid: price * 1.001, ask: price * 1.003 } : null }];
  }));
  return { stocks, source: "made up for local testing", asOf: Math.floor(Date.now() / 1000) };
}

/** Stand-in for Nado's testnet: real deposits from the local chain, and it checks every signature. */
const ENDPOINT = "0x698D87105274292B5673367DEC81874Ce3633Ac2", E18 = 10n ** 18n, books = new Map();
const chainNow = () => createPublicClient({ transport: http("http://127.0.0.1:8545") });
const book = (a) => { const k = a.toLowerCase(); if (!books.has(k)) books.set(k, { spent: 0n, nonce: 0, shorts: new Map() }); return books.get(k); };
async function hedgeMarkets() {
  const { stocks } = await nado(), rule = (t, i, price) => [t, { id: 98 + i * 2, price, bid: price * 0.9999, ask: price * 1.0001, depth: 90000, tick: "10000000000000000", step: "1000000000000000", min: 100, taker: 0.00035, wi: 1.05, wm: 1.025, funding: [-0.0004, 0.0075, -0.0001, -0.02][i % 4], open: 4e6, traded: 7e5, live: t !== "LLY" }];
  return Object.fromEntries([...Object.entries(stocks).map(([t, s], i) => rule(t, i + 1, s.price)), rule("QQQ", 0, 680)]);
}
async function hedge(req, res) {
  const q = new URL(req.url, "http://x").searchParams, send = (x) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(x)), all = await hedgeMarkets();
  if (req.method === "POST") {
    let raw = "";
    for await (const c of req) raw += c;
    const { place_order: o, withdraw_collateral: w } = JSON.parse(raw), msg = o?.order ?? w.tx, who = msg.sender.slice(0, 42), b = book(who);
    const f = (s) => s.split(",").map((x) => { const [type, name] = x.trim().split(" "); return { name, type }; });
    const from = await recoverTypedDataAddress({ signature: (o ?? w).signature, domain: { name: "Nado", version: "0.0.1", chainId: 763373, verifyingContract: o ? "0x" + o.product_id.toString(16).padStart(40, "0") : ENDPOINT }, message: msg,
      ...(o ? { primaryType: "Order", types: { Order: f("bytes32 sender, int128 priceX18, int128 amount, uint64 expiration, uint64 nonce, uint128 appendix") } } : { primaryType: "WithdrawCollateral", types: { WithdrawCollateral: f("bytes32 sender, uint32 productId, uint128 amount, uint64 nonce") } }) });
    if (from.toLowerCase() !== who) return send({ error: "The signature does not match." });
    if (w) { b.spent += BigInt(w.tx.amount) * 10n ** 12n + E18; b.nonce++; return send({ ok: true }); }
    const flags = BigInt(o.order.appendix), size = BigInt(o.order.amount), m = Object.values(all).find((x) => x.id === o.product_id), at = Number(o.order.priceX18) / 1e18;
    if ((flags & 0x7ffn) !== 0x301n) return send({ error: "Wrong order type." });
    if (flags & (1n << 11n)) { const s = b.shorts.get(m.id); if (!s || size !== -s.size || at < m.ask) return send({ error: "Nothing to close." }); b.spent -= s.margin - E18 / 10n; b.shorts.delete(m.id); return send({ ok: true }); }
    if (size >= 0n || at > m.bid || (-Number(size) / 1e18) * m.bid < 100) return send({ error: "Too small, or priced wrong." });
    const margin = (flags >> 64n) * 10n ** 12n;
    b.spent += margin; b.shorts.set(m.id, { size, margin, price: m.price });
    return send({ ok: true });
  }
  const who = q.get("wallet");
  if (!who) return send({ markets: all, asOf: Math.floor(Date.now() / 1000) });
  const b = book(who), put = await chainNow().readContract({ address: ENDPOINT, abi: parseAbi(["function put(address) view returns (uint256)"]), functionName: "put", args: [who] }).catch(() => 0n);
  send({ free: String(put * 10n ** 12n - b.spent), nonce: String(b.nonce), shorts: [...b.shorts].map(([id, s]) => { const p = Object.values(all).find((x) => x.id === id).price, gain = BigInt(Math.round((Number(-s.size) / 1e18) * (s.price - p) * 1e6)) * 10n ** 12n; return { id, size: String(s.size), cost: "0", margin: String(s.margin), price: String(BigInt(Math.round(p * 1e6)) * 10n ** 12n), worth: String(s.margin + gain), spare: "0" }; }) });
}
/** Three made-up days of hourly prices. */
function hours() {
  const { closes } = history(), now = Math.floor(Date.now() / 3600e3), times = Array.from({ length: 73 }, (_, i) => new Date((now - 72 + i) * 3600e3).toISOString().slice(0, 16));
  return { times, closes: Object.fromEntries(["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AMD"].map((t) => [t, closes[t].slice(-73)])) };
}

createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/api/mcp") return agents(req, res);
  if (path === "/api/history") return res.writeHead(200, { "content-type": "application/json" }).end(process.env.HISTORY ? await readFile(process.env.HISTORY) : JSON.stringify(history()));
  if (path === "/api/hedge") return hedge(req, res).catch((e) => { console.error(e); res.writeHead(502).end(); });
  if (path === "/api/nado" && req.url.includes("hours")) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(hours()));
  if (path === "/api/nado") return nado().then((x) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(x)), () => res.writeHead(502).end());
  if (path.startsWith("/api/")) return res.writeHead(404).end();
  try {
    const file = join(ROOT, normalize(path === "/" ? "/index.html" : path));
    if (!file.startsWith(ROOT)) throw new Error("outside");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(await readFile(file));
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(5173, "127.0.0.1");
