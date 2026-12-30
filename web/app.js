// Sheaf: start-up, wallet, data loading, and every click and keystroke.
import { createPublicClient, createWalletClient, http, custom, formatUnits, parseAbi } from "./vendor.js";
import { readStatic, readPrices, readVault, readWallet, readActivity, getTestUsd, deposit, redeem, redeemInKind, rebalance, readEarn, readEarnBefore, readMadeList, findMade } from "./lib.js";
import {
  state, params, chain, chainId, explorer, $, esc, route, blankForm, num, short, title, txLink,
  parseAmount, explain, toast, bySymbol,
} from "./core.js";
import { VIEWS, pageTitle, quoteHtml, rodsOf, specOut, flatStage } from "./views.js";
import { machineOut, tmLabels } from "./home.js";
import { earnInput, earnClick, earnSubmit } from "./earn.js";
import { makeInput, makeClick, makeSubmit, draft } from "./make.js";
import { agentAsk, agentTool, agentsStart } from "./agents.js";
import { loadHedge, guardInput, guardClick } from "./protect.js";
import { takeHandoff, askedNote } from "./handoff.js";
import { hangCord } from "./cord.js";
import { bindCharts } from "./charts.js";

const view = $("#view");
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------- light and dark
const isLight = () => root.dataset.theme === "light";
function paintTheme() {
  $("#cord").setAttribute("aria-checked", String(isLight()));
  $('meta[name="theme-color"]').content = isLight() ? "#F4F4F7" : "#0B0A12";
  stage?.theme(isLight());
}
/** Light pours out of the bulb at x, y; going dark, it drains back into it. */
function flipTheme(x, y) {
  const next = isLight() ? "dark" : "light";
  const flip = () => {
    root.dataset.theme = next;
    try { localStorage.setItem("sheaf-theme", next); } catch {}
    paintTheme();
  };
  if (!document.startViewTransition || calm) return flip();
  root.dataset.flip = next;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 40;
  const small = `circle(0px at ${x}px ${y}px)`, full = `circle(${far}px at ${x}px ${y}px)`;
  const t = document.startViewTransition(flip);
  t.ready.then(() => root.animate({ clipPath: next === "light" ? [small, full] : [full, small] },
    { duration: 1000, easing: "cubic-bezier(.6,.02,.2,1)", fill: "both", pseudoElement: next === "light" ? "::view-transition-new(root)" : "::view-transition-old(root)" })).catch(() => {});
  t.finished.finally(() => delete root.dataset.flip);
}

// ----------------------------------------------------------- the live bundle
let stage = null;
import("./stage.js").then((m) => { stage = m.createStage(); stage.theme(isLight()); syncStage(); }).catch(() => { stage = flatStage(); syncStage(); });
/** Puts the 3D bundle into whichever page has a place for it, showing that page's index. */
function syncStage() {
  const slot = $(".stage-slot"), v = route().name === "make" ? draft() : currentVault() ?? state.vaults[state.ui.specIdx];
  if (!stage || !slot || !v) return;
  const f = state.form;
  stage.set(rodsOf(v), route().name === "index" ? f.tab === "withdraw" && f.mode === "kind" : route().name === "home" && !!state.ui.loose);
  if (stage.el.parentElement !== slot) { slot.replaceChildren(stage.el); stage.resize(); }
}
hangCord($("#cord"), flipTheme);
paintTheme();
$("#skip").onclick = (ev) => { ev.preventDefault(); view.focus(); };

// ----------------------------------------------------------------- rendering
function renderChrome() {
  const r = route();
  document.querySelectorAll("[data-r]").forEach((a) => (a.dataset.r === r.nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  $("#net").textContent = chain?.name ?? "Unknown network";
  $("#connect").textContent = state.user ? short(state.user) : "Connect wallet";
}
let lastHtml = "", waiting = false;
/** True while someone is typing in the page: a redraw then would close a phone's keyboard. */
const typing = () => view.contains(document.activeElement) && document.activeElement.matches("input:not([type=range]):not([type=radio])");
view.addEventListener("focusout", () => setTimeout(() => { if (waiting && !typing()) render(); }, 350));
/** `quiet` marks a redraw nobody asked for, such as new prices. It waits until typing stops. */
function render(quiet) {
  renderChrome();
  if (!state.dep || !state.vaults.length) return;
  if (quiet === true && typing()) { waiting = true; return; }
  waiting = false;
  const r = route();
  document.title = pageTitle(r);
  const html = askedNote() + VIEWS[r.name](r);
  if (html !== lastHtml && !view.querySelector("input[type=range]:active")) { // never pull a slider out from under a finger
    const focusId = document.activeElement?.id, caret = document.activeElement?.selectionStart;
    const open = [...view.querySelectorAll("details[open]")].map((d) => d.id);
    const slid = [...view.querySelectorAll(".asks .row,.tool-list,.reply .out")].map((x) => [x.scrollLeft, x.scrollTop]);
    view.innerHTML = lastHtml = html;
    if (slid.length) view.querySelectorAll(".asks .row,.tool-list,.reply .out").forEach((x, i) => { [x.scrollLeft, x.scrollTop] = slid[i] ?? [0, 0]; });
    for (const id of open) document.getElementById(id)?.setAttribute("open", "");
    const el = focusId && view.querySelector("#" + CSS.escape(focusId));
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(caret, caret); } catch {} }
    if ($("#strip")) $("#strip").style.animationDelay = `-${(performance.now() / 1000) % (state.prices.length * 5)}s`; // keeps rolling across redraws
  }
  document.body.dataset.page = r.name;
  updateQuote();
  updateSpec();
  syncStage();
  if (r.name === "agents") agentsStart(render);
}
function currentVault() {
  const r = route();
  return r.name === "index" ? bySymbol(r.arg) : null;
}
function updateQuote() {
  const v = currentVault(), q = $("#quote");
  if (v && q) q.innerHTML = quoteHtml(v);
}
function updateSpec() {
  const el = $("#spec-out");
  if (el) el.innerHTML = specOut();
}
function setMsg(text, err = false) {
  state.form.msg = text; state.form.err = err;
  const el = $("#msg");
  if (el) { el.textContent = text; el.className = "msg" + (err ? " err" : ""); }
}

/** A link that fills in a form: fill it, then show the page it belongs to. */
function handoff() {
  const to = takeHandoff(location.hash);
  if (to) history.replaceState(null, "", location.pathname + location.search + to);
  return !!to;
}
window.addEventListener("hashchange", () => {
  if (!state.dep) return; // still starting: start() reads the address itself
  state.form = blankForm();
  if (!handoff() && state.asked?.hash !== location.hash) state.asked = null;
  const r = route();
  if (state.carry) { state.form.amount = state.carry; state.carry = null; }
  state.ui.pane = "holdings";
  scrollTo(0, 0);
  render();
  view.focus({ preventScroll: true });
  loadMade();
  if (r.name === "ledger" || currentVault()?.maker) loadActivity(true);
  if (r.name === "proof") loadProof();
  if (r.name === "protect") loadHedge(render);
});

// ------------------------------------------------------------------- actions
async function act(pending, fn, done) {
  if (state.busy) return;
  state.busy = true;
  setMsg("");
  toast(esc(pending), "", true);
  render();
  try {
    const hash = await fn((step) => toast(esc(step), "", true));
    await Promise.all([refresh(), loadMade(true)]);
    if (state.after) { location.hash = state.after; state.after = null; }
    state.asked = null;
    toast(`${esc(done)} ${hash ? txLink(hash) : ""}`, "ok");
    stage?.pulse();
    loadActivity(true);
    if (explorer) setTimeout(() => loadActivity(true), 6000); // the explorer is a few seconds behind
  } catch (e) {
    toast(esc(explain(e)), "err");
  } finally {
    state.busy = false;
    render();
  }
}

view.addEventListener("input", (ev) => {
  if (ev.target.dataset.gin) return guardInput(ev.target);
  if (ev.target.dataset.ein != null) return earnInput(ev.target);
  if (ev.target.dataset.mkin != null) return makeInput(ev.target);
  if (ev.target.id === "amt") { state.form.amount = ev.target.value; setMsg(""); updateQuote(); }
  if (ev.target.type === "range") {
    state.ui[ev.target.id === "tm-amt" ? "tmAmt" : "tmBack"] = ev.target.value;
    [$("#tm-a").textContent, $("#tm-b").textContent] = tmLabels();
    $("#tm-out").innerHTML = machineOut();
  }
  if (ev.target.id === "spec-amt") { state.ui.spec = ev.target.value; updateSpec(); }
});
view.addEventListener("change", (ev) => {
  if (ev.target.name === "mode") { state.form.mode = ev.target.value; updateQuote(); syncStage(); }
  });
async function copyFrom(t) {
  const say = $("[data-say]", t) ?? t, was = say.textContent, text = t.dataset.copy;
  if (was === "Copied") return;
  let ok = (await navigator.clipboard?.writeText(text).then(() => true, () => false)) ?? false;
  if (!ok) { // some in-app browsers refuse that, so try the old way
    const box = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    box.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(box); box.select(); box.setSelectionRange(0, text.length);
    try { ok = document.execCommand("copy"); } catch { /* shown below instead */ }
    box.remove();
  }
  if (!ok) return toast(text);
  say.textContent = "Copied";
  setTimeout(() => (say.textContent = was), 1500);
}
$("#ca").addEventListener("click", (ev) => { const t = ev.target.closest("[data-copy]"); if (t) copyFrom(t); });
view.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-tab],[data-do],[data-copy],[data-pane],[data-range],[data-filter],[data-spec],[data-loose],[data-carry],[data-watch],[data-step],[data-code],[data-earn],[data-mk],[data-ask],[data-tool],[data-app],[data-guard]");
  if (!t) return;
  const d = t.dataset, v = currentVault();
  if (d.tab) { state.form = { ...blankForm(), tab: d.tab }; render(); $("#amt")?.focus(); return; }
  if (d.ask) return agentAsk(Number(d.ask), render);
  if (d.guard) return guardClick(d.guard, act, render);
  if (d.tool) return agentTool(Number(d.tool), render);
  if (d.app) { state.ui.app = Number(d.app); render(); return; }
  if (d.mk) return makeClick(d.mk, render, () => loadMade(true));
  if (d.earn) return earnClick(d.earn, t, act, render);
  if (d.pane) { state.ui.pane = d.pane; render(); return; }
  if (d.range) { state.ui.range = d.range; render(); return; }
  if (d.filter) { state.ui.filter = d.filter; render(); return; }
  if (d.spec) { state.ui.specIdx = Number(d.spec); render(); return; }
  if (d.step) { state.ui.step = Number(d.step); render(); return; }
  if (d.code) { state.ui.code = Number(d.code); render(); return; }
  if (d.loose != null) { state.ui.loose = !state.ui.loose; render(); return; }
  if (d.carry != null) { const a = parseAmount(state.ui.spec, 6); state.carry = a == null ? null : formatUnits(a, 6); return; }
  if (d.copy) return void copyFrom(t);
  if (d.watch) {
    window.ethereum?.request({ method: "wallet_watchAsset", params: { type: "ERC20", options: { address: d.watch, symbol: d.symbol, decimals: 18 } } })
      .then((ok) => ok && toast(`${esc(d.symbol)} added to your wallet.`, "ok"))
      .catch((e) => toast(esc(explain(e)), "err"));
    return;
  }
  if (d.do === "connect") return connect();
  if (d.do === "plug") return $("#plug")?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  if (d.do === "spot") return $(state.asked?.spot || "#view")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  if (d.do === "unask") { state.asked = null; state.form = blankForm(); state.ui.make = state.ui.lend = state.ui.loan = undefined; render(); return; }
  if (d.do === "older") return loadActivity(false, true);
  if (d.do === "drip") return act("Sending 10,000 test dollars…", () => getTestUsd(state.pub, state.wallet, state.dep), "10,000 tUSD added to your wallet.");
  if (d.do === "max" && v) {
    state.form.amount = state.form.tab === "deposit" ? formatUnits(state.purse?.usd ?? 0n, 6) : formatUnits(v.userShares, 18);
    $("#amt").value = state.form.amount; setMsg(""); updateQuote(); return;
  }
  if (d.do === "rebalance" && v) return act(`Rebalancing ${title(v)}…`, () => rebalance(state.pub, state.wallet, v), `${title(v)} is back on its target weights.`);
});
view.addEventListener("submit", (ev) => {
  ev.preventDefault();
  if (ev.target.dataset.mkform != null) return state.user ? makeSubmit(act) : connect();
  if (ev.target.dataset.eform) return state.user ? earnSubmit(ev.target.dataset.eform, act) : connect();
  if (ev.target.id !== "trade") return;
  const v = currentVault(), f = state.form;
  if (!state.user) return connect();
  const dep = f.tab === "deposit";
  const amount = parseAmount(f.amount, dep ? 6 : 18);
  if (amount == null) { setMsg("Enter an amount greater than zero.", true); $("#amt").focus(); return; }
  const sp = state.fixed.spreadBps;
  const shown = Number(f.amount.replace(/,/g, "")).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const clear = (h) => { state.form.amount = ""; return h; };
  if (dep) {
    if (state.purse && amount > state.purse.usd) return setMsg(`You have ${num(state.purse.usd, 6)} tUSD. Get more in Portfolio.`, true);
    if (v.supply === 0n && amount <= 1_010_000n) return setMsg("The first deposit into an index must be more than $1.", true);
    return act(`Depositing ${shown} tUSD…`, (step) => deposit(state.pub, state.wallet, state.dep, v, amount, sp, step).then(clear), `Deposited ${shown} tUSD into ${title(v)}.`);
  }
  if (amount > v.userShares) return setMsg(`You hold ${num(v.userShares, 18, 4)} ${v.symbol}.`, true);
  const kind = f.mode === "kind";
  act(`Withdrawing ${shown} ${v.symbol}…`,
    (step) => (kind ? redeemInKind(state.pub, state.wallet, v, amount, step) : redeem(state.pub, state.wallet, v, amount, sp, step)).then(clear),
    kind ? `Withdrew ${shown} ${v.symbol} as stock tokens.` : `Withdrew ${shown} ${v.symbol} to test dollars.`);
});

// -------------------------------------------------------------------- wallet
/** Start over, keeping whatever a link filled in. */
function again() {
  if (state.asked) history.replaceState(null, "", location.pathname + location.search + state.asked.link);
  location.reload();
}
async function connect(silent = false) {
  const eth = window.ethereum;
  if (!eth) {
    if (!silent) toast("No wallet found. Open this page inside a wallet app’s browser (MetaMask, Rabby, Rainbow) or install a wallet extension.", "err");
    return;
  }
  try {
    const accounts = await eth.request({ method: silent ? "eth_accounts" : "eth_requestAccounts" });
    if (!accounts?.length) return;
    const hex = "0x" + chainId.toString(16);
    const current = await eth.request({ method: "eth_chainId" });
    if (Number(current) !== chainId) {
      if (silent) return;
      try {
        await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
      } catch (e) {
        if (e.code !== 4902 && !/Unrecognized|not been added/i.test(e.message ?? "")) throw e;
        await eth.request({
          method: "wallet_addEthereumChain",
          params: [{ chainId: hex, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls.default.http, blockExplorerUrls: explorer ? [explorer] : [] }],
        });
      }
    }
    state.user = accounts[0];
    state.wallet = createWalletClient({ account: accounts[0], chain, transport: custom(eth) });
    eth.on?.("accountsChanged", again);
    eth.on?.("chainChanged", again);
    await Promise.all([refresh(), loadMade(true)]);
    if (route().name === "protect") loadHedge(render);
  } catch (e) {
    if (!silent) toast(esc(explain(e)), "err");
  }
}
$("#connect").onclick = () => (state.user ? (location.hash = "#/portfolio") : connect());

// ---------------------------------------------------------------------- data
async function refresh() {
  const { dep, pub, user } = state;
  const [vaults, prices, purse] = await Promise.all([
    Promise.all(dep.vaults.map((a) => readVault(pub, dep, a, user))),
    readPrices(pub, dep),
    user ? readWallet(pub, dep, user) : null,
  ]);
  const [earn, earnBefore] = dep.earn ? await Promise.all([readEarn(pub, dep, vaults, user).catch(() => state.earn), readEarnBefore(pub, dep, vaults, user).catch(() => state.earnBefore)]) : [null, []];
  Object.assign(state, { vaults, prices, purse, earn, earnBefore });
  $("#net").classList.remove("off");
  render(true);
}
/** Bundles people made. Read again only where they are on show, or when `force` says so. */
let madeAsk = 0;
async function loadMade(force = false) {
  const { dep, pub, user } = state, r = route();
  if (!dep?.factory) return;
  const own = r.name === "index" && !state.vaults.some((v) => v.symbol === r.arg);
  if (!force && state.made && !own && !["make", "portfolio", "home"].includes(r.name)) return;
  const ask = ++madeAsk;
  try {
    const made = await readMadeList(pub, dep, user, state.ui.make?.shown ?? 12);
    if (own && !made.list.some((v) => v.symbol === r.arg)) {
      const one = await findMade(pub, dep, r.arg, user);
      if (one) made.list.push(one); else state.missing = r.arg;
    }
    if (ask !== madeAsk) return; // a newer read is on its way
    const first = !state.made && currentVault()?.maker === undefined;
    state.made = made;
    if (first && currentVault()?.maker) loadActivity(true);
  } catch { if (own && !bySymbol(r.arg)) state.missing = r.arg; }
  if (!state.busy) render(true);
}
async function loadActivity(fresh = false, older = false) {
  const a = state.activity ?? { events: [], older: undefined };
  if (a.loading) return;
  state.activity = { ...a, loading: true, error: null };
  if (!fresh) render();
  try {
    const v = currentVault(), extra = v?.maker ? [v.address] : route().name === "ledger" ? (state.made?.list ?? []).slice(0, 8).map((x) => x.address) : [];
    const res = await readActivity(state.pub, { ...state.dep, vaults: [...state.dep.vaults, ...extra] }, older && a.older != null ? a.older : undefined);
    const more = typeof res.older === "bigint" || typeof a.older === "bigint" ? [...a.events, ...res.events] : res.events;
    state.activity = older ? { events: more, older: res.older, loading: false, paged: true } : { events: res.events, older: res.older, loading: false };
  } catch (e) {
    state.activity = { ...a, loading: false, error: explain(e) };
  }
  if (!state.busy) render(true);
}
/** A year of real daily closing prices, for the charts and the day changes. */
async function loadHistory() {
  try {
    const res = await fetch("/api/history");
    const json = res.ok ? await res.json() : null;
    if (!json?.dates?.length) throw new Error("no history");
    state.hist = json;
  } catch {
    state.hist = state.hist?.dates ? state.hist : { error: true };
  }
  if (!state.busy) render(true);
}
const PROOF = parseAbi([
  "function keeper() view returns (address)", "function owner() view returns (address)", "function treasury() view returns (address)",
  "function MAX_REBALANCE_LOSS_BPS() view returns (uint256)", "function MAX_FEE_BPS() view returns (uint256)",
]);
/** Who holds which key, and the limits written into the contracts. */
async function loadProof() {
  const { pub, dep } = state;
  try {
    const read = (address, functionName) => pub.readContract({ address, abi: PROOF, functionName });
    const [keeper, owner, treasury, maxLoss, maxFee] = await Promise.all([
      read(dep.oracle, "keeper"), read(dep.oracle, "owner"), read(dep.vaults[0], "treasury"),
      read(dep.vaults[0], "MAX_REBALANCE_LOSS_BPS"), read(dep.vaults[0], "MAX_FEE_BPS"),
    ]);
    state.proof = { keeper, owner, treasury, maxLossBps: Number(maxLoss), maxFeeBps: Number(maxFee), keeperEth: await pub.getBalance({ address: keeper }) };
    if (!state.busy) render(true);
  } catch {}
}

/** What Nado says our stocks are worth. The site works the same without it. */
async function loadNado() {
  if (document.hidden) return;
  try {
    const res = await fetch("/api/nado"), json = res.ok ? await res.json() : null;
    if (!json?.stocks) return;
    state.nado = json;
    if (!state.busy) render(true);
  } catch {}
}

async function loadNadoHours() {
  try {
    const res = await fetch("/api/nado?hours"), json = res.ok ? await res.json() : null;
    if (json?.times?.length) { state.nadoHours = json; if (!state.busy) render(true); }
  } catch {}
}
/** Ask the hosted agent to refresh prices and rebalance. It rate-limits itself. */
async function pokeAgent() {
  if (chainId !== 763373 || document.hidden) return;
  try {
    const res = await fetch("/api/agent");
    const out = await res.json();
    if (out.pushed || out.rebalanced?.length) { await refresh(); loadMade(); loadActivity(true); }
  } catch {}
}

async function start() {
  renderChrome();
  bindCharts();
  if (!chain) { view.innerHTML = `<div class="blank">Unknown chain ${esc(chainId)}.</div>`; return; }
  try {
    const res = await fetch(`./deployments.${chainId}.json`, { cache: "no-store" });
    if (!res.ok) throw new Error("missing");
    state.dep = await res.json();
  } catch {
    $("#net").classList.add("off");
    view.innerHTML = `<div class="page-head"><h1>Not deployed yet</h1><p>The index contracts are not on ${esc(chain.name)} yet. Run the deploy script, add <code>deployments.${chainId}.json</code> to this site, and reload.</p></div>`;
    return;
  }
  state.pub = createPublicClient({ chain, transport: http(params.get("rpc") ?? undefined), batch: { multicall: { batchSize: 8192 } } });
  try {
    handoff();
    state.fixed = await readStatic(state.pub, state.dep);
    await refresh();
  } catch (e) {
    $("#net").classList.add("off");
    view.innerHTML = `<div class="page-head"><h1>Cannot reach ${esc(chain.name)}</h1><p>${esc(explain(e))}</p><p><button class="btn" onclick="location.reload()">Try again</button></p></div>`;
    return;
  }
  loadMade();
  connect(true);
  loadHistory();
  loadNado();
  loadNadoHours();
  if (route().name === "protect") loadHedge(render);
  loadProof();
  loadActivity(true);
  pokeAgent();
  state.pub.getBlock({ blockNumber: BigInt(state.dep.deployBlock ?? 0) }).then((b) => { state.launch = Number(b.timestamp); render(true); }).catch(() => {});
  setInterval(pokeAgent, 5 * 60 * 1000);
  setInterval(() => { if (!state.busy && route().name === "protect") loadHedge(render); }, 15000);
  setInterval(loadNadoHours, 20 * 60 * 1000);
  setInterval(loadNado, 60 * 1000);
  setInterval(loadHistory, 30 * 60 * 1000);
  setInterval(() => { if (!state.busy && !document.hidden) { refresh().catch(() => $("#net").classList.add("off")); loadMade(); } }, 15000);
  setInterval(() => { if (!state.busy && !document.hidden && !state.activity?.paged) loadActivity(true); }, 60000);
}
start();
