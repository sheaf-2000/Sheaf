// A link that arrives with a form already filled in, usually from someone's AI agent.
//   #/do/deposit?symbol=sMAG7&amount=200
// It only ever fills in a form on this site. Nothing is sent until the person presses the button
// and signs in their own wallet, so a bad link can suggest a step but never take one.
import { state, esc, blankForm } from "./core.js";

const LENT = ["sMAG7", "sCRYPTO", "sCHIPS", "sBANKS", "sENERGY", "sHEALTH"]; // the indexes Earn lends against, in the order they were deployed
const NUMBER = /^\d{1,15}(\.\d{1,18})?$/;

/** Reads the address bar. Fills the form and returns the page it is on, or null if this is not such a link. */
export function takeHandoff(hash) {
  const m = /^#\/do\/([a-z]+)\??(.*)$/.exec(hash);
  if (!m) return null;
  const q = new URLSearchParams(m[2]), num = (k) => (NUMBER.test(q.get(k) ?? "") ? q.get(k) : null);
  const sym = /^[A-Za-z0-9]{2,12}$/.test(q.get("symbol") ?? "") ? q.get("symbol") : null, amount = num("amount");
  const at = LENT.indexOf(sym);
  const ask = { hash: "#/", what: "", spot: "" };
  const fill = {
    dollars() { return { hash: "#/portfolio", what: "Get 10,000 test dollars", spot: ".purse" }; },
    deposit() {
      if (!sym || !amount) return;
      state.form = { ...blankForm(), amount };
      return { hash: `#/i/${sym}`, what: `Deposit ${amount} tUSD into ${sym}`, spot: "#trade" };
    },
    withdraw() {
      if (!sym || !amount) return;
      const kind = q.get("as") === "stocks";
      state.form = { ...blankForm(), tab: "withdraw", mode: kind ? "kind" : "usd", amount };
      return { hash: `#/i/${sym}`, what: `Take ${amount} ${sym} out as ${kind ? "stock tokens" : "test dollars"}`, spot: "#trade" };
    },
    make() {
      const picks = (q.get("stocks") ?? "").split(",").slice(0, 20).map((s) => /^([A-Z]{1,6}):(\d{1,2}(\.\d{1,2})?)$/.exec(s)).filter(Boolean).map((x) => ({ t: x[1], raw: x[2] }));
      const known = picks.filter((p, i) => state.dep.stocks.some((s) => s.ticker === p.t) && picks.findIndex((o) => o.t === p.t) === i);
      if (known.length < 2) return;
      state.ui.make = { picks: known, q: "", sector: "All", name: (q.get("name") ?? "").slice(0, 28), symbol: (sym ?? "").toUpperCase().slice(0, 8), ownSymbol: !!sym, usd: amount ?? "100", shown: 12 };
      return { hash: "#/make", what: `Make a bundle of ${known.length} stocks${amount ? ` and put ${amount} tUSD in` : ""}`, spot: ".side" };
    },
    lend() { if (amount) { state.ui.lend = { tab: "in", amount, all: false }; return { hash: "#/earn", what: `Lend ${amount} tUSD`, spot: ".duo" }; } },
    unlend() { if (amount) { state.ui.lend = { tab: "back", amount, all: false }; return { hash: "#/earn", what: `Take back ${amount} tUSD you lent`, spot: ".duo" }; } },
    borrow() {
      const lock = num("lock"), pct = num("percent");
      if (at < 0 || !lock || !pct) return;
      state.ui.specIdx = at;
      state.ui.loan = { tab: "out", pct: Number(pct), of: state.dep.vaults[at], lock, lockAll: false, amount: "", all: false };
      return { hash: "#/earn", what: `Lock ${lock} ${sym} and borrow ${pct}% of its value`, spot: ".duo > :last-child" };
    },
    repay() {
      if (at < 0 || !amount) return;
      const all = q.get("all") === "1";
      state.ui.specIdx = at;
      state.ui.loan = { tab: "back", pct: 30, of: state.dep.vaults[at], lock: "", lockAll: false, amount, all };
      return { hash: "#/earn", what: all ? `Repay your whole loan against ${sym}` : `Repay ${amount} tUSD against ${sym}`, spot: ".duo > :last-child" };
    },
  }[m[1]]?.();
  state.asked = fill ? { ...fill, link: hash } : null;
  return (fill ?? ask).hash;
}
/** Sits above the page while it still shows what the link asked for. */
export function askedNote() {
  const a = state.asked;
  if (!a || a.hash !== location.hash) return "";
  return `<aside class="asked" aria-label="Filled in for you"><div><b>${esc(a.what)}</b><span>Filled in for you by a link. Check it first. Nothing moves until you sign it in your own wallet.</span></div>
    ${window.ethereum ? "" : `<button type="button" class="btn small line" data-copy="${esc(location.origin + "/" + a.link)}">Copy link for your wallet app</button>`}<button type="button" class="btn small" data-do="spot">Review</button><button type="button" class="quiet" data-do="unask" aria-label="Clear what the link filled in">Clear</button></aside>`;
}
