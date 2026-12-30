// End-to-end check against a local chain, using the same code the web page runs (web/lib.js).
//   anvil  +  forge script Deploy --rpc-url local  +  agent --once   then:  node test/smoke.mjs
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, privateKeyToAccount, parseUnits } from "../web/vendor.js";
import { CHAINS, readStatic, readVault, readWallet, readActivity, getTestUsd, deposit, redeem, redeemInKind, rebalance, ORACLE, readEarn, readEarnBefore, lend, unlend, borrow, repay, createBundle, readMadeList, findMade } from "../web/lib.js";

const dep = JSON.parse(readFileSync(new URL("../web/deployments.31337.json", import.meta.url), "utf8"));
const chain = CHAINS[31337];
const pub = createPublicClient({ chain, transport: http() });
// anvil's well-known test accounts: #0 deployed and is the keeper, #1 plays the user
const user = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const keeper = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const wallet = createWalletClient({ account: user, chain, transport: http() });
const keeperWallet = createWalletClient({ account: keeper, chain, transport: http() });

const { spreadBps } = await readStatic(pub, dep);
await getTestUsd(pub, wallet, dep);
let purse = await readWallet(pub, dep, user.address);
assert.equal(purse.usd, parseUnits("10000", 6));
console.log("faucet ok: 10,000 tUSD");

const all = await Promise.all(dep.vaults.map((a) => readVault(pub, dep, a)));
assert.deepEqual(all.map((v) => [v.symbol, v.components.map((c) => c.ticker).join(" ")]), [
  ["sMAG7", "AAPL MSFT NVDA GOOGL AMZN META TSLA"], ["sCRYPTO", "COIN HOOD MSTR CRCL"], ["sCHIPS", "NVDA AVGO AMD TSM INTC QCOM MU"],
  ["sBANKS", "JPM BAC WFC GS MS"], ["sENERGY", "XOM CVX COP SLB OXY"], ["sHEALTH", "LLY JNJ PFE UNH ABBV"],
]);
for (const v of all) assert.ok(Math.max(...v.components.map((c) => c.targetBps)) - Math.min(...v.components.map((c) => c.targetBps)) <= 4, `${v.symbol} is in equal shares`);
console.log("six indexes, each with the right stocks in equal shares");
for (const address of dep.vaults) {
  let v = await readVault(pub, dep, address, user.address);
  await deposit(pub, wallet, dep, v, parseUnits("1500", 6), spreadBps);
  v = await readVault(pub, dep, address, user.address);
  assert.ok(v.userValue > parseUnits("1492", 18) && v.userValue < parseUnits("1500", 18), "deposit value");
  for (const c of v.components) assert.ok(Math.abs(c.currentBps - c.targetBps) <= 2, "bought at target weights");
  console.log(`${v.symbol}: deposited 1,500 -> holds $${(Number(v.userValue) / 1e18).toFixed(2)}, weights on target`);

  // push the first component up 20% so the index drifts, then rebalance as a stranger
  const tokens = dep.stocks.map((s) => s.address);
  const prices = await Promise.all(tokens.map((t) => pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [t] })));
  const next = prices.map((p, i) => (tokens[i].toLowerCase() === v.components[0].token.toLowerCase() ? (p[0] * 12n) / 10n : p[0]));
  const h = await keeperWallet.writeContract({ address: dep.oracle, abi: ORACLE, functionName: "setPrices", args: [tokens, next] });
  await pub.waitForTransactionReceipt({ hash: h });
  v = await readVault(pub, dep, address, user.address);
  assert.equal(v.needsRebalance, true);
  await rebalance(pub, wallet, v);
  v = await readVault(pub, dep, address, user.address);
  assert.equal(v.needsRebalance, false);
  console.log(`${v.symbol}: drifted, rebalanced, back on target`);

  const before = (await readWallet(pub, dep, user.address)).usd;
  await redeem(pub, wallet, v, v.userShares / 2n, spreadBps);
  const got = (await readWallet(pub, dep, user.address)).usd - before;
  assert.ok(got > parseUnits("712", 6), "redeem pays out");
  console.log(`${v.symbol}: withdrew half -> ${(Number(got) / 1e6).toFixed(2)} tUSD`);
}
{
  let v = await readVault(pub, dep, dep.vaults[0], user.address);
  await redeemInKind(pub, wallet, v, v.userShares);
  const w = await readWallet(pub, dep, user.address);
  assert.equal(w.stocks.length, v.components.length, "received every stock token");
  console.log(`${v.symbol}: withdrew the rest as ${w.stocks.length} stock tokens`);
  const act = await readActivity(pub, dep);
  assert.ok(act.events.length >= 7, "activity lists the events");
  console.log(`activity: ${act.events.length} events, newest is ${act.events[0].type}`);
}

// ---- Earn: lend, borrow, a price crash the agent has to clean up, repay, leave
{
  const load = async () => {
    const vaults = await Promise.all(dep.vaults.map((a) => readVault(pub, dep, a, user.address)));
    return { vaults, earn: await readEarn(pub, dep, vaults, user.address), purse: await readWallet(pub, dep, user.address) };
  };
  const setAll = async (num, den) => {
    const tokens = dep.stocks.map((x) => x.address);
    const now = await Promise.all(tokens.map((t) => pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [t] })));
    await pub.waitForTransactionReceipt({ hash: await keeperWallet.writeContract({ address: dep.oracle, abi: ORACLE, functionName: "setPrices", args: [tokens, now.map((x) => (x[0] * num) / den)] }) });
  };
  await deposit(pub, wallet, dep, (await load()).vaults[0], parseUnits("2000", 6), spreadBps);
  await lend(pub, wallet, dep, parseUnits("1000", 6));
  let s = await load();
  assert.ok(s.earn.lent >= parseUnits("999.99", 6), "lent");
  assert.deepEqual(s.earn.loans.map((l) => [l.index, l.maxBps, l.safeBps]), [[5000, 6500], [3500, 5000], [4000, 5500], [5000, 6500], [5000, 6500], [5500, 7000]].map((x, i) => [dep.vaults[i], ...x]), "all six, each with its own limit");
  await borrow(pub, wallet, dep, s.vaults[0], s.vaults[0].userShares, parseUnits("950", 6));
  s = await load();
  assert.equal(s.vaults[0].userShares, 0n);
  assert.ok(s.earn.loans[0].debt >= parseUnits("950", 6) && s.earn.open.length === 1, "loan is open");
  assert.ok(s.earn.lendBps > 0, "lenders earn once something is lent");
  await assert.rejects(borrow(pub, wallet, dep, s.vaults[0], 0n, parseUnits("500", 6)), /OverLimit/);
  console.log(`earn: lent 1,000, borrowed 950 against ${s.vaults[0].symbol}; lenders earn ${(s.earn.lendBps / 100).toFixed(2)}%`);

  const { runPass } = await import("../agent/core.js");
  const { makeClients } = await import("../agent/clients.js");
  const bot = makeClients(31337, "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
  await setAll(70n, 100n);
  const out = await runPass({ pub: bot.pub, wallet: bot.wallet, dep, source: "sim" });
  assert.equal(out.liquidated.length, 1, "the agent sells down the unsafe loan");
  const was = s.earn;
  s = await load();
  assert.ok(s.earn.loans[0].debt < parseUnits("500", 6) && s.earn.loans[0].locked > 0n, "half repaid, the rest kept");
  assert.ok(s.earn.assets >= was.assets - 5n, "lenders lost nothing");
  assert.equal((await runPass({ pub: bot.pub, wallet: bot.wallet, dep, source: "sim" })).liquidated.length, 0, "safe loans are left alone");
  console.log(`earn: prices fell 30%, the agent repaid lenders; loan is now ${(Number(s.earn.loans[0].debt) / 1e6).toFixed(2)}`);

  await repay(pub, wallet, dep, s.vaults[0], 0n, true, s.earn.loans[0].debt);
  s = await load();
  assert.equal(s.earn.loans[0].debt, 0n);
  assert.equal(s.earn.loans[0].locked, 0n);
  assert.ok(s.vaults[0].userShares > 0n, "tokens are back");
  await unlend(pub, wallet, dep, 0n, s.earn.shares);
  s = await load();
  assert.equal(s.earn.shares, 0n);
  const acts = await readActivity(pub, dep);
  for (const t of ["Deposit", "Borrowed", "Liquidated", "Repaid", "Withdraw"]) assert.ok(acts.events.some((e) => e.type === t), t);
  await setAll(100n, 70n);
  console.log("earn: repaid, tokens back, withdrew");

  // a loan against each of the six, then the chip stocks fall and nothing else does
  s = await load();
  for (const v of s.vaults) await deposit(pub, wallet, dep, v, parseUnits("300", 6), spreadBps);
  s = await load();
  for (const [i, v] of s.vaults.entries()) await borrow(pub, wallet, dep, v, v.userShares, parseUnits(String(Math.floor((Number(v.userValue) / 1e18) * (s.earn.loans[i].maxBps / 1e4 - 0.01))), 6)); // a point under each limit
  s = await load();
  assert.equal(s.earn.open.length, 6);
  const chips = s.vaults[2].components, old = await Promise.all(chips.map((c) => pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [c.address ?? c.token] })));
  const setChips = async (f) => pub.waitForTransactionReceipt({ hash: await keeperWallet.writeContract({ address: dep.oracle, abi: ORACLE, functionName: "setPrices", args: [chips.map((c) => c.address ?? c.token), old.map((x) => (x[0] * f) / 100n)] }) });
  await setChips(60n);
  const only = await runPass({ pub: bot.pub, wallet: bot.wallet, dep, source: "sim" }), after = await load();
  assert.equal(only.liquidated.length, 1, "only the loan against Chips is sold down");
  for (const [i, l] of after.earn.loans.entries()) assert.ok(i === 2 ? l.debt < s.earn.loans[i].debt : l.debt >= s.earn.loans[i].debt, `${after.vaults[i].symbol} loan`);
  await setChips(100n);
  for (const l of after.earn.loans) await repay(pub, wallet, dep, after.vaults.find((v) => v.address === l.index), 0n, true, l.debt);
  assert.equal((await load()).earn.open.length, 0);
  console.log("earn: a loan against each of six; Chips fell alone and only that loan was sold down");

  // an earlier pool: the bot still watches it, and people can still leave
  const art = JSON.parse(readFileSync(new URL("../out/EarnVault.sol/EarnVault.json", import.meta.url), "utf8"));
  const made = await pub.waitForTransactionReceipt({ hash: await keeperWallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [dep.usd, dep.vaults.slice(0, 2), [5000, 3500], [6500, 5000]] }) });
  const before = { ...dep, earn: made.contractAddress }, now = { ...dep, earnBefore: [made.contractAddress] };
  s = await load();
  assert.deepEqual(await readEarnBefore(pub, now, s.vaults, user.address), [], "nothing there yet");
  await lend(pub, wallet, before, parseUnits("600", 6));
  await borrow(pub, wallet, before, s.vaults[0], parseUnits("200", 18), (200n * s.vaults[0].sharePrice * 49n) / 10n ** 14n);
  let [was0] = await readEarnBefore(pub, now, s.vaults, user.address);
  assert.ok(was0.lent >= parseUnits("599.99", 6) && was0.loans.length === 2 && was0.loans[0].debt > 0n);
  await setAll(65n, 100n);
  assert.equal((await runPass({ pub: bot.pub, wallet: bot.wallet, dep: now, source: "sim" })).liquidated.length, 1, "the bot watches earlier pools too");
  await setAll(100n, 65n);
  [was0] = await readEarnBefore(pub, now, s.vaults, user.address);
  if (was0.loans[0].debt || was0.loans[0].locked) await repay(pub, wallet, before, s.vaults[0], 0n, true, was0.loans[0].debt);
  await unlend(pub, wallet, before, 0n, was0.shares);
  assert.deepEqual(await readEarnBefore(pub, now, s.vaults, user.address), [], "all out");
  assert.ok((await readActivity(pub, now)).events.some((e) => e.vault.toLowerCase() === made.contractAddress.toLowerCase()), "its history stays in the ledger");
  // leave something in it for the browser test's wallet
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: dep.usd, abi: art.abi, functionName: "approve", args: [made.contractAddress, parseUnits("300", 6)] }) });
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: made.contractAddress, abi: art.abi, functionName: "deposit", args: [parseUnits("300", 6), "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"] }) });
  writeFileSync(new URL("../web/deployments.31337.json", import.meta.url), JSON.stringify(now));
  console.log("earlier pool: watched, repaid, emptied");
}
// ---- a bundle someone makes: twenty stocks, then the agent keeps it balanced
{
  const picks = dep.stocks.slice(20, 40), usdIn = parseUnits("500", 6);
  const mix = picks.map((x) => ({ address: x.address, bps: 500 }));
  const make = (symbol) => createBundle(pub, wallet, dep, { name: "Smoke Twenty", symbol, mix, usdIn, minShares: parseUnits("498", 18) });
  await make("SMOKE");
  let made = await readMadeList(pub, dep, user.address, 12);
  const v = made.list.find((x) => x.symbol === "SMOKE");
  assert.equal(v.maker.toLowerCase(), user.address.toLowerCase());
  assert.equal(v.components.length, 20);
  assert.ok(v.userValue > parseUnits("498", 18) && !v.needsRebalance);
  assert.equal((await findMade(pub, dep, "SMOKE")).address, v.address);
  assert.equal(await findMade(pub, dep, "SMAG7"), null, "a reserved symbol is not a bundle");
  await assert.rejects(make("SMOKE"), /SymbolTaken/);
  await assert.rejects(make("AAPL"), /SymbolTaken/);
  const p = await pub.readContract({ address: dep.oracle, abi: ORACLE, functionName: "entries", args: [picks[0].address] });
  await pub.waitForTransactionReceipt({ hash: await keeperWallet.writeContract({ address: dep.oracle, abi: ORACLE, functionName: "setPrices", args: [[picks[0].address], [(p[0] * 14n) / 10n]] }) });
  assert.ok((await findMade(pub, dep, "SMOKE")).needsRebalance, "drifted");
  const { runPass } = await import("../agent/core.js");
  const { makeClients } = await import("../agent/clients.js");
  const bot = makeClients(31337, "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
  const out = await runPass({ pub: bot.pub, wallet: bot.wallet, dep, source: "sim" });
  assert.ok(out.rebalanced.includes(v.address), "the agent rebalances made bundles too");
  assert.ok((await readActivity(pub, dep)).events.some((e) => e.type === "Created" && e.args.symbol === "SMOKE"));
  console.log("made bundle: 20 stocks, unique symbol, rebalanced by the agent");
}
console.log("smoke test passed");
