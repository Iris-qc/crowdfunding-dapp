const assert = require("node:assert/strict");
const { ethers, network } = require("hardhat");
const DAY = 86400;
const DEFAULT = { participation: 5000, majority: 5000, absoluteYes: 4000 };

async function advance(timestamp) {
  await network.provider.send("evm_setNextBlockTimestamp", [Number(timestamp)]);
  await network.provider.send("evm_mine");
}

async function setup(weights = [40n, 30n, 30n], duration = 10 * DAY, terms = DEFAULT, funded = true) {
  const [owner, alice, bob, carol, visitor] = await ethers.getSigners();
  const voters = [alice, bob, carol];
  const block = await ethers.provider.getBlock("latest");
  const factory = await ethers.deployContract("CrowdfundingFactory");
  const config = { name: "治理测试", description: "V2.0", target: weights.reduce((a,b)=>a+b,0n),
    fundingDeadline: block.timestamp + DAY, usageDeadline: block.timestamp + duration, terms };
  await factory.createProject(config);
  const project = await ethers.getContractAt("Crowdfunding", await factory.projects(0));
  if (funded) for (let i=0; i<weights.length; i++) await project.connect(voters[i]).contribute({value:weights[i]});
  return { owner, voters, visitor, project, factory, config };
}

async function invariant(project, voters) {
  const [state, raised, available, reserve, due, paid, refundPool, returned, pending, actual] = await Promise.all([
    project.state(), project.totalRaised(), project.availableBudget(), project.reservedBudget(),
    project.payableBudget(), project.paidBudget(), project.refundPool(), project.refunded(),
    project.pendingCount(), ethers.provider.getBalance(await project.getAddress()),
  ]);
  const proposals = await Promise.all(Array.from({length:Number(await project.proposalCount())},(_,i)=>project.proposal(i)));
  assert.equal(reserve, proposals.filter(p=>p.decision===0n).reduce((x,p)=>x+p.amount,0n));
  assert.equal(pending, BigInt(proposals.filter(p=>p.decision===0n).length));
  assert.equal(due, proposals.filter(p=>p.decision===1n&&!p.paid).reduce((x,p)=>x+p.amount,0n));
  if (state === 0n || state === 1n) {
    assert.equal(available + reserve + due + paid + refundPool, 0n);
    assert(actual >= raised - returned);
  } else if (state === 4n) {
    const contributions = await Promise.all(voters.map(v=>project.contribution(v.address)));
    const outstanding = await Promise.all(voters.map(v=>project.claimableRefund(v.address)));
    const dust = refundPool - contributions.reduce((sum,w)=>sum+w*refundPool/raised,0n);
    assert.equal(available + reserve,0n);
    assert.equal(due + paid + returned + outstanding.reduce((a,b)=>a+b,0n) + dust, raised);
    assert(actual >= due + refundPool - returned);
  } else {
    assert.equal(available + reserve + due + paid, raised);
    assert(actual >= available + reserve + due);
  }
}

const fails = (fn,error) => assert.rejects(fn,new RegExp(error));

describe("V2 集体终止与治理参数", function () {
  it("仅实际出资人发起、单案、一次投票及到期结算", async function () {
    const {project, voters:[a,b], visitor} = await setup();
    await fails(()=>project.connect(visitor).createTermination("停滞"),"Unauthorized");
    await project.connect(a).createTermination("停滞");
    await fails(()=>project.connect(b).createTermination("并行"),"TerminationPending");
    await fails(()=>project.connect(visitor).voteTermination(0,true),"Unauthorized");
    await project.connect(a).voteTermination(0,true);
    await fails(()=>project.connect(a).voteTermination(0,false),"AlreadyVoted");
    await fails(()=>project.settleTermination(0),"DeadlineViolation");
    assert.equal(await project.availableBudget(),100n);
    await advance((await project.termination(0)).deadline);
    await fails(()=>project.connect(b).voteTermination(0,true),"DeadlineViolation");
    await project.connect(visitor).settleTermination(0);
    assert.equal((await project.termination(0)).decision,2n);
    assert.equal(await project.state(),2n);
    await fails(()=>project.connect(a).createTermination("冷却中"),"TerminationCooldown");
    await advance(await project.nextTerminationAt());
    await project.connect(b).createTermination("重新提交");
    assert.equal(await project.activeTermination(),2n);
  });

  it("达到精确三分之二即退出，原申请照常投票、批准、领款和退款", async function () {
    const {owner, project, voters, visitor} = await setup([2n,1n]);
    const [a,b] = voters;
    await project.connect(a).createTermination("结束");
    await project.createProposal("仍需确认的款项",1,owner.address,2*DAY);
    await project.connect(a).voteTermination(0,true);
    await advance((await project.termination(0)).deadline);
    await project.connect(visitor).settleTermination(0);
    assert.equal(await project.state(),3n);
    assert.equal(await project.reservedBudget(),1n);
    await fails(()=>project.createProposal("不可新增",1,owner.address,DAY),"WrongState");
    await fails(()=>project.finalizeProject(),"PendingProposals");
    await project.connect(a).vote(0,true);
    await advance((await project.proposal(0)).deadline);
    await project.connect(visitor).settleProposal(0);
    await project.connect(visitor).finalizeProject();
    await invariant(project,voters);
    await project.claimPayment(0);
    await project.connect(a).claimRefund();
    assert.equal(await project.claimableRefund(b.address),0n);
    await invariant(project,voters);
  });

  it("发起人提前结束时原终止案有明确替代状态", async function () {
    const {project,voters:[a]} = await setup();
    await project.connect(a).createTermination("结束");
    await project.endProject();
    assert.equal((await project.termination(0)).decision,3n);
    assert.equal(await project.activeTermination(),0n);
    await fails(()=>project.settleTermination(0),"WrongState");
    await project.finalizeProject();
    assert.equal(await project.state(),4n);
  });

  it("自然到期可以一次清算并处理到期终止案", async function () {
    const {project,config,voters:[a,b],visitor} = await setup();
    await project.connect(a).createTermination("结束");
    await project.connect(a).voteTermination(0,true);
    await project.connect(b).voteTermination(0,true);
    await advance(config.usageDeadline);
    await project.connect(visitor).finalizeProject();
    assert.equal(await project.state(),4n);
    assert.equal((await project.termination(0)).decision,1n);
    assert.equal(await project.activeTermination(),0n);
  });

  it("自定义基点边界、全体赞成可达及跨项目参数隔离", async function () {
    const {project, factory, config, owner, voters} = await setup([40n,30n,30n],10*DAY,
      {participation:10000,majority:9999,absoluteYes:10000});
    for (const terms of [{...DEFAULT,participation:0},{...DEFAULT,majority:10000},{...DEFAULT,absoluteYes:10001}])
      await fails(()=>factory.createProject({...config,terms}),"InvalidParameters");
    await factory.createProject({...config,terms:DEFAULT});
    const other = await ethers.getContractAt("Crowdfunding",await factory.projects(1));
    assert.deepEqual(Array.from((await other.projectInfo()).terms),[5000n,5000n,4000n]);
    assert.deepEqual(Array.from((await project.projectInfo()).terms),[10000n,9999n,10000n]);
    await project.createProposal("严格边界",1,owner.address,DAY);
    await project.connect(voters[0]).vote(0,true);
    assert.deepEqual(Array.from(await project.thresholds(0)),[false,true,false]);
    for (const voter of voters.slice(1)) await project.connect(voter).vote(0,true);
    assert.deepEqual(Array.from(await project.thresholds(0)),[true,true,true]);
  });

  it("固定种子的生命周期操作序列维持各状态资金不变量", async function () {
    let seed = 0x2a771001;
    const draw = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
    for (let trial=0; trial<8; trial++) {
      const {project,owner,voters,visitor,config} = await setup([40n,30n,30n],10*DAY,DEFAULT,false);
      await invariant(project,voters);
      for (const [i,weight] of [40n,30n,30n].entries()) {
        if (i===2 && trial%3===0) break;
        await project.connect(voters[i]).contribute({value:weight});
        await invariant(project,voters);
      }
      if (trial%3===0) {
        await advance(config.fundingDeadline);
        await project.finalizeFunding();
        for (const v of voters) if (await project.claimableRefund(v.address)) {
          await project.connect(v).claimRefund();
          await fails(()=>project.connect(v).claimRefund(),"NothingToClaim");
          await invariant(project,voters);
        }
        continue;
      }
      for (let j=0;j<4;j++) {
        const value = BigInt(6+draw(32));
        if (value > await project.availableBudget()) {
          await fails(()=>project.createProposal("超额",value,owner.address,DAY),"InsufficientBudget");
        } else {
          const i = await project.proposalCount();
          await project.createProposal("随机拨款",value,owner.address,DAY);
          if (draw(4)===0) await project.cancelProposal(i);
          else for (const v of voters) if (draw(3)!==0) await project.connect(v).vote(i,draw(3)!==0);
        }
        await invariant(project,voters);
      }
      await project.connect(voters[0]).createTermination("试验退出");
      for (const v of voters) if (draw(3)!==0) await project.connect(v).voteTermination(0,true);
      await advance((await project.termination(0)).deadline);
      await project.connect(visitor).settleTermination(0);
      for (let i=0;i<Number(await project.proposalCount());i++) {
        if ((await project.proposal(i)).decision===0n) await project.connect(visitor).settleProposal(i);
        await invariant(project,voters);
      }
      if (await project.state()===2n) await project.endProject();
      await project.finalizeProject();
      for (let i=0;i<Number(await project.proposalCount());i++) if ((await project.proposal(i)).decision===1n) {
        await project.claimPayment(i);
        await invariant(project,voters);
      }
      for (const v of (draw(2)?voters:[...voters].reverse())) if (await project.claimableRefund(v.address)) {
        await project.connect(v).claimRefund();
        await invariant(project,voters);
      }
    }
  });
});


describe("V2 动态安全回归", function () {
  it("收款回调内重复领取被阻止且账本仅扣减一次", async function () {
    const {project,voters,visitor} = await setup();
    const receiver = await ethers.deployContract("ReentryProbe");
    await project.createProposal("回调核验",31,await receiver.getAddress(),DAY);
    await project.connect(voters[0]).vote(0,true);
    await project.connect(voters[1]).vote(0,true);
    await advance((await project.proposal(0)).deadline);
    await project.connect(visitor).settleProposal(0);
    await receiver.claim(await project.getAddress(),0);
    assert.equal(await receiver.blocked(),true);
    assert.equal(await receiver.received(),31n);
    assert.equal(await project.payableBudget(),0n);
    assert.equal(await project.paidBudget(),31n);
    await invariant(project,voters);
  });
});
