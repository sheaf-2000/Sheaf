import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const MULTICALL = { 763373: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } }; // many reads in one call
const DEFAULT_RPC = { 763373: "https://rpc-gel-sepolia.inkonchain.com", 31337: "http://127.0.0.1:8545" };

export function makeClients(chainId, privateKey, rpcUrl) {
  const rpc = rpcUrl ?? DEFAULT_RPC[chainId];
  if (!rpc) throw new Error(`no RPC known for chain ${chainId}`);
  const chain = { id: chainId, name: `chain ${chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } }, contracts: MULTICALL[chainId] };
  const account = privateKeyToAccount(privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`);
  return {
    account,
    pub: createPublicClient({ chain, transport: http(rpc), batch: { multicall: { batchSize: 8192 } } }),
    wallet: createWalletClient({ account, chain, transport: http(rpc) }),
  };
}
