const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");

const sequences = [
  [40,35,30,15], [70,20,35,15,10], [20,35,20,70,25], [15,15,15,15,15,15,15,15],
];
async function compare(amounts, early) {
  const [actor] = await ethers.getSigners();
  const contract = await ethers.deployContract("BudgetModel",[early],{value:100n});
  const attempts=[];
  const gas = {submission:0n,authorization:0n,payment:0n,rejectedRelease:0n};
  let commitments=0,excessPeak=0,excessSteps=0,rejected=0,ballots=0,unpayable=0,reused=false;
  async function cost(promise, phase) { gas[phase]+=(await (await promise).wait()).gasUsed; }
  let count=0;
  for(const [index,amount] of amounts.entries()){
    try {
      await cost(contract.submit(amount),"submission"); attempts.push({id:count++,amount,index});
    } catch(e) {
      if(!early || !String(e).includes("Unavailable"))throw e;
      rejected++;
    }
  }
  for(const attempt of attempts) {
    if(attempt.index===0) {
      await cost(contract.reject(attempt.id),"rejectedRelease");
    } else {
      await cost(contract.recordSupport(attempt.id),"authorization");
      ballots+=3; commitments+=attempt.amount;
      if(commitments>100){excessSteps++;excessPeak=Math.max(excessPeak,commitments-100);}
    }
  }
  // Re-submit into budget released by rejecting the first request.
  const replacement=amounts[0];
  try {
    await cost(contract.submit(replacement),"submission");
    const id=count++;
    await cost(contract.recordSupport(id),"authorization");
    attempts.push({id,amount:replacement,index:-1});
    ballots+=3; commitments+=replacement;
    if(commitments>100){excessSteps++;excessPeak=Math.max(excessPeak,commitments-100);}
    reused=true;
  } catch(e) { if(!early || !String(e).includes("Unavailable"))throw e; rejected++; }
  for(const entry of attempts.filter(a=>a.index!==0)){
    try {await cost(contract.pay(entry.id,actor.address),"payment");}
    catch(e){if(early||!String(e).includes("Unavailable"))throw e;unpayable++;}
  }
  if(early) { assert.equal(excessSteps,0); assert.equal(unpayable,0); }
  return {mode:early?"提交预留":"付款检查",commitments,excessPeak,excessSteps,rejected,unpayable,
    wastedSimulatedBallots:unpayable*3,ballots,reused,gas:Object.fromEntries(Object.entries(gas).map(([k,v])=>[k,Number(v)]))};
}
async function main() {
  const scenarios=[];
  for(const sequence of sequences)scenarios.push({sequence, groups:[await compare(sequence,true),await compare(sequence,false)]});
  const dir=path.join(__dirname,"baseline-results");
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,"budget.json"),JSON.stringify({budgetWei:100,scenarios,
    note:"BudgetModel 原型，对照只改变预留时点。三票为每笔审批的固定模拟量。Gas 为通过的链上交易回执；拒绝估算不发交易。"},null,2)+"\n");
  console.table(scenarios.flatMap(({sequence,groups})=>groups.map(x=>({...x,sequence:sequence.join("/"),gas:undefined}))));
}
main().catch(e=>{console.error(e);process.exitCode=1;});

