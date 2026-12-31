import assert from "node:assert/strict";
import { test } from "node:test";
import { Rng } from "../src/core/rng.js";
import { analyzeDecoderSchedule,windowPolicySweep } from "../src/ft/decoder-scheduler.js";
class NoJitter extends Rng { override range(): number { return 0; } }
const scenario={id:"fifo",unit:{latencyUs:.5,roundsPerSecond:1e6},units:1,windowRounds:1,note:"deterministic fixture"};
test("decoder starts queued jobs at completion events and prices the complete simulated prefix",()=>{
 const r=analyzeDecoderSchedule(4,1,1,scenario,new NoJitter(0));
 assert.equal(r.maxEndToEndDelayUs,3);assert.equal(r.servedPrefixDrainUs,3);
 assert.equal(r.maxBacklogRounds,1);assert.equal(r.verdict,"backlog-grows");assert.equal(r.extrapolatedDrainUs,null);
});
test("fast but undersized static fleet cannot declare realtime for unserved blocks",()=>{
 const r=analyzeDecoderSchedule(4,100,2,scenario,new NoJitter(0));
 assert.ok(r.utilization<.95);assert.equal(r.verdict,"backlog-grows");
 assert.equal(r.servedMaxBacklogRounds,0);assert.equal(r.unservedBlocks,1);assert.equal(r.maxBacklogRounds,4);assert.equal(r.fleetMaxEndToEndDelayUs,null);
 assert.equal(windowPolicySweep(4,100,2,scenario,[1,2],new NoJitter(0)).minLatencyRealtimeWindow,null);
});
test("heap schedule agrees with independent fleet scan over seeded jitter and multiple units",()=>{
 for(let units=1;units<=6;units++){
   const spec={...scenario,units,unit:{latencyUs:4,roundsPerSecond:1e6}};
   const r=analyzeDecoderSchedule(100,1,1,spec,new Rng(123));
   const rng=new Rng(123),servers=Array<number>(units).fill(0);let maxDelay=0,maxWaiting=0;const starts:number[]=[];
   for(let w=0;w<100;w++){
     const index=servers.indexOf(Math.min(...servers));const start=Math.max(w,servers[index]!);
     const end=start+5*(1+rng.range(-.2,.2));servers[index]=end;starts.push(start);
     maxDelay=Math.max(maxDelay,end-w);maxWaiting=Math.max(maxWaiting,starts.filter(s=>s>w).length);
   }
   assert.equal(r.maxEndToEndDelayUs,maxDelay);assert.equal(r.maxBacklogRounds,maxWaiting);
   assert.equal(r.servedPrefixDrainUs,Math.max(...servers)-99);
 }
});
test("decoder schedule fails closed for nonfinite values and invalid simulation options",()=>{
 assert.throws(()=>analyzeDecoderSchedule(4,Infinity,1,scenario,new Rng(0)),/cycle time/);
 assert.throws(()=>analyzeDecoderSchedule(4,1,1,{...scenario,unit:{latencyUs:0,roundsPerSecond:Infinity}},new Rng(0)),/roundsPerSecond/);
 assert.throws(()=>analyzeDecoderSchedule(4,1,1,scenario,new Rng(0),{maxSimulatedWindows:0}),/maxSimulatedWindows/);
 assert.throws(()=>analyzeDecoderSchedule(4,1,1,scenario,new Rng(0),{realtimeUtilizationCeiling:NaN}),/ceiling/);
});
