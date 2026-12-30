# Sheaf: stock index vaults on Ink (testnet)

One token that holds a whole basket of tokenized stocks at fixed weights.

- **Deposit** test dollars: the vault buys every stock at its target weight and mints index tokens.
- **Withdraw** to test dollars, or take the underlying stock tokens directly (works even if prices or trading are down).
- **Rebalance**: anyone can trigger it, but only once a stock has drifted past the limit. No admin can change an index after it is created.
- **Six ready-made indexes**: Mag 7, Crypto Equities, Chips, Banks, Energy and Health.
- **Make your own**: pick 2 to 20 of 50 stocks, set the shares, name it, and get a token anyone can buy. Its maker earns the fees. Nobody can change it afterwards.
- **Agents**: connect your own AI agent. It reads Sheaf and fills in a form. Only your wallet can sign.
- **Earn**: lend test dollars for interest, or borrow them against any of the six indexes without selling it.

**Live site:** https://sheafindex.com

**X:** [@Sheaf_Index](https://x.com/Sheaf_Index)

**$SHEAF, on Ink mainnet:** [`0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8`](https://explorer.inkonchain.com/token/0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8)

The vaults are testnet only and not audited, and the money in them is test money. $SHEAF is the project's token. It is not an index, it holds no stocks, and nothing in this repo uses it. It trades on [Hookit](https://www.hookit.fun/token/0x3b2B6457dd4E19E2E84c6E58eC8a61c50Ae7acB8).

Six indexes are ready-made. Each holds its stocks in equal shares:

| Index | Holds |
|---|---|
| Mag 7 | AAPL, MSFT, NVDA, GOOGL, AMZN, META, TSLA |
| Crypto Equities | COIN, HOOD, MSTR, CRCL |
| Chips | NVDA, AVGO, AMD, TSM, INTC, QCOM, MU |
| Banks | JPM, BAC, WFC, GS, MS |
| Energy | XOM, CVX, COP, SLB, OXY |
| Health | LLY, JNJ, PFE, UNH, ABBV |

On testnet the dollars (tUSD) and stocks (tAAPL…) are valueless test tokens, traded on a test exchange at the oracle price. Stock prices are real, pushed on chain by the agent from Yahoo Finance (Stooq as a fallback).

## What is in here

| Path | What it is |
|---|---|
| `src/IndexVault.sol` | the index vault (the part that would go to mainnet) |
| `src/EarnVault.sol` | the lending pool behind Earn |
| `src/BundleFactory.sol` | lets anyone make their own index vault from the listed stocks |
| `src/PushOracle.sol` | keeper-pushed price oracle with a staleness check |
| `src/testnet/` | test dollar with faucet, test stock token, test exchange |
| `script/Deploy.s.sol` | deploys everything and writes `web/deployments.<chainId>.json` |
| `agent/` | pushes real stock prices, rebalances drifted indexes and sells down unsafe loans |
| `web/` | the web app: Indexes, Make, Stocks, Earn, Agents, Portfolio with faucet, Ledger, Proof, Docs |
| `test/*.t.sol` | 48 contract tests, including fuzz and random-sequence tests |
| `test/activity.mjs` | checks how the site reads its history |
| `test/mcp.mjs` | drives the agent connection with the official MCP clients, new and old |
| `test/smoke.mjs` | end-to-end check on a local chain using the web app's own code |
| `test/browser.mjs` | drives the real page in headless Chrome with a stand-in wallet |
| `test/run-local.sh` | one command: fresh local chain, deploy, agent pass, both checks above |

## Live on Ink Sepolia

Deployed 28 Dec 2026. Chips, Banks, Energy, Health, ten more stocks and an Earn pool for all six indexes followed on 30 Dec 2026. Addresses are in `web/deployments.763373.json`.

| Contract | Address |
|---|---|
| Mag 7 Index (sMAG7) | `0x22E25355fBbFFBB02d7798219E0037a4c8deCA92` |
| Crypto Equities Index (sCRYPTO) | `0xacD566b2d0Bf672eF90C0E0A77B2B7Ce8Da4fda3` |
| Chips Index (sCHIPS) | `0xDccAfE4De71a2a795F799B31Fe248093aF6aA4f2` |
| Banks Index (sBANKS) | `0x7C99C8e1Db66d2686d62c2166505d2F7D1f301C4` |
| Energy Index (sENERGY) | `0x2C7efCE3BB82249C6802C64B0C94bb2810afa2A1` |
| Health Index (sHEALTH) | `0x841b21Fcd66107b7191D4BF787aB8068641E1F64` |
| Earn | `0xB7348672c8B39d45DfDe174dE519BD46cC3a1E3e` |
| Bundle maker | `0x7afE6E0ACb20D9f139320235F2D2D21844644DF7` |
| Test dollar (tUSD) | `0xEF2DFDC05c7DD416d77c5682a659E481643b0222` |
| Price oracle | `0x7844D59dba1bd0d7128B0D5af44fd3aC0d65db9a` |
| Test exchange | `0xEA9C2fDc74E5f334DD38DeA423E64D8b7594677d` |

The stock list in a bundle maker is fixed, so the one that lists 50 stocks replaced an earlier one with 40 (`0x90e66f09263FbDFFBB8195C25C81aF8a16b4dD0F`), which nobody had used.

An Earn pool's rules are fixed too, so the one that takes all six indexes replaced an earlier one that took only Mag 7 and Crypto Equities (`0xcb678a86633fa07755243Dc5958f577055E15153`). The earlier pool still works. Anyone with money in it sees it on the Earn page and can take it out, and the agent still watches its loans.

Deployer, oracle keeper and fee treasury are all the testnet-only wallet `0xcF902885e9DCA28889FD7668A26784E3b999344B`. Its key lives only in the Vercel project's `PRIVATE_KEY` setting.

The site runs on Vercel (project `sheaf-index`). `api/agent.js` is the hosted agent: Vercel calls it once a day, and the site calls it whenever someone opens it, so prices refresh without a server. `api/deploy.js` is a one-time hosted deployer, locked behind a token; the live site does not include it.

## Deploy to Ink Sepolia

You need a computer with Node.js and Foundry (`curl -L https://foundry.paradigm.xyz | bash && foundryup`).

```bash
npm install
npm run build      # bundles viem, the 3D scene and the font into web/
forge test

# 1. a fresh testnet-only wallet, with test ETH from https://inkonchain.com/faucet
cast wallet import sheaf-deployer --interactive

# 2. deploy (writes web/deployments.763373.json)
forge script script/Deploy.s.sol --rpc-url ink_sepolia --account sheaf-deployer --broadcast \
  --verify --verifier blockscout --verifier-url https://explorer-sepolia.inkonchain.com/api/

# 3. start the agent (same wallet is the price keeper by default)
PRIVATE_KEY=0x... npm run agent

# 4. look at the app locally
npm run web        # http://localhost:5173
```

To put the app online, deploy the repo root to Vercel: `vercel.json` sets the build and serves `web/` with the `api/` functions. Commit `web/deployments.763373.json` so the site knows the addresses.

The agent has to keep running for prices to stay fresh: a small always-on server, or `node agent/agent.js --once` on a schedule every few minutes. If it stops for more than 4 days, deposits and dollar withdrawals pause until prices are pushed again; stock-token withdrawals keep working.

## Try it locally first

```bash
bash test/run-local.sh      # needs anvil, forge and Chrome; prints "browser test passed" at the end
```

To click around yourself: run `anvil`, deploy with `--rpc-url local` and anvil's public test key, then `npm run web` and open `http://localhost:5173/?chain=31337`.

## Settings

- Fee: 0.10% on deposit and on withdrawal, paid to the treasury (hard cap in the contract: 1%).
- Rebalance limit: 0.5% on testnet so you see it happen. 2% is a more sensible mainnet value.
- Both are set per index in `script/Deploy.s.sol` and cannot be changed afterwards.

## Before mainnet

This is a testnet build. Going live with real assets needs, at minimum:

1. A venue adapter that trades real tokenized stocks (replacing `TestExchange`), with slippage limits.
2. An independent price feed instead of a single keeper pushing prices.
3. An audit of `IndexVault.sol` and `EarnVault.sol`.
4. A check of what the tokenized-stock issuer allows (who may hold and trade them).

## Status

Live on Ink Sepolia: all six indexes, Earn for all six and the bundle maker are deployed, and the hosted agent is pushing real prices. Contract tests pass, and the web page (faucet, deposit, both kinds of withdrawal, lend, borrow, repay) was run end to end in headless Chrome against a local chain with a stand-in wallet. The page has not been tried with a real wallet app yet.

## The interface

The site is plain ES modules in `web/`, with no framework. `npm run build` makes the bundled files:

- `app.js` start-up, wallet, data loading and events
- `ui/stage.js` the live 3D bundle (three.js, built into `web/stage.js`): one rod per stock, height is today's move; add `?quality=full` to stop it dropping detail on slow machines
- `views.js` every page
- `home.js` the long home page: price strip, the six indexes side by side, market table, steps, calculator, comparison
- `earn.js` the Earn page: lend, borrow, repay, what each index allows, and the open loans
- `agents.js` the Agents page, `handoff.js` links that fill in a form
- `make.js` the Make page: stock picker, shares, preview, and bundles people made
- `logos.js` company logos from Ticker Logos; the footer credit link is a condition of using them
- `cord.js` the hanging bulb that switches light and dark
- `docs.js` the written guide and questions
- `charts.js` the backtest and the charts
- `core.js` shared state and formatting, `lib.js` chain reads and writes
- `api/hedge.js` the way to Nado's testnet for the Protect page: markets, a wallet's shorts, and passing on orders the wallet has already signed. It holds no key
- `api/nado.js` what the same stocks cost on Nado, Ink's order-book exchange. Shown beside our prices, never used by the contracts
- `api/history.js` a year of real daily closes for the charts (Yahoo Finance, Stooq as fallback)

`bash test/run-local.sh` runs the contracts, the agent and a headless-browser pass over every page and at phone width.

## Agents

`api/mcp.js` is an MCP server at `/api/mcp`, built on the official TypeScript SDK. It speaks the 2026-07-28 version
of the protocol and the older ones. It is open to anyone and has no key, so it cannot sign or send anything.

- 9 tools read: overview, bundles, stocks, a backtest of any mix, a price check against Nado, Earn, a wallet by its public address, and activity.
- 8 tools prepare: test dollars, deposit, withdraw, new bundle, lend, take back, borrow, repay. Each one checks the
  step against the live contracts and returns a link such as `/#/do/deposit?symbol=sMAG7&amount=200`.
- `web/handoff.js` turns that link into a filled-in form. The person checks it and signs in their own wallet.

Names of bundles made by people are written by strangers. The server tells agents to treat them as labels only.

## Make your own

`src/BundleFactory.sol` creates a normal `IndexVault` for whoever calls it. It only accepts the listed stocks,
2 to 20 of them, at least 1% each, with a first deposit of $10 or more. Symbols are unique, and real tickers are
kept back so a bundle cannot pose as a stock. The 0.10% entry and exit fees go to the maker. Neither the factory
nor the bundles have an owner. The agent rebalances made bundles too, up to six per pass among the newest 100.

## Earn

`src/EarnVault.sol` is a lending pool (ERC-4626 for lenders). Bundle holders lock index tokens and borrow
test dollars without selling them. One pool serves all six indexes, and each has its own limits:

| Index | Borrow up to | Sold past | Can fall first | Its worst week in a year |
|---|---|---|---|---|
| Health | 55% | 70% | 21% | 8% |
| Mag 7 | 50% | 65% | 23% | 11% |
| Banks | 50% | 65% | 23% | 11% |
| Energy | 50% | 65% | 23% | 11% |
| Chips | 40% | 55% | 27% | 24% |
| Crypto Equities | 35% | 50% | 30% | 26% |

The rule behind them: a loan at its limit must have room for that index's own worst week (five trading days or
fewer) in a year of real closing prices, 30 Dec 2025 to 29 Dec 2026. That is room for a bad week, not a bad year. The
Earn page works the last column out again from today's prices, next to how many such loans would have been sold.

The limits are set when a pool is made and cannot change. Bundles people make are not accepted. Each loan stands
alone against its own index, but lenders share one pool, so a loss on any index is shared by all of them.

A tenth of interest and 3% of each forced sale build a reserve that takes losses before lenders.
Nobody can withdraw that reserve, and the contract has no owner. The agent sells down unsafe loans on every pass.

Not audited. Before real money it needs an audit, an independent price feed, a real venue to sell into,
and an agent that runs all the time rather than on visits and once a day.
