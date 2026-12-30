// Chain reads and writes for Sheaf. No DOM in here, so the same code runs in the tests.
import { parseAbi, parseEventLogs, defineChain } from "./vendor.js";
import { vaultAbi, usdAbi, oracleAbi, erc20Abi, exchangeAbi, earnAbi, factoryAbi } from "./abi.js";

export const VAULT = parseAbi(vaultAbi);
export const USD = parseAbi(usdAbi);
export const ORACLE = parseAbi(oracleAbi);
export const EARN = parseAbi(earnAbi);
export const FACTORY = parseAbi(factoryAbi);
const ERC20 = parseAbi(erc20Abi);
const EXCHANGE = parseAbi(exchangeAbi);

export const CHAINS = {
  763373: defineChain({
    id: 763373,
    name: "Ink Sepolia",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: ["https://rpc-gel-sepolia.inkonchain.com"] } },
    blockExplorers: { default: { name: "Blockscout", url: "https://explorer-sepolia.inkonchain.com" } },
    contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } }, // many reads in one call
    testnet: true,
  }),
  31337: defineChain({
    id: 31337,
    name: "Local chain",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
    testnet: true,
  }),
};

const BPS = 10_000n;
const E18 = 10n ** 18n;
const E12 = 10n ** 12n; // tUSD has 6 decimals
/** How far the result may fall short of the estimate before the transaction reverts. */
export const TOLERANCE_BPS = 100;

/** Reads that never change after deployment. */
export async function readStatic(pub, dep) {
  const [spreadBps, maxAge] = await Promise.all([
    pub.readContract({ address: dep.exchange, abi: EXCHANGE, functionName: "SPREAD_BPS" }),
    pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "maxAge" }),
  ]);
  const make = dep.factory ? await Promise.all(["minSeed", "feeBps", "driftBps"].map((functionName) => pub.readContract({ address: dep.factory, abi: FACTORY, functionName }))) : null;
  return { spreadBps: Number(spreadBps), maxAge: Number(maxAge), make: make && { minSeed: make[0], feeBps: Number(make[1]), driftBps: Number(make[2]) } };
}

/** Latest price of every stock the oracle knows. */
export async function readPrices(pub, dep) {
  const rows = await Promise.all(
    dep.stocks.map((s) => pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [s.address] })),
  );
  return dep.stocks.map((s, i) => ({ ...s, price: rows[i][0], updatedAt: Number(rows[i][1]) }));
}

/** Everything the page shows about one index. */
export async function readVault(pub, dep, address, user) {
  const c = { address, abi: VAULT };
  const [name, symbol, supply, comps, hv, sharePrice, needsRebalance, feeBps, driftBps] = await Promise.all([
    pub.readContract({ ...c, functionName: "name" }),
    pub.readContract({ ...c, functionName: "symbol" }),
    pub.readContract({ ...c, functionName: "totalSupply" }),
    pub.readContract({ ...c, functionName: "components" }),
    pub.readContract({ ...c, functionName: "holdingsValue" }),
    pub.readContract({ ...c, functionName: "sharePrice" }),
    pub.readContract({ ...c, functionName: "needsRebalance" }),
    pub.readContract({ ...c, functionName: "feeBps" }),
    pub.readContract({ ...c, functionName: "driftBps" }),
  ]);
  const [values, nav] = hv;
  const [prices, units] = await Promise.all([
    Promise.all(comps.map((k) => pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [k.token] }))),
    Promise.all(comps.map((k) => pub.readContract({ address: k.token, abi: ERC20, functionName: "balanceOf", args: [address] }))),
  ]);
  const byAddr = Object.fromEntries(dep.stocks.map((s) => [s.address.toLowerCase(), s]));
  const components = comps.map((k, i) => {
    const meta = byAddr[k.token.toLowerCase()] ?? { ticker: "?", name: k.token };
    const targetBps = Number(k.weightBps);
    const currentBps = nav === 0n ? targetBps : Number((values[i] * BPS) / nav);
    return {
      token: k.token, ticker: meta.ticker, name: meta.name, targetBps, currentBps,
      driftBps: currentBps - targetBps,
      units: units[i], value: values[i], price: prices[i][0], updatedAt: Number(prices[i][1]),
    };
  });
  const shares = user ? await pub.readContract({ ...c, functionName: "balanceOf", args: [user] }) : 0n;
  return {
    address, name, symbol, supply, nav, sharePrice, needsRebalance,
    feeBps: Number(feeBps), driftBps: Number(driftBps), components,
    idleUsd: values[values.length - 1],
    userShares: shares,
    userValue: (shares * sharePrice) / E18,
    pricesUpdatedAt: Math.min(...components.map((k) => k.updatedAt)),
  };
}

export async function readWallet(pub, dep, user) {
  const [usd, lastDrip, eth, stocks] = await Promise.all([
    pub.readContract({ address: dep.usd, abi: USD, functionName: "balanceOf", args: [user] }),
    pub.readContract({ address: dep.usd, abi: USD, functionName: "lastDrip", args: [user] }),
    pub.getBalance({ address: user }),
    Promise.all(dep.stocks.map((s) => pub.readContract({ address: s.address, abi: ERC20, functionName: "balanceOf", args: [user] }))),
  ]);
  return {
    usd, eth,
    nextDripAt: lastDrip === 0n ? 0 : Number(lastDrip) + 3600,
    stocks: dep.stocks.map((s, i) => ({ ...s, balance: stocks[i] })).filter((s) => s.balance > 0n),
  };
}

// -------------------------------------------------------------------- quotes

/** What a deposit of `usdAmount` (6 decimals) should produce. */
export function quoteDeposit(vault, usdAmount, spreadBps) {
  const fee = (usdAmount * BigInt(vault.feeBps)) / BPS;
  const net = usdAmount - fee;
  const tradingCost = (net * BigInt(spreadBps)) / BPS;
  const value = (net - tradingCost) * E12; // 1e18 USD
  const shares = (value * E18) / vault.sharePrice;
  return { fee, tradingCost, shares, minShares: (shares * (BPS - BigInt(TOLERANCE_BPS))) / BPS };
}

/** What redeeming `shares` (18 decimals) for dollars should pay. */
export function quoteRedeem(vault, shares, spreadBps) {
  const value = (shares * vault.sharePrice) / E18 / E12; // 6 decimals
  const tradingCost = (value * BigInt(spreadBps)) / BPS;
  const gross = value - tradingCost;
  const fee = (gross * BigInt(vault.feeBps)) / BPS;
  const usdOut = gross - fee;
  return { fee, tradingCost, usdOut, minUsdOut: (usdOut * (BPS - BigInt(TOLERANCE_BPS))) / BPS };
}

/** The stock tokens an in-kind withdrawal of `shares` hands over. */
export function quoteInKind(vault, shares) {
  if (vault.supply === 0n) return [];
  return vault.components.map((c) => ({ ticker: c.ticker, amount: (c.units * shares) / vault.supply }));
}

// -------------------------------------------------------------------- writes

async function send(pub, wallet, request) {
  const hash = await wallet.writeContract({ ...request, account: wallet.account, chain: wallet.chain });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction was reverted.");
  return hash;
}

export function getTestUsd(pub, wallet, dep) {
  return send(pub, wallet, { address: dep.usd, abi: USD, functionName: "drip" });
}

/** usdAmount in tUSD base units (6 decimals). Approves first if needed. */
export async function deposit(pub, wallet, dep, vault, usdAmount, spreadBps, onStep = () => {}) {
  const user = wallet.account.address ?? wallet.account;
  const allowance = await pub.readContract({ address: dep.usd, abi: USD, functionName: "allowance", args: [user, vault.address] });
  if (allowance < usdAmount) {
    onStep("Step 1 of 2: approve tUSD in your wallet");
    await send(pub, wallet, { address: dep.usd, abi: USD, functionName: "approve", args: [vault.address, usdAmount] });
  }
  const { minShares } = quoteDeposit(vault, usdAmount, spreadBps);
  await check(pub, wallet, { address: vault.address, abi: VAULT, functionName: "deposit", args: [usdAmount, minShares] }, allowance < usdAmount ? 4 : 1);
  onStep(allowance < usdAmount ? "Step 2 of 2: confirm the deposit in your wallet" : "Confirm the deposit in your wallet");
  return send(pub, wallet, { address: vault.address, abi: VAULT, functionName: "deposit", args: [usdAmount, minShares] });
}

/** shares in 18 decimals. */
export async function redeem(pub, wallet, vault, shares, spreadBps, onStep = () => {}) {
  const { minUsdOut } = quoteRedeem(vault, shares, spreadBps);
  onStep("Confirm the withdrawal in your wallet");
  return send(pub, wallet, { address: vault.address, abi: VAULT, functionName: "redeem", args: [shares, minUsdOut] });
}

export async function redeemInKind(pub, wallet, vault, shares, onStep = () => {}) {
  onStep("Confirm the withdrawal in your wallet");
  return send(pub, wallet, { address: vault.address, abi: VAULT, functionName: "redeemInKind", args: [shares] });
}

export function rebalance(pub, wallet, vault) {
  return send(pub, wallet, { address: vault.address, abi: VAULT, functionName: "rebalance" });
}

// ---------------------------------------------------------------------- earn

/** The lending pool, every open loan, and what this user has lent and borrowed. */
export async function readEarn(pub, dep, vaults, user, pool = dep.earn) {
  const c = { address: pool, abi: EARN };
  const read = (functionName, args = []) => pub.readContract({ ...c, functionName, args });
  const [assets, debt, available, reserve, utilBps, borrowBps, lendBps, open, ...markets] = await Promise.all([
    read("totalAssets"), read("totalDebt"), read("available"), read("reserve"), read("utilizationBps"), read("borrowRateBps"), read("lendRateBps"),
    read("openLoans", [0n, 50n]), ...vaults.map((v) => read("markets", [v.address])),
  ]);
  const loans = vaults.map((v, i) => ({ index: v.address, maxBps: Number(markets[i][0]), safeBps: Number(markets[i][1]), locked: 0n, debt: 0n })).filter((l) => l.maxBps); // the pool takes only some indexes
  let shares = 0n, lent = 0n;
  if (user) {
    [shares] = await Promise.all([read("balanceOf", [user]), ...loans.map(async (l) => {
      const [[locked], owed] = await Promise.all([read("loans", [user, l.index]), read("debtOf", [user, l.index])]);
      Object.assign(l, { locked, debt: owed });
    })]);
    if (shares) lent = await read("convertToAssets", [shares]);
  }
  return { pool, assets, debt, available, reserve, utilBps: Number(utilBps), borrowBps: Number(borrowBps), lendBps: Number(lendBps), open, loans, shares, lent };
}
/** Pools from before this one, where this user still has something. A pool's rules never change, so new rules mean a new pool. */
export async function readEarnBefore(pub, dep, vaults, user) {
  if (!user) return [];
  const all = await Promise.all((dep.earnBefore ?? []).map((pool) => readEarn(pub, dep, vaults, user, pool)));
  return all.filter((e) => e.shares || e.loans.some((l) => l.locked || l.debt));
}

/** Test-run a call first, so a refusal comes back as a reason. An approval can take a moment to be seen. */
async function check(pub, wallet, request, tries = 1) {
  for (let i = 1; ; i++) {
    try { return await pub.simulateContract({ ...request, account: wallet.account }); } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
/** Approve `token` if needed, then make the call. */
async function spend(pub, wallet, dep, token, amount, request, what, onStep) {
  const owner = wallet.account.address ?? wallet.account;
  const full = { address: dep.earn, abi: EARN, ...request };
  const allowed = amount ? await pub.readContract({ address: token, abi: USD, functionName: "allowance", args: [owner, full.address] }) : 0n;
  const approve = allowed < amount;
  if (approve) {
    onStep("Step 1 of 2: approve it in your wallet");
    await send(pub, wallet, { address: token, abi: USD, functionName: "approve", args: [full.address, amount] });
  }
  await check(pub, wallet, full, approve ? 4 : 1);
  onStep(approve ? `Step 2 of 2: confirm ${what} in your wallet` : `Confirm ${what} in your wallet`);
  return send(pub, wallet, full);
}
const me = (wallet) => wallet.account.address ?? wallet.account;
const ALL = 2n ** 256n - 1n;
const nothing = () => {};
export const lend = (pub, wallet, dep, amount, onStep = nothing) =>
  spend(pub, wallet, dep, dep.usd, amount, { functionName: "deposit", args: [amount, me(wallet)] }, "the deposit", onStep);
/** `amount` in tUSD, or `shares` to take out everything. */
export const unlend = (pub, wallet, dep, amount, shares, onStep = nothing) =>
  spend(pub, wallet, dep, dep.usd, 0n, shares ? { functionName: "redeem", args: [shares, me(wallet), me(wallet)] } : { functionName: "withdraw", args: [amount, me(wallet), me(wallet)] }, "the withdrawal", onStep);
export const borrow = (pub, wallet, dep, vault, lock, usdOut, onStep = nothing) =>
  spend(pub, wallet, dep, vault.address, lock, { functionName: "borrow", args: [vault.address, lock, usdOut] }, "the loan", onStep);
/** Repay `amount`, or the whole `debt` and take every locked token back. */
export const repay = (pub, wallet, dep, vault, amount, all, debt, onStep = nothing) =>
  spend(pub, wallet, dep, dep.usd, all ? debt + debt / 100n : amount, { functionName: "repay", args: [vault.address, all ? ALL : amount, all ? ALL : 0n] }, "the repayment", onStep);
export const liquidate = (pub, wallet, dep, user, index, onStep = nothing) =>
  spend(pub, wallet, dep, dep.usd, 0n, { functionName: "liquidate", args: [user, index] }, "the sale", onStep);

// ------------------------------------------------------- bundles people made

/** One made bundle, with who made it. */
const readMade = async (pub, dep, b, user) => ({ ...(await readVault(pub, dep, b.vault, user)), maker: b.maker, createdAt: Number(b.createdAt) });
/** The newest `count` bundles, plus any older one `user` holds. */
export async function readMadeList(pub, dep, user, count) {
  const read = (functionName, args = []) => pub.readContract({ address: dep.factory, abi: FACTORY, functionName, args });
  const [total, rows, held] = await Promise.all([read("bundleCount"), read("bundles", [0n, 200n]), user ? read("holdings", [user, 0n, 200n]) : []]);
  const list = await Promise.all(rows.filter((_, i) => i < count || held[i] > 0n).map((b) => readMade(pub, dep, b, user)));
  return { total: Number(total), count, list };
}
/** A made bundle found by its symbol, or null. */
export async function findMade(pub, dep, symbol, user) {
  const read = (functionName, args = []) => pub.readContract({ address: dep.factory, abi: FACTORY, functionName, args });
  const vault = await read("bySymbol", [symbol]);
  if (/^0x0+$/.test(vault) || vault.toLowerCase() === dep.factory.toLowerCase()) return null;
  const maker = await pub.readContract({ address: vault, abi: parseAbi(["function treasury() view returns (address)"]), functionName: "treasury" }); // fees go to the maker
  return readMade(pub, dep, { vault, maker, createdAt: 0 }, user);
}
/** `mix` is [{ address, bps }]. Makes the bundle and puts the first `usdIn` in. */
export async function createBundle(pub, wallet, dep, { name, symbol, mix, usdIn, minShares }, onStep = nothing) {
  const hash = await spend(pub, wallet, dep, dep.usd, usdIn, {
    address: dep.factory, abi: FACTORY, functionName: "create", args: [name, symbol, mix.map((m) => m.address), mix.map((m) => m.bps), usdIn, minShares],
  }, "your bundle", onStep);
  for (let i = 0; i < 6 && !(await findMade(pub, dep, symbol).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 1000)); // wait until reads catch up
  return hash;
}

// ------------------------------------------------------------------ activity

const EVENTS = [...VAULT, ...EARN, ...FACTORY].filter((x) => x.type === "event");
const CHUNK = 1000n; // Ink's public server answers for at most this many blocks at a time
const CHUNKS = 9n;
const toEvent = (l, time) => ({ type: l.eventName, vault: l.address, account: l.args.user ?? l.args.owner ?? l.args.caller ?? l.args.maker, args: l.args, tx: l.transactionHash, time, block: l.blockNumber, i: l.logIndex });
const newest = (a, b) => (a.block === b.block ? b.i - a.i : a.block > b.block ? -1 : 1);

/** Every contract whose events belong in the ledger. */
const everything = (dep) => [...dep.vaults, dep.earn, ...(dep.earnBefore ?? []), dep.factory].filter(Boolean);

/** Everything the contracts have ever logged, newest first, a page at a time, from the block explorer. */
async function fromExplorer(url, dep, prev) {
  const next = {}, all = [...(prev?.all ?? [])];
  const asks = prev ? Object.entries(prev.next) : everything(dep).map((a) => [a, null]);
  await Promise.all(asks.map(async ([a, page]) => {
    const res = await fetch(`${url}/api/v2/addresses/${a}/logs${page ? `?${new URLSearchParams(page)}` : ""}`);
    if (res.status === 404) return; // nothing logged there yet
    if (!res.ok) throw new Error(`explorer said ${res.status}`);
    const { items, next_page_params } = await res.json();
    const when = {}, raw = items.map((x) => {
      when[x.block_number] = Date.parse(x.block_timestamp) / 1000;
      return { address: x.address.hash, topics: x.topics.filter(Boolean), data: x.data, blockNumber: BigInt(x.block_number), logIndex: x.index, transactionHash: x.transaction_hash ?? x.tx_hash };
    });
    all.push(...parseEventLogs({ abi: EVENTS, logs: raw }).map((l) => toEvent(l, when[l.blockNumber])));
    if (next_page_params && raw.length) next[a] = { ...next_page_params, _from: raw.at(-1).blockNumber };
  }));
  all.sort(newest);
  // One contract may be read further back than another. Hold back what is older than the gap.
  const gap = Object.values(next).reduce((m, p) => (p._from > m ? p._from : m), 0n);
  return { events: all.filter((e) => e.block >= gap), older: Object.keys(next).length ? { all, next: Object.fromEntries(Object.entries(next).map(([a, { _from, ...p }]) => [a, p])) } : null };
}

/**
 * Deposits, withdrawals, rebalances and loans, newest first. `before` is the `older` of the last
 * answer, to read further back. Asks the explorer, or the chain itself if there is none or it is down.
 */
export async function readActivity(pub, dep, before) {
  const url = pub.chain?.blockExplorers?.default.url;
  if (url && typeof before !== "bigint") {
    try { return await fromExplorer(url, dep, before); } catch (e) { if (before) throw e; }
  }
  const latest = await pub.getBlockNumber({ cacheTime: 0 });
  const first = BigInt(dep.deployBlock ?? 0);
  const to = before ?? latest;
  if (to < first) return { events: [], older: null };
  const spans = [];
  for (let end = to; end >= first && spans.length < CHUNKS; end -= CHUNK) spans.push([end - CHUNK + 1n > first ? end - CHUNK + 1n : first, end]);
  const from = spans.at(-1)[0];
  const address = everything(dep);
  const logs = (await Promise.all(spans.map(([fromBlock, toBlock]) => pub.getLogs({ address, events: EVENTS, fromBlock, toBlock })))).flat();
  const blocks = [...new Set(logs.map((l) => l.blockNumber))];
  const stamps = Object.fromEntries(await Promise.all(blocks.map(async (n) => [n, Number((await pub.getBlock({ blockNumber: n })).timestamp)])));
  return { events: logs.map((l) => toEvent(l, stamps[l.blockNumber])).sort(newest), older: from > first ? from - 1n : null };
}
