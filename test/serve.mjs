// Local stand-in for the hosted site: serves web/ and answers /api/history with made-up prices,
// so the charts can be checked without reaching a real price source.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createPublicClient, formatUnits, http } from "viem";
import { toNodeHandler } from "@modelcontextprotocol/node";

const ROOT = new URL("../web/", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };
const TICKERS = JSON.parse(await readFile(join(ROOT, "deployments.763373.json"), "utf8")).stocks.map((s) => s.ticker);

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
  const spot = ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA"], listed = [...spot, "AMD", "AVGO", "INTC", "MSTR", "CRCL", "LLY", "ORCL"];
  const stocks = Object.fromEntries(list.filter((s) => listed.includes(s.ticker)).map((s, i) => {
    const price = Number(formatUnits(s.price, 18)) * (1 + [0.031, 0.012, -0.004, 0.018, 0.034, -0.026, 0.021][i % 7]);
    return [s.ticker, { price, traded: 41250.4 * (i + 1), open: 131214 + i * 9000, spot: spot.includes(s.ticker) ? { bid: price * 1.001, ask: price * 1.003 } : null }];
  }));
  return { stocks, source: "made up for local testing", asOf: Math.floor(Date.now() / 1000) };
}

createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/api/mcp") return agents(req, res);
  if (path === "/api/history") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(history()));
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
