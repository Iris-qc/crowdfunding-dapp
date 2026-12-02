const assert = require("node:assert/strict");
const { ethers, network } = require("hardhat");
const { load } = require("./deployment");

async function main() {
  const data = await load();
  if (!data?.demo) throw Error("先运行 npm run demo");
  const [owner, alice, bob, carol, visitor] = await ethers.getSigners();
  const project = await ethers.getContractAt("Crowdfunding", data.demo.active);
  const tx = async pending => (await pending).wait();
  const latest = await ethers.provider.getBlock("latest");
  const deadline = Number((await project.proposal(1)).deadline);
  if (deadline > latest.timestamp) {
    await network.provider.send("evm_setNextBlockTimestamp", [deadline]);
    await network.provider.send("evm_mine");
  }
  for (const id of [0, 1]) {
    if ((await project.proposal(id)).decision === 0n) await tx(project.connect(visitor).settleProposal(id));
  }
  const printing = await project.proposal(0);
  assert.equal(printing.decision, 1n, "印刷申请应表决通过");
  assert.equal((await project.proposal(1)).decision, 2n, "设计申请应表决未通过");
  if (!printing.paid) await tx(project.connect(owner).claimPayment(0));
  const eth = ethers.parseEther;
  if (await project.state() !== 4n) {
    assert.deepEqual(await Promise.all([project.totalRaised(), project.availableBudget(), project.reservedBudget(), project.payableBudget(), project.paidBudget()]), ["10","6","0","0","4"].map(eth));
    if (await project.state() === 2n) await tx(project.endProject());
    await tx(project.connect(visitor).finalizeProject());
  }
  assert.equal(await project.refundPool(), eth("6"));
  for (const [person, amount] of [[alice, "2.4"], [bob, "1.8"], [carol, "1.8"]]) {
    const claimed = await project.refundClaimed(person.address);
    assert.equal(await project.claimableRefund(person.address), claimed ? 0n : eth(amount));
  }
  console.log("已验证并行拨款与清算，剩余 6 ETH 由出资账户按比例自行领取。");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
