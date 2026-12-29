// Protecting a bundle: the short on Nado's testnet, from the maths to the signed order. No page in here,
// so the same code runs in the tests. Each short sits in its own pocket ("isolated margin" to Nado):
// it can lose the dollars set aside for it and nothing else.
import { parseAbi } from "./vendor.js";

export const NADO = { // from docs.nado.xyz, Ink Sepolia
  chainId: 763373,
  endpoint: "0x698D87105274292B5673367DEC81874Ce3633Ac2",
  usd: "0x60F50F902b2E91aef7D6c700Eb22599e297fa86F",
};
const TOKEN = parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)", "function allowance(address,address) view returns (uint256)", "function balanceOf(address) view returns (uint256)"]);
const ENDPOINT = parseAbi(["function depositCollateral(bytes12 subaccountName, uint32 productId, uint128 amount)"]);
const NAME = "64656661756c740000000000"; // "default", the account Nado's own app opens too
export const account = (address) => (address + NAME).toLowerCase();
const X18 = 10n ** 18n;
export const x18 = (n) => BigInt(Math.round(n * 1e9)) * 10n ** 9n;
export const from18 = (v) => Number(v) / 1e18;

/** The flags of an order: its own pocket, fill now or not at all, and whether it may only close. */
export function appendix({ margin = 0, close = false }) {
  const cents = BigInt(Math.round(margin * 1e6)); // dollars set aside, 6 decimals
  return (cents << 64n) | (close ? 1n << 11n : 0n) | (1n << 9n) | (1n << 8n) | 1n;
}
/** Nado drops the order if it arrives after the time in the top bits. */
const nonce = (now = Date.now()) => (BigInt(now + 90_000) << 20n) + BigInt(Math.floor(Math.random() * 1000));
const domain = (verifyingContract) => ({ name: "Nado", version: "0.0.1", chainId: NADO.chainId, verifyingContract });
const f = (s) => s.split(",").map((x) => { const [type, name] = x.trim().split(" "); return { name, type }; });

export function orderToSign(owner, market, { size, price, margin, close }) {
  return {
    domain: domain("0x" + market.id.toString(16).padStart(40, "0")), primaryType: "Order",
    types: { Order: f("bytes32 sender, int128 priceX18, int128 amount, uint64 expiration, uint64 nonce, uint128 appendix") },
    message: { sender: account(owner), priceX18: price, amount: size, expiration: BigInt(Math.floor(Date.now() / 1000) + 120), nonce: nonce(), appendix: appendix({ margin, close }) },
  };
}
export function withdrawToSign(owner, amount, txNonce) {
  return {
    domain: domain(NADO.endpoint), primaryType: "WithdrawCollateral",
    types: { WithdrawCollateral: f("bytes32 sender, uint32 productId, uint128 amount, uint64 nonce") },
    message: { sender: account(owner), productId: 0, amount, nonce: BigInt(txNonce) },
  };
}
const plain = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === "bigint" ? String(v) : v]));

// -------------------------------------------------------------------- maths
/** Dollars to set aside so a short survives prices rising by `room` before Nado may close it. */
export const setAside = (dollars, room, market) => dollars * Math.max(market.wi - 1, market.wm * (1 + room) - 1);
/** How far the price can still rise before a short with this much behind it may be closed. */
export const roomLeft = (worth, dollars, market) => (worth / dollars + 1) / market.wm - 1;
/** A whole number of the market's smallest step, never more than asked for. */
const steps = (size, market) => (x18(size) / BigInt(market.step)) * BigInt(market.step);
const tick = (price, market, up) => { const t = BigInt(market.tick), p = x18(price); return up ? ((p + t - 1n) / t) * t : (p / t) * t; };
const SLIP = 0.005;

/** One short worth `dollars`. Null when it is under Nado's smallest order. */
export function shortOf(market, dollars, room) {
  const size = steps(dollars / market.bid, market), worth = from18(size) * market.bid;
  return worth < market.min ? null : { market, size, dollars: worth, margin: setAside(worth, room, market), fee: worth * market.taker };
}

// ------------------------------------------------------------------- actions
async function send(pub, wallet, request) {
  let ok;
  for (let i = 1; !ok; i++) { // an approval can take a moment to be seen
    try { ok = (await pub.simulateContract({ account: wallet.account, ...request })).request; } catch (e) { if (i > 4 || !/\bTF\b|allowance/i.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
  const hash = await wallet.writeContract(ok);
  const done = await pub.waitForTransactionReceipt({ hash });
  if (done.status !== "success") throw new Error("The transaction failed on chain.");
  return hash;
}
export const testDollars = (pub, address) => pub.readContract({ address: NADO.usd, abi: TOKEN, functionName: "balanceOf", args: [address] });
export const getTestDollars = (pub, wallet, amount) => send(pub, wallet, { address: NADO.usd, abi: TOKEN, functionName: "mint", args: [wallet.account.address, amount] });
export async function putIn(pub, wallet, amount) {
  const have = await pub.readContract({ address: NADO.usd, abi: TOKEN, functionName: "allowance", args: [wallet.account.address, NADO.endpoint] });
  if (have < amount) await send(pub, wallet, { address: NADO.usd, abi: TOKEN, functionName: "approve", args: [NADO.endpoint, amount] });
  return send(pub, wallet, { address: NADO.endpoint, abi: ENDPOINT, functionName: "depositCollateral", args: ["0x" + NAME, 0, amount] });
}
/** `post` hands a signed message to Nado and returns its answer. */
async function place(wallet, post, market, order) {
  const t = orderToSign(wallet.account.address, market, order);
  const signature = await wallet.signTypedData({ account: wallet.account, ...t });
  return post({ place_order: { product_id: market.id, order: plain(t.message), signature, borrow_margin: false } }); // never on borrowed dollars
}
export const openShort = (wallet, post, s) => place(wallet, post, s.market, { size: -s.size, price: tick(s.market.bid * (1 - SLIP), s.market, false), margin: s.margin, close: false });
/** Buys back all of a short. It is only allowed to close, never to open. */
export const closeShort = (wallet, post, market, size) => place(wallet, post, market, { size, price: tick(market.ask * (1 + SLIP), market, true), margin: 0, close: true });
export async function takeOut(wallet, post, amount, txNonce) {
  const t = withdrawToSign(wallet.account.address, amount, txNonce);
  const signature = await wallet.signTypedData({ account: wallet.account, ...t });
  return post({ withdraw_collateral: { tx: plain(t.message), signature, spot_leverage: false } });
}

// ------------------------------------------------------------- how well it fits
const moves = (v) => v.slice(1).map((x, i) => x / v[i] - 1);
/** How a bundle has moved against another price: `beta` per 1% of it, and `fit`, where 1 is in step. */
export function follow(bundle, other) {
  const a = moves(bundle), b = moves(other), n = a.length, mean = (x) => x.reduce((s, y) => s + y, 0) / n, ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return bb && aa ? { beta: ab / bb, fit: ab / Math.sqrt(aa * bb) } : null;
}
/** A bundle with a short beside it, resized each day. Funding and fees are not in it. */
export function guarded(bundle, against, ratio) {
  const a = moves(bundle), b = moves(against);
  let v = bundle[0];
  return [v, ...a.map((m, i) => (v *= 1 + m - ratio * b[i]))];
}
