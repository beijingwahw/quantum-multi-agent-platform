import assert from "node:assert/strict";
import {test} from "node:test";
import {scheduleTFactorySupply as schedule,chooseTFactoryProvision as choose,serialRotationFactoryDemand} from "../src/ft/factory-schedule.js";
test("sufficient mean supply does not eliminate a startup burst stall with an empty finite buffer",()=>{
 const x=schedule({periodNs:10,firstReadyNs:[10],bufferCapacity:2,initialInventory:0,demands:[{id:"burst",nominalTimeNs:0,states:2},{id:"tail",nominalTimeNs:100,states:2}],deadlineNs:110});
 assert.equal(x.meanSupplyAtNominalEndSufficient,true);
 assert.equal(x.totalStallNs,"20");assert.equal(x.completionTimeNs,"120");assert.equal(x.deadlineMet,false);
 assert.equal(x.events[0]?.servedTimeNs,"20");assert.equal(x.inventoryConservationVerified,true);
});
test("staggered phases change finite supply time despite the same mean rate",()=>{
 const common={periodNs:10,bufferCapacity:1,initialInventory:0,demands:[{id:"first",nominalTimeNs:5,states:1}]};
 assert.equal(schedule({...common,firstReadyNs:[10,10]}).totalStallNs,"5");
 assert.equal(schedule({...common,firstReadyNs:[5,10]}).totalStallNs,"0");
});
test("atomic demand cannot exceed capacity and no production cannot hide an exhausted buffer",()=>{
 const x=schedule({periodNs:10,firstReadyNs:[],bufferCapacity:1,initialInventory:1,demands:[{id:"a",nominalTimeNs:0,states:1},{id:"b",nominalTimeNs:1,states:1}]});
 assert.equal(x.complete,false);assert.equal(x.blocked?.reason,"no-factory-supply");assert.equal(x.consumedTStates,"1");
 assert.equal(schedule({periodNs:10,firstReadyNs:[10],bufferCapacity:1,initialInventory:0,demands:[{id:"a",nominalTimeNs:0,states:2}]}).blocked?.reason,"batch-exceeds-buffer");
});
test("64 independent unit-time simulation fixtures verify earliest consumption, discarded stock and propagated stalls",()=>{
 let seed=812;const rng=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return(seed>>>7)%n};
 for(let c=0;c<64;c++){
  const period=1+rng(8),phases=Array.from({length:1+rng(4)},()=>1+rng(period)),capacity=1+rng(7),initial=rng(capacity+1);
  let nominal=0;const demands=Array.from({length:1+rng(7)},(_,i)=>{nominal+=rng(5);return{id:"e"+i,nominalTimeNs:nominal,states:1+rng(capacity)};});
  const actual=schedule({periodNs:period,firstReadyNs:phases,bufferCapacity:capacity,initialInventory:initial,demands});
  let current=0,inv=initial,stall=0,waste=0,prod=0;
  const step=()=>{current++;for(const phase of phases)if(current>=phase&&(current-phase)%period===0){prod++;if(inv===capacity)waste++;else inv++;}};
  for(let i=0;i<demands.length;i++){
   const d=demands[i]!,arrival=d.nominalTimeNs+stall;
   while(current<arrival)step();while(inv<d.states)step();
   stall+=current-arrival;inv-=d.states;assert.equal(actual.events[i]?.servedTimeNs,String(current));
  }
  assert.equal(actual.totalStallNs,String(stall));assert.equal(actual.totalProducedTStates,String(prod));assert.equal(actual.discardedTStates,String(waste));assert.equal(actual.remainingInventory,String(inv));
 }
});

test("finite provisioning bank retains footprint/time tradeoff and rejects low-error-budget violations",()=>{
 const common={bufferCapacity:2,periodNs:10,physicalQubitsPerFactory:100,physicalQubitsPerBufferedState:10,epsilonPerT:1e-5};
 const x=choose({candidates:[{...common,id:"one",firstReadyNs:[10]},{...common,id:"two",firstReadyNs:[10,10]},{...common,id:"noisy",firstReadyNs:[1,1],epsilonPerT:.1}],demands:[{id:"burst",nominalTimeNs:0,states:2}],initialInventory:0,deadlineNs:15,targetDistillationError:.001});
 assert.deepEqual(x.paretoIds,["one","two"]);assert.equal(x.selectedId,"two");
 assert.equal(x.candidates[2]?.meetsDeclaredErrorBudget,false);
 assert.equal(x.candidates[0]?.deadlineFeasible,false);
 assert.equal(x.candidates[1]?.physicalQubitTimeNs,"2200");
});

test("serial rotation demand trace is bound to exact resource counts, labels truncated prefixes and charges at operation start",()=>{
 const estimate={logicalOpsTotal:5,syndromeRoundsPerOp:3,syndromeRoundsTotal:15,wallTimeUs:15,tGatesTotal:320};
 const trace=serialRotationFactoryDemand(estimate,1,3);
 assert.equal(trace.operationPeriodNs,3000);assert.equal(trace.statesPerRotation,64);assert.equal(trace.completeCircuitDemand,false);
 assert.deepEqual(trace.demands.map(e=>e.nominalTimeNs),[0,3000,6000]);
 assert.equal(trace.nominalPrefixCompletionNs,"9000");
 assert.equal(trace.actualGateLevelConsumptionCertified,false);
 assert.throws(()=>serialRotationFactoryDemand(estimate,2),/context/);
 assert.equal(serialRotationFactoryDemand({...estimate,tGatesTotal:0},1).completeCircuitDemand,true);
});
