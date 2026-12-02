const assert = require("node:assert/strict");
const { artifacts, ethers, network } = require("hardhat");
const eth = ethers.parseEther;
const DAY = 86400n;

async function time() {
  return BigInt((await ethers.provider.getBlock("latest")).timestamp);
}

async function next(timestamp) {
  await network.provider.send("evm_setNextBlockTimestamp", [Number(timestamp)]);
}

async function mineAt(timestamp) {
  await next(timestamp);
  await network.provider.send("evm_mine");
}

async function fixture() {
  const [owner, alice, bob, carol, outsider] = await ethers.getSigners();
  const factory = await ethers.deployContract("CrowdfundingFactory");
  const start = await time();
  const config = {
    name: "校园纪念册", description: "制作毕业纪念册", target: eth("10"),
    fundingDeadline: start + DAY, usageDeadline: start + 30n * DAY,
    terms: { participation: 5000, majority: 5000, absoluteYes: 4000 },
  };
  async function create(overrides = {}) {
    const index = await factory.projectCount();
    await (await factory.createProject({ ...config, ...overrides })).wait();
    return ethers.getContractAt("Crowdfunding", await factory.projects(index));
  }
  const project = await create();
  async function fund() {
    await project.connect(alice).contribute({ value: eth("4") });
    await project.connect(bob).contribute({ value: eth("3") });
    await project.connect(carol).contribute({ value: eth("3") });
  }
  return { owner, alice, bob, carol, outsider, factory, project, create, config, fund };
}

async function accounts(project, expected) {
  const actual = await Promise.all([
    project.availableBudget(), project.reservedBudget(), project.payableBudget(),
    project.paidBudget(), project.remainingRefundBudget(), project.refunded(),
  ]);
  assert.deepEqual(actual, expected.map(eth));
  assert.equal(actual.reduce((sum, amount) => sum + amount, 0n), await project.totalRaised());
}

describe("封顶筹资前端交互", function () {
  it("按 Wei 验证输入与最后一笔额度，保留零值和超额提示", async function () {
    const { fundingAmount } = await import("../frontend/src/funding.mjs");
    assert.equal(fundingAmount("0.000000000000000001", 1n).value, 1n);
    assert.match(fundingAmount("0.000000000000000002", 1n).error, /超过剩余/);
    assert.match(fundingAmount("0", 1n).error, /大于零/);
    assert.match(fundingAmount("1e-18", 1n).error, /有效/);
  });

  it("两名出资人竞争剩余额度时刷新额度，合约拒绝旧报价并接受精确补足", async function () {
    const { fundingLimitMessage, fundingRaceMessage, readFundingSnapshot } = await import("../frontend/src/funding.mjs");
    const { project, alice, bob } = await fixture();
    await (await project.connect(alice).contribute({ value: eth("7") })).wait();
    const initial = await readFundingSnapshot(project, ethers.provider);
    assert.deepEqual(initial, { remaining: eth("3"), state: 0n });
    assert.equal(fundingLimitMessage(initial, eth("3")), "");

    await (await project.connect(bob).contribute({ value: eth("2") })).wait();
    const latest = await readFundingSnapshot(project, ethers.provider);
    assert.deepEqual(latest, { remaining: eth("1"), state: 0n });
    assert.match(fundingLimitMessage(latest, eth("3"), latest.remaining < initial.remaining), /抢先出资.*剩余可筹 1\.0 ETH/);
    await assert.rejects(project.connect(alice).contribute({ value: eth("3") }), /FundingCap/);
    assert.match(fundingRaceMessage(initial, latest, eth("3")), /抢先出资.*剩余可筹 1\.0 ETH/);
    assert.equal(fundingRaceMessage(initial, latest, eth("1")), "");

    await (await project.connect(alice).contribute({ value: latest.remaining })).wait();
    const filled = await readFundingSnapshot(project, ethers.provider);
    assert.equal(filled.remaining, 0n);
    assert.equal(await project.totalRaised(), eth("10"));
    assert.match(fundingRaceMessage(latest, filled, eth("1")), /项目已筹满.*0 ETH/);
  });
});

async function fails(action, error) {
  await assert.rejects(action, new RegExp(error));
}

describe("众筹与资金治理", function () {
  it("记录真实发起人并拒绝非法参数", async function () {
    const { owner, project, create, config } = await fixture();
    assert.equal(await project.creator(), owner.address);
    assert.equal((await project.projectInfo()).target, eth("10"));
    for (const data of [
      { name: "" }, { description: "" }, { target: 0n },
      { fundingDeadline: 1n }, { usageDeadline: config.fundingDeadline },
      { terms: { participation: 5000, majority: 10000, absoluteYes: 4000 } },
    ]) await fails(() => create(data), "InvalidParameters");
  });

  it("累计出资、拒绝零金额和超额出资、筹满立即进入治理", async function () {
    const { project, alice, bob } = await fixture();
    await fails(() => project.contribute({ value: 0 }), "InvalidParameters");
    await project.connect(alice).contribute({ value: eth("2") });
    await project.connect(alice).contribute({ value: eth("2") });
    assert.equal(await project.contribution(alice.address), eth("4"));
    await fails(() => project.connect(bob).contribute({ value: eth("7") }), "FundingCap");
    await project.connect(bob).contribute({ value: eth("6") });
    assert.equal(await project.state(), 2n);
    await accounts(project, ["10", "0", "0", "0", "0", "0"]);
    await fails(() => project.contribute({ value: 1 }), "WrongState");
    await fails(() => project.connect(alice).claimRefund(), "NothingToClaim");
  });

  it("筹资截止处禁止继续出资，失败退款保留原始记录", async function () {
    const { project, alice, outsider, config } = await fixture();
    await project.connect(alice).contribute({ value: eth("2") });
    await next(config.fundingDeadline);
    await fails(() => project.contribute({ value: 1 }), "WrongState");
    assert.equal(await project.state(), 1n);
    await accounts(project, ["0", "0", "0", "0", "2", "0"]);
    await project.connect(outsider).finalizeFunding();
    await project.connect(alice).claimRefund();
    assert.equal(await project.contribution(alice.address), eth("2"));
    await accounts(project, ["0", "0", "0", "0", "0", "2"]);
    await fails(() => project.connect(alice).claimRefund(), "NothingToClaim");
  });

  it("校验拨款参数、24 至 168 小时边界及资金使用截止时间", async function () {
    const { project, owner, config, fund } = await fixture();
    await fund();
    await fails(() => project.createProposal("", 1n, owner.address, DAY), "InvalidParameters");
    await fails(() => project.createProposal("印刷", 0n, owner.address, DAY), "InvalidParameters");
    await fails(() => project.createProposal("印刷", 1n, ethers.ZeroAddress, DAY), "InvalidParameters");
    await fails(() => project.createProposal("印刷", 1n, owner.address, DAY - 1n), "DeadlineViolation");
    await fails(() => project.createProposal("印刷", 1n, owner.address, 7n * DAY + 1n), "DeadlineViolation");
    await accounts(project, ["10", "0", "0", "0", "0", "0"]);

    await project.createProposal("设计", eth("1"), owner.address, DAY);
    const design = await project.proposal(0);
    assert.equal(design.deadline - design.createdAt, DAY);

    await next(config.usageDeadline - 7n * DAY);
    await project.createProposal("印刷", eth("2"), owner.address, 7n * DAY);
    const printing = await project.proposal(1);
    assert.equal(printing.deadline, config.usageDeadline);
    assert.equal(printing.deadline - printing.createdAt, 7n * DAY);

    await next(config.usageDeadline - DAY + 1n);
    await fails(() => project.createProposal("过期", 1n, owner.address, DAY), "DeadlineViolation");
    await accounts(project, ["7", "3", "0", "0", "0", "0"]);
  });

  it("独立预留预算、撤销释放、到期结算与领取均保持恒等式", async function () {
    const { project, owner, alice, bob, carol, outsider, fund } = await fixture();
    await fund();
    await project.createProposal("印刷", eth("4"), owner.address, DAY);
    await accounts(project, ["6", "4", "0", "0", "0", "0"]);
    await project.createProposal("设计", eth("3"), bob.address, DAY);
    await accounts(project, ["3", "7", "0", "0", "0", "0"]);
    await fails(() => project.createProposal("超额申请", eth("4"), bob.address, DAY), "InsufficientBudget");
    await project.createProposal("撤销示例", eth("2"), bob.address, DAY);
    await accounts(project, ["1", "9", "0", "0", "0", "0"]);
    await project.cancelProposal(2);
    await accounts(project, ["3", "7", "0", "0", "0", "0"]);
    await fails(() => project.settleProposal(2), "WrongState");
    await fails(() => project.connect(outsider).vote(0, true), "Unauthorized");
    await project.connect(alice).vote(0, true);
    assert.equal((await project.proposal(0)).yesWeight, eth("4"));
    await fails(() => project.connect(alice).vote(0, false), "AlreadyVoted");
    await project.connect(bob).vote(0, true);
    await project.connect(carol).vote(1, true);
    await project.connect(bob).vote(1, false);
    await accounts(project, ["3", "7", "0", "0", "0", "0"]);
    await fails(() => project.settleProposal(0), "DeadlineViolation");
    await next((await project.proposal(0)).deadline);
    await fails(() => project.connect(carol).vote(0, true), "DeadlineViolation");
    await fails(() => project.cancelProposal(1), "DeadlineViolation");
    await project.connect(outsider).settleProposal(0);
    await accounts(project, ["3", "3", "4", "0", "0", "0"]);
    await project.connect(outsider).settleProposal(1);
    await accounts(project, ["6", "0", "4", "0", "0", "0"]);
    await fails(() => project.settleProposal(0), "WrongState");
    await fails(() => project.connect(bob).claimPayment(0), "Unauthorized");
    await project.claimPayment(0);
    await accounts(project, ["6", "0", "0", "4", "0", "0"]);
    await fails(() => project.claimPayment(0), "NothingToClaim");
    assert.equal(await project.contribution(alice.address), eth("4"));
  });

  for (const [yes, no, gates] of [
    [60, 20, [true,true,true]], [51,49,[true,true,true]],
    [40,10,[true,true,true]], [30,20,[true,true,false]],
    [40,0,[false,true,true]], [45,50,[true,false,true]],
    [26,24,[true,true,false]], [50,50,[true,false,true]],
    [25,25,[true,false,false]], [0,0,[false,false,false]],
    [39,11,[true,true,false]], [40,9,[false,true,true]],
  ]) {
    it(`真实合约门槛与结算 Y=${yes} N=${no}`, async function () {
      const { project, owner, alice, bob, carol } = await fixture();
      const unit = eth("0.1");
      for (const [signer, weight] of [[alice, yes], [bob, no], [carol, 100 - yes - no]]) {
        if (weight > 0) await project.connect(signer).contribute({ value: unit * BigInt(weight) });
      }
      await project.createProposal("门槛核验", 1, owner.address, DAY);
      if (yes > 0) await project.connect(alice).vote(0, true);
      if (no > 0) await project.connect(bob).vote(0, false);
      assert.deepEqual(Array.from(await project.thresholds(0)), gates);
      await next((await project.proposal(0)).deadline);
      await project.settleProposal(0);
      assert.equal((await project.proposal(0)).decision, gates.every(Boolean) ? 1n : 2n);
    });
  }

  it("主动清算保留原有投票，冻结退款且领取顺序无关", async function () {
    const { project, owner, alice, bob, carol, outsider, fund } = await fixture();
    await fund();
    await project.createProposal("印刷", eth("4"), owner.address, DAY);
    await fails(() => project.connect(outsider).endProject(), "Unauthorized");
    await project.endProject();
    await fails(() => project.createProposal("新申请", 1, owner.address, DAY), "WrongState");
    await fails(() => project.finalizeProject(), "PendingProposals");
    await project.connect(alice).vote(0, true);
    await project.connect(bob).vote(0, true);
    await next((await project.proposal(0)).deadline);
    await project.connect(outsider).settleProposal(0);
    await project.connect(outsider).finalizeProject();
    await accounts(project, ["0", "0", "4", "0", "6", "0"]);
    assert.equal(await project.claimableRefund(alice.address), eth("2.4"));
    assert.equal(await project.claimableRefund(bob.address), eth("1.8"));
    const snapshot = await network.provider.send("evm_snapshot");
    for (const signer of [alice, bob, carol]) await project.connect(signer).claimRefund();
    await accounts(project, ["0", "0", "4", "0", "0", "6"]);
    await network.provider.send("evm_revert", [snapshot]);
    for (const signer of [carol, bob, alice]) await project.connect(signer).claimRefund();
    await project.claimPayment(0);
    await accounts(project, ["0", "0", "0", "4", "0", "6"]);
    await fails(() => project.connect(alice).claimRefund(), "NothingToClaim");
    await fails(() => project.finalizeProject(), "WrongState");
  });

  it("资金使用截止自动进入业务清算状态并开放触发权限", async function () {
    const { project, outsider, owner, config, fund } = await fixture();
    await fund();
    await fails(() => project.createProposal("过短", 1, owner.address, DAY - 1n), "DeadlineViolation");
    await fails(() => project.createProposal("过长", 1, owner.address, 7n * DAY + 1n), "DeadlineViolation");
    await mineAt(config.usageDeadline - DAY);
    await fails(() => project.createProposal("超出使用期限", 1, owner.address, DAY), "DeadlineViolation");
    await mineAt(config.usageDeadline);
    assert.equal(await project.state(), 3n);
    await fails(() => project.createProposal("到期", 1, owner.address, DAY), "WrongState");
    await project.connect(outsider).endProject();
    await project.connect(outsider).finalizeProject();
    await accounts(project, ["0", "0", "0", "0", "10", "0"]);
  });

  it("账户权限、项目资金隔离与强制入账", async function () {
    const { project, owner, outsider, create, fund } = await fixture();
    const other = await create();
    await fund();
    await fails(() => project.connect(outsider).createProposal("越权", 1, owner.address, DAY), "Unauthorized");
    await fails(() => project.createProposal("零地址", 1, ethers.ZeroAddress, DAY), "InvalidParameters");
    await fails(() => project.createProposal("零金额", 0, owner.address, DAY), "InvalidParameters");
    await ethers.deployContract("ForcedBalance", [await project.getAddress()], { value: eth("1") });
    assert.equal(await ethers.provider.getBalance(await project.getAddress()), eth("11"));
    assert.equal(await ethers.provider.getBalance(await other.getAddress()), 0n);
    await accounts(project, ["10", "0", "0", "0", "0", "0"]);
  });

  it("接收方拒收只回滚自己的领取，其他结算与清算仍可执行", async function () {
    const { project, owner, alice, bob, fund } = await fixture();
    await fund();
    const reject = await ethers.deployContract("RejectPayment");
    await project.createProposal("拒收", eth("4"), await reject.getAddress(), DAY);
    await project.createProposal("正常", eth("1"), owner.address, DAY);
    for (const id of [0, 1]) {
      await project.connect(alice).vote(id, true);
      await project.connect(bob).vote(id, true);
    }
    await next((await project.proposal(1)).deadline);
    await project.settleProposal(0);
    await fails(() => reject.claim(project, 0), "TransferFailed");
    assert.equal((await project.proposal(0)).paid, false);
    await project.settleProposal(1);
    await project.claimPayment(1);
    await project.endProject();
    await project.finalizeProject();
    await accounts(project, ["0", "0", "4", "1", "5", "0"]);
  });

  it("已编译的拨款与退款入口均启用 OpenZeppelin 重入锁", async function () {
    const build = await artifacts.getBuildInfo("contracts/Crowdfunding.sol:Crowdfunding");
    const { nodes } = build.output.sources["contracts/Crowdfunding.sol"].ast;
    const project = nodes.find(node => node.name === "Crowdfunding");
    assert(project.baseContracts.some(base => base.baseName.name === "ReentrancyGuard"));
    for (const name of ["claimPayment", "claimRefund"]) {
      const entry = project.nodes.find(node => node.nodeType === "FunctionDefinition" && node.name === name);
      assert(entry.modifiers.some(modifier => modifier.modifierName.name === "nonReentrant"));
    }
  });

  it("Wei 舍入后保留尾差，不能被发起人领取", async function () {
    const { create, owner, alice, bob } = await fixture();
    const project = await create({ target: 3 });
    await project.connect(alice).contribute({ value: 1 });
    await project.connect(bob).contribute({ value: 2 });
    await project.createProposal("一 Wei", 1, owner.address, DAY);
    await project.connect(bob).vote(0, true);
    await next((await project.proposal(0)).deadline);
    await project.settleProposal(0);
    await project.endProject();
    await project.finalizeProject();
    assert.equal(await project.claimableRefund(alice.address), 0n);
    assert.equal(await project.claimableRefund(bob.address), 1n);
    await project.connect(bob).claimRefund();
    await fails(() => project.claimRefund(), "NothingToClaim");
    assert.equal(await project.remainingRefundBudget(), 1n);
  });
});
