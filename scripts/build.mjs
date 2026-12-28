// Build step for hosting. No Foundry needed:
//   1. compile the contracts with solc and write abi + bytecode to api/_artifacts/
//   2. bundle viem for the browser into web/vendor.js
//   3. copy the fonts into web/fonts/
import { build } from "esbuild";
import { createRequire } from "node:module";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);

// ---- 1. contracts
const solc = require("solc");
const names = ["IndexVault", "EarnVault", "BundleFactory", "PushOracle", "TestUSD", "TestStock", "TestExchange"];
const files = ["src/IndexVault.sol", "src/EarnVault.sol", "src/BundleFactory.sol", "src/PushOracle.sol", "src/testnet/TestUSD.sol", "src/testnet/TestStock.sol", "src/testnet/TestExchange.sol"];
const input = {
  language: "Solidity",
  sources: Object.fromEntries(files.map((f) => [f, { content: readFileSync(f, "utf8") }])),
  settings: {
    optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun",
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};
const findImports = (path) => {
  for (const p of [path, `node_modules/${path}`]) if (existsSync(p)) return { contents: readFileSync(p, "utf8") };
  return { error: `not found: ${path}` };
};
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
if (errors.length) {
  for (const e of errors) console.error(e.formattedMessage);
  process.exit(1);
}
mkdirSync("api/_artifacts", { recursive: true });
for (const [i, name] of names.entries()) {
  const c = out.contracts[files[i]][name];
  writeFileSync(`api/_artifacts/${name}.js`, `export default ${JSON.stringify({ abi: c.abi, bytecode: "0x" + c.evm.bytecode.object })};\n`);
  console.log(`compiled ${name}: ${c.evm.bytecode.object.length / 2} bytes`);
}

// ---- 2. viem for the browser
await build({ entryPoints: ["web/vendor-entry.js"], bundle: true, format: "esm", minify: true, target: "es2022", outfile: "web/vendor.js" });
// the 3D bundle on the home and index pages
await build({ entryPoints: ["ui/stage.js"], bundle: true, format: "esm", minify: true, target: "es2022", outfile: "web/stage.js" });

// ---- 3. fonts
mkdirSync("web/fonts", { recursive: true });
for (const [pkg, file] of [
  ["geologica", "geologica-latin-wght-normal.woff2"],
]) {
  const from = `node_modules/@fontsource-variable/${pkg}/files/${file}`;
  if (existsSync(from)) copyFileSync(from, `web/fonts/${file}`);
}
console.log("build done");
