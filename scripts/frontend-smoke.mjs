import assert from "node:assert/strict";
import { Contract, parseEther } from "ethers";

const page = new URL(process.env.DAPP_URL || "http://127.0.0.1:5173");
const jsonRpc = new URL(process.env.LOCAL_RPC || "http://127.0.0.1:8545");
for (const endpoint of [page, jsonRpc]) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)) {
    throw Error("联调脚本仅允许访问本机测试服务");
  }
}

let id = 0;
async function request({ method, params = [] }) {
  const response = await fetch(jsonRpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  const payload = await response.json();
  if (payload.error) throw Object.assign(new Error(payload.error.message), payload.error);
  return payload.result;
}

assert.equal(await request({ method: "eth_chainId" }), "0x7a69");
assert.match(await request({ method: "web3_clientVersion" }), /Hardhat/i);
const [owner, contributor] = await request({ method: "eth_accounts" });
let account = owner;
// 钱包接口由本地 Hardhat 开发账户提供，签名确认窗需要用 MetaMask 单独核验。
globalThis.location = page;
globalThis.window = {
  ethereum: {
    request: args => ["eth_accounts", "eth_requestAccounts"].includes(args.method) ? [account] : request(args),
  },
};
const { connectWallet, readDeployment, readProject, rpc, same, signer } = await import("../frontend/src/chain.mjs");
const deployment = await readDeployment();
assert.ok(deployment.factoryAbi.length && deployment.projectAbi.length);
assert.notEqual(await rpc.getCode(deployment.factory), "0x");
assert(same((await connectWallet(true)).account, owner));
assert.equal((await connectWallet()).chain, "0x7a69");

const snapshot = await request({ method: "evm_snapshot" });
try {
  const factory = new Contract(deployment.factory, deployment.factoryAbi, await signer());
  const time = (await rpc.getBlock("latest")).timestamp;
  const transactions = [];
  async function commit(step, pending) {
    const receipt = await (await pending).wait();
    assert.equal(receipt.status, 1);
    transactions.push({ step, hash: receipt.hash, block: receipt.blockNumber });
    return receipt;
  }
  const receipt = await commit("createProject", factory.createProject({
    name: "前端联调测试", description: "检查真实本地交易和读取", target: parseEther("1"),
    fundingDeadline: time + 86400, usageDeadline: time + 4 * 86400,
    terms: { participation: 6000, majority: 5500, absoluteYes: 4500 },
  }));
  const address = receipt.logs.find(log => log.eventName === "ProjectCreated").args.project;
  const project = new Contract(address, deployment.projectAbi, await signer());
  const inspect = async user => readProject(address, deployment, user, await rpc.getBlock("latest"), true, false);
  assert.equal((await inspect(owner)).state, 0);

  account = contributor;
  const voter = project.connect(await signer());
  await commit("contribute", voter.contribute({ value: parseEther("1") }));
  assert.equal((await inspect(contributor)).original, parseEther("1"));
  await commit("createProposal", project.createProposal("印刷", parseEther("0.4"), owner, 86400));
  await commit("vote", voter.vote(0, true));
  const active = await inspect(contributor);
  assert.equal(active.state, 2);
  assert.equal(active.reserved, parseEther("0.4"));
  assert.deepEqual(Array.from(active.proposals[0].thresholds), [true, true, true]);
  assert.equal(active.proposals[0].ballot, 1n);

  await request({ method: "evm_setNextBlockTimestamp", params: [Number(active.proposals[0].item.deadline)] });
  await request({ method: "evm_mine" });
  await commit("settleProposal", voter.settleProposal(0));
  assert.equal((await inspect(owner)).payment, parseEther("0.4"));
  await commit("createTermination", voter.createTermination("学期结束"));
  await commit("voteTermination", voter.voteTermination(0, true));
  const governanceSnapshot = await inspect(contributor);
  assert.deepEqual(Array.from(governanceSnapshot.info.terms),[6000n,5500n,4500n]);
  assert.equal(governanceSnapshot.terminations[0].ballot,1n);
  assert.equal(governanceSnapshot.contributors[0].weight, parseEther("1"));
  await request({method:"evm_setNextBlockTimestamp",params:[Number(governanceSnapshot.terminations[0].item.deadline)]});
  await request({method:"evm_mine"});
  await commit("settleTermination", voter.settleTermination(0));
  assert.equal((await inspect(contributor)).state,3);
  await commit("finalizeProject", voter.finalizeProject());
  assert.equal((await inspect(contributor)).refund, parseEther("0.6"));
  await commit("claimPayment", project.claimPayment(0));
  await commit("claimRefund", voter.claimRefund());
  const closed = await inspect(contributor);
  assert.equal(closed.state, 4);
  assert.equal(closed.paid, parseEther("0.4"));
  assert.equal(closed.refunded, parseEther("0.6"));
  assert.equal(closed.remainingRefund, 0n);
  assert(closed.logs.some(log => log.kind === "Voted" && log.detail === "投赞成 · 原始出资权重 1 ETH"));
  assert(closed.logs.some(log => log.kind === "ProposalSettled" && log.detail === "表决通过"));
  assert(closed.logs.some(log => log.name === "出资人领取退款"));
  console.log(JSON.stringify({ deployment: deployment.factory, project: address, transactions, paidWei: String(closed.paid), refundedWei: String(closed.refunded) }));
  console.log("前端链上读写联调通过，测试交易的快照将恢复。");
} finally {
  assert.equal(await request({ method: "evm_revert", params: [snapshot] }), true);
  rpc.destroy();
}
