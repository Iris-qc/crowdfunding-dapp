const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

module.exports = async function compareBudget() {
  const [, receiver] = await ethers.getSigners();
  const eth = ethers.parseEther;
  const gasLimit = 300000n;
  async function record(action) {
    try {
      const receipt = await (await action()).wait();
      return { success: true, gasUsed: Number(receipt.gasUsed) };
    } catch (error) {
      const hash = error.transactionHash ?? error.data?.txHash ?? error.info?.error?.data?.txHash;
      const receipt = error.receipt ?? (hash ? await ethers.provider.getTransactionReceipt(hash) : undefined);
      if (!receipt || receipt.status !== 0) throw error;
      return { success: false, gasUsed: Number(receipt.gasUsed) };
    }
  }
  const groups = [];
  for (const reserveEarly of [false, true]) {
    const model = await ethers.deployContract("BudgetModel", [reserveEarly], { value: eth("10") });
    const deploymentGas = Number((await model.deploymentTransaction().wait()).gasUsed);
    const submit6 = await record(() => model.submit(eth("6"), { gasLimit }));
    const submit5 = await record(() => model.submit(eth("5"), { gasLimit }));
    const approve6 = await record(() => model.recordSupport(0, { gasLimit }));
    const approve5 = submit5.success ? await record(() => model.recordSupport(1, { gasLimit })) : null;
    const pay6 = await record(() => model.pay(0, receiver.address, { gasLimit }));
    const pay5 = approve5 ? await record(() => model.pay(1, receiver.address, { gasLimit })) : null;
    assert(submit6.success && approve6.success && pay6.success);
    assert.equal(submit5.success, !reserveEarly);
    assert.equal(pay5?.success, reserveEarly ? undefined : false);
    const steps = { submit6, submit5, approve6, approve5, pay6, pay5 };
    groups.push({
      group: reserveEarly ? "B" : "A", deploymentGas, steps,
      totalTransactionGas: Object.values(steps).reduce((sum, step) => sum + (step?.gasUsed ?? 0), 0),
      acceptedEth: submit5.success ? 11 : 6, overcommitEth: submit5.success ? 1 : 0,
      discovery: submit5.success ? "pay5" : "submit5",
      unusableApprovals: approve5?.success && !pay5?.success ? 1 : 0,
      paidEth: 6,
    });
  }
  return { method: "Hardhat 合约实验", fundingEth: 10, requestsEth: [6, 5], groups };
};
