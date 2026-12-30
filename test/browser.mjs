// Drives the real page in headless Chrome against a local chain, with a stand-in wallet that
// forwards to anvil's unlocked test account. Saves screenshots to /tmp/sheaf-shots.
//   run it with: bash test/run-local.sh   (starts a fresh chain, deploys, runs every check)
import puppeteer from "puppeteer-core";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";

const OUT = "/tmp/sheaf-shots";
mkdirSync(OUT, { recursive: true });
const URL = "http://127.0.0.1:5173/?chain=31337&quality=full";
const ACCOUNT = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // anvil test account #2

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const errors = [];

async function open(width, height, withWallet) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.setRequestInterception(true); // company logos come from another site: stand in for it
  page.on("request", (r) => (r.url().startsWith("https://cdn.tickerlogos.com/")
    ? r.respond({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#4a7"/></svg>' }) : r.continue()));
  if (withWallet) {
    await page.evaluateOnNewDocument((account) => {
      let id = 1;
      window.ethereum = {
        on() {},
        async request({ method, params }) {
          if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
          if (method === "eth_chainId") return "0x7a69";
          if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
          const res = await fetch("http://127.0.0.1:8545", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) });
          const json = await res.json();
          if (json.error) throw Object.assign(new Error(json.error.message), json.error);
          return json.result;
        },
      };
    }, ACCOUNT);
  }
  await page.goto(URL, { waitUntil: "load" });
  await page.waitForSelector(".hero .stage canvas");
  return page;
}
const shot = (page, name, full = true) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
const go = async (page, hash, sel) => { await page.evaluate((h) => (location.hash = h), hash); await page.waitForSelector(sel); };
const openMaker = async (page) => { await go(page, "#/make", "#mk-tiles .tile"); };
const okToast = (page) => page.waitForSelector(".toast.ok", { timeout: 20000 });
// click through the DOM, so a background refresh that redraws the page cannot detach the target
const click = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim());

// ---- visitor without a wallet: every page, both themes
let page = await open(1280, 900, false);
await page.waitForSelector(".pick .spark");
assert.match(await text(page, "#spec-out"), /[\d,.]+ sMAG7/);
await page.$eval("#spec-amt", (el) => (el.value = ""));
await page.type("#spec-amt", "250.50");
assert.match(await text(page, "#spec-out"), /[\d,.]+ sMAG7/);
await click(page, "[data-spec='1']");
assert.match(await text(page, "#spec-out"), /sCRYPTO/);
await click(page, "[data-spec='0']");
await new Promise((r) => setTimeout(r, 5000));
await shot(page, "00-hero", false);
await shot(page, "01-home");
// six ready-made indexes: a card, a row and a button for each, and a pick changes all of it
assert.deepEqual(await page.$$eval(".ready .pick h3", (l) => l.map((x) => x.textContent)), ["Mag 7", "Crypto Equities", "Chips", "Banks", "Energy", "Health"]);
assert.equal((await page.$$(".race tbody tr")).length, 6);
assert.equal(await text(page, ".race .main b"), "Mag 7");
await click(page, "[data-spec='4']");
assert.equal(await text(page, ".race .main b"), "Energy", "picking an index lights up its line");
assert.match(await text(page, "#spec-out"), /sENERGY/);
await go(page, "#/earn", "#lock-amt"); // Earn lends against all six, and opens on the one picked elsewhere
assert.deepEqual(await page.$$eval(".coupon2 [data-spec]", (l) => l.map((x) => [x.textContent, x.getAttribute("aria-pressed")])), ["Mag 7", "Crypto Equities", "Chips", "Banks", "Energy", "Health"].map((n) => [n, String(n === "Energy")]));
await page.waitForSelector(".limits tbody tr");
assert.deepEqual(await page.$$eval(".limits tbody tr", (l) => l.map((x) => [x.cells[0].textContent, x.cells[1].textContent, x.cells[2].textContent, x.cells[4].textContent].join(" "))), ["Health 55% 70% 21%", "Mag 7 50% 65% 23%", "Banks 50% 65% 23%", "Energy 50% 65% 23%", "Chips 40% 55% 27%", "Crypto Equities 35% 50% 30%"]);
assert.equal(await page.$(".before"), null, "a visitor sees nothing of the earlier pool");
await shot(page, "01c-earn-visitor");
await go(page, "#/protect", ".guard");
await page.evaluate(() => [...document.querySelectorAll(".guard .chips button")].find((x) => x.textContent === "Energy").click());
assert.match(await text(page, "#g-plan"), /Not a match/, "no Nasdaq 100 short for a bundle that does not follow it");
await shot(page, "01b-protect-no-match");
await page.evaluate(() => [...document.querySelectorAll(".guard .chips button")].find((x) => x.textContent === "Mag 7").click());
await go(page, "#/", ".ready");
await click(page, "[data-spec='0']");
assert.equal(await page.$eval("#ca .go", (a) => a.href), "https://www.hookit.fun/token/0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8", "Buy opens our own token");
await browser.defaultBrowserContext().overridePermissions("http://127.0.0.1:5173", ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
await page.bringToFront();
await click(page, "#ca button");
await page.waitForFunction(() => document.querySelector("#ca [data-say]").textContent === "Copied");
assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8", "the band copies the whole $SHEAF address");
await page.waitForFunction(() => document.querySelector("#ca [data-say]").textContent === "0x3b2B…acB8");
assert.deepEqual(await page.$$eval('main a[href*="explorer.inkonchain.com"]', (l) => l.map((a) => a.href)), Array(2).fill("https://explorer.inkonchain.com/token/0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8"), "the main page links the same $SHEAF contract");
assert.deepEqual(await page.$$eval('a[href^="https://x.com/"]', (l) => l.map((a) => a.href)), ["https://x.com/Sheaf_Index", "https://x.com/Sheaf_Index"], "the X account is linked from the main page and the footer");
for (const [hash, sel, name] of [["#/stocks", "table .spark", "02-stocks"], ["#/make", ".tile", "02b-make-empty"], ["#/s/NVDA", ".chart", "03-stock"], ["#/proof", ".addr", "04-proof"], ["#/docs", ".docs", "05-docs"], ["#/ledger", ".chips", "06-ledger-empty"]]) {
  await go(page, hash, sel);
  await shot(page, name);
}
await go(page, "#/i/sMAG7", "#trade");
await click(page, "[data-pane=performance]");
await page.waitForSelector(".chart");
await click(page, "[data-range='3m']");
await page.$eval(".plot", (el) => el.scrollIntoView({ block: "center" }));
for (let k = 0; k < 20 && !(await page.$(".tip:not([hidden])")); k++) { // a refresh can redraw the chart, so nudge
  const box = await (await page.$(".plot")).boundingBox();
  await page.mouse.move(box.x + box.width * 0.4 + k, box.y + box.height / 2);
  await new Promise((r) => setTimeout(r, 150));
}
assert.ok(await page.$(".tip:not([hidden])"), "chart readout shows on hover");
await shot(page, "07-index-performance");
await click(page, "[data-pane=details]");
await page.waitForSelector(".terms");
await shot(page, "07-index-details");

// ---- the light cord: a click flips it, a short pull does not, a full pull flips it back
const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
const settle = () => new Promise((r) => setTimeout(r, 3500));
await page.evaluate(() => scrollTo(0, 0));
const before = await theme();
await click(page, "#cord");
await new Promise((r) => setTimeout(r, 450));
await shot(page, "08-flip-midway", false);
await settle();
const after = await theme();
assert.notEqual(after, before, "click flips the theme");
const pull = async (dy) => {
  const b = await (await page.$("#cord g")).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 4, y + dy / 2, { steps: 4 }); await page.mouse.move(x + 6, y + dy, { steps: 4 });
  await page.mouse.up(); await settle();
};
await pull(14);
assert.equal(await theme(), after, "a short pull does nothing");
await pull(48);
assert.equal(await theme(), before, "a full pull flips it back");
console.log("light cord: ok");
await go(page, "#/", "[data-loose]");
await click(page, "[data-loose]");
await new Promise((r) => setTimeout(r, 4000));
await shot(page, "09-home-untied", false);
await page.close();

// ---- with a wallet: faucet, deposit, both withdrawals
page = await open(1280, 900, true);
await page.waitForFunction(() => document.querySelector("#connect").textContent.includes("…"));
await go(page, "#/portfolio", ".purse");
await click(page, "[data-do=drip]");
await okToast(page);
assert.match(await text(page, ".purse"), /10,000/);
console.log("faucet: ok");

await go(page, "#/", "#spec-amt");
await page.$eval("#spec-amt", (el) => (el.value = ""));
await page.type("#spec-amt", "2500");
await click(page, "[data-carry]");
await page.waitForSelector("#trade");
assert.equal(await page.$eval("#amt", (el) => el.value), "2500");
assert.match(await text(page, "#quote"), /You get about\s*[\d,.]+ sMAG7/);
await shot(page, "10-index-deposit-quote");
await click(page, "#go");
await okToast(page);
console.log("deposit: ok ->", await text(page, ".main .pair div:last-child dd"));
await shot(page, "11-index-after-deposit");

await click(page, "[data-tab=withdraw]");
await click(page, "[data-do=max]");
const all = await page.$eval("#amt", (el) => el.value);
await page.$eval("#amt", (el) => (el.value = ""));
await page.type("#amt", String(Number(all) / 2));
await click(page, "#go");
await okToast(page);
console.log("withdraw to dollars: ok");

await click(page, "[data-tab=withdraw]");
await click(page, "input[value=kind]");
await page.$eval("#amt", (el) => (el.value = ""));
await page.type("#amt", "100");
assert.match(await text(page, "#quote"), /tAAPL/);
await new Promise((r) => setTimeout(r, 4000));
await shot(page, "12-withdraw-in-kind-quote");
await click(page, "#go");
await okToast(page);
console.log("withdraw as stock tokens: ok");

// Earn: lend, borrow with the slider, repay everything
const fill = async (sel, v) => { await page.$eval(sel, (el) => (el.value = "")); await page.type(sel, v); };
const settled = () => page.waitForFunction(() => !document.querySelector(".toast.ok") || document.querySelector("#toast").hidden, { timeout: 20000 });
await go(page, "#/earn", "#lend-amt");
// the smoke test left 300 in an earlier pool for this wallet
await page.waitForSelector(".before");
assert.match(await text(page, ".before"), /You lent\s*300 tUSD/);
await shot(page, "12a-earlier-pool");
await click(page, "[data-earn=old-out]");
await okToast(page);
await page.waitForFunction(() => !document.querySelector(".before"));
await settled();
await fill("#lend-amt", "1500");
assert.match(await text(page, "#lend-out"), /After a year/);
await click(page, "[data-eform=lend] .btn.wide");
await okToast(page);
await page.waitForFunction(() => /1,(500|499)/.test(document.querySelector("#view").textContent));
await settled();
await click(page, "[data-spec='0']");
await click(page, "[data-earn=lock-max]");
await click(page, "[data-spec='1']");
assert.equal(await page.$eval("#lock-amt", (el) => el.value), "", "switching bundle clears the amount");
await click(page, "[data-spec='0']");
await click(page, "[data-earn=lock-max]");
await page.$eval("#loan-pct", (el) => { el.value = 40; el.dispatchEvent(new Event("input", { bubbles: true })); });
assert.match(await text(page, "#loan-out"), /Safe unless it falls\s*3[89]%/);
await shot(page, "12b-earn-ready");
await click(page, "[data-eform=loan] .btn.wide");
await okToast(page);
await page.waitForFunction(() => /You/.test(document.querySelector("#view table:not(.limits)")?.textContent ?? ""));
await shot(page, "12c-earn-loan");
await settled();
await click(page, "[data-earn='loan:back']");
await click(page, "[data-earn=repay-max]");
assert.match(await text(page, "#loan-out"), /You get back\s*[\d,.]+ sMAG7/);
await click(page, "[data-eform=loan] .btn.wide");
await okToast(page);
await page.waitForFunction(() => /No loan against/.test(document.querySelector("#view").textContent));
await settled();
// the same with one of the newer indexes
await go(page, "#/i/sCHIPS", "#amt");
await fill("#amt", "400");
await click(page, "#go");
await okToast(page);
await settled();
await page.waitForSelector(".coupon a[href='#/earn']");
await go(page, "#/earn", ".limits");
await click(page, "[data-spec='2']");
await click(page, "[data-earn='loan:out']");
await page.waitForSelector("#lock-amt");
await click(page, "[data-earn=lock-max]");
assert.equal(await page.$eval("#loan-pct", (el) => el.max), "39");
await page.$eval("#loan-pct", (el) => { el.value = 39; el.dispatchEvent(new Event("input", { bubbles: true })); });
assert.match(await text(page, "#loan-out"), /Safe unless it falls\s*29%/);
assert.match(await text(page, "#loan-out"), /Its worst week, past year\s*\d+% down/);
await shot(page, "12d-earn-chips");
await click(page, "[data-eform=loan] .btn.wide");
await okToast(page);
await page.waitForFunction(() => [...document.querySelectorAll("#view table:not(.limits) td")].some((x) => x.textContent === "Chips"));
await settled();
await click(page, "[data-earn='loan:back']");
await click(page, "[data-earn=repay-max]");
await click(page, "[data-eform=loan] .btn.wide");
await okToast(page);
await page.waitForFunction(() => /No loan against Chips/.test(document.querySelector("#view").textContent));
await settled();
await click(page, "[data-spec='0']");
console.log("earn: lend, borrow, repay against Mag 7 and Chips, and leaving the earlier pool ok");

// Make a bundle: start from a mix, change it, name it, create it, land on its page
await settled();
await openMaker(page);
assert.equal((await page.$$("#mk-tiles .tile")).length, 50, "fifty stocks to pick from");
await click(page, "[data-mk='start:0']");
await click(page, "[data-mk='pick:TSLA']");
assert.equal((await page.$$(".mix li")).length, 6);
await fill("#mk-w0", "30");
assert.match(await text(page, "#mk-total"), /Adds up to 100%/);
assert.equal(await page.$eval("#mk-w1", (el) => el.value), "14", "the rest is shared out");
await fill("#mk-w1", "90");
assert.match(await text(page, "#mk-out"), /They need to make 100%/);
assert.ok(await page.$eval("#mk-go .btn", (b) => b.disabled));
await fill("#mk-w1", "10");
await page.type("#mk-q", "coca");
assert.equal((await page.$$("#mk-tiles .tile")).length, 1);
await click(page, "[data-mk='pick:KO']");
await page.type("#mk-name", "Chip Kings & Co");
assert.equal(await page.$eval("#mk-sym", (el) => el.value), "CHIPKING");
await fill("#mk-sym", "aapl");
assert.match(await text(page, "#mk-out"), /taken/);
await fill("#mk-sym", "chips");
await fill("#mk-usd", "250");
assert.match(await text(page, "#mk-out"), /You get about\s*249.5 CHIPS/);
await new Promise((r) => setTimeout(r, 3500));
await shot(page, "12d-make");
await click(page, "[data-mkform] #mk-go .btn");
await okToast(page);
await page.waitForFunction(() => location.hash === "#/i/CHIPS" && /Made by you/.test(document.querySelector("#view").textContent), { timeout: 20000 });
await shot(page, "12e-made");
await page.waitForFunction(() => /New bundle|Deposit/.test(document.querySelector(".kind")?.textContent ?? ""));
await settled();
await page.type("#amt", "50");
await click(page, "#go");
await okToast(page);
// a full bundle of twenty
await settled();
await openMaker(page);
await page.evaluate(() => { for (let i = 0; i < 20; i++) document.querySelectorAll("#mk-tiles .tile")[i * 2].click(); });
assert.equal((await page.$$(".mix li")).length, 20);
await click(page, "#mk-tiles .tile[aria-pressed=false]");
assert.equal((await page.$$(".mix li")).length, 20, "never more than twenty");
await page.type("#mk-name", "Big Twenty");
await new Promise((r) => setTimeout(r, 3500));
await shot(page, "12f-make-20");
await click(page, "[data-mkform] #mk-go .btn");
await page.waitForFunction(() => location.hash === "#/i/BIGTWENT", { timeout: 30000 });
await page.waitForFunction(() => document.querySelectorAll(".pane-holdings tbody tr").length === 20);
await new Promise((r) => setTimeout(r, 3000));
await shot(page, "12g-made-20");
await go(page, "#/", ".made .pick");
await shot(page, "12h-home-made");
console.log("make: six stocks, twenty stocks, deposits ok");

// Prices beside Nado's
await go(page, "#/i/sMAG7", ".balance.nado");
assert.match(await text(page, ".coupon"), /Nado has these stocks \d\.\d% (higher|lower)/);
assert.equal(await page.$$eval(".balance.nado:not(.carry) li", (x) => x.length), 7);
await shot(page, "12n-nado-index");
await go(page, "#/i/sCRYPTO", ".balance.nado");
assert.match(await text(page, ".main"), /Nado lists two of these four/);
assert.equal(await page.$(".coupon .heed"), null, "no warning when Nado knows only part of a bundle");
await go(page, "#/i/sCHIPS", ".balance.nado");
assert.match(await text(page, ".main"), /Nado lists five of these seven/);
await go(page, "#/s/NVDA", ".heed, .terms");
assert.match(await text(page, "#view"), /Stock token wNVDAx/);
await shot(page, "12o-nado-stock");
await go(page, "#/s/KO", ".chart");
assert.doesNotMatch(await text(page, "#view"), /Against Nado/);
await go(page, "#/stocks", ".balance.nado");
assert.equal(await page.$$eval(".balance.nado:not(.carry) li", (x) => x.length), 15);
await shot(page, "12p-nado-stocks");
console.log("nado: bundle, stock and list ok");

// Protect: plan it, sign it, stop it, take the dollars back. A stand-in Nado checks each signature.
const rpc = (method, params) => fetch("http://127.0.0.1:8545", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());
for (const [at, what] of [["0x60F50F902b2E91aef7D6c700Eb22599e297fa86F", "StandInMoney"], ["0x698D87105274292B5673367DEC81874Ce3633Ac2", "StandInEndpoint"]]) await rpc("anvil_setCode", [at, JSON.parse(readFileSync(`out/NadoStandIn.sol/${what}.json`)).deployedBytecode.object]);
await go(page, "#/protect", ".guard");
await page.waitForSelector("#g-year .chart");
await page.waitForFunction(() => document.querySelector("[data-guard=go]:not([disabled])"), { timeout: 20000 });
assert.match(await text(page, "#g-plan"), /Short on Nado\$[\d,.]+ of the Nasdaq 100/);
await shot(page, "12q-protect");
const slide = (id, v) => page.evaluate((i, x) => { const e = document.querySelector("#g-" + i); e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, id, v);
await slide("move", 30);
assert.match(await text(page, "#g-move-out"), /closed the short|costs you/);
await slide("share", 10);
await slide("move", -20);
await slide("share", 100);
await click(page, "[data-guard=go]");
await okToast(page);
await page.waitForSelector("#running .pockets li");
await settled();
await shot(page, "12r-protected");
assert.match(await text(page, ".guard"), /Protected/);
await click(page, "[data-guard=stop]");
await page.waitForFunction(() => /Stopped/.test(document.querySelector(".toast.ok")?.textContent) && !document.querySelector(".pockets"), { timeout: 20000 });
await page.waitForFunction(() => document.querySelector("[data-guard=out]:not([disabled])"), { timeout: 20000 });
await click(page, "[data-guard=out]");
await page.waitForFunction(() => /On the way/.test(document.querySelector(".toast.ok")?.textContent), { timeout: 20000 });
await page.waitForFunction(() => !document.querySelector("#running"), { timeout: 20000 });
await click(page, "[data-guard='way:each']");
assert.match(await text(page, "#g-plan"), /across 7 stocks/);
await click(page, "[data-guard=go]");
await page.waitForFunction(() => document.querySelectorAll("#running .pockets li").length === 7, { timeout: 40000 });
await settled();
await shot(page, "12s-protected-each");
await click(page, "[data-guard=stop]");
await page.waitForFunction(() => !document.querySelector(".pockets"), { timeout: 40000 });
await settled();
console.log("protect: plan, sign, stop, take back; one short and seven");
await go(page, "#/i/sMAG7", ".months");
await shot(page, "12t-index-deep");
await go(page, "#/s/NVDA", ".months");
await shot(page, "12u-stock-deep");

// The Agents page: ask, follow the link, sign
await settled();
await go(page, "#/agents", ".talk .asks button");
await page.waitForSelector(".talk .him .btn", { timeout: 20000 }); // one question is answered on arrival
await page.waitForFunction(() => document.querySelector(".reply .out").textContent.length > 200, { timeout: 20000 });
await shot(page, "12i-agents");
for (let i = 1; i < 6; i++) {
  await click(page, `[data-ask='${i}']`);
  await page.waitForSelector(".talk div.him", { timeout: 20000 });
  if (i > 3) await shot(page, `12i-ask-${i}`, false);
}
const answers = [];
for (let i = 0; i < 17; i++) {
  await click(page, `[data-tool='${i}']`);
  await page.waitForFunction(() => document.querySelector(".reply .out").textContent !== "…", { timeout: 20000 });
  answers.push(await text(page, ".reply .out"));
}
console.log("tools shown:", answers.map((a) => (a.startsWith("{") ? "ok" : a)).join(" | "));
assert.ok(answers.filter((a) => a.startsWith("{")).length >= 13, "most tools answer with their sample");
await click(page, "[data-ask='0']");
await page.waitForFunction(() => document.querySelector(".talk .did").textContent.startsWith("Used") && document.querySelector(".talk .him .btn"), { timeout: 20000 });
assert.match(await text(page, ".talk"), /NVDA 40%, AVGO 15%/);
await shot(page, "12j-agents-asked");
await click(page, ".talk .him .btn");
await page.waitForFunction(() => location.hash === "#/make" && document.querySelectorAll(".mix li").length === 5);
assert.match(await text(page, ".asked"), /Make a bundle of 5 stocks and put 200 tUSD in/);
assert.equal(await page.$eval("#mk-name", (el) => el.value), "My Chips");
await new Promise((r) => setTimeout(r, 2500));
await shot(page, "12k-handed-over");
await click(page, "[data-mkform] #mk-go .btn");
await okToast(page);
await page.waitForFunction(() => /^#\/i\/CHIP/.test(location.hash), { timeout: 20000 });
assert.equal(await page.$(".asked"), null, "the note goes once it is done");
await settled();
await page.evaluate(() => (location.hash = "#/do/deposit?symbol=sMAG7&amount=75"));
await page.waitForFunction(() => location.hash === "#/i/sMAG7" && document.querySelector("#amt")?.value === "75");
await click(page, "#go");
await okToast(page);
for (const [bad, home] of [["#/do/deposit?symbol=<img src=x>&amount=1", true], ["#/do/deposit?symbol=sMAG7&amount=-5", true], ["#/do/steal?to=0x1", true]]) {
  await page.evaluate((h) => (location.hash = h), bad);
  await page.waitForFunction(() => location.hash === "#/" && document.querySelector(".hero") && !document.querySelector(".asked"));
}
// a link opened cold, and Earn's forms
await page.evaluate(() => (location.hash = "#/do/borrow?symbol=sMAG7&lock=20&percent=25"));
await page.waitForFunction(() => location.hash === "#/earn" && document.querySelector("#lock-amt")?.value === "20" && document.querySelector("#loan-pct")?.value === "25");
await page.evaluate(() => (location.hash = "#/do/lend?amount=40"));
await page.waitForFunction(() => document.querySelector("#lend-amt")?.value === "40");
await page.evaluate(() => { history.replaceState(null, "", "#/do/withdraw?symbol=CHIPS&amount=10.5&as=stocks"); location.reload(); });
await page.waitForFunction(() => location.hash === "#/i/CHIPS" && document.querySelector("#amt")?.value === "10.5" && document.querySelector("[name=mode][value=kind]")?.checked, { timeout: 20000 });
assert.equal(await page.$(".coupon a[href='#/earn']"), null, "no offer to borrow against a bundle someone made");
await page.waitForFunction(() => /^0x/.test(document.querySelector("#connect").textContent));
console.log("agents: ask, review link, sign ok");

await go(page, "#/portfolio", ".purse");
assert.match(await text(page, "#view"), /Chip Kings & Co/);
assert.match(await text(page, "#view"), /Stock tokens/);
await shot(page, "13-portfolio");
await go(page, "#/ledger", ".chips");
await page.waitForFunction(() => document.querySelectorAll(".kind").length >= 3, { timeout: 20000 });
await click(page, "[data-filter=Redeemed]");
assert.equal(await page.$$eval(".kind", (els) => els.every((e) => e.textContent === "Withdrawal")), true);
await click(page, "[data-filter=all]");
await shot(page, "14-ledger");
await page.close();

// ---- phone
page = await open(390, 844, true);
await page.waitForFunction(() => document.querySelector("#connect").textContent.includes("…"));
await page.waitForSelector(".pick .spark");
await shot(page, "15-home-phone");
await go(page, "#/i/sCRYPTO", "#trade");
await shot(page, "16-index-phone");
await click(page, "[data-pane=performance]");
await page.waitForSelector(".chart");
await shot(page, "17-performance-phone", false);
await go(page, "#/s/COIN", ".chart");
await shot(page, "18-stock-phone");
await go(page, "#/make", "#mk-tiles .tile");
await click(page, "[data-mk='start:3']");
await new Promise((r) => setTimeout(r, 3000));
await shot(page, "19-make-phone");
await go(page, "#/i/BIGTWENT", "#trade");
await new Promise((r) => setTimeout(r, 3000));
await shot(page, "20-made-phone");
await go(page, "#/protect", ".guard");
await page.waitForSelector("#g-year .chart");
await shot(page, "25-protect-phone");
assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "protect page is too wide");
await go(page, "#/i/sMAG7", ".balance.nado");
await shot(page, "23-nado-phone");
assert.deepEqual(await page.$$eval(".main .card", (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length), 0, "a card runs off the phone");
await go(page, "#/stocks", ".balance.nado");
await shot(page, "24-nado-stocks-phone");
await go(page, "#/agents", ".talk");
await click(page, "[data-ask='1']");
await page.waitForSelector(".talk div.him", { timeout: 20000 });
await shot(page, "21-agents-phone");
const wideAgents = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
assert.ok(wideAgents <= 0, `agents page is ${wideAgents}px too wide`);
await page.evaluate(() => (location.hash = "#/do/make?name=Phone+Mix&symbol=PHONE&stocks=V:50,MA:50&amount=20"));
await page.waitForSelector(".asked");
await new Promise((r) => setTimeout(r, 2500));
await shot(page, "22-handed-phone");
const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
assert.ok(wide <= 0, `page is ${wide}px wider than the phone screen`);
await page.close();

await browser.close();
assert.deepEqual(errors, [], "no console errors");
console.log("browser test passed; screenshots in", OUT);
