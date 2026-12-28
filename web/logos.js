// Company logos, served by Ticker Logos (free with the credit link in the footer). If one fails, a letter stays.
import { esc } from "./core.js";
// site the logo is filed under, and whether the picture already fills its square
const FROM = {
  AAPL: ["apple.com"], MSFT: ["microsoft.com"], NVDA: ["nvidia.com", 1], GOOGL: ["google.com"], AMZN: ["amazon.com", 1], META: ["meta.com"], TSLA: ["tesla.com", 1],
  COIN: ["coinbase.com", 1], HOOD: ["robinhood.com"], MSTR: ["strategy.com", 1], CRCL: ["circle.com"],
};
export function logo(ticker, cls = "") {
  const [site, fill] = FROM[ticker] ?? [];
  return `<i class="logo ${cls}${fill ? " fill" : ""}" data-t="${esc(ticker)}" aria-hidden="true">${esc(ticker[0])}${site ? `<img src="https://cdn.tickerlogos.com/${site}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</i>`;
}
