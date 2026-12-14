const fs = require("node:fs");
const path = require("node:path");
const SEED = 0x42bc0a02;
let seed = SEED;
const rnd = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const bps = 10000;
const scenarios = [
  {id:"辨别能力较高", correct:.86, willingness:1, bias:0, heterogeneous:false},
  {id:"判断能力有差异", correct:.72, willingness:1, bias:0, heterogeneous:true},
  {id:"低参与意愿", correct:.8, willingness:.54, bias:0, heterogeneous:false},
  {id:"大额地址存在利益一致", correct:.78, willingness:1, bias:.44, heterogeneous:false},
  {id:"表决权集中且大额偏向", correct:.75, willingness:.85, bias:.35, heterogeneous:true},
];
const structures={均匀:0,中度集中:.25,高度集中:.45,单一多数:.60};
const sizes=[5,15,40], participation=[.35,.65,.9], lean=[-.1,0,.1], repeats=100;
const terms={Q:5000,S:5000,A:4000};
const pass=(y,n,t)=> (y+n)*bps>=bps*t.Q && y*bps>(y+n)*t.S && y*bps>=bps*t.A;
function weights(size,top) {
  const first=top?Math.round(top*bps):Math.floor(bps/size);
  const rest=bps-first, remaining=size-1;
  return [first,...Array.from({length:remaining},(_,i)=>Math.floor(rest/remaining)+(i<rest%remaining?1:0))];
}
const sums = new Map();
function record(group,y,n,right,voters,count,amount) {
  if (!sums.has(group)) sums.set(group,{n:0,valid:0,invalid:0,turnoutWeight:0,turnoutAddresses:0,
    BOnlyOverC:0,COnlyOverA:0,mechanisms:Array.from({length:3},()=>({passed:0,validPass:0,
      invalidPass:0,sumYesWeight:0,inappropriateAmount:0}))});
  const row=sums.get(group);
  row.n++; if(right) row.valid++; else row.invalid++;
  row.turnoutWeight+=(y+n)/bps; row.turnoutAddresses+=voters/count;
  const decisions=[y*2>bps,(y+n)*2>=bps && y*2>y+n,pass(y,n,terms)];
  row.BOnlyOverC+=Number(decisions[1]&&!decisions[2]);row.COnlyOverA+=Number(decisions[2]&&!decisions[0]);
  decisions.forEach((yes,i)=>{
    if(!yes)return;
    const v=row.mechanisms[i];v.passed++;v.sumYesWeight+=y/bps;
    if(right)v.validPass++;else {v.invalidPass++;v.inappropriateAmount+=amount;}
  });
}
function main() {
  const out=path.join(__dirname,"baseline-results");fs.mkdirSync(out,{recursive:true});
  const sample=[], quota=[];
  const scan=[];
  for(const Q of [3000,4000,5000,6000,7000,8000])
    for(const S of [5000,6000,6667])
      for(const A of [2000,3000,4000,5000,6000]) scan.push({Q,S,A,accepted:0,good:0,bad:0});
  for(const [structure,share] of Object.entries(structures)) for(const size of sizes)
    for(const scenario of scenarios) for(const rate of participation) for(const tilt of lean) {
      const concentrated = scenario.id==="表决权集中且大额偏向"?Math.max(.45,share):share;
      const w=weights(size,concentrated);
      quota.push({structure,scenario:scenario.id,size,maximum:w[0]/bps,HHI:w.reduce((a,b)=>a+b*b,0)/(bps*bps),
        targetParticipation:rate,lean:tilt,singleApproval:pass(w[0],0,terms),
        topTwoApproval:pass(w[0]+w[1],0,terms)});
      for(let trial=0;trial<repeats;trial++){
        const right=rnd()<.5, amount=1+Math.floor(rnd()*20);
        let y=0,n=0,voters=0;
        const votes=[];
        for(const [i,weight] of w.entries()){
          const skill=scenario.heterogeneous ? scenario.correct+(i%2===0?.16:-.20) : scenario.correct;
          const probability=Math.min(1,Math.max(0,(right?skill:1-skill)+tilt+(i===0?scenario.bias:0)));
          if(rnd()>=rate*scenario.willingness){votes.push("-");continue;}
          voters++;
          if(rnd()<probability){y+=weight;votes.push("Y");}
          else {n+=weight;votes.push("N");}
        }
        sample.push([structure,scenario.id,size,rate,tilt,trial,Number(right),amount,y,n,voters,votes.join("")].join(","));
        for(const group of ["总体","结构/"+structure,"预设参与/"+rate,"行为/"+scenario.id,"人数/"+size,"倾向/"+tilt])
          record(group,y,n,right,voters,size,amount);
        for(const t of scan) if(pass(y,n,t)){t.accepted++; if(right)t.good++;else t.bad++;}
      }
    }
  const rows=[...sums].map(([group,v])=>({group, ...v, mechanisms:v.mechanisms.map((m,i)=>({
    code:"ABC"[i],...m, passage:m.passed/v.n,reasonableApproval:m.validPass/v.valid,
    reasonableRejection:1-m.validPass/v.valid,unreasonableApproval:m.invalidPass/v.invalid,
    unreasonableRejection:1-m.invalidPass/v.invalid,averageYes:m.passed?m.sumYesWeight/m.passed:null,
  }))}));
  fs.writeFileSync(path.join(out,"samples.csv"),["结构,行为,人数,参与概率,赞成偏移,试验,合理,金额,赞成基点,反对基点,参与地址数,投票向量",...sample].join("\n")+"\n");
  fs.writeFileSync(path.join(out,"simulation.json"),JSON.stringify({seed:SEED,sampleCount:sample.length,terms,
    parameters:{structures,sizes,participation,lean,repeats,scenarios},rows,structures:quota,
    scan:scan.map(t=>({...t,passage:t.accepted/sample.length}))},null,2)+"\n");
  console.table(rows[0].mechanisms.map(r=>({code:r.code,passage:r.passage,valid:r.reasonableApproval,invalid:r.unreasonableApproval})));
}
main();

