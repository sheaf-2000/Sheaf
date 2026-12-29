// The agent connection, at /api/mcp. Open to anyone: it reads public data and prepares links.
// It has no key, so there is nothing here that could move funds.
import { toNodeHandler } from "@modelcontextprotocol/node";
import { sheafMcp } from "../agent/mcp.js";
import dep from "./_deployment.js";

const handlers = new Map();

export default async function handler(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "content-type, accept, authorization, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET" && /text\/html/.test(req.headers.accept ?? "")) { // someone opened the address in a browser
    res.setHeader("location", "/#/agents");
    return res.status(302).end();
  }
  let body;
  try { body = req.method === "POST" ? req.body : undefined; } catch { return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
  const base = `https://${req.headers["x-forwarded-host"] ?? req.headers.host}`;
  if (!handlers.has(base)) {
    if (handlers.size > 8) handlers.clear();
    handlers.set(base, toNodeHandler(sheafMcp({ dep, base })));
  }
  await handlers.get(base)(req, res, body);
}
