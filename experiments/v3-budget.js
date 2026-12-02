const assert = require("node:assert/strict");

const INITIAL = 100;
const SEEDS = [20261202, 21876541, 8467703];

function random(seed) {
  let state = seed >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function simulate(requests, { deadline, retry }, reserve, keepTrace = false) {
  let available = INITIAL;
  let reserved = 0;
  let paid = 0;
  let reservationDays = 0;
  const trace = [];
  const needs = requests.map((item, id) => ({ ...item, id, status: "new", tries: 0 }));
  const metrics = {
    paidCount: 0, paidUnits: 0, approvedUnpaid: 0, approvedUnpaidUnits: 0, reviewRounds: 0,
    submissionAttempts: 0, budgetDenials: 0, retried: 0, cutoffDenials: 0, paymentAttempts: 0,
  };
  const log = (day, row, action) => {
    if (keepTrace) trace.push({ day, need: row.id, amount: row.amount, action, available, reserved, paid });
  };
  const ordered = needs.slice().sort((a, b) => a.arrival - b.arrival || a.id - b.id);
  function submit(row, day) {
    if (day + row.duration > deadline) {
      metrics.cutoffDenials++;
      row.status = "cutoff";
      log(day, row, "cutoff");
      return;
    }
    metrics.submissionAttempts++;
    if (row.tries++) metrics.retried++;
    if (reserve && row.amount > available) {
      metrics.budgetDenials++;
      row.status = retry && row.tries === 1 ? "retry-eligible" : "budget-blocked";
      log(day, row, "budget-denied");
      return;
    }
    if (reserve) {
      available -= row.amount;
      reserved += row.amount;
    }
    metrics.reviewRounds++;
    row.status = "pending";
    row.ends = day + row.duration;
    log(day, row, "review-started");
  }

  for (let day = 0; day <= deadline; day++) {
    let released = false;
    // 同日先处理到期事项，再按首次到达顺序安排重试及新到达。
    for (const row of ordered.filter(item => item.status === "pending" && item.ends === day)) {
      if (reserve) reserved -= row.amount;
      if (!row.approved) {
        if (reserve) {
          available += row.amount;
          released = true;
        }
        row.status = "voted-down";
        log(day, row, "voted-down");
        continue;
      }
      metrics.paymentAttempts++;
      if (!reserve && row.amount > available) {
        metrics.approvedUnpaid++;
        metrics.approvedUnpaidUnits += row.amount;
        row.status = "approved-unpaid";
        log(day, row, "approved-unpaid");
        continue;
      }
      if (!reserve) available -= row.amount;
      paid += row.amount;
      metrics.paidCount++;
      metrics.paidUnits += row.amount;
      row.status = "paid";
      row.paidAt = day;
      log(day, row, "paid");
    }
    for (const row of ordered) {
      if ((row.status === "new" && row.arrival === day) || (released && row.status === "retry-eligible")) submit(row, day);
    }
    assert.equal(available + reserved + paid, INITIAL);
    assert(available >= 0 && reserved >= 0);
    if (day < deadline) reservationDays += reserved;
  }
  const eligible = needs.filter(row => row.approved);
  const paidWaitDays = eligible.reduce((sum, row) => sum + (row.paidAt === undefined ? 0 : row.paidAt - row.arrival), 0);
  const restrictedWaitDays = eligible.reduce((sum, row) => sum + (row.paidAt ?? deadline) - row.arrival, 0);
  assert.equal(needs.some(row => row.status === "pending"), false);
  return {
    mode: reserve ? "reserve" : "pay-check", ...metrics, reservationDays, available, potentialApprovals: eligible.length,
    unfinishedPotentialApprovals: eligible.length - metrics.paidCount, paidWaitDays, restrictedWaitDays,
    ...(keepTrace ? { trace, finalNeeds: needs } : {}),
  };
}

function experiment() {
  const examples = [
    {
      id: "blocking", title: "早到的否决申请阻塞后来需求", deadline: 6, retry: true,
      requests: [{ arrival: 0, amount: 75, approved: false, duration: 4 }, { arrival: 1, amount: 50, approved: true, duration: 3 }],
    },
    {
      id: "release", title: "释放后重试兑现", deadline: 8, retry: true,
      requests: [{ arrival: 0, amount: 75, approved: false, duration: 3 }, { arrival: 1, amount: 50, approved: true, duration: 3 }],
    },
    {
      id: "commit", title: "支出竞争与无效审批", deadline: 7, retry: true,
      requests: [{ arrival: 0, amount: 60, approved: true, duration: 4 }, { arrival: 1, amount: 55, approved: true, duration: 2 }],
    },
  ];
  const illustrative = examples.map(item => ({ ...item, outcomes: [true, false].map(mode => simulate(item.requests, item, mode, true)) }));
  const raw = [];
  const groups = [];
  for (const spacing of [1, 3])
  for (const duration of [2, 5])
  for (const approvalProbability of [.35, .75])
  for (const deadline of [10, 16])
  for (const retry of [false, true]) {
    const params = { spacing, duration, approvalProbability, deadline, retry };
    const id = groups.length;
    const paired = [];
    for (const seed of SEEDS) {
      const rng = random(seed);
      for (let trial = 0; trial < 40; trial++) {
        const requests = Array.from({ length: 7 }, (_, index) => ({
          arrival: Math.floor(index * spacing / 2),
          amount: 15 + Math.floor(rng() * 31),
          approved: rng() < approvalProbability,
          duration,
        }));
        const outcomes = [true, false].map(mode => simulate(requests, params, mode));
        const row = { id, seed, trial, requests, outcomes };
        paired.push(row);
        raw.push(row);
      }
    }
    const metrics = paired[0].outcomes[0];
    const summaries = [0, 1].map(index => {
      const mode = paired[0].outcomes[index].mode;
      const total = Object.fromEntries(Object.keys(metrics).filter(key => key !== "mode").map(key => [
        key, paired.reduce((sum, row) => sum + row.outcomes[index][key], 0),
      ]));
      return {
        mode, mean: Object.fromEntries(Object.entries(total).map(([key, value]) => [key, value / paired.length])),
        paidOnlyDelay: total.paidCount ? total.paidWaitDays / total.paidCount : null,
        restrictedDelay: total.potentialApprovals ? total.restrictedWaitDays / total.potentialApprovals : null,
      };
    });
    groups.push({ id, ...params, replications: paired.length, outcomes: summaries });
  }
  return { illustrative, groups, seeds: SEEDS, raw, initialBudgetUnits: INITIAL };
}

module.exports = { experiment, simulate };
