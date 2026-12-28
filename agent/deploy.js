// Deploys the whole Sheaf testnet stack with viem. Mirrors script/Deploy.s.sol, for places where
// Foundry is not available (the hosted one-time deploy endpoint).
import { getContractAddress, encodeDeployData, encodeFunctionData } from "viem";

export const STOCKS = [
  ["AAPL", "Apple", 250], ["MSFT", "Microsoft", 480], ["NVDA", "Nvidia", 180], ["GOOGL", "Alphabet", 300],
  ["AMZN", "Amazon", 230], ["META", "Meta", 650], ["TSLA", "Tesla", 400],
  ["COIN", "Coinbase", 250], ["HOOD", "Robinhood", 110], ["MSTR", "Strategy", 170], ["CRCL", "Circle", 90],
];
const FEE_BPS = 10n; // 0.10%
const DRIFT_BPS = 50n; // 0.5% on testnet
const MAX_PRICE_AGE = 4n * 86400n;

/**
 * @param art     { TestUSD, PushOracle, TestExchange, TestStock, IndexVault }: each { abi, bytecode }
 * @param prices  optional array of 1e18 USD prices in STOCKS order (null entries fall back to the seed)
 */
export async function deployAll({ pub, wallet, account, art, prices = [], treasury }) {
  const me = account.address;
  const chainId = await pub.getChainId();
  let nonce = await pub.getTransactionCount({ address: me, blockTag: "pending" });
  const startBlock = await pub.getBlockNumber();
  const addr = (n) => getContractAddress({ from: me, nonce: BigInt(n) });

  const usd = addr(nonce), oracle = addr(nonce + 1), exchange = addr(nonce + 2);
  const tokens = STOCKS.map((_, i) => addr(nonce + 4 + i));
  const mag = addr(nonce + 16), crypto = addr(nonce + 17);
  const seed = STOCKS.map((s, i) => prices[i] ?? BigInt(s[2]) * 10n ** 18n);
  const create = (a, args, gas) => ({ data: encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args }), gas });
  const call = (to, a, functionName, args, gas) => ({ to, data: encodeFunctionData({ abi: a.abi, functionName, args }), gas });
  const vault = (name, symbol, toks, weights) =>
    create(art.IndexVault, [name, symbol, usd, oracle, exchange, treasury ?? me, FEE_BPS, DRIFT_BPS, toks, weights], 5_000_000n);

  // Later transactions depend on earlier ones that are not mined yet, so gas is given explicitly
  // (estimation would fail) and every nonce is set by hand.
  const txs = [
    create(art.TestUSD, [], 1_500_000n),
    create(art.PushOracle, [me, MAX_PRICE_AGE], 1_200_000n),
    create(art.TestExchange, [usd, oracle], 1_200_000n),
    call(usd, art.TestUSD, "setExchange", [exchange], 120_000n),
    ...STOCKS.map(([ticker, name]) => create(art.TestStock, [`Test ${name}`, `t${ticker}`, exchange], 1_200_000n)),
    call(oracle, art.PushOracle, "setPrices", [tokens, seed], 900_000n),
    vault("Sheaf Mag 7 Index", "sMAG7", tokens.slice(0, 7), [1428, 1428, 1428, 1428, 1428, 1428, 1432]),
    vault("Sheaf Crypto Equities Index", "sCRYPTO", tokens.slice(7), [2500, 2500, 2500, 2500]),
  ];

  const hashes = [];
  for (const tx of txs) hashes.push(await wallet.sendTransaction({ ...tx, nonce: nonce++ }));
  const receipts = await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash, timeout: 50_000 })));
  const failed = receipts.findIndex((r) => r.status !== "success");
  if (failed >= 0) throw new Error(`transaction ${failed} of ${txs.length} reverted: ${hashes[failed]}`);
  const gasUsed = receipts.reduce((s, r) => s + r.gasUsed, 0n);

  return {
    deployment: {
      chainId, deployBlock: Number(startBlock), usd, oracle, exchange, vaults: [mag, crypto],
      stocks: STOCKS.map(([ticker, name], i) => ({ ticker, name, address: tokens[i] })),
    },
    gasUsed: gasUsed.toString(),
    deployer: me,
  };
}
