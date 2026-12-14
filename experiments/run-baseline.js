const fs=require("node:fs");
const {spawnSync}=require("node:child_process");
function run(entry) {
  const result=spawnSync(process.execPath,entry,{stdio:"inherit"});
  if(result.status!==0) process.exit(result.status ?? 1);
}
run(["experiments/baseline-simulation.js"]);
run(["node_modules/hardhat/internal/cli/cli.js","run","experiments/baseline-budget.js"]);
fs.writeFileSync("frontend/src/research.generated.json",JSON.stringify({
  simulation:require("./baseline-results/simulation.json"),budget:require("./baseline-results/budget.json"),
},null,2)+"\n");
