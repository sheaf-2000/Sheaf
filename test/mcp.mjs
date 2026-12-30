// The agent connection, driven by the official client in its newest form and its older one,
// against the local chain and site.
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as OldTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const at = new URL("http://127.0.0.1:5173/api/mcp"), who = { name: "test", version: "1" };
const USER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // the account smoke.mjs used
const modern = new Client(who, { versionNegotiation: { mode: "auto" } }), old = new OldClient(who);
await modern.connect(new StreamableHTTPClientTransport(at));
await old.connect(new OldTransport(at));
assert.match(modern.getInstructions?.() ?? old.getInstructions(), /Never ask for a private key/);
const names = (await modern.listTools()).tools;
assert.deepEqual(names.map((t) => t.name), (await old.listTools()).tools.map((t) => t.name), "both kinds of app see the same tools");
assert.ok(names.every((t) => t.annotations.readOnlyHint && t.description && t.inputSchema.type === "object"));
console.log(`agents: ${names.length} tools; new apps speak ${modern.getNegotiatedProtocolVersion?.() ?? "?"}, older ones work too`);

const via = (c) => async (name, args = {}) => {
  const r = await c.callTool({ name, arguments: args });
  if (r.isError) throw new Error(r.content[0].text);
  assert.deepEqual(JSON.parse(r.content[0].text), JSON.parse(JSON.stringify(r.structuredContent)));
  return r.structuredContent;
};
const ask = via(modern), askOld = via(old);
const said = (name, args, words) => assert.rejects(ask(name, args), words, `${name} ${JSON.stringify(args)}`);

// reading
const o = await ask("sheaf_overview");
assert.equal(o.make_your_own.stocks_to_pick_from, 50);
assert.deepEqual((await askOld("sheaf_overview")).fees, o.fees);
const list = await ask("list_bundles");
assert.deepEqual(list.by_sheaf.map((b) => b.symbol), ["sMAG7", "sCRYPTO", "sCHIPS", "sBANKS", "sENERGY", "sHEALTH"]);
assert.equal((await ask("get_bundle", { symbol: "senergy" })).inside.length, 5);
assert.ok(list.made_by_people.some((b) => b.symbol === "SMOKE" && b.made_by.startsWith("0x")));
const mag = await ask("get_bundle", { symbol: "smag7" });
assert.equal(mag.inside.length, 7);
assert.ok(Math.abs(mag.inside.reduce((s, x) => s + x.now_percent, 0) - 100) < 0.2);
assert.ok(Number.isFinite(mag.past.result_percent));
assert.equal((await ask("get_bundle", { symbol: "smoke" })).inside.length, 20);
assert.equal((await ask("list_stocks", { kind: "Chips" })).count, 7);
assert.equal((await ask("list_stocks", { search: "cola" })).stocks[0].stock, "KO");
const t = await ask("backtest_mix", { stocks: [{ stock: "nvda", percent: 40 }, { stock: "KO" }, { stock: "V" }], period: "6m" });
assert.deepEqual(t.mix.map((m) => m.percent), [40, 30, 30]);
const pool = await ask("get_earn");
assert.deepEqual(pool.limits.map((l) => [l.bundle, l.borrow_up_to_percent, l.sold_past_percent, l.at_the_limit_it_can_fall_percent]), [["sMAG7", 50, 65, 23], ["sCRYPTO", 35, 50, 30], ["sCHIPS", 40, 55, 27], ["sBANKS", 50, 65, 23], ["sENERGY", 50, 65, 23], ["sHEALTH", 55, 70, 21]]);
assert.ok(pool.limits.every((l) => l.worst_week_of_the_past_year_percent > 0));
assert.equal(o.earn.borrow_against.length, 6);
const w = await ask("get_wallet", { wallet: USER });
assert.ok(w.bundles.some((b) => b.symbol === "SMOKE") && w.test_dollars > 0);
assert.ok((await ask("get_activity", { limit: 5 })).events.length === 5);

// preparing: a link back to this site, and nothing sent
const link = (r) => { const u = new URL(r.review_link); assert.equal(u.origin, at.origin); assert.match(r.next, /Nothing has happened yet/); return u.hash; };
assert.equal(link(await ask("prepare_deposit", { symbol: "sMAG7", amount: 200 })), "#/do/deposit?symbol=sMAG7&amount=200");
assert.match(link(await ask("prepare_withdraw", { symbol: "SMOKE", percent: 50, wallet: USER, receive: "stocks" })), /^#\/do\/withdraw\?symbol=SMOKE&amount=\d+\.\d+&as=stocks$/);
const made = await ask("prepare_bundle", { name: "Agent Chips", symbol: "agentic", stocks: [{ stock: "NVDA", percent: 40 }, { stock: "AMD" }, { stock: "TSM" }], amount: 200 });
assert.equal(decodeURIComponent(link(made)), "#/do/make?name=Agent+Chips&symbol=AGENTIC&stocks=NVDA:40,AMD:30,TSM:30&amount=200");
link(await ask("prepare_lend", { amount: 50 }));
link(await ask("prepare_borrow", { symbol: "sMAG7", lock_tokens: 100, borrow_percent: 30 }));
assert.equal(link(await ask("prepare_borrow", { symbol: "shealth", lock_tokens: 100, borrow_percent: 54 })), "#/do/borrow?symbol=sHEALTH&lock=100&percent=54");
link(await ask("prepare_test_dollars"));
assert.ok((await ask("prepare_deposit", { symbol: "sMAG7", amount: 9e6, wallet: USER })).notes.some((n) => /less than this needs/.test(n)));

// refusing, in words an agent can pass on
await said("prepare_deposit", { symbol: "NOPE", amount: 5 }, /no bundle with the symbol/);
await said("prepare_bundle", { name: "X Y", symbol: "SMOKE", stocks: [{ stock: "V" }, { stock: "MA" }], amount: 50 }, /taken/);
await said("prepare_bundle", { name: "X Y", symbol: "AAPL", stocks: [{ stock: "V" }, { stock: "MA" }], amount: 50 }, /taken/);
await said("prepare_bundle", { name: "<b>hi</b>", symbol: "HTML", stocks: [{ stock: "V" }, { stock: "MA" }], amount: 50 }, /name needs/);
await said("prepare_bundle", { name: "Over", symbol: "OVER", stocks: [{ stock: "V", percent: 70 }, { stock: "MA", percent: 40 }], amount: 50 }, /add up to 110%/);
await said("prepare_bundle", { name: "Few", symbol: "FEWW", stocks: [{ stock: "V" }, { stock: "GME" }], amount: 50 }, /GME is not listed/);
await said("prepare_bundle", { name: "Small", symbol: "SMOL", stocks: [{ stock: "V" }, { stock: "MA" }], amount: 5 }, /at least 10/);
await said("prepare_borrow", { symbol: "sCRYPTO", lock_tokens: 100, borrow_percent: 45 }, /most is 34%/);
await said("prepare_borrow", { symbol: "sCHIPS", lock_tokens: 100, borrow_percent: 40 }, /most is 39%/);
await said("prepare_borrow", { symbol: "SMOKE", lock_tokens: 100, borrow_percent: 20 }, /only takes Sheaf's own bundles/);
await said("prepare_repay", { symbol: "sMAG7" }, /wallet address/);
await said("prepare_withdraw", { symbol: "sMAG7", percent: 50 }, /wallet address/);
await said("get_wallet", { wallet: "0x123" }, /wallet address|Invalid/i);
assert.equal((await fetch(at)).status, 405, "nothing to stream");
await modern.close(); await old.close();
console.log("agents: reads, prepared links and refusals ok");
