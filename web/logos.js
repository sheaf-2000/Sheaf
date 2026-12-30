// Company logos, served by Ticker Logos (free with the credit link in the footer). If one fails, a letter stays.
import { esc } from "./core.js";
// site the logo is filed under, then 1 if the picture fills its square, or 2 if it brings its own white margin
const FROM = {
  AAPL: ["apple.com"], MSFT: ["microsoft.com"], NVDA: ["nvidia.com", 1], GOOGL: ["google.com"], AMZN: ["amazon.com", 1], META: ["meta.com"], TSLA: ["tesla.com", 1],
  AVGO: ["broadcom.com"], AMD: ["amd.com", 1], TSM: ["tsmc.com"], INTC: ["intel.com", 1], ORCL: ["oracle.com", 1], NFLX: ["netflix.com", 1], PLTR: ["palantir.com", 1], CRM: ["salesforce.com"],
  UBER: ["uber.com", 1], SHOP: ["shopify.com", 1], RDDT: ["redditinc.com", 1], SPOT: ["spotify.com", 1], JPM: ["jpmorganchase.com", 1], V: ["visa.com", 1], MA: ["mastercard.com", 1], BAC: ["bankofamerica.com"], PYPL: ["paypal.com", 1],
  WMT: ["corporate.walmart.com"], COST: ["costco.com"], KO: ["coca-colacompany.com"], MCD: ["mcdonalds.com"], NKE: ["nike.com", 1], SBUX: ["starbucks.com", 1], DIS: ["thewaltdisneycompany.com", 1],
  LLY: ["lilly.com", 1], JNJ: ["jnj.com"], PFE: ["pfizer.com", 2], XOM: ["corporate.exxonmobil.com", 2], CVX: ["chevron.com", 2],
  QCOM: ["qualcomm.com", 1], MU: ["micron.com", 2], WFC: ["wellsfargo.com", 1], GS: ["goldmansachs.com", 1], MS: ["morganstanley.com", 1],
  COP: ["conocophillips.com", 2], SLB: ["slb.com", 2], OXY: ["oxy.com", 2], UNH: ["unitedhealthgroup.com", 1], ABBV: ["abbvie.com", 1],
  COIN: ["coinbase.com", 1], HOOD: ["robinhood.com"], MSTR: ["strategy.com", 1], CRCL: ["circle.com"],
};
export function logo(ticker, cls = "") {
  const [site, fit] = FROM[ticker] ?? [];
  return `<i class="logo ${cls}${["", " fill", " snug"][fit ?? 0]}" data-t="${esc(ticker)}" aria-hidden="true">${esc(ticker[0])}${site ? `<img src="https://cdn.tickerlogos.com/${site}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</i>`;
}
