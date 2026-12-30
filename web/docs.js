// The guide, kept short.
import { state, esc, title, listed, trimPct, short, TOKEN } from "./core.js";
import { lentNames } from "./earn.js";

export const faqHtml = (qa) => `<section class="card docs">${qa.map(([q, a], i) => `<details id="q-${i}"><summary>${q}</summary><p>${a}</p></details>`).join("")}</section>`;
export function questions() {
  const v = state.vaults[0], f = state.fixed;
  const fee = trimPct(v.feeBps), spread = trimPct(f.spreadBps), days = Math.round(f.maxAge / 86400);
  return [
    ["What do I own?", "A share of every stock token in the bundle. Hold 1% of the index, own 1% of each."],
    ["Which indexes are ready-made?", `${listed(state.vaults.map((x) => `<a href="#/i/${encodeURIComponent(x.symbol)}">${esc(title(x).replace(/ Index$/, ""))}</a>`))}. Each one holds its stocks in equal shares, with the same fee and the same rules.`],
    ["What does it cost?", `${fee} to go in and ${fee} to come out as dollars, plus about ${spread} each way to trade the stocks. Leaving with stock tokens is free. No yearly fee.`],
    ["What keeps it balanced?", `Once a stock drifts ${trimPct(v.driftBps)} from its share, anyone can press Rebalance. Before that, the contract refuses.`],
    ["Can someone change the rules?", "No. An index has no owner and no settings."],
    ["Can I make my own?", "Yes. Pick up to 20 stocks and set their shares in <a href='#/make'>Make</a>. You earn the fees when others use it. Nobody can change it afterwards."],
    ["Can my AI agent use it?", "Yes. Connect it in <a href='#/agents'>Agents</a>. It can look things up and fill in a form. Only you can sign."],
    ["What is Earn?", "A pool where people lend test dollars and bundle holders borrow them without selling. For now it takes " + lentNames() + ". See <a href='#/earn'>Earn</a>."],
    ["Where do prices come from?", `An agent copies real prices from Yahoo Finance when someone opens this site, and once a day. After ${days} days without one, dollar trading pauses. You can still leave with stock tokens.`],
    ["Can I protect my bundle from a fall?", "Partly. In <a href='#/protect'>Protect</a> you can open a short on Nado’s testnet beside it. It gains when prices drop, and costs you when they rise."],
    ["What is the Nado price?", "Nado is a separate exchange on Ink that trades many of the same stocks day and night. We show its price beside ours, and warn you when they drift apart. It never changes our price, and Nado has no part in running Sheaf."],
    ["What is $SHEAF?", `The project’s own token, live on Ink mainnet. It is not one of the indexes: it holds no stocks, and you don’t need it to use Sheaf. The only official contract is <a href="${TOKEN.url}" target="_blank" rel="noopener">${short(TOKEN.address)}</a>, and it trades on <a href="${TOKEN.buy}" target="_blank" rel="noopener">Hookit</a>.`],
    ["Is this real money?", "Not in the indexes. They run on a testnet: the prices are real; the dollars and stock tokens are not, and have no value. $SHEAF is separate. It trades on Ink mainnet for real money."],
    ["What could go wrong?", "The contracts are not audited. One agent writes the prices, and a wrong one would be used until corrected. This is not investment advice."],
  ];
}
export function docsView() {
  return `<div class="page-head"><h1>How it works</h1></div>
    <ol class="steps card">
      <li><b>Get test dollars</b><span>Free, in <a href="#/portfolio">Portfolio</a>.</span></li>
      <li><b>Deposit</b><span>The index buys every stock at once.</span></li>
      <li><b>Hold</b><span>One token follows them all.</span></li>
      <li><b>Untie</b><span>Leave with dollars, or the stocks.</span></li>
    </ol>
    ${faqHtml(questions())}
    <section class="card"><h2>From code</h2>
<pre><code>await vault.write.deposit([usdAmount, minShares]);
await vault.write.redeem([shares, minUsdOut]);
await vault.write.redeemInKind([shares]);
await vault.write.rebalance();</code></pre>
      <p class="mute">Index tokens are plain ERC-20s. Addresses are in <a href="#/proof">Proof</a>.</p>
    </section>`;
}
