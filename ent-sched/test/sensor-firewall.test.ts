import { strict as assert } from "node:assert";
import { test } from "node:test";
import { runSim,type Policy,type EngineView,type NetSpec,type RequestSpec } from "../src/net/engine.js";
import { LinkF0Bank,LEGAL_SAMPLE_KIND,PRIOR_F0 } from "../src/net/sensors.js";
const net:NetSpec={nodes:["a","b"],links:[{id:"l",a:"a",b:"b",p:1,slots:1,f0:.65}],t2:7,qSwap:1};
const req:RequestSpec={id:"r",src:"a",dst:"b",fMin:.99};
test("sensor callbacks expose beliefs rather than raw fidelity, even onComplete and stale views",()=>{
  let snapshots:EngineView[]=[];
  const probe:Policy={
    name:"probe",
    allocateAttempts(view){assert.equal(view.net.links[0]!.f0,PRIOR_F0);assert.equal(view.topology.linkById.get("l")!.f0,PRIOR_F0);assert.equal(view.net.t2,Infinity);snapshots.push(view);return new Map([["l",["r"]]]);},
    decideOps(view){
      const p=view.pairs[0]!;
      assert.equal(p.vec[0],PRIOR_F0);assert.equal(view.anchoredAt("l","a")[0]!.vec[0],PRIOR_F0);
      assert.equal(view.currentVec(p,view.round)[0],PRIOR_F0);
      // Mutating detached typed array does not change the canonical view, nor physics.
      p.vec[0]=1;view.topology.linkById.clear();
      assert.equal(view.currentVec(p,view.round)[0],PRIOR_F0);
      return {swaps:[],purifies:[],discards:[]};
    },
    onComplete(view,p){assert.equal(p.vec[0],PRIOR_F0);assert.equal(view.currentVec(p,view.round)[0],PRIOR_F0);return "deliver";}
  };
  const ledger:Array<{owner:string;round:number;claimedF:number;trueF:number}>=[];
  const r=runSim({net,requests:[req],policy:probe,seed:1,rounds:3,warmupRounds:0,
    sensors:{bank:new LinkF0Bank(),calibRate:0,tomoSigma:0,ledger}});
  assert.equal(r.counters.bad,3);
  assert.equal(ledger[0]!.trueF,.65);assert.equal(ledger[0]!.claimedF,PRIOR_F0);
  assert.equal(snapshots[0]!.deliveredCount("r"),0);
  assert.equal(snapshots[2]!.deliveredCount("r"),2);
  snapshots=[];
});
test("self-purification cannot consume a single resource as two distinct pairs",()=>{
  const policy:Policy={name:"invalid-self",allocateAttempts:()=>new Map([["l",["r"]]]),
    decideOps(view){return {swaps:[],purifies:view.pairs.map(p=>({keep:p.id,sac:p.id})),discards:[]};}};
  const r=runSim({net,requests:[req],policy,seed:1,rounds:2,warmupRounds:0});
  assert.equal(r.counters.purifies,0);
  assert.equal(r.counters.generated,2);
  assert.equal(r.counters.bad,2);
});
test("authentic tokens are single-use per bank and structural clones are refused",()=>{
  const bank=new LinkF0Bank(), comparator=new LinkF0Bank(2);
  const token=bank.freshToken();
  assert.throws(()=>{bank.recordSample({kind:LEGAL_SAMPLE_KIND,seq:token.seq},"l",0,.7);},/ILLEGAL_SAMPLE_SOURCE/);
  bank.recordSample(token,"l",1,.8);
  comparator.recordSample(token,"l",1,.8);
  assert.throws(()=>{bank.recordSample(token,"l",2,.9);},/ILLEGAL_SAMPLE_SOURCE/);
  assert.throws(()=>{bank.recordSample(bank.freshToken(),"l",0,.9);},/noncausal/);
  assert.equal(bank.estimate("l").n,1);
});
