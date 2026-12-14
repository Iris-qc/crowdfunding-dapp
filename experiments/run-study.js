const fs = require("node:fs");
const path = require("node:path");
const voting = require("./voting-analysis");
const budget = require("./dynamic-budget");
const figures = require("./study-figures");

const root = path.join(__dirname, "..");
const out = path.join(__dirname, "study-results");
fs.mkdirSync(out, { recursive: true });
const history = voting.historical(root);
const controlled = voting.simulate(out);
const { raw: budgetSamples, ...dynamic } = budget.experiment();
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
write(path.join(out, "historical-reanalysis.json"), history);
write(path.join(out, "controlled-voting.json"), controlled);
write(path.join(out, "dynamic-budget.json"), dynamic);
fs.writeFileSync(path.join(out, "budget-samples.jsonl"), budgetSamples.map(row => JSON.stringify(row)).join("\n") + "\n");
figures(out, history, controlled);
const research = {
  historical: Object.fromEntries(["samples", "switches", "costs", "mechanisms"].map(key => [key, history[key]])),
  voting: { ...controlled, groups: controlled.groups.map(({ seeds, ...group }) => group) },
  budget: {
    initialBudgetUnits: dynamic.initialBudgetUnits,
    examples: dynamic.illustrative.map(({ id, title, deadline, outcomes }) => ({
      id, title, deadline, outcomes: outcomes.map(({ trace, finalNeeds, ...row }) => row),
    })),
    groups: dynamic.groups,
  },
};
write(path.join(root, "frontend/src/research-study.generated.json"), research);
console.table(history.mechanisms.map(({ id, TP, FP, FN, fpAmount, fnAmount }) => ({ id, TP, FP, FN, fpAmount, fnAmount })));
console.log(JSON.stringify({ switches: history.switches, costs: history.costs, votingSamples: controlled.sampleCount, budgetReplications: budgetSamples.length }, null, 2));
