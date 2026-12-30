// The Protect page: a short on Nado's testnet beside a bundle you keep.
import { state, $, esc, num, usd, pct, signed, tone, ago, count, plural, everyVault, addrLink, toast } from "./core.js";
import { stats, lineChart } from "./charts.js";
import { row, name, vhref, past } from "./views.js";
import { faqHtml } from "./docs.js";
import { logo } from "./logos.js";
import * as H from "./hedge.js";

const EXAMPLE = 1000;
const LOOSE = 0.35; // below this, a bundle moves so differently from the Nasdaq 100 that a short on it protects nothing
const G = () => (state.ui.guard ??= { of: null, share: 50, room: 20, way: "qqq", move: -10 });
const mk = () => state.hedge?.markets ?? null;
const mine = () => (state.user ? state.onNado : null);
const byId = (id) => Object.entries(mk() ?? {}).find(([, m]) => m.id === id);
const label = (t) => (t === "QQQ" ? "Nasdaq 100" : t);
const face = (t) => (t === "QQQ" ? `<i class="logo mini hundred" aria-hidden="true">100</i>` : logo(t, "mini"));
const head = (h, p = "") => `<header class="sec-head"><div><h2>${h}</h2>${p ? `<p class="mute">${p}</p>` : ""}</div></header>`;
const post = async (body) => {
  const res = await fetch("/api/hedge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), out = await res.json().catch(() => null);
  if (!out?.ok) throw new Error(out?.error ?? "Nado did not answer. Try again.");
  return out;
};

// -------------------------------------------------------------------- data
export async function loadHedge(render) {
  if (document.hidden) return;
  const get = (q) => fetch("/api/hedge" + q).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const who = state.user;
  const [m, own, purse] = await Promise.all([get(""), who ? get("?wallet=" + who) : null, who ? H.testDollars(state.pub, who).catch(() => null) : null]);
  if (m?.markets) state.hedge = m;
  if (own?.free != null && state.user === who) state.onNado = { ...own, purse: purse ?? 0n };
  if (!state.busy) render(true);
}
const list = () => [...state.vaults, ...everyVault().filter((v) => v.maker && v.userShares > 0n)];
const chosen = () => list().find((v) => v.address === G().of) ?? list().find((v) => v.userShares > 0n) ?? state.vaults[0];
const held = (v) => Number(v.userValue ?? 0n) / 1e18;

// ------------------------------------------------------------------- the plan
/** The bundle's past year beside the Nasdaq 100's, on the same days. */
export function against(v) {
  const b = past(v, "1y"), raw = state.hist?.closes?.QQQ;
  if (!b || !raw) return null;
  let last = raw.find((x) => x > 0);
  const q = raw.map((x) => (last = x > 0 ? x : last)).slice(-b.nav.length);
  return q.length === b.nav.length && last ? { b, q, ...H.follow(b.nav, q) } : null;
}
export function planFor(v) {
  const g = G(), all = mk(), fit = against(v), own = held(v), base = own || EXAMPLE, cover = (base * g.share) / 100, room = g.room / 100;
  if (!all) return null;
  const listed = v.components.filter((c) => all[c.ticker]?.live), part = listed.reduce((s, c) => s + c.currentBps, 0) / 10000;
  const beta = fit?.beta ?? 1, apart = g.way === "qqq" && !!fit && fit.fit < LOOSE;
  const want = g.way === "qqq" ? (all.QQQ?.live && !apart ? [["QQQ", cover * beta]] : []) : listed.map((c) => [c.ticker, (cover * c.currentBps) / 10000]);
  const shorts = want.map(([t, d]) => ({ t, want: d, ...(d > 0 ? H.shortOf(all[t], d, room) : null) })), small = shorts.filter((s) => !s.size), ok = shorts.filter((s) => s.size);
  const sum = (k) => ok.reduce((s, x) => s + x[k], 0), have = mine(), free = have ? H.from18(have.free) : 0;
  const waiting = ok.filter((s) => !have?.shorts.some((x) => x.id === s.market.id)), margin = waiting.reduce((s, x) => s + x.margin, 0);
  const needed = waiting.length ? margin + waiting.reduce((s, x) => s + x.fee, 0) * 2 + 1.05 : 0; // room for both fees, and for Nado's $1 to take dollars out
  const stray = (have?.shorts ?? []).filter((x) => !ok.some((s) => s.market.id === x.id));
  const least = shorts.length ? Math.ceil(Math.max(...want.map(([t, d]) => (all[t].min * 1.02 * base) / d)) * (g.share / 100)) : null;
  return { v, g, fit, apart, own, base, cover, beta, listed, part, shorts, ok, small, waiting, stray, dollars: sum("dollars"), margin: sum("margin"), fee: sum("fee"), perDay: ok.reduce((s, x) => s + x.dollars * x.market.funding, 0), needed, add: needed > free ? Math.max(5, Math.ceil(needed - free)) : 0, least };
}
/** What each side does when the bundle moves by `m`. A short can lose the dollars set aside for it, and no more. */
function result(p, m) {
  const bundle = p.base * m;
  let short = 0, shut = 0;
  for (const s of p.ok) {
    const move = s.t === "QQQ" ? m / p.beta : m, gain = -s.dollars * move;
    if (H.roomLeft(s.margin, s.dollars, s.market) <= move) { short -= s.margin; shut++; } else short += gain;
  }
  return { bundle, short, both: bundle + short, shut };
}

// -------------------------------------------------------------- the live parts
const cash = (n) => (Math.abs(n) < 0.005 ? "$0.00" : (n > 0 ? "+" : "−") + usd(Math.abs(n)));
export function moveOut() {
  const p = planFor(chosen());
  if (!p) return `<div class="empty">Reading Nado’s markets…</div>`;
  const m = G().move / 100, r = result(p, m), most = Math.max(...[-0.4, 0.4, m].flatMap((x) => { const y = result(p, x); return [y.bundle, y.short, y.both].map(Math.abs); }), 1);
  const bar = (t, n, main) => `<li class="${main ? "main" : ""}"><b>${t}</b><i><u class="${tone(n / p.base)}" style="${n < 0 ? "right" : "left"}:50%;width:${Math.max(0.6, (Math.abs(n) / most) * 50).toFixed(1)}%"></u></i><span class="${tone(n / p.base)}">${cash(n)}</span></li>`;
  const kept = !p.ok.length ? "With no short beside it, the bundle moves on its own." : r.bundle < 0 && r.short > 0 ? `The short covers ${Math.min(100, (r.short / -r.bundle) * 100).toFixed(0)}% of the fall.` : r.shut ? `Prices rose past your room, so Nado closed the short. You lose what was set aside, and the bundle keeps its gain.` : r.bundle > 0 ? `Protection costs you ${usd(Math.max(0, -r.short))} of the gain.` : "Nothing moves, nothing changes.";
  return `<ul class="balance seesaw">${bar(esc(name(p.v)), r.bundle)}${bar("The short", r.short)}${bar("Together", r.both, true)}</ul><p class="says" aria-live="polite">${kept}</p>`;
}
/** The same sums at a few set points, so nothing has to be dragged to be seen. */
export function ladderOut() {
  const p = planFor(chosen());
  if (!p) return "";
  return `<table class="ladder"><thead><tr><th>Bundle</th><th class="num">Alone</th><th class="num">The short</th><th class="num">Together</th></tr></thead><tbody>${[-0.3, -0.2, -0.1, 0.1, 0.2, 0.3].map((m) => { const r = result(p, m); return `<tr><td>${signed(m, 0)}</td>${[r.bundle, r.short, r.both].map((n) => `<td class="num ${tone(n / p.base)}">${(n < -0.5 ? "−" : n > 0.5 ? "+" : "") + usd(Math.abs(n), 0)}</td>`).join("")}</tr>`; }).join("")}</tbody></table>`;
}
export function planOut() {
  const p = planFor(chosen()), g = G();
  if (!p) return "";
  const days = p.perDay;
  return `<dl class="terms">${row("Short on Nado", p.ok.length ? `${usd(p.dollars)}${g.way === "qqq" ? " of the Nasdaq 100" : ` across ${plural(p.ok.length, "stock")}`}` : p.small.length ? "Too small" : "Nothing to short")}
    ${row("Set aside for it", usd(p.margin))}${row("Nado may close it", p.ok.length ? `if ${g.way === "qqq" ? "the Nasdaq" : "a stock"} rises ${g.room}%` : "–")}
    ${row("Funding now", p.ok.length ? `<span class="${tone(days / p.dollars)}">${cash(days)}</span> a day` : "–")}${row("Fee to open and close", p.ok.length ? usd(p.fee * 2) : "–")}</dl>
    ${p.small.length ? `<p class="heed" role="note"><b>${p.ok.length ? `${p.small.map((s) => s.t).join(", ")} would be too small.` : "Too small to short."}</b> Nado’s smallest order is $100${g.way === "each" ? " for each stock" : ""}. Protect at least ${usd(p.least, 0)}${g.way === "each" ? ", or use the Nasdaq 100 instead" : ""}.</p>` : ""}
    ${g.way === "each" && !p.listed.length ? `<p class="heed" role="note"><b>Nado’s testnet lists none of these stocks.</b> There is nothing to short one by one.</p>` : g.way === "each" && p.part < 0.995 ? `<p class="heed" role="note"><b>Nado only lists ${pct(p.part * 10000, 0)} of this bundle.</b> The rest would stay unprotected.</p>` : ""}
    ${p.apart ? `<p class="heed" role="note"><b>Not a match.</b> ${esc(name(p.v))} hardly moves with the Nasdaq 100, so a short on it would not soften its falls. It would just be a second bet.</p>` : g.way === "qqq" && p.fit && p.fit.fit < 0.75 ? `<p class="heed" role="note"><b>A loose fit.</b> ${esc(name(p.v))} often moves apart from the Nasdaq 100, so this covers only part of its falls.</p>` : ""}
    ${days < 0 && p.ok.length && -days / p.dollars > 0.003 ? `<p class="heed" role="note"><b>This one is expensive to hold.</b> At today’s rate, funding would eat ${(-days / p.dollars * 100).toFixed(1)}% of the short every day.</p>` : ""}`;
}
export function yearOut() {
  const p = planFor(chosen()), f = p?.fit, g = G();
  if (!f) return `<div class="empty">${state.hist?.error ? "Price history is not available right now." : "Reading a year of prices…"}</div>`;
  if (p.apart || !p.v.components.length || (g.way === "each" && !p.listed.length)) return `<div class="empty">${p.apart ? `${esc(name(p.v))} goes its own way, so a Nasdaq 100 short has nothing to protect.` : "Nado lists none of these stocks, so there is nothing to compare."}</div>`;
  const s = g.share / 100, with_ = g.way === "qqq" ? H.guarded(f.b.nav, f.q, s * f.beta) : H.guarded(f.b.nav, f.b.nav, s * p.part), a = stats(f.b.nav), b = stats(with_);
  const cell = (t, x, y, d = 1) => `<tr><th scope="row">${t}</th><td>${signed(y, d)}</td><td>${signed(x, d)}</td></tr>`;
  return `<div class="keys"><span class="k2">With protection</span><span>${esc(name(p.v))} alone</span></div>
    ${lineChart("guard", f.b.dates, [{ name: "With protection", values: with_, main: true }, { name: name(p.v), values: f.b.nav }], "pct", `With protection ${signed(b.ret)}, alone ${signed(a.ret)}`)}
    <div class="scroll"><table class="versus line wide3"><thead><tr><th></th><th>Protected</th><th>Alone</th></tr></thead><tbody>${cell("Year", a.ret, b.ret)}${cell("Deepest fall", a.dd, b.dd)}<tr><th scope="row">Yearly swing</th><td>${(b.vol * 100).toFixed(0)}%</td><td>${(a.vol * 100).toFixed(0)}%</td></tr></tbody></table></div>
    <p class="mute by">Simulated from real closing prices, with the short resized daily. Funding and fees are not in it. The past does not predict the future.</p>`;
}

// ---------------------------------------------------------------- the controls
const seg = (kind, now, opts) => `<div class="seg" role="group">${opts.map(([k, t]) => `<button type="button" data-guard="${kind}:${k}" aria-pressed="${now === k}">${t}</button>`).join("")}</div>`;
const dial = (id, text, value, min, max, step, shown) => `<label class="dial" for="g-${id}"><span>${text}</span><output id="g-${id}-is">${shown}</output></label><input class="slide" id="g-${id}" data-gin="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">`;
const SHOWN = { share: (g, v) => `${g.share}% · ${usd(((held(v) || EXAMPLE) * g.share) / 100)}`.replace(" · ", ", "), room: (g) => `${g.room}% rise`, move: (g) => `${g.move > 0 ? "+" : g.move < 0 ? "−" : ""}${Math.abs(g.move)}%` };
function button(p) {
  if (!state.user) return `<button type="button" class="btn wide" data-do="connect">Connect wallet</button><p class="mute tiny">Shown for a ${usd(EXAMPLE, 0)} bundle until you connect.</p>`;
  if (!p.own) return `<a class="btn wide" href="${vhref(p.v)}">Get ${esc(name(p.v))} first</a><p class="mute tiny">Protection needs a bundle to protect. Shown for ${usd(EXAMPLE, 0)}.</p>`;
  if (p.stray.length) return `<button type="button" class="btn wide" disabled>Stop the current protection first</button>`;
  if (p.ok.length && !p.waiting.length) return `<button type="button" class="btn wide" disabled>Protected</button><p class="mute tiny">To change it, stop it below and start again.</p>`;
  const off = state.busy || !p.ok.length || p.small.length;
  return `<button type="button" class="btn wide" data-guard="go" ${off ? "disabled" : ""}>${p.waiting.length < p.ok.length ? "Finish protecting" : "Protect it"}</button>`;
}
function steps(p) {
  if (!state.user || !p.own || !p.waiting.length || p.stray.length) return "";
  const m = mine(), need = BigInt(p.add) * 1000000n;
  const line = (done, t, d) => `<li class="${done ? "done" : ""}"><em></em><span>${t}</span><b>${d}</b></li>`;
  return `<ul class="checks path">${line(!p.add || (m && m.purse >= need), "Get Nado’s test dollars", "free")}${line(!p.add, "Move dollars to Nado", p.add ? usd(p.add, 0) : "done")}${line(false, `Sign ${plural(p.waiting.length, "order")}`, "no gas")}</ul>`;
}
const planCard = (p) => `<section class="card guard" aria-label="Your protection">
    <div class="chips left" role="group" aria-label="Bundle">${list().map((v) => `<button type="button" data-guard="of:${v.address}" aria-pressed="${v === p.v}">${esc(name(v))}</button>`).join("")}</div>
    ${dial("share", "Protect", G().share, 10, 100, 5, SHOWN.share(G(), p.v))}${dial("room", "Room before it closes", G().room, 5, 60, 5, SHOWN.room(G()))}
    <p class="mute with">Short with</p>${seg("way", G().way, [["qqq", "Nasdaq 100"], ["each", "Each stock"]])}
    <div id="g-plan">${planOut()}</div><div id="g-steps">${steps(p)}</div>${button(p)}</section>`;
const moveCard = () => `<section class="card if"><h2>If the bundle moves</h2><div id="g-move-out">${moveOut()}</div>${dial("move", "Drag it", G().move, -40, 40, 1, SHOWN.move(G()))}<div class="scale"><span>−40%</span><span>+40%</span></div><div id="g-ladder">${ladderOut()}</div>${G().way === "qqq" && !planFor(chosen())?.apart ? `<p class="mute by">Assumes the Nasdaq 100 moves with your bundle the way it did last year. It may not.</p>` : ""}</section>`;

// ------------------------------------------------------------- what is running
const KEY = () => `sheaf-guard-${state.user?.toLowerCase()}`;
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY())) ?? {}; } catch { return {}; } };
const save = (x) => { try { localStorage.setItem(KEY(), JSON.stringify(x)); } catch {} };
function running() {
  const m = mine(), free = m ? H.from18(m.free) : 0;
  if (!m || (!m.shorts.length && free < 0.01)) return "";
  const at = saved(), v = everyVault().find((x) => x.address === at.of);
  const rows = m.shorts.map((s) => {
    const [t, market] = byId(s.id) ?? ["Short", null], price = H.from18(s.price), size = Math.abs(H.from18(s.size)), worth = H.from18(s.worth), dollars = size * price, was = at.shorts?.[s.id];
    return { t, market, dollars, worth, gain: worth - (was?.margin ?? H.from18(s.margin)), left: market ? Math.max(0, H.roomLeft(worth, dollars, market)) : null, price };
  });
  const short = rows.reduce((s, x) => s + x.gain, 0), bundle = v && at.price ? held(v) * (1 - at.price / (Number(v.sharePrice) / 1e18)) : null;
  return `<section class="sec" id="running">${head(m.shorts.length ? "Running now" : "Dollars on Nado", m.shorts.length ? "Read from Nado’s testnet." : "Nothing is protected. Take these back whenever you like.")}<div class="card">
    ${rows.length ? `<dl class="facts three">${bundle != null ? row(`${esc(name(v))} since then`, `<span class="${tone(bundle / 1000)}">${cash(bundle)}</span>`) : ""}${row("The short", `<span class="${tone(short / 1000)}">${cash(short)}</span>`)}${bundle != null ? row("Together", `<span class="${tone((bundle + short) / 1000)}">${cash(bundle + short)}</span>`) : ""}${at.time ? row("Started", ago(at.time)) : ""}</dl>
      <ul class="pockets">${rows.map((x) => { const all = 60, l = Math.min(all, (x.left ?? 0) * 100); return `<li>${face(x.t)}<span><b>${esc(label(x.t))}</b><small>${usd(x.dollars)} short at ${usd(x.price)}</small></span><div><div class="meter ${l < 5 ? "bad" : l < 10 ? "near" : ""}" role="img" aria-label="Closes if it rises ${l.toFixed(0)}%"><i style="width:${((l / all) * 100).toFixed(1)}%"></i></div><small>${x.left == null ? "" : `closes if it rises ${(x.left * 100).toFixed(1)}%`}</small></div><span class="num"><b class="${tone(x.gain / 1000)}">${cash(x.gain)}</b><small>${usd(x.worth)} behind it</small></span></li>`; }).join("")}</ul>` : ""}
    <div class="due"><span>${usd(free)} free on Nado</span><span>${rows.length ? `<button type="button" class="btn small" data-guard="stop" ${state.busy ? "disabled" : ""}>Stop protecting</button>` : ""}${free > 1.01 ? `<button type="button" class="btn small ${rows.length ? "line" : ""}" data-guard="out" ${state.busy ? "disabled" : ""}>Take ${usd(Math.floor((free - 1) * 100) / 100)} back</button>` : ""}</span></div>
    ${rows.length ? "" : `<p class="mute by">Nado keeps $1 of test dollars each time you take money out.</p>`}</div></section>`;
}

// --------------------------------------------------------------- the long read
const scene = (inner, h, p) => `<article class="card"><div class="scene">${inner}</div><h3>${h}</h3><p class="mute">${p}</p></article>`;
const pole = (n, what) => `<span><i><u class="${tone(n)}" style="${n > 0 ? "bottom" : "top"}:50%;height:${Math.abs(n) * 130}%"></u></i><b class="${tone(n)}">${signed(n, 0)}</b><small>${what}</small></span>`;
const tug = (a, b) => `<div class="tug">${pole(a, "bundle")}${pole(b, "short")}</div>`;
const stories = () => `<div class="moves">${scene(tug(-0.2, 0.2), "Prices fall", "The short gains about what the protected part loses. You still hold the bundle.")}${scene(tug(0.1, -0.1), "Prices rise", "The bundle gains, the short gives some back. That is the price of protection.")}${scene(tug(0.35, -0.23), "Prices jump far", "Past your room, Nado can close the short. You lose what you set aside, and no more than that.")}</div>`;
function ways(p) {
  const f = p?.fit, cells = [["Signatures", "1", p?.listed.length ? String(p.listed.length) : "–"], ["Smallest you can protect", f && !(f.fit < LOOSE) ? usd(Math.ceil(102 / f.beta), 0) : "–", p?.listed.length ? usd(Math.ceil((102 * 10000) / Math.min(...p.listed.map((c) => c.currentBps))), 0) : "–"], ["How close it follows", f ? `${Math.max(0, f.fit * 100).toFixed(0)}% in step` : "–", p ? (p.part > 0.995 ? "Exact" : p.part ? `Exact on ${pct(p.part * 10000, 0)}` : "Not listed") : "–"], ["For each 1% it moves", f ? `${esc(name(p.v))} moved ${f.beta.toFixed(2).replace("-", "−")}%` : "–", p?.listed.length ? "The same 1%" : "–"], ["Good for", "Most people", "Larger bundles"]];
  return `<div class="card scroll"><table class="versus fit"><thead><tr><th></th><th>Nasdaq 100</th><th>Each stock</th></tr></thead><tbody>${cells.map(([a, b, c]) => `<tr><th scope="row">${a}</th><td>${b}</td><td>${c}</td></tr>`).join("")}</tbody></table></div>`;
}
function board(p) {
  const all = mk();
  if (!all) return `<div class="card"><div class="empty">Reading Nado’s markets…</div></div>`;
  const inside = new Set(p?.v.components.map((c) => c.ticker)), rows = Object.entries(all).filter(([, m]) => m.price).sort((a, b) => (b[0] === "QQQ") - (a[0] === "QQQ") || inside.has(b[0]) - inside.has(a[0]));
  return `<div class="card"><table class="market"><thead><tr><th>Market</th><th class="num">Sell at</th><th class="num hide-s">Buy back at</th><th class="num">Funding a day</th><th class="num hide-m">Open positions</th><th class="num hide-s">Traded in a day</th></tr></thead><tbody>${rows.map(([t, m]) => `<tr class="${m.live ? "" : "shut"}"><td><span class="who">${t === "QQQ" ? `<i class="logo hundred" aria-hidden="true">100</i>` : logo(t)}<span><b>${esc(t)}</b><small>${t === "QQQ" ? "Nasdaq 100" : inside.has(t) ? `in ${esc(name(p.v))}` : m.live ? "" : "closed to orders"}</small></span></span></td><td class="num">${m.bid ? usd(m.bid) : "–"}</td><td class="num hide-s">${m.ask ? usd(m.ask) : "–"}</td><td class="num ${tone(m.funding)}">${m.live ? signed(m.funding, 3) : "–"}</td><td class="num hide-m">${usd(m.open, 0)}</td><td class="num hide-s">${usd(m.traded, 0)}</td></tr>`).join("")}</tbody></table>
    <p class="mute by">Green funding is paid to a short, red is paid by it, every hour. Read from Nado’s testnet ${ago(state.hedge.asOf)}. Test traders set these prices, so they can sit away from the real ones.</p></div>`;
}
const RISKS = [["It can cost you", "If prices rise, the short loses. If funding is red, holding it costs a little every hour."], ["It can close early", "Past the room you chose, Nado can close the short. From then on nothing protects you."], ["It is not exact", "The Nasdaq 100 is not your bundle. Even stock by stock, the match drifts as prices move."], ["It does not resize itself", "Add to the bundle or take some out, and the short stays as it was. Stop it and start again."], ["Two places to watch", "Withdrawing your bundle does not close the short. Stop protecting first."], ["Test only", "Everything here is on testnets, with test dollars. None of it is audited, and it is not advice."]];
const QA = () => [
  ["What is a short?", "A position that gains when a price falls and loses when it rises. Beside a bundle, the two pull against each other, so your total moves less."],
  ["Do I give up my bundle?", "No. It stays in your wallet, untouched. The short sits on Nado, a separate exchange on Ink, with its own dollars."],
  ["What are Nado’s test dollars?", "Free play money that Nado’s testnet uses. They are not the same as Sheaf’s tUSD, so the page collects them for you."],
  ["What am I signing?", "Getting the dollars and moving them to Nado are normal transactions with a little gas. The orders are signed messages with no gas. Each one can only do what it says: open that short with that much set aside, or close it."],
  ["Can Sheaf touch the short?", "No. Sheaf passes your signed order on and holds no key. Only your wallet can open it, close it or take the dollars out."],
  ["What if this page is down?", `Open <a href="https://app.nado.xyz" target="_blank" rel="noopener">Nado’s own app</a> with the same wallet on its testnet. Your short and dollars are in the default account there.`],
  ["What is funding?", "A payment between people who are short and people who are long, every hour. It keeps Nado’s price close to the real one. It changes all the time."],
];
export function protectView() {
  const v = chosen(), p = planFor(v);
  return `<div class="page-head"><h1>Keep the bundle. Soften the fall.</h1><p class="lede">Open a short on Nado that gains when your stocks drop. You sign it, you stop it, and your bundle never leaves your wallet.</p></div>
    ${state.hedge?.markets && p ? `<div class="agents guards">${planCard(p)}${moveCard()}</div>` : `<div class="card"><div class="empty">Reading Nado’s markets…</div></div>`}
    ${running()}
    <section class="sec">${head("The past year, both ways", "Change the plan above and watch this move.")}<div class="card" id="g-year">${yearOut()}</div></section>
    <section class="sec">${head("What happens when")}${stories()}</section>
    <section class="sec">${head("One short or many", `Worked out for ${esc(name(v))}.`)}${ways(p)}</section>
    <section class="sec">${head("On Nado right now", "Where the short is sold, and what it costs to hold.")}${board(p)}</section>
    <section class="sec">${head("What can go wrong")}<div class="risks">${RISKS.map(([h, t]) => `<div><h3>${h}</h3><p class="mute">${t}</p></div>`).join("")}</div></section>
    <section class="sec">${head("Questions")}${faqHtml(QA())}</section>`;
}

// ------------------------------------------------------------------- actions
/** A slider moved: redraw what depends on it, and leave the slider alone. */
export function guardInput(el) {
  const g = G(), k = el.dataset.gin, set = (id, html) => { const x = $(id); if (x) x.innerHTML = html; };
  g[k] = Number(el.value);
  set(`#g-${k}-is`, SHOWN[k](g, chosen()));
  set("#g-move-out", moveOut());
  if (k !== "move") { const p = planFor(chosen()); set("#g-plan", planOut()); set("#g-ladder", ladderOut()); set("#g-steps", p ? steps(p) : ""); set("#g-year", yearOut()); const b = $("[data-guard=go]"); if (b && p) b.disabled = state.busy || !p.ok.length || !!p.small.length; }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, what) {
  for (let i = 0; i < 24; i++) {
    const now = await fetch("/api/hedge?wallet=" + state.user).then((r) => r.json()).catch(() => null);
    if (now?.free != null && test(now)) return now;
    await wait(2500);
  }
  throw new Error(`${what} Nothing is lost. Reload in a minute and carry on from here.`);
}
async function protect(step) {
  const p = planFor(chosen()), { pub, wallet } = state;
  if (p.add) {
    const need = BigInt(p.add) * 1000000n, has = await H.testDollars(pub, state.user);
    if (has < need) { step("Collecting Nado’s test dollars. Confirm it in your wallet"); await H.getTestDollars(pub, wallet, need - has > 1000000000n ? need - has : 1000000000n); }
    step(`Moving ${usd(p.add, 0)} to Nado. Your wallet may ask twice`);
    await H.putIn(pub, wallet, need);
    step("Waiting for Nado to see it…");
    await until((n) => H.from18(n.free) >= p.needed - 0.02, "Nado has not shown your dollars yet.");
  }
  const note = { of: p.v.address, price: Number(p.v.sharePrice) / 1e18, time: Math.floor(Date.now() / 1000), shorts: {}, ...(p.waiting.length < p.ok.length ? saved() : null) };
  for (const [i, s] of p.waiting.entries()) {
    step(`Sign order ${i + 1} of ${p.waiting.length}: short ${usd(s.dollars, 0)} of ${label(s.t)}`);
    await H.openShort(wallet, post, s);
    note.shorts[s.market.id] = { margin: s.margin };
    save(note);
  }
  const ids = p.waiting.map((s) => s.market.id);
  await until((n) => ids.every((id) => n.shorts.some((x) => x.id === id)), "Nado took the order but has not filled it.");
}
async function stop(step) {
  const open = mine().shorts;
  for (const [i, s] of open.entries()) {
    const [t, m] = byId(s.id) ?? [];
    if (!m?.live) throw new Error(`${label(t ?? "That market")} is closed to orders right now. Try again later.`);
    step(`Sign ${i + 1} of ${open.length}: close the ${label(t)} short`);
    await H.closeShort(state.wallet, post, m, -BigInt(s.size));
  }
  await until((n) => !n.shorts.length, "Nado has not closed it all yet.");
  save({});
}
async function takeBack(step) {
  const read = () => fetch("/api/hedge?wallet=" + state.user).then((r) => r.json());
  let now = await read();
  step("Checking what is free on Nado…");
  for (let i = 0; i < 8; i++) { // a close takes a few seconds to settle, and asking for too much is refused
    await wait(3000);
    const next = await read(), same = next.free === now.free;
    now = next;
    if (same) break;
  }
  const cents = BigInt(now.free) / 10n ** 12n - 1000000n;
  if (cents <= 0n) throw new Error("There is nothing to take out.");
  step("Sign the withdrawal");
  await H.takeOut(state.wallet, post, cents, now.nonce);
  await until((n) => BigInt(n.free) < BigInt(now.free) / 2n, "Nado has not sent it yet.");
}
export function guardClick(what, act, render) {
  const g = G(), i = what.indexOf(":"), then = (fn) => (s) => fn(s).finally(() => loadHedge(render)).then(() => null);
  if (i > 0) { g[what.slice(0, i)] = what.slice(i + 1); return render(); }
  if (what === "go") return act("Protecting your bundle…", then(protect), "Protected. It is running below.");
  if (what === "stop") return act("Closing the short…", then(stop), "Stopped. The dollars are free on Nado.");
  if (what === "out") return act("Taking your dollars back…", then(takeBack), "On the way to your wallet. It can take a few minutes.");
}
/** On a bundle's page and at home: what protection would have done. */
export function protectTeaser(v, big) {
  const f = against(v);
  if (!f || f.fit < LOOSE) return "";
  const a = stats(f.b.nav), b = stats(H.guarded(f.b.nav, f.q, 0.5 * f.beta));
  return `<${big ? 'section class="sec"' : "div"}><a class="card shield" href="#/protect"><div><h2>Soften the fall</h2><p class="mute">Hold the bundle, and short the market beside it on Nado.</p></div>
    <dl><div><dt>Deepest fall this year</dt><dd class="down">${signed(a.dd, 1)}</dd></div><div><dt>Half protected</dt><dd>${signed(b.dd, 1)}</dd></div></dl><span class="btn small">Protect</span></a></${big ? "section" : "div"}>`;
}
