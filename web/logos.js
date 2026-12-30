// Company logos, served by Ticker Logos (free with the credit link in the footer). If one fails, a letter stays.
import { esc } from "./core.js";
// site the logo is filed under, and whether the picture already fills its square
const FROM = {
  AAPL: ["apple.com"], MSFT: ["microsoft.com"], NVDA: ["nvidia.com", 1], GOOGL: ["google.com"], AMZN: ["amazon.com", 1], META: ["meta.com"], TSLA: ["tesla.com", 1],
  AVGO: ["broadcom.com"], AMD: ["amd.com", 1], TSM: ["tsmc.com"], INTC: ["intel.com", 1], ORCL: ["oracle.com", 1], NFLX: ["netflix.com", 1], PLTR: ["palantir.com", 1], CRM: ["salesforce.com"],
  UBER: ["uber.com", 1], SHOP: ["shopify.com", 1], RDDT: ["redditinc.com", 1], SPOT: ["spotify.com", 1], JPM: ["jpmorganchase.com", 1], V: ["visa.com", 1], MA: ["mastercard.com", 1], BAC: ["bankofamerica.com"], PYPL: ["paypal.com", 1],
  WMT: ["corporate.walmart.com"], COST: ["costco.com"], KO: ["coca-colacompany.com"], MCD: ["mcdonalds.com"], NKE: ["nike.com", 1], SBUX: ["starbucks.com", 1], DIS: ["thewaltdisneycompany.com", 1],
  LLY: ["lilly.com", 1], JNJ: ["jnj.com"], PFE: ["pfizer.com"], XOM: ["corporate.exxonmobil.com"], CVX: ["chevron.com"],
  QCOM: ["qualcomm.com", 1], MU: ["micron.com"], WFC: ["wellsfargo.com", 1], GS: ["goldmansachs.com", 1], MS: ["morganstanley.com", 1],
  COP: ["conocophillips.com"], SLB: ["slb.com"], OXY: ["oxy.com"], UNH: ["unitedhealthgroup.com", 1], ABBV: ["abbvie.com", 1],
  COIN: ["coinbase.com", 1], HOOD: ["robinhood.com"], MSTR: ["strategy.com", 1], CRCL: ["circle.com"],
};
export function logo(ticker, cls = "") {
  const [site, fill] = FROM[ticker] ?? [];
  return `<i class="logo ${cls}${fill ? " fill" : ""}" data-t="${esc(ticker)}" aria-hidden="true">${esc(ticker[0])}${site ? `<img src="https://cdn.tickerlogos.com/${site}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</i>`;
}
