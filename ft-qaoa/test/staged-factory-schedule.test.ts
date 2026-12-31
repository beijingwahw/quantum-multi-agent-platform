import assert from "node:assert/strict";
import {test} from "node:test";
import {exactStagedFactoryDeadline as staged,chooseStagedFactoryBank} from "../src/ft/staged-factory-schedule.js";
import {exactIndependentFactoryDeadline as fixed} from "../src/ft/stochastic-factory-schedule.js";
const base={stages:[{id:"check",durationNs:1,successNumerator:1,successDenominator:2},{id:"escape",durationNs:2,successNumerator:1,successDenominator:2}],
 firstStartNs:[0],tickNs:1,deadlineNs:5,bufferCapacity:1,initialInventory:0,demands:[{id:"a",nominalTimeNs:0,states:1}]};
test("stage failures restart from the first check and shorten a failed attempt without fabricating an output",()=>{
 const r=staged(base);
 // One full attempt takes 1 or 3 ticks; only a 3-tick double-success yields a T state.
 assert.deepEqual(r.singleUnitAttemptSuccessProbability,{numerator:"1",denominator:"4"});
 assert.deepEqual(r.singleUnitMeanTimeToAcceptedOutputNs,{numerator:"8",denominator:"1"});
 assert.deepEqual(r.completionTimeDistribution,[
  {completionTimeNs:3,probability:{numerator:"1",denominator:"4"}},
  {completionTimeNs:4,probability:{numerator:"1",denominator:"8"}},
  {completionTimeNs:5,probability:{numerator:"1",denominator:"16"}},
 ]);
 assert.deepEqual(r.completionProbability,{numerator:"7",denominator:"16"});
 assert.equal(r.physicalFidelityOrYieldVerified,false);
});
test("one-stage homogeneous renewal exactly reproduces the independent fixed-clock supply reference",()=>{
 for(const starts of [[0],[0,0]]){
  const r=staged({...base,stages:[{id:"single",durationNs:2,successNumerator:2,successDenominator:3}],firstStartNs:starts,
   bufferCapacity:2,demands:[{id:"a",nominalTimeNs:0,states:1},{id:"b",nominalTimeNs:2,states:1}],deadlineNs:8});
  const f=fixed({periodNs:2,firstReadyNs:starts.map(t=>t+2),tickNs:1,deadlineNs:8,
   bufferCapacity:2,initialInventory:0,demands:[{id:"a",nominalTimeNs:0,states:1},{id:"b",nominalTimeNs:2,states:1}],
   successNumerator:2,successDenominator:3});
  assert.deepEqual(r.completionTimeDistribution,f.completionTimeDistribution);
  assert.deepEqual(r.completionProbability,f.completionProbability);
 }
});
test("32 exact labelled-unit path enumerations independently reproduce the entire finite staged law",()=>{
 let seed=191;const rng=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return(seed>>>9)%n;};
 for(let c=0;c<32;c++){
  const stages=Array.from({length:1+rng(3)},(_,i)=>({id:"s"+i,durationNs:1+rng(2),successNumerator:1+rng(2),successDenominator:3}));
  const firstStartNs=Array.from({length:1+rng(2)},()=>rng(2)),deadlineNs=3+rng(3),bufferCapacity=1+rng(2),initialInventory=rng(bufferCapacity+1);
  const demands=Array.from({length:1+rng(2)},(_,i)=>({id:"d"+i,nominalTimeNs:i*2,states:1+rng(bufferCapacity)}));
  // Exhaustively assign one fair ternary digit per labelled unit per tick;
  // unused digits for an ongoing stage are integrated without state merging.
  const branches=3**(deadlineNs*firstStartNs.length),counts=new Map<number,bigint>();let finished=0n,moment=0n;
  for(let sample=0;sample<branches;sample++){
   let digits=sample,inventory=initialInventory,next=0,totalDelay=0,completion:number|null=null;
   const units=firstStartNs.map(t=>({stage:0,end:t+stages[0]!.durationNs}));
   for(let t=0;t<=deadlineNs;t++){
    if(t>0)for(const u of units){
     const digit=digits%3;digits=Math.floor(digits/3);
     if(u.end!==t)continue;
     const p=stages[u.stage]!;
     if(digit<p.successNumerator){
      u.stage++;
      if(u.stage===stages.length){u.stage=0;inventory=Math.min(bufferCapacity,inventory+1);}
     }else u.stage=0;
     u.end=t+stages[u.stage]!.durationNs;
    }
    while(next<demands.length&&demands[next]!.nominalTimeNs+totalDelay<=t&&demands[next]!.states<=inventory){
     inventory-=demands[next]!.states;totalDelay=t-demands[next]!.nominalTimeNs;next++;
    }
    if(next===demands.length){completion=t;break;}
   }
   if(completion!==null){counts.set(completion,(counts.get(completion)??0n)+1n);finished++;moment+=BigInt(completion);}
  }
  const r=staged({stages,firstStartNs,deadlineNs,tickNs:1,bufferCapacity,initialInventory,demands});
  const eq=(p:{numerator:string;denominator:string},n:bigint,d:bigint)=>{assert.equal(BigInt(p.numerator)*d,n*BigInt(p.denominator),"case "+c);};
  eq(r.completionProbability,finished,BigInt(branches));
  assert.equal(r.completionTimeDistribution.length,counts.size);
  for(const x of r.completionTimeDistribution)eq(x.probability,counts.get(x.completionTimeNs)!,BigInt(branches));
  eq(r.censoredMeanTimeNs,moment+(BigInt(branches)-finished)*BigInt(deadlineNs),BigInt(branches));
 }
});
test("strict state, transition and probability bit budgets fail closed",()=>{
 assert.throws(()=>staged({...base,maxWork:1}),/work budget/);
 assert.throws(()=>staged({...base,maxActiveStates:1}),/active-state bound/);
 assert.throws(()=>staged({...base,deadlineNs:4096,firstStartNs:Array.from({length:8},()=>0)}),/bit budget/);
 assert.throws(()=>staged({...base,stages:[{...base.stages[0]!,successNumerator:3}]}),/stage/);
 assert.equal(staged({...base,stages:[{...base.stages[0]!,successNumerator:0}]}).singleUnitMeanTimeToAcceptedOutputNs,null);
});

test("common chance gate distinguishes early restart from the same nominal full-attempt duration and yield",()=>{
 const common={firstStartNs:[0],bufferCapacity:1,reservedPhysicalQubitsPerUnit:100,physicalQubitsPerStoredT:10,epsilonPerDeliveredT:1e-5};
 const r=chooseStagedFactoryBank({candidates:[{...common,id:"fixed",stages:[{id:"all",durationNs:3,successNumerator:1,successDenominator:4}]},
  {...common,id:"early-restart",stages:base.stages}],demands:base.demands,initialInventory:0,tickNs:1,deadlineNs:5,
  requiredOnTimeNumerator:2,requiredOnTimeDenominator:5,maxDeclaredDistillationError:.001});
 assert.equal(r.selectedId,"early-restart");
 assert.deepEqual(r.candidates.map(c=>c.deadlineLaw.singleUnitAttemptSuccessProbability),[{numerator:"1",denominator:"4"},{numerator:"1",denominator:"4"}]);
 assert.deepEqual(r.candidates.map(c=>c.deadlineLaw.completionProbability),[{numerator:"1",denominator:"4"},{numerator:"7",denominator:"16"}]);
 assert.deepEqual(r.candidates.map(c=>c.deadlineLaw.singleUnitMeanTimeToAcceptedOutputNs),[{numerator:"12",denominator:"1"},{numerator:"8",denominator:"1"}]);
});
