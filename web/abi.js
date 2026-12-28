// Human-readable ABIs shared by the web app and the agent.
export const vaultAbi = [
  "struct Component { address token; uint16 weightBps; uint8 decimals; }",
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function components() view returns (Component[])",
  "function holdingsValue() view returns (uint256[] values, uint256 total)",
  "function sharePrice() view returns (uint256)",
  "function needsRebalance() view returns (bool)",
  "function feeBps() view returns (uint256)",
  "function driftBps() view returns (uint256)",
  "function deposit(uint256 usdAmount, uint256 minShares) returns (uint256)",
  "function redeem(uint256 shares, uint256 minUsdOut) returns (uint256)",
  "function redeemInKind(uint256 shares)",
  "function rebalance()",
  "event Deposited(address indexed user, uint256 usdIn, uint256 fee, uint256 sharesOut)",
  "event Redeemed(address indexed user, uint256 sharesIn, uint256 usdOut, uint256 fee)",
  "event RedeemedInKind(address indexed user, uint256 sharesIn)",
  "event Rebalanced(address indexed caller, uint256 navBefore, uint256 navAfter)",
];

export const erc20Abi = ["function balanceOf(address) view returns (uint256)"];
export const exchangeAbi = ["function SPREAD_BPS() view returns (uint256)"];

export const usdAbi = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function drip()",
  "function lastDrip(address) view returns (uint256)",
];

export const oracleAbi = [
  "function entries(address) view returns (uint192 price, uint64 updatedAt)",
  "function maxAge() view returns (uint256)",
  "function setPrices(address[] tokens, uint256[] prices)",
];

export const earnAbi = [
  "struct LoanView { address user; address index; uint256 locked; uint256 debt; }",
  "function totalAssets() view returns (uint256)",
  "function totalDebt() view returns (uint256)",
  "function available() view returns (uint256)",
  "function reserve() view returns (uint256)",
  "function utilizationBps() view returns (uint256)",
  "function borrowRateBps() view returns (uint256)",
  "function lendRateBps() view returns (uint256)",
  "function markets(address index) view returns (uint16 borrowBps, uint16 safetyBps)",
  "function loans(address user, address index) view returns (uint128 locked, uint128 scaled)",
  "function debtOf(address user, address index) view returns (uint256)",
  "function canLiquidate(address user, address index) view returns (bool)",
  "function loanCount() view returns (uint256)",
  "function openLoans(uint256 from, uint256 count) view returns (LoanView[])",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
  "function borrow(address index, uint256 lock, uint256 usdOut)",
  "function repay(address index, uint256 usdIn, uint256 unlock)",
  "function liquidate(address user, address index) returns (uint256)",
  "event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)",
  "event Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)",
  "event Borrowed(address indexed user, address indexed index, uint256 locked, uint256 usdOut)",
  "event Repaid(address indexed user, address indexed index, uint256 usdIn, uint256 unlocked)",
  "event Liquidated(address indexed user, address indexed index, address indexed caller, uint256 sold, uint256 repaid, uint256 lost)",
  "error OverLimit()",
  "error LoanTooSmall()",
  "error NotEnoughCash()",
  "error LoanIsSafe()",
  "error NothingToDo()",
  "error StalePrice(address token, uint256 updatedAt)",
];
