const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

const defaults = { participation: 5000, majority: 5000, absoluteYes: 4000 };
const examples = [
  [60,20,[true,true,true]], [51,49,[true,true,true]], [40,10,[false,true,true]],
  [30,20,[false,true,false]], [40,0,[false,false,false]], [45,50,[false,false,false]],
  [26,24,[false,true,false]],
];
const bps = 10000;
function evaluate(yes, no, total, terms) {
  const turnout = yes + no;
  const double = turnout * bps >= total * terms.participation && yes * bps > turnout * terms.majority;
  return [yes * bps > total * 5000, double, double && yes * bps >= total * terms.absoluteYes];
}
function minimum(terms) {
  const quorum = terms.participation;
  const majority = Math.floor(quorum * terms.majority / bps) + 1;
  return [5001, majority, Math.max(majority, terms.absoluteYes)];
}
function randomGenerator(seed) {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

function simulate() {
  const seed = 20261130;
  const samplesPerCell = 500;
  const random = randomGenerator(seed);
  const results = [];
  const grids = {
    contributors: [5, 20, 100],
    distributions: ["equal", "moderate", "whale60"],
    participate: [0.3, 0.5, 0.8],
    support: [0.35, 0.55, 0.75],
    terms: [
      { participation: 4000, majority: 5000, absoluteYes: 3000 },
      defaults,
      { participation: 6000, majority: 6000, absoluteYes: 5000 },
    ],
  };
  for (const contributors of grids.contributors)
  for (const distribution of grids.distributions)
  for (const participate of grids.participate)
  for (const support of grids.support)
  for (const terms of grids.terms) {
    const stats = ["A", "B", "C"].map((group, index) => ({
      group, passed: 0, sumSupport: 0, minSupport: null, passedAtLowTurnout: 0, theoreticalMinBps: minimum(terms)[index],
    }));
    let actualLowTurnout = 0;
    for (let sample = 0; sample < samplesPerCell; sample++) {
      const weights = Array.from({ length: contributors }, (_, i) => {
        if (distribution === "whale60") return i === 0 ? 3 * (contributors - 1) : 2;
        return distribution === "equal" ? 1 : 1 + Math.floor(random() * 10);
      });
      let yes = 0, no = 0, total = 0;
      for (const weight of weights) {
        total += weight;
        if (random() >= participate) continue;
        if (random() < support) yes += weight;
        else no += weight;
      }
      const lowTurnout = (yes + no) * 2 < total;
      if (lowTurnout) actualLowTurnout++;
      evaluate(yes, no, total, terms).forEach((passed, index) => {
        if (!passed) return;
        const row = stats[index];
        const supportRatio = yes / total;
        row.passed++;
        row.sumSupport += supportRatio;
        row.minSupport = row.minSupport === null ? supportRatio : Math.min(row.minSupport, supportRatio);
        if (lowTurnout) row.passedAtLowTurnout++;
      });
    }
    results.push({
      contributors, distribution, participate, support, terms, actualLowTurnout,
      groups: stats.map(({ sumSupport, ...row }) => ({
        ...row, passRate: row.passed / samplesPerCell,
        meanSupport: row.passed ? sumSupport / row.passed : null,
        lowTurnoutPassRate: actualLowTurnout ? row.passedAtLowTurnout / actualLowTurnout : null,
      })),
    });
  }
  const defaultsOnly = results.filter(row => row.terms === defaults);
  const defaultTotals = ["A","B","C"].map((group, i) => {
    const passed = defaultsOnly.reduce((sum, row) => sum + row.groups[i].passed, 0);
    return { group, passed, trials: defaultsOnly.length * samplesPerCell, passRate: passed / (defaultsOnly.length * samplesPerCell) };
  });
  return { method: "纯程序仿真", prng: "xorshift32", seed, samplesPerCell, totalSamples: results.length * samplesPerCell, grids, defaultTotals, results };
}

async function onChain() {
  const [creator, yesVoter, noVoter, nonVoter] = await ethers.getSigners();
  const factory = await ethers.deployContract("CrowdfundingFactory");
  const start = (await ethers.provider.getBlock("latest")).timestamp;
  const results = [];
  for (const [yes, no, expected] of examples) {
    const abstain = 100 - yes - no;
    const simulated = evaluate(yes, no, 100, defaults);
    assert.deepEqual(simulated, expected);
    const id = await factory.projectCount();
    await factory.createProject({
      name: "治理对照", description: "核验实际合约决策", target: 100,
      fundingDeadline: start + 86400, usageDeadline: start + 172800, terms: defaults,
    });
    const project = await ethers.getContractAt("Crowdfunding", await factory.projects(id));
    for (const [person, amount] of [[yesVoter, yes], [noVoter, no], [nonVoter, abstain]]) {
      if (amount) await project.connect(person).contribute({ value: amount });
    }
    await project.createProposal("测试申请", 1, creator.address, 86400);
    if (yes) await project.connect(yesVoter).vote(0, true);
    if (no) await project.connect(noVoter).vote(0, false);
    const thresholds = Array.from(await project.thresholds(0));
    assert.equal(thresholds.every(Boolean), simulated[2]);
    results.push({ yes, no, abstain, simulated, thresholds, project, deadline: (await project.proposal(0)).deadline });
  }
  await ethers.provider.send("evm_setNextBlockTimestamp", [Number(results.at(-1).deadline)]);
  return {
    method: "真实 Crowdfunding 合约，仅链上执行 C 组，A/B 来自整数公式",
    results: await (async () => {
      const settled = [];
      for (const { project, deadline, ...result } of results) {
        const tx = await project.settleProposal(0);
        const receipt = await tx.wait();
        const approved = (await project.proposal(0)).decision === 1n;
        assert.equal(approved, result.simulated[2]);
        settled.push({ ...result, approved, gasUsed: Number(receipt.gasUsed) });
      }
      return settled;
    })(),
  };
}

module.exports = { simulate, onChain };
