const fs = require("node:fs/promises");
const path = require("node:path");
const compareBudget = require("./budget-comparison");
const voting = require("./voting-comparison");

async function main() {
  const dir = path.join(__dirname, "results");
  await fs.mkdir(dir, { recursive: true });
  const command = "npm run experiment";
  const results = {
    "budget-chain": await compareBudget(),
    "voting-chain": await voting.onChain(),
    "voting-simulation": voting.simulate(),
  };
  for (const [name, data] of Object.entries(results)) {
    await fs.writeFile(path.join(dir, name + ".json"), JSON.stringify({ command, ...data }, null, 2) + "\n");
  }
  console.table(results["budget-chain"].groups.map(({ group, overcommitEth, totalTransactionGas }) => ({ group, overcommitEth, totalTransactionGas })));
  console.table(results["voting-simulation"].defaultTotals);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
