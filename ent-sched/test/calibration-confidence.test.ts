import test from "node:test";
import assert from "node:assert/strict";
import {LinkF0Bank,type CalibrationConfidenceContract} from "../src/net/sensors.js";
import {runSim,type Policy,type NetSpec} from "../src/net/engine.js";
const contract:CalibrationConfidenceContract={globalFailureProbability:.05,maxLinks:2,noiseHalfWidth:.02,maxAbsBias:.03,independence:"declared-independent-bounded-tomography"};
test("anytime allocation and bias floor: increasing n does not erase systematic error",()=>{
  const bank=new LinkF0Bank();
  assert.deepEqual([bank.confidence("l",contract).lower,bank.confidence("l",contract).upper],[0,1]);
  let spent=0,prev=Infinity;
  for(let n=1;n<=1000;n++){
    bank.recordSample(bank.freshToken(),"l",n,.83+(n%2?.01:-.01));
    const c=bank.confidence("l",contract);spent+=c.lookFailureProbability!;
    assert.ok(c.lower<=.8&&c.upper>=.8);assert.ok(c.radius!>=contract.maxAbsBias);
    if(n>5)assert.ok(c.radius!<=prev+1e-14);prev=c.radius!;
  }
  assert.ok(spent<.025);
  bank.recordSample(bank.freshToken(),"m",0,.8);bank.recordSample(bank.freshToken(),"third",0,.8);
  assert.throws(()=>bank.confidence("l",contract),/family exceeds/);
});
test("sensor confidence snapshots reject underdeclared noise, bias and reused epochs",()=>{
  const net:NetSpec={nodes:["a","b"],links:[{id:"l",a:"a",b:"b",p:1,slots:1,f0:.8}],qSwap:1};
  let last=0;
  const policy:Policy={name:"bound",allocateAttempts(){return new Map([["l",["r"]]]);},
    decideOps(view){const e=view.calibrationConfidence?.("l");assert.ok(e);assert.ok(e.samples>=last);
      assert.ok(e.lower<=.8&&e.upper>=.8);last=e.samples;return {swaps:[],purifies:[],discards:[]};}};
  const cfg={net,requests:[{id:"r",src:"a",dst:"b",fMin:.9}],policy,seed:7,rounds:10,warmupRounds:0,
    sensors:{bank:new LinkF0Bank(),calibRate:1,tomoSigma:0,tomoBias:.03,confidence:contract}};
  const r=runSim(cfg);assert.equal(last,10);assert.equal(r.counters.calibrated,10);
  assert.throws(()=>runSim({...cfg,sensors:{...cfg.sensors,confidence:{...contract,maxAbsBias:.01}}}),/does not cover/);
  assert.throws(()=>runSim({...cfg,sensors:{...cfg.sensors,tomoSigma:.02}}),/does not cover/);
  assert.throws(()=>runSim(cfg),/fresh calibration bank/);
});
