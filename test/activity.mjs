// The history reader against a stand-in for the block explorer: paging, order, and the backup path.
import assert from "node:assert/strict";
import { encodeEventTopics, encodeAbiParameters } from "viem";
import { readActivity, EARN, VAULT } from "../web/lib.js";
const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), E = "0x" + "e".repeat(40), U = "0x" + "1".repeat(40);
const log = (abi, eventName, args, types, values, address, block) => ({ address: { hash: address }, topics: [...encodeEventTopics({ abi, eventName, args }), null], data: encodeAbiParameters(types.map((type) => ({ type })), values), block_number: block, block_timestamp: new Date(block * 1000).toISOString(), index: 1, transaction_hash: "0x" + String(block).padStart(64, "0") });
const u = "uint256";
const dep = (n) => log(VAULT, "Deposited", { user: U }, [u, u, u], [5n, 1n, 4n], A, n);
const lend = (n) => log(EARN, "Deposit", { sender: U, owner: U }, [u, u], [8n, 8n], E, n);
const odd = { ...lend(94), topics: ["0x" + "9".repeat(64), null, null, null] }; // an event we do not list
const pages = { [A]: [[dep(100), dep(90)], [dep(50)]], [E]: [[lend(95), odd, lend(20)]] };
let down = false;
globalThis.fetch = async (url) => {
  if (down) return { ok: false, status: 500 };
  const { pathname, searchParams } = new URL(url), a = pathname.split("/")[4], n = Number(searchParams.get("page") ?? 0);
  if (!pages[a]) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => ({ items: pages[a][n], next_page_params: pages[a][n + 1] ? { page: n + 1 } : null }) };
};
const spans = [];
const pub = { chain: { blockExplorers: { default: { url: "http://x" } } }, getBlockNumber: async () => 30000n, getBlock: async () => ({ timestamp: 1n }), getLogs: async (q) => { spans.push([q.fromBlock, q.toBlock]); return []; } };
const d = { vaults: [A, B], earn: E, deployBlock: 100 };
const one = await readActivity(pub, d);
assert.deepEqual(one.events.map((e) => [e.type, Number(e.block), e.time]), [["Deposited", 100, 100], ["Deposit", 95, 95], ["Deposited", 90, 90]]); // 20 waits for 50
assert.equal(one.events[0].account.toLowerCase(), U);
const two = await readActivity(pub, d, one.older);
assert.deepEqual(two.events.map((e) => Number(e.block)), [100, 95, 90, 50, 20]);
assert.equal(two.older, null);
down = true;
let at, reads = 0;
do { const r = await readActivity(pub, d, at); at = r.older; reads++; } while (at != null);
assert.equal(spans[0][1], 30000n); assert.equal(spans.at(-1)[0], 100n);
spans.forEach(([f, t], i) => { assert.ok(t - f < 1000n && t >= f); if (i) assert.equal(spans[i - 1][0], t + 1n); });
console.log(`history ok: explorer pages, order, and ${reads} backup reads with no gap or overlap`);
