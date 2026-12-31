import assert from "node:assert/strict";
import {test} from "node:test";
import {Rng} from "../src/core/rng.js";
import {analyzeDecoderSchedule} from "../src/ft/decoder-scheduler.js";
class NoJitter extends Rng {override range(): number{return 0;}}
const scenario={id:"partial",unit:{latencyUs:0,roundsPerSecond:500000},units:1,windowRounds:4,note:"finite final window"};
test("last partial decoder window uses its actual syndrome rounds and earlier causal arrival",()=>{
 const r=analyzeDecoderSchedule(5,1,1,scenario,new NoJitter(0));
 assert.equal(r.totalWindows,2);assert.equal(r.finalSimulatedWindowRounds,1);
 assert.equal(r.simulatedSyndromeRounds,5);
 assert.equal(r.maxBacklogRounds,1);
 assert.equal(r.maxEndToEndDelayUs,9);
 assert.equal(r.servedPrefixDrainUs,9);
 assert.equal(r.fullHorizonDrainUs,9);
});
test("unserved fleet backlog counts actual completed rounds, not padded final window",()=>{
 const r=analyzeDecoderSchedule(5,1,2,scenario,new NoJitter(0));
 assert.equal(r.unservedBacklogRoundsAtPrefix,5);
 assert.equal(r.maxBacklogRounds,5);
 assert.equal(r.fullHorizonDrainUs,null);
});
test("truncated simulation prefix is not a full-horizon drain certificate",()=>{
 const r=analyzeDecoderSchedule(10,1,1,scenario,new NoJitter(0),{maxSimulatedWindows:2});
 assert.equal(r.simulatedSyndromeRounds,8);
 assert.equal(r.completeHorizonSimulated,false);
 assert.equal(r.fullHorizonDrainUs,null);
 const s=analyzeDecoderSchedule(3,1,1,scenario,new NoJitter(0));
 assert.equal(s.finalSimulatedWindowRounds,3);
 assert.equal(s.servedPrefixDrainUs,6);
});

test("64 mixed full and partial prefixes agree with an independent chronological server scan and round-weighted queues",()=>{
 for(let k=0;k<64;k++){
  const total=1+(k*17)%73,W=1+k%9,units=1+k%5,limit=1+k%11,cycle=1+k%3;
  const spec={...scenario,units,windowRounds:W,unit:{latencyUs:k%4,roundsPerSecond:500000}};
  const rng=new Rng(k),servers=Array<number>(units).fill(0),jobs:Array<{start:number;rounds:number}>=[];
  const result=analyzeDecoderSchedule(total,cycle,1,spec,new Rng(k),{maxSimulatedWindows:limit});
  const windows=Math.min(Math.ceil(total/W),limit);let done=0,last=0,worstWait=0,worstDelay=0;
  for(let w=0;w<windows;w++){
   const rounds=Math.min(W,total-done);done+=rounds;
   const arrival=(done-Math.min(total,W))*cycle;
   const server=servers.indexOf(Math.min(...servers)),start=Math.max(arrival,servers[server]!);
   const completion=start+(rounds/spec.unit.roundsPerSecond*1e6+spec.unit.latencyUs)*(1+rng.range(-.2,.2));
   servers[server]=completion;jobs.push({start,rounds});last=arrival;
   worstWait=Math.max(worstWait,jobs.filter(j=>j.start>arrival).reduce((sum,j)=>sum+j.rounds,0));
   worstDelay=Math.max(worstDelay,completion-arrival);
  }
  assert.equal(result.simulatedSyndromeRounds,done);
  assert.equal(result.maxBacklogRounds,worstWait);
  assert.equal(result.maxEndToEndDelayUs,worstDelay);
  assert.equal(result.servedPrefixDrainUs,Math.max(...servers)-last);
  assert.equal(result.completeHorizonSimulated,done===total);
  assert.equal(result.fullHorizonDrainUs,done===total?Math.max(...servers)-last:null);
 }
});
