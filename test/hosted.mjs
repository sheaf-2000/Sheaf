// Runs the hosted endpoints (api/deploy.js, api/agent.js) against a local chain.
//   needs: anvil running and `npm run web` serving on :5173
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

process.env.CHAIN_ID = "31337";
process.env.PRICE_SOURCE = "sim";
process.env.PRIVATE_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // anvil test key #0
process.env.DEPLOY_TOKEN = "local";
process.env.SITE_URL = "http://127.0.0.1:5173";
process.env.AGENT_MIN_GAP_SEC = "3";

const call = async (mod, url) => {
  const { default: handler } = await import(mod);
  return new Promise((resolve) => {
    const res = { code: 200, setHeader() {}, status(c) { this.code = c; return this; }, json(body) { resolve({ code: this.code, body }); } };
    handler({ url, headers: { host: "127.0.0.1:5173" } }, res);
  });
};

let r = await call("../api/deploy.js", "/api/deploy");
assert.equal(r.code, 403, "deploy needs the token");
r = await call("../api/deploy.js", "/api/deploy?token=local&check=1");
assert.equal(r.code, 200);
console.log("check:", r.body.deployer, "chain", r.body.chainId);
r = await call("../api/deploy.js", "/api/deploy?token=local");
assert.equal(r.code, 200, JSON.stringify(r.body));
assert.equal(r.body.deployment.vaults.length, 2);
writeFileSync(new URL("../web/deployments.31337.json", import.meta.url), JSON.stringify(r.body.deployment));
console.log("deployed 18 transactions, gas used", r.body.gasUsed);

r = await call("../api/agent.js", "/api/agent");
assert.ok(r.body.skipped, "a call right after a push is skipped");
await new Promise((ok) => setTimeout(ok, 4000));
r = await call("../api/agent.js", "/api/agent");
assert.equal(r.code, 200, JSON.stringify(r.body));
assert.equal(r.body.pushed, true);
console.log("agent pass: pushed", r.body.reason, "| AAPL", r.body.prices.AAPL.toFixed(2));
console.log("agent rate limit: ok");
console.log("hosted endpoints passed");
