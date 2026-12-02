const assert = require("node:assert/strict");
const { ethers, network } = require("hardhat");
const { deploy, save } = require("./deployment");
const eth = ethers.parseEther;
const day = 86400;

async function main() {
  const fresh = process.env.FRESH_DEMO === "1";
  if (fresh) {
    const host = new URL(process.env.LOCAL_RPC || "http://127.0.0.1:8545").hostname;
    if (!["127.0.0.1","localhost","[::1]"].includes(host) ||
        !/Hardhat/i.test(await network.provider.send("web3_clientVersion"))) throw Error("只能在本机 Hardhat 初始化新演示工厂。");
  }
  const deployment = await deploy(fresh);
  if (deployment.demo) {
    console.log("演示项目已初始化", deployment.demo);
    return;
  }
  const [owner, alice, bob, carol, visitor] = await ethers.getSigners();
  const factory = await ethers.getContractAt("CrowdfundingFactory", deployment.factory);
  const snapshot = await network.provider.send("evm_snapshot");
  const start = (await ethers.provider.getBlock("latest")).timestamp;
  const tx = async pending => (await pending).wait();
  async function advance(timestamp) {
    await network.provider.send("evm_setNextBlockTimestamp", [Number(timestamp)]);
    await network.provider.send("evm_mine");
  }
  async function create(name, description, target, fundingEnd = start + 8 * day) {
    const receipt = await tx(factory.createProject({
      name, description, target: eth(target), fundingDeadline: fundingEnd,
      usageDeadline: start + 45 * day,
      terms: { participation: 5000, majority: 5000, absoluteYes: 4000 },
    }));
    const event = receipt.logs.map(log => factory.interface.parseLog(log)).find(log => log?.name === "ProjectCreated");
    return ethers.getContractAt("Crowdfunding", event.args.project);
  }
  async function fundAndPropose(project) {
    for (const [person, amount] of [[alice, "4"], [bob, "3"], [carol, "3"]]) {
      await tx(project.connect(person).contribute({ value: eth(amount) }));
    }
    await tx(project.createProposal("印刷费用", eth("4"), owner.address, day));
    await tx(project.createProposal("设计费用", eth("3"), bob.address, day));
    await tx(project.connect(alice).vote(0, true));
    await tx(project.connect(bob).vote(0, true));
    await tx(project.connect(bob).vote(1, false));
    await tx(project.connect(carol).vote(1, true));
  }

  try {
    const funding = await create("社区图书角", "采购公共阅读区的书籍和书架。", "8");
    await tx(funding.connect(alice).contribute({ value: eth("2") }));
    const failed = await create("校园摄影展", "制作影展展板和展签。", "5", start + 120);
    await tx(failed.connect(alice).contribute({ value: eth("1.5") }));
    await advance(start + 120);
    await tx(failed.connect(visitor).finalizeFunding());
    const closed = await create("校园纪念册众筹 · 已清算", "展示印刷、设计表决与剩余资金退款的完整历史。", "10");
    await fundAndPropose(closed);
    await advance((await closed.proposal(1)).deadline);
    await tx(closed.connect(visitor).settleProposal(0));
    await tx(closed.connect(visitor).settleProposal(1));
    await tx(closed.claimPayment(0));
    assert.deepEqual(await Promise.all([closed.totalRaised(), closed.availableBudget(), closed.reservedBudget(), closed.payableBudget(), closed.paidBudget()]), ["10","6","0","0","4"].map(eth));
    await tx(closed.endProject());
    await tx(closed.connect(visitor).finalizeProject());
    assert.deepEqual(await Promise.all([alice, bob, carol].map(person => closed.claimableRefund(person.address))), ["2.4","1.8","1.8"].map(eth));
    const settling = await create("实验室开放日 · 清算中", "展示进入清算后等待现有拨款表决完结的状态。", "10");
    await fundAndPropose(settling);
    await tx(settling.endProject());
    const active = await create("校园纪念册众筹", "为毕业纪念册筹集印刷和版式设计经费，由出资人限时表决。", "10");
    await fundAndPropose(active);
    assert.equal(await active.reservedBudget(), eth("7"));
    assert.equal(await failed.claimableRefund(alice.address), eth("1.5"));
    assert.equal(await funding.state(), 0n);
    deployment.demo = Object.fromEntries(await Promise.all(Object.entries({ funding, failed, active, settling, closed }).map(async ([key, project]) => [key, await project.getAddress()])));
    await save(deployment);
    console.log("演示项目已初始化", deployment.demo);
  } catch (error) {
    await network.provider.send("evm_revert", [snapshot]);
    throw error;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
