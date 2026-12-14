const assert = require("node:assert/strict");
const { passes, costIntervals } = require("../experiments/voting-analysis");
const { simulate } = require("../experiments/dynamic-budget");

describe("研究数据处理", function () {
  it("基点处理严格多数、第三门槛冗余边界和默认集合", function () {
    const dual = { Q: 5000, S: 5000, A: 0 };
    const triple = { ...dual, A: 4000 };
    assert.equal(passes(2500, 2500, dual), false);
    assert.equal(passes(2501, 2499, { ...dual, A: 2500 }), true);
    assert.equal(passes(3999, 1001, triple), false);
    assert.equal(passes(4000, 1000, triple), true);
    assert.equal(passes(5000, 0, triple), true);
    assert.equal(passes(5000, 5000, triple), false);
    assert.equal(passes(5000, 0, { id: "absolute" }), false);
  });

  it("统一成本比较保留并列端点与无最小区间", function () {
    assert.deepEqual(costIntervals([
      { id: "A", FP: 1, FN: 4 }, { id: "B", FP: 3, FN: 0 }, { id: "C", FP: 2, FN: 3 },
    ]), [
      { id: "A", interval: [2, null] }, { id: "B", interval: [0, 2] }, { id: "C", interval: null },
    ]);
  });

  it("拒绝后可重试，截止截尾保留未完成需求，结算前检查账目", function () {
    const needs = [{ arrival: 0, amount: 75, duration: 4, approved: false }, { arrival: 1, amount: 50, duration: 3, approved: true }];
    const short = simulate(needs, { deadline: 6, retry: true }, true);
    assert.equal(short.restrictedWaitDays, 5);
    assert.equal(short.unfinishedPotentialApprovals, 1);
    assert.equal(short.reservationDays, 300);
    const longer = simulate(needs, { deadline: 7, retry: true }, true);
    assert.equal(longer.paidUnits, 50);
    assert.equal(longer.retried, 1);
    assert.equal(longer.restrictedWaitDays, 6);
    const late = simulate(needs, { deadline: 6, retry: true }, false);
    assert.equal(late.paidUnits, 50);
    assert.equal(late.paidWaitDays, 3);
  });
});
