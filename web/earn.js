// The Earn page: lend test dollars, or borrow them against a bundle without selling it.
import { formatUnits } from "./vendor.js";
import { lend, unlend, borrow, repay, liquidate } from "./lib.js";
import { state, $, esc, num, usd, pct, trimPct, short, listed, parseAmount, toast } from "./core.js";
import { row, name, vhref, picked } from "./views.js";
import { faqHtml } from "./docs.js";

const E18 = 10n ** 18n, E12 = 10n ** 12n;
/** Indexes the pool lends against. The one on show is the one picked elsewhere on the site, if it takes that. */
export const lendable = () => state.vaults.filter((v) => state.earn?.loans.some((l) => l.index === v.address));
export const lentNames = () => listed(lendable().map((v) => esc(name(v)))) || "some of our own indexes";
const chosen = () => (lendable().includes(picked()) ? picked() : lendable()[0]);
const L = () => (state.ui.lend ??= { tab: "in", amount: "", all: false });
const B = () => {
  const b = (state.ui.loan ??= { tab: "out", pct: 30 }), at = chosen().address;
  return b.of === at ? b : Object.assign(b, { of: at, lock: "", lockAll: false, amount: "", all: false }); // a fresh form for each bundle
};
const n6 = (x) => Number(x) / 1e6;
const byAddr = (a) => state.vaults.find((v) => v.address.toLowerCase() === a.toLowerCase());
const worth = (v, tokens) => (tokens * v.sharePrice) / E18 / E12; // tUSD units
const share = (debt, value) => (value > 0n ? (Number(debt) / Number(value)) * 100 : debt > 0n ? 100 : 0);
/** "Safe unless it falls this much." */
const room = (at, safeBps) => Math.max(0, 1 - at / (safeBps / 100));

/** The loan as it stands, and as it would be with what is typed in. */
function plan() {
  const v = chosen(), l = state.earn.loans.find((x) => x.index === v.address), b = B();
  const add = b.tab !== "out" ? 0n : b.lockAll ? v.userShares : parseAmount(b.lock, 18) ?? 0n;
  const now = share(l.debt, worth(v, l.locked));
  const top = l.maxBps / 100 - 1, value = worth(v, l.locked + add);
  const low = Math.min(top, Math.ceil(share(l.debt, value)));
  const at = Math.max(low, Math.min(top, Number(b.pct)));
  const target = (value * BigInt(Math.round(at * 100))) / 10000n;
  let out = target > l.debt ? target - l.debt : 0n;
  if (out > state.earn.available) out = state.earn.available;
  return { v, l, add, now, top, low, at, value, out };
}
function meter(at, l) {
  const tone = at > l.safeBps / 100 ? "bad" : at > l.maxBps / 100 ? "near" : "";
  return `<div class="meter ${tone}" role="img" aria-label="Loan is ${at.toFixed(0)}% of the locked value. It can be sold past ${l.safeBps / 100}%."><i style="width:${Math.min(100, at).toFixed(1)}%"></i><em style="left:${l.maxBps / 100}%"></em><em class="end-mark" style="left:${l.safeBps / 100}%"></em></div>
    <div class="scale"><span>${at.toFixed(at && at < 10 ? 1 : 0)}% borrowed</span><span>sold past ${l.safeBps / 100}%</span></div>`;
}

export function lendOut() {
  const e = state.earn, f = L(), a = parseAmount(f.amount, 6), mine = e.lent ? row("You have lent", `${num(e.lent, 6)} tUSD`) : "";
  if (!a) return mine;
  if (f.tab === "in") return mine + row("Earning now", `${pct(e.lendBps, 2)} a year`) + row("After a year at that rate", usd(n6(a) * (1 + e.lendBps / 10000)));
  return mine + row("You get", `${num(a, 6)} tUSD`) + row("Fee", "None");
}
export function loanOut() {
  const { v, l, add, at, out, value } = plan(), b = B();
  if (b.tab === "out") {
    const after = share(l.debt + out, value);
    return `${meter(after, l)}<dl class="quote">${row("You get", `${num(out, 6)} tUSD`)}${row("Interest now", `${pct(state.earn.borrowBps, 2)} a year`)}${add || l.locked ? row("Safe unless it falls", `${(room(after, l.safeBps) * 100).toFixed(0)}%`) : ""}</dl>`;
  }
  const a = b.all ? l.debt : parseAmount(b.amount, 6) ?? 0n, left = a >= l.debt ? 0n : l.debt - a;
  return `${meter(share(left, worth(v, l.locked)), l)}<dl class="quote">${row("Left to repay", `${num(left, 6)} tUSD`)}${row("You get back", left ? "Nothing yet" : `${num(l.locked, 18, 2)} ${esc(v.symbol)}`)}</dl>`;
}

const field = (id, value, unit, label) => `<div class="amount"><input id="${id}" data-ein inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${label}" value="${esc(value)}"><span>${unit}</span></div>`;
const go = (text) => (state.user ? `<button class="btn wide" ${state.busy ? "disabled" : ""}>${text}</button>` : `<button type="button" class="btn wide" data-do="connect">Connect wallet</button>`);
const tabs = (kind, now, list) => `<div class="seg" role="tablist">${list.map(([k, t]) => `<button role="tab" aria-selected="${now === k}" data-earn="${kind}:${k}">${t}</button>`).join("")}</div>`;

function lendCard() {
  const e = state.earn, f = L(), into = f.tab === "in";
  return `<section class="card coupon2"><header><h2>Lend</h2><p class="big">${pct(e.lendBps, 2)}<small> a year now</small></p></header>
    ${tabs("lend", f.tab, [["in", "Deposit"], ["back", "Withdraw"]])}
    <form data-eform="lend" novalidate>${field("lend-amt", f.amount, "tUSD", into ? "Dollars to lend" : "Dollars to withdraw")}
      ${state.user ? `<button type="button" class="have" data-earn="lend-max">${into ? `${state.purse ? num(state.purse.usd, 6) : "…"} tUSD available` : `${num(e.lent, 6)} tUSD lent`}</button>` : ""}
      <dl class="quote" id="lend-out">${lendOut()}</dl>${go(into ? "Lend" : "Withdraw")}</form></section>`;
}
function loanCard() {
  const p = plan(), { v, l } = p, b = B(), out = b.tab === "out";
  const pick = `<div class="seg sm" role="group" aria-label="Bundle">${lendable().map((x) => `<button data-spec="${state.vaults.indexOf(x)}" aria-pressed="${x === v}">${esc(name(x))}</button>`).join("")}</div>`;
  let body;
  if (out) body = `${field("lock-amt", b.lock, esc(v.symbol), "Bundle tokens to lock")}
      ${state.user ? `<button type="button" class="have" data-earn="lock-max">${num(v.userShares, 18, 2)} ${esc(v.symbol)} to lock</button>${v.userShares || l.locked ? "" : `<p class="mute"><a href="${vhref(v)}">Get ${esc(v.symbol)} first</a></p>`}` : ""}
      <label class="dial" for="loan-pct"><span>Borrow</span><output id="loan-at">${p.at}% of its value</output></label>
      <input type="range" class="slide" id="loan-pct" data-ein min="${p.low}" max="${p.top}" step="1" value="${p.at}">
      <div id="loan-out">${loanOut()}</div>${go(l.debt ? "Borrow more" : "Borrow")}`;
  else if (!l.debt) body = `<div class="empty">${l.locked ? `Nothing to repay. ${num(l.locked, 18, 2)} ${esc(v.symbol)} is still locked.` : `No loan against ${esc(name(v))}.`}</div>${l.locked ? `<button type="button" class="btn wide" data-earn="unlock">Take it back</button>` : state.user ? "" : go("")}`;
  else body = `${field("repay-amt", b.amount, "tUSD", "Dollars to repay")}<button type="button" class="have" data-earn="repay-max">${num(l.debt, 6)} tUSD owed. Repay it all</button>
      <div id="loan-out">${loanOut()}</div>${go("Repay")}`;
  return `<section class="card coupon2"><header><h2>Borrow</h2>${pick}</header>${tabs("loan", b.tab, [["out", "Borrow"], ["back", "Repay"]])}<form data-eform="loan" novalidate>${body}</form></section>`;
}

/** Both rates against how much of the pool is lent out. Same numbers as the contract. */
function curve() {
  const e = state.earn, rate = (u) => (u <= 80 ? 2 + (6 * u) / 80 : 8 + (52 * (u - 80)) / 20), earn = (u) => (rate(u) * u * 0.9) / 100;
  const X = (u) => u * 10, Y = (r) => 400 - r * 6.4, line = (f) => Array.from({ length: 51 }, (_, i) => `${i ? "L" : "M"}${X(i * 2)} ${Y(f(i * 2)).toFixed(1)}`).join("");
  const u = e.utilBps / 100, dot = (f, c) => `<b class="${c}" style="left:${u}%;top:${(Y(f(u)) / 4).toFixed(1)}%"></b>`;
  return `<section class="card curve"><header class="sec-head"><div><h2>Rates follow demand</h2><p class="mute">The more of the pool is lent out, the more it pays. Past 80% it climbs fast, so money comes back.</p></div>
      <div class="keys"><span class="k1">Borrowers pay</span><span class="k2">Lenders earn</span></div></header>
    <div class="plot2"><svg viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true"><path class="g" d="M0 400H1000M0 272H1000M0 144H1000M0 16H1000M800 0V400"/><path class="p1" d="${line(rate)}"/><path class="p2" d="${line(earn)}"/></svg>${dot(rate, "d1")}${dot(earn, "d2")}
      <span style="top:68%">20%</span><span style="top:36%">40%</span><span style="top:4%">60%</span></div>
    <div class="scale"><span>None lent</span><span>${u.toFixed(0)}% lent now</span><span>All lent</span></div></section>`;
}
function loansCard() {
  const list = state.earn.open;
  return `<section class="card"><header class="sec-head"><div><h2>Open loans</h2><p class="mute">All of them, in the open. Anyone can sell down an unsafe one and keep 2% of the sale.</p></div></header>
    ${list.length ? `<table><thead><tr><th>Borrower</th><th class="hide-s">Bundle</th><th class="num">Owes</th><th class="num">Borrowed</th><th></th></tr></thead><tbody>${list.map((l) => {
      const v = byAddr(l.index), at = share(l.debt, worth(v, l.locked)), m = state.earn.loans.find((x) => x.index === v.address), bad = at > m.safeBps / 100;
      return `<tr><td>${short(l.user)}${l.user.toLowerCase() === state.user?.toLowerCase() ? " <small>You</small>" : ""}</td><td class="hide-s">${esc(name(v))}</td><td class="num">${usd(n6(l.debt))}</td><td class="num ${bad ? "down" : ""}">${at.toFixed(0)}% <small>of ${m.safeBps / 100}%</small></td>
        <td class="num">${bad ? `<button class="btn small" data-earn="sell" data-user="${l.user}" data-index="${l.index}" ${state.user && !state.busy ? "" : "disabled"}>Sell</button>` : `<span class="chip">Safe</span>`}</td></tr>`;
    }).join("")}</tbody></table>` : `<div class="empty">No loans yet.</div>`}</section>`;
}
const QA = () => [
  ["Which indexes can I borrow against?", `${lentNames()}, for now. The pool’s rules were fixed when it was made, so newer indexes need a new pool.`],
  ["Where does the interest come from?", "Borrowers pay it. A tenth goes to a reserve that covers losses first, and lenders get the rest."],
  ["What happens if my bundle falls?", "Past its safety limit, anyone can sell part of it to repay about half your loan. That costs you 5% of what is sold, plus the bundle’s usual exit cost. If it falls very far, all of it is sold and you get what is left."],
  ["Can lenders lose money?", "Yes. If prices crash faster than loans can be sold, the reserve pays first and lenders share the rest of the loss."],
  ["Can I always withdraw?", "Only what is not lent out. When little is left, rates jump, which pushes borrowers to repay."],
  ["Who watches the loans?", "Anyone can. Here, our agent checks when someone opens this site, and once a day. That is fine for a test. Real money would need it running all the time."],
];

export function earnView() {
  const e = state.earn;
  if (!e) return `<div class="blank">Earn is not available right now.</div>`;
  return `<div class="page-head"><h1>Put your bundle to work</h1><p class="lede">Lend dollars and earn interest. Or borrow against your bundle without selling it.</p></div>
    <dl class="facts">${row("In the pool", usd(n6(e.assets), 0))}${row("Lent out", usd(n6(e.debt), 0))}${row("Free to borrow", usd(n6(e.available), 0))}${row("Loss reserve", usd(n6(e.reserve)))}</dl>
    <div class="duo">${lendCard()}${loanCard()}</div>${curve()}${loansCard()}
    <section class="sec"><header class="sec-head"><div><h2>Good to know</h2></div></header>${faqHtml(QA())}</section>`;
}
/** The short version for the home page. */
export function earnTeaser() {
  const e = state.earn;
  if (!e) return "";
  return `<section class="sec"><header class="sec-head"><div><h2>Put your bundle to work</h2></div><a class="btn small line" href="#/earn">Open Earn</a></header>
    <div class="duo"><a class="card tease" href="#/earn"><small>Lend dollars</small><b>${e.debt ? pct(e.lendBps, 2) : "5.76%"}</b><span>${e.debt ? "a year now, paid by borrowers" : "a year at 80% lent, paid by borrowers"}</span></a>
    <a class="card tease" href="#/earn"><small>Borrow against it</small><b>Up to ${Math.max(...e.loans.map((l) => l.maxBps)) / 100}%</b><span>of your bundle’s value, without selling</span></a></div></section>`;
}
/** What this user has in Earn, for the portfolio. */
export function earnHeld() {
  const e = state.earn, mine = e?.loans.filter((l) => l.locked || l.debt) ?? [];
  if (!e || (!e.lent && !mine.length)) return "";
  return `<section class="card"><header class="sec-head"><div><h2>Earn</h2></div><a class="btn small line" href="#/earn">Manage</a></header><dl class="terms">${e.lent ? row("Lent", `${num(e.lent, 6)} tUSD`) : ""}
    ${mine.map((l) => { const v = byAddr(l.index); return row(`Locked ${esc(v.symbol)}`, `${num(l.locked, 18, 2)} <small>${usd(n6(worth(v, l.locked)))}</small>`) + (l.debt ? row(`Owed against ${esc(name(v))}`, `${num(l.debt, 6)} tUSD`) : ""); }).join("")}</dl></section>`;
}
/** Net dollars this user has in Earn, 18 decimals. */
export const earnNet = () => (state.earn ? (state.earn.lent + state.earn.loans.reduce((s, l) => s + worth(byAddr(l.index), l.locked) - l.debt, 0n)) * E12 : 0n);

// ------------------------------------------------------------------- actions
export function earnInput(el) {
  if (el.id === "lend-amt") { Object.assign(L(), { amount: el.value, all: false }); $("#lend-out").innerHTML = lendOut(); return; }
  if (el.id === "lock-amt") Object.assign(B(), { lock: el.value, lockAll: false });
  if (el.id === "loan-pct") B().pct = Number(el.value);
  if (el.id === "repay-amt") Object.assign(B(), { amount: el.value, all: false });
  const p = plan(), s = $("#loan-pct");
  if (s) { s.min = p.low; s.value = p.at; $("#loan-at").textContent = `${p.at}% of its value`; }
  $("#loan-out").innerHTML = loanOut();
}
export function earnClick(what, el, act, render) {
  const e = state.earn, v = chosen(), l = e.loans.find((x) => x.index === v.address), { pub, wallet, dep } = state;
  const [kind, tab] = what.split(":");
  if (tab) { Object.assign(kind === "lend" ? L() : B(), { tab, amount: "", all: false }); return render(); }
  if (what === "lend-max") {
    const f = L(), cap = f.tab === "in" ? state.purse?.usd ?? 0n : e.lent < e.available ? e.lent : e.available;
    Object.assign(f, { amount: formatUnits(cap, 6), all: f.tab === "back" && cap === e.lent });
    return render();
  }
  if (what === "lock-max") { Object.assign(B(), { lock: formatUnits(v.userShares - (v.userShares % 10n ** 14n), 18), lockAll: true }); return render(); }
  if (what === "repay-max") { Object.assign(B(), { amount: formatUnits(l.debt, 6), all: true }); return render(); }
  if (what === "unlock") return act("Taking your tokens back…", (s) => repay(pub, wallet, dep, v, 0n, true, 0n, s), `${v.symbol} is back in your wallet.`);
  if (what === "sell") return act("Selling down the loan…", (s) => liquidate(pub, wallet, dep, el.dataset.user, el.dataset.index, s), "Lenders repaid. Your 2% is in your wallet.");
}
export function earnSubmit(kind, act) {
  const e = state.earn, { pub, wallet, dep, purse } = state, no = (t) => toast(esc(t), "err");
  if (kind === "lend") {
    const f = L(), a = parseAmount(f.amount, 6);
    if (!a) return no("Enter an amount greater than zero.");
    const done = (h) => { Object.assign(f, { amount: "", all: false }); return h; }, t = num(a, 6);
    if (f.tab === "in") {
      if (purse && a > purse.usd) return no(`You have ${num(purse.usd, 6)} tUSD. Get more in Portfolio.`);
      return act(`Lending ${t} tUSD…`, (s) => lend(pub, wallet, dep, a, s).then(done), `Lent ${t} tUSD.`);
    }
    if (a > e.lent) return no(`You have ${num(e.lent, 6)} tUSD lent.`);
    if (a > e.available) return no(`Only ${num(e.available, 6)} tUSD is free right now. The rest is lent out.`);
    return act(`Withdrawing ${t} tUSD…`, (s) => unlend(pub, wallet, dep, a, f.all ? e.shares : 0n, s).then(done), `Withdrew ${t} tUSD.`);
  }
  const b = B(), p = plan(), { v, l } = p;
  const done = (h) => { Object.assign(b, { lock: "", lockAll: false, amount: "", all: false }); return h; };
  if (b.tab === "out") {
    if (b.lock.trim() && !p.add) return no("Enter the tokens to lock as a number.");
    if (p.add > v.userShares) return no(`You hold ${num(v.userShares, 18, 2)} ${v.symbol}.`);
    if (!p.add && !l.locked) return no(`Lock some ${v.symbol} first.`);
    if (p.out && l.debt + p.out < 10_000_000n) return no("A loan has to be at least $10.");
    if (!p.out && !p.add) return no("You are at your limit. Lock more, or slide up to borrow more.");
    return act(p.out ? `Borrowing ${num(p.out, 6)} tUSD…` : "Adding safety…", (s) => borrow(pub, wallet, dep, v, p.add, p.out, s).then(done), p.out ? `Borrowed ${num(p.out, 6)} tUSD. Your ${v.symbol} is locked, not sold.` : `Locked ${num(p.add, 18, 2)} more ${v.symbol}.`);
  }
  const a = parseAmount(b.amount, 6);
  if (!a) return no("Enter an amount greater than zero.");
  const all = b.all || a >= l.debt;
  if (purse && (all ? l.debt : a) > purse.usd) return no(`You have ${num(purse.usd, 6)} tUSD. Get more in Portfolio.`);
  if (!all && l.debt - a < 10_000_000n) return no("Leave at least $10 owed, or repay it all.");
  return act("Repaying…", (s) => repay(pub, wallet, dep, v, a, all, l.debt, s).then(done), all ? `Loan repaid. Your ${v.symbol} is back in your wallet.` : `Repaid ${num(a, 6)} tUSD.`);
}
