import {strict as assert} from "node:assert";
import {test} from "node:test";
import {evaluatePrepareSwapExposure,selectPrepareSwapSchedule,type PrepareSwapExposureRequest} from "../src/net/prepare-swap-exposure.js";
const base:PrepareSwapExposureRequest={positions:[0,1,2],links:Array.from({length:2},()=>({probability:{numerator:1n,denominator:2n},attemptTicks:2,birthOffsetTicks:1,initialWerner:1})),
  generationDeadlineTicks:4,globalReadyBroadcastTicks:2,restartBroadcastTicks:2,swapSuccess:{numerator:4n,denominator:5n},
  stages:[{groups:[{left:0,right:2}],processTicks:1,heraldTicks:1}],tauTicks:10,minSquaredBellOverlap:.5,maxBins:1000,maxWork:100000,maxBits:10000};
test("exact history mass, causal herald storage and early abort match independent two-link oracle",()=>{
  const r=evaluatePrepareSwapExposure(base);
  assert.deepEqual(r.generationSuccess,{numerator:9n,denominator:16n});
  assert.deepEqual(r.completeSuccess,{numerator:9n,denominator:20n});
  assert.deepEqual(r.expectedCycleTicks,{numerator:31n,denominator:4n});
  assert.equal(r.successfulSwapExposureTicks,3);
  assert.equal(r.historyBins,3);
  assert.deepEqual(r.qualityQualifiedSuccessLower,{numerator:1n,denominator:4n});
  assert.ok(Math.abs(r.expectedLogNegativityPerCycle-0.03759263516238673)<1e-15);
  assert.throws(()=>evaluatePrepareSwapExposure({...base,stages:[{...base.stages[0]!,heraldTicks:0}]}),/EXPOSURE_CAUSAL/);
  assert.throws(()=>evaluatePrepareSwapExposure({...base,globalReadyBroadcastTicks:1}),/EXPOSURE_CAUSAL/);
});
test("independent brute finite histories reproduce heterogeneous first-success distributions",()=>{
  for(let k=0;k<20;k++){
    const p=(k%3+1)/4,q=((k+1)%3+1)/4;
    const config={...base,links:[{...base.links[0]!,probability:{numerator:BigInt(k%3+1),denominator:4n}},
      {...base.links[1]!,probability:{numerator:BigInt((k+1)%3+1),denominator:4n},attemptTicks:1,birthOffsetTicks:0}],tauTicks:5+k};
    const result=evaluatePrepareSwapExposure(config);
    let gen=0,time=0,neg=0;
    for(let a=1;a<=2;a++)for(let b=1;b<=4;b++){
      const w=p*(1-p)**(a-1)*q*(1-q)**(b-1),ready=Math.max(2*a,b)+2;
      gen+=w;time+=w*(ready+2);
      const birthA=2*(a-1)+1,birthB=b-1,exposure=2*ready-birthA-birthB+3;
      neg+=w*.8*Math.max(0,Math.log2((1+3*Math.exp(-exposure/config.tauTicks))/2));
    }
    time+=(1-gen)*4+2;
    assert.ok(Math.abs(Number(result.generationSuccess.numerator)/Number(result.generationSuccess.denominator)-gen)<1e-13);
    assert.ok(Math.abs(Number(result.expectedCycleTicks.numerator)/Number(result.expectedCycleTicks.denominator)-time)<1e-13);
    assert.ok(Math.abs(result.expectedLogNegativityPerCycle-neg)<1e-13);
  }
});
test("connected parallel versus staged composition retains same success but different exposure and cycle time",()=>{
  const b={...base,positions:[0,1,2,3,4],links:Array.from({length:4},()=>base.links[0]!),
    globalReadyBroadcastTicks:4,restartBroadcastTicks:4};
  const parallel=evaluatePrepareSwapExposure({...b,stages:[{groups:[{left:0,right:4}],processTicks:1,heraldTicks:3}]});
  const nested=evaluatePrepareSwapExposure({...b,stages:[{groups:[{left:0,right:2},{left:2,right:4}],processTicks:1,heraldTicks:3},
    {groups:[{left:0,right:4}],processTicks:1,heraldTicks:2}]});
  assert.deepEqual(parallel.completeSuccess,nested.completeSuccess);
  assert.equal(parallel.successfulSwapExposureTicks,7);assert.equal(nested.successfulSwapExposureTicks,14);
  assert.ok(parallel.logNegativityRatePerTick>=nested.logNegativityRatePerTick);
  assert.throws(()=>evaluatePrepareSwapExposure({...b,stages:[{groups:[{left:0,right:3},{left:2,right:4}],processTicks:1,heraldTicks:3}]}),/EXPOSURE_CAUSAL/);
});

test("complete ordered partitions of three BSM boundaries and shared work cap",()=>{
  const b={...base,positions:[0,1,2,3,4],links:Array.from({length:4},()=>base.links[0]!),
    globalReadyBroadcastTicks:4,restartBroadcastTicks:4};
  const config={base:b,processTicksPerStage:1,extraHeraldTicks:0,maxCandidatePlans:13,maxTotalWork:1000000,objective:"quality-qualified-rate" as const};
  const r=selectPrepareSwapSchedule(config);
  assert.equal(r.candidateCount,13);
  for(const row of r.rows)assert.ok(r.selected.qualityQualifiedRateLower.numerator*row.qualityQualifiedRateLower.denominator>=
    row.qualityQualifiedRateLower.numerator*r.selected.qualityQualifiedRateLower.denominator);
  assert.throws(()=>selectPrepareSwapSchedule({...config,maxCandidatePlans:12}),/BUDGET/);
  assert.throws(()=>selectPrepareSwapSchedule({...config,maxTotalWork:10}),/BUDGET/);
});
