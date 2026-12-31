import assert from "node:assert/strict";
import {test} from "node:test";
import {exactIndependentFactoryDeadline as law,chooseIndependentFactoryBank} from "../src/ft/stochastic-factory-schedule.js";
import {scheduleTFactorySupply as deterministic} from "../src/ft/factory-schedule.js";

const base={periodNs:1,firstReadyNs:[1],bufferCapacity:1,initialInventory:0,
 demands:[{id:"a",nominalTimeNs:0,states:1}],deadlineNs:3,tickNs:1,successNumerator:1,successDenominator:2};
test("fixed-duration retries expose an exact geometric completion law, not mean-rate determinism",()=>{
 const r=law(base);
 assert.deepEqual(r.completionProbability,{numerator:"7",denominator:"8"});
 assert.deepEqual(r.completionTimeDistribution,[
  {completionTimeNs:1,probability:{numerator:"1",denominator:"2"}},
  {completionTimeNs:2,probability:{numerator:"1",denominator:"4"}},
  {completionTimeNs:3,probability:{numerator:"1",denominator:"8"}}]);
 assert.deepEqual(r.conditionalMeanCompletionNs,{numerator:"11",denominator:"7"});
 assert.deepEqual(r.censoredMeanTimeNs,{numerator:"7",denominator:"4"});
 assert.equal(r.unboundedMeanCompletionCertified,false);
});
test("coincident production, full-buffer discard and propagated stall match the deterministic endpoint",()=>{
 const o={...base,periodNs:4,firstReadyNs:[2,4],bufferCapacity:2,initialInventory:1,
  demands:[{id:"a",nominalTimeNs:0,states:2},{id:"b",nominalTimeNs:2,states:2},{id:"c",nominalTimeNs:2,states:1}],
  successNumerator:5,successDenominator:5,deadlineNs:16,tickNs:2};
 const d=deterministic(o);assert.equal(d.complete,true);
 assert.deepEqual(law(o).completionTimeDistribution,[{completionTimeNs:Number(d.completionTimeNs),probability:{numerator:"1",denominator:"1"}}]);
 assert.deepEqual(law({...o,successNumerator:0}).completionProbability,{numerator:"0",denominator:"1"});
 assert.deepEqual(law({...base,firstReadyNs:[],initialInventory:1,deadlineNs:0}).completionProbability,{numerator:"1",denominator:"1"});
});
test("48 exhaustive independent attempt-bit fixtures match the entire exact law including censored mass",()=>{
 let seed=81;const rng=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return(seed>>>8)%n;};
 for(let c=0;c<48;c++){
  const periodNs=1+rng(3),firstReadyNs=Array.from({length:rng(3)},()=>1+rng(periodNs)),bufferCapacity=1+rng(3),initialInventory=rng(bufferCapacity+1);
  const deadlineNs=2+rng(4);let nominal=0;
  const demands=Array.from({length:1+rng(4)},(_,i)=>{nominal+=rng(3);return{id:"d"+i,nominalTimeNs:nominal,states:1+rng(bufferCapacity+1)};});
  const successNumerator=1+rng(2),successDenominator=3;
  const times=firstReadyNs.flatMap(t=>{const out=[];for(;t<=deadlineNs;t+=periodNs)out.push(t);return out;}).sort((a,b)=>a-b);
  const sums=new Map<number,bigint>();let denominator=0n,finished=0n,moment=0n;
  for(let mask=0;mask<2**times.length;mask++){
   const supply=Array.from({length:deadlineNs+1},()=>0);let weight=1n;
   for(let i=0;i<times.length;i++){const ok=(mask&(1<<i))!==0;weight*=BigInt(ok?successNumerator:successDenominator-successNumerator);if(ok)supply[times[i]!]!++;}
   denominator+=weight;
   let time=0,inventory=initialInventory,delay=0;let complete=true;
   for(const d of demands){
    const arrival=d.nominalTimeNs+delay;
    while(time<deadlineNs&&(time<arrival||inventory<d.states)){time++;inventory=Math.min(bufferCapacity,inventory+supply[time]!);}
    if(time<arrival||inventory<d.states){complete=false;break;}
    inventory-=d.states;delay+=time-arrival;
   }
   if(complete){sums.set(time,(sums.get(time)??0n)+weight);finished+=weight;moment+=BigInt(time)*weight;}
  }
  const x=law({periodNs,firstReadyNs,bufferCapacity,initialInventory,deadlineNs,demands,successNumerator,successDenominator,tickNs:1});
  const equal=(r:{numerator:string;denominator:string},n:bigint,d:bigint)=> { assert.equal(BigInt(r.numerator)*d,n*BigInt(r.denominator),"fixture "+c); };
  equal(x.completionProbability,finished,denominator);
  equal(x.noncompletionProbability,denominator-finished,denominator);
  equal(x.censoredMeanTimeNs,moment+BigInt(deadlineNs)*(denominator-finished),denominator);
  assert.equal(x.completionTimeDistribution.length,sums.size);
  for(const e of x.completionTimeDistribution)equal(e.probability,sums.get(e.completionTimeNs)!,denominator);
  if(finished>0n)equal(x.conditionalMeanCompletionNs!,moment,finished);else assert.equal(x.conditionalMeanCompletionNs,null);
 }
});
test("rejects unaligned clocks, invalid probabilities, and both arithmetic and transition exhaustion",()=>{
 assert.throws(()=>law({...base,tickNs:2}),/context/);
 assert.throws(()=>law({...base,successNumerator:3}),/context/);
 assert.throws(()=>law({...base,maxWork:1}),/work bound/);
 assert.throws(()=>law({...base,firstReadyNs:Array.from({length:32},()=>1),deadlineNs:4096,successDenominator:1000000}),/bit budget/);
 assert.throws(()=>law({...base,demands:[base.demands[0]!,base.demands[0]!]}),/atomic demand/);
});

test("candidate bank rejects a cheap deterministic-looking factory at an exact chance constraint",()=>{
 const common={periodNs:1,bufferCapacity:1,successNumerator:1,successDenominator:2,physicalQubitsPerFactory:100,
  physicalQubitsPerBufferedState:10,epsilonPerDeliveredT:1e-5};
 const x=chooseIndependentFactoryBank({candidates:[{...common,id:"one",firstReadyNs:[1]},
  {...common,id:"two",firstReadyNs:[1,1]},{...common,id:"unreliable-fidelity",firstReadyNs:[1],successNumerator:2,epsilonPerDeliveredT:.1}],
  initialInventory:0,demands:base.demands,tickNs:1,deadlineNs:2,requiredOnTimeNumerator:9,requiredOnTimeDenominator:10,maxDeclaredDistillationError:.001});
 assert.deepEqual(x.candidates.map(c=>[c.id,c.admitted]),[["one",false],["two",true],["unreliable-fidelity",false]]);
 assert.deepEqual(x.candidates[0]?.deadlineLaw.completionProbability,{numerator:"3",denominator:"4"});
 assert.deepEqual(x.candidates[1]?.deadlineLaw.completionProbability,{numerator:"15",denominator:"16"});
 assert.equal(x.selectedId,"two");assert.deepEqual(x.paretoIds,["one","two"]);
 assert.equal(x.candidates[1]?.physicalQubits,"210");
});

test("active-state limit refuses branching inventory before allocating an unbounded state map",()=>{
 assert.throws(()=>law({...base,bufferCapacity:2,demands:[{id:"two",nominalTimeNs:0,states:2}],maxActiveStates:1}),/active-state bound/);
});
