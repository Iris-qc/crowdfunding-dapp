const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const TOTAL = 10000;
const DEFAULT = { Q: 5000, S: 5000, A: 4000 };
const DEFAULTS = [{ id: "absolute", title: "绝对多数" }, { id: "dual", title: "双重门槛", ...DEFAULT, A: 0 }, { id: "default", title: "默认三门槛", ...DEFAULT }];
const CANDIDATES = [
  { id: "redundant", title: "第三门槛冗余", Q: 5000, S: 5000, A: 2500 },
  { id: "approve35", title: "绝对赞成 35%", Q: 5000, S: 5000, A: 3500 },
  DEFAULTS[2],
  { id: "approve45", title: "绝对赞成 45%", Q: 5000, S: 5000, A: 4500 },
  { id: "quorum60", title: "参与率 60%", Q: 6000, S: 5000, A: 4000 },
  { id: "support60", title: "参与者赞成 >60%", Q: 5000, S: 6000, A: 4000 },
  { id: "quorumOverlap", title: "绝对赞成 60%", Q: 5000, S: 5000, A: 6000 },
];

function passes(yes, no, { id, Q, S, A }) {
  if (id === "absolute") return yes * 2 > TOTAL;
  const turnout = yes + no;
  return turnout >= Q && yes * TOTAL > turnout * S && yes >= A;
}

function distribute(count, top) {
  const rest = TOTAL - top;
  const base = Math.floor(rest / (count - 1));
  return [top, ...Array.from({ length: count - 1 }, (_, i) => base + (i < rest % (count - 1) ? 1 : 0))];
}

function rng(seed) {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function summarize(rows, rule) {
  const counts = { TP: 0, TN: 0, FP: 0, FN: 0, fpAmount: 0, fnAmount: 0, extraGood: 0, extraBad: 0 };
  for (const row of rows) {
    const ok = passes(row.yes, row.no, rule);
    counts[ok ? (row.good ? "TP" : "FP") : (row.good ? "FN" : "TN")]++;
    if (ok && !row.good) counts.fpAmount += row.amount;
    if (!ok && row.good) counts.fnAmount += row.amount;
    if (!ok && rule.Q !== undefined && passes(row.yes, row.no, { ...rule, A: 0 })) {
      counts[row.good ? "extraGood" : "extraBad"]++;
    }
  }
  return {
    ...rule, ...counts,
    reasonableApproval: counts.TP / (counts.TP + counts.FN),
    unreasonableApproval: counts.FP / (counts.FP + counts.TN),
    absoluteRedundant: rule.Q === undefined ? null : rule.A * TOTAL <= rule.Q * rule.S,
    participationRedundant: rule.Q === undefined ? null : rule.A >= rule.Q,
  };
}

// 每组找到同时不劣于其他两组的闭区间，等成本边界允许并列。
function costIntervals(metrics) {
  return metrics.map(rule => {
    let lower = 0, upper = Infinity;
    for (const other of metrics) {
      const slope = rule.FP - other.FP;
      const offset = other.FN - rule.FN;
      if (slope > 0) upper = Math.min(upper, offset / slope);
      if (slope < 0) lower = Math.max(lower, offset / slope);
      if (slope === 0 && offset < 0) upper = -1;
    }
    return { id: rule.id, interval: lower <= upper ? [lower, Number.isFinite(upper) ? upper : null] : null };
  });
}

function comparisons(rows) {
  const mechanisms = DEFAULTS.map(rule => summarize(rows, rule));
  const switches = {};
  for (const [label, wider, narrower] of [["B_minus_C", DEFAULTS[1], DEFAULTS[2]], ["C_minus_A", DEFAULTS[2], DEFAULTS[0]]]) {
    switches[label] = { good: 0, bad: 0, goodAmount: 0, badAmount: 0 };
    for (const row of rows) {
      const broad = passes(row.yes, row.no, wider), narrow = passes(row.yes, row.no, narrower);
      assert(!narrow || broad, "通过集合关系不一致");
      if (!broad || narrow) continue;
      switches[label][row.good ? "good" : "bad"]++;
      switches[label][row.good ? "goodAmount" : "badAmount"] += row.amount;
    }
  }
  return { samples: rows.length, mechanisms, switches, costs: costIntervals(mechanisms) };
}

function historical(root) {
  const dir = path.join(root, "experiments/baseline-results");
  const source = fs.readFileSync(path.join(dir, "samples.csv"));
  const summary = JSON.parse(fs.readFileSync(path.join(dir, "simulation.json"), "utf8"));
  const actual = new Map();
  const [header, ...lines] = source.toString("utf8").trim().split(/\r?\n/);
  assert(header.endsWith("参与地址数,投票向量"));
  const rows = lines.map(line => {
    const [structure, behavior, size, , , , good, amount, yes, no, count, ballot] = line.split(",");
    const top = summary.parameters.structures[structure];
    const weights = distribute(+size, Math.round(behavior === "表决权集中且大额偏向" ? Math.max(.45, top) * TOTAL : top * TOTAL) || Math.floor(TOTAL / +size));
    let y = 0, n = 0, participants = 0;
    for (const [index, vote] of [...ballot].entries()) {
      if (vote === "Y") y += weights[index];
      if (vote === "N") n += weights[index];
      if (vote !== "-") participants++;
    }
    assert.equal(ballot.length, +size);
    assert.deepEqual([y, n, participants], [+yes, +no, +count]);
    const maximum = Math.max(...weights);
    const key = [structure, behavior, maximum].join("/");
    actual.set(key, (actual.get(key) ?? 0) + 1);
    return { good: good === "1", amount: +amount, yes: y, no: n, maximum };
  });
  const result = comparisons(rows);
  assert.equal(result.samples, summary.sampleCount);
  for (const [i, rule] of result.mechanisms.entries()) {
    const old = summary.rows[0].mechanisms[i];
    assert.deepEqual([rule.TP, rule.FP, rule.fpAmount], [old.validPass, old.invalidPass, old.inappropriateAmount]);
  }
  for (const scan of summary.scan) {
    const recalculated = summarize(rows, { ...scan, id: "historicalScan" });
    assert.deepEqual([recalculated.TP, recalculated.FP], [scan.good, scan.bad]);
  }
  return {
    ...result, source: "experiments/baseline-results/samples.csv", sha256: createHash("sha256").update(source).digest("hex"),
    seed: summary.seed, checkedScanSettings: summary.scan.length,
    actualWeights: [...actual].map(([key, count]) => {
      const [nominal, behavior, maximum] = key.split("/");
      return { nominal, behavior, maximum: +maximum, count };
    }),
    groupsByMaximum: [2000, 4000, 5000, 10000].map((upper, i, edges) => {
      const lower = edges[i - 1] ?? 0;
      return { lower, upper, ...comparisons(rows.filter(row => row.maximum > lower && row.maximum <= upper)) };
    }),
  };
}

const BASE = { name: "均匀基线", top: 500, turnout: .7, goodAccuracy: .8, badAccuracy: .8 };
const SCENARIOS = [
  { id: "balanced", ...BASE, parent: null },
  { id: "concentrated", ...BASE, parent: "balanced", name: "单一地址 45%", top: 4500 },
  { id: "low", ...BASE, parent: "balanced", name: "较低参与", turnout: .4 },
  { id: "mixed", ...BASE, parent: "balanced", name: "判断能力差异", spread: .12 },
  { id: "biased", ...BASE, parent: "concentrated", name: "45% 地址偏向不合理申请", top: 4500, topBadBias: .45 },
  { id: "uncertain", ...BASE, parent: "balanced", name: "较弱辨别能力", goodAccuracy: .65, badAccuracy: .65 },
];
const SEEDS = [20261202, 21876541, 8467703];
const PER_SEED = 1000;

function simulate(out) {
  const raw = ["scenario,seed,trial,reasonable,amountUnits,yesBps,noBps,ballot"];
  const groups = SCENARIOS.map(scenario => {
    const weights = distribute(20, scenario.top);
    const grouped = SEEDS.map(seed => {
      const random = rng(seed);
      return Array.from({ length: PER_SEED }, (_, trial) => {
        const good = trial % 2 === 0;
        const amount = 1 + Math.floor(random() * 20);
        let yes = 0, no = 0, ballot = "";
        weights.forEach((weight, index) => {
          const participates = random() < scenario.turnout;
          const draw = random();
          const accuracy = (good ? scenario.goodAccuracy : scenario.badAccuracy) + (scenario.spread ?? 0) * (index % 2 === 0 ? 1 : -1);
          const probability = good ? accuracy : 1 - accuracy + (index === 0 ? scenario.topBadBias ?? 0 : 0);
          if (!participates) ballot += "-";
          else if (draw < probability) { yes += weight; ballot += "Y"; }
          else { no += weight; ballot += "N"; }
        });
        raw.push([scenario.id, seed, trial, +good, amount, yes, no, ballot].join(","));
        return { good, amount, yes, no };
      });
    });
    const rows = grouped.flat();
    const equivalent = new Map();
    for (const rule of CANDIDATES) {
      const signature = rows.map(row => Number(passes(row.yes, row.no, rule))).join("");
      const group = equivalent.get(signature) ?? [];
      group.push(rule.id);
      equivalent.set(signature, group);
    }
    return {
      ...scenario, weights, ...comparisons(rows),
      observedTurnout: rows.reduce((sum, row) => sum + row.yes + row.no, 0) / (TOTAL * rows.length),
      seeds: grouped.map((items, index) => ({ seed: SEEDS[index], ...comparisons(items) })),
      parameters: CANDIDATES.map(rule => summarize(rows, rule)),
      sampleEquivalent: [...equivalent.values()].filter(ids => ids.length > 1),
    };
  });
  fs.writeFileSync(path.join(out, "voting-samples.csv"), raw.join("\n") + "\n");
  return { seeds: SEEDS, perSeed: PER_SEED, sampleCount: raw.length - 1, groups };
}

module.exports = { historical, simulate, passes, costIntervals };
