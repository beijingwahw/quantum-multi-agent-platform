import {pathToFileURL} from "node:url";
import {evaluatePrepareSwapExposure,selectPrepareSwapSchedule,type PrepareSwapExposureRequest} from "../net/prepare-swap-exposure.js";
import {mdTable,writeReport} from "./common.js";
function main():void{
  const base:PrepareSwapExposureRequest={positions:[0,1,2,3,4],links:Array.from({length:4},()=>({probability:{numerator:1n,denominator:2n},attemptTicks:2,birthOffsetTicks:1,initialWerner:1})),
    generationDeadlineTicks:8,globalReadyBroadcastTicks:4,restartBroadcastTicks:4,swapSuccess:{numerator:4n,denominator:5n},stages:[],
    tauTicks:20,minSquaredBellOverlap:.55,maxBins:10000,maxWork:100000,maxBits:10000};
  const modes=[
    {name:"parallel",stages:[{groups:[{left:0,right:4}],processTicks:1,heraldTicks:3}]},
    {name:"nested",stages:[{groups:[{left:0,right:2},{left:2,right:4}],processTicks:1,heraldTicks:3},
      {groups:[{left:0,right:4}],processTicks:1,heraldTicks:2}]},
  ];
  const frac=(v:{numerator:bigint;denominator:bigint})=>v.numerator.toString()+"/"+v.denominator.toString();
  const rows=[10,20,40].flatMap(tau=>modes.map(m=>{
    const r=evaluatePrepareSwapExposure({...base,tauTicks:tau,stages:m.stages});
    return {tau,mode:m.name,generation:frac(r.generationSuccess),success:frac(r.completeSuccess),quality:frac(r.qualityQualifiedSuccessLower),
      ambiguous:frac(r.qualityBoundaryMass),cycle:frac(r.expectedCycleTicks),exposure:r.successfulSwapExposureTicks,
      rate:r.logNegativityRatePerTick.toFixed(12),bins:r.historyBins};
  }));
  const bank=selectPrepareSwapSchedule({base:{...base,tauTicks:40},processTicksPerStage:1,extraHeraldTicks:0,maxCandidatePlans:100,maxTotalWork:1000000,objective:"log-negativity-rate"});
  const bankEvidence={tau:40,candidateCount:bank.candidateCount,work:bank.work,selected:bank.selected.stages,rate:bank.selected.evidence.logNegativityRatePerTick.toFixed(12),dominanceSeparated:bank.dominanceSeparated};
  writeReport("exp9-exposure",{source:"arXiv:2610.07991v1",model:"finite generation cutoff with global herald barriers",rows,bank:bankEvidence},
    "# EXP9 — Prepare-and-swap causal memory exposure\n\n"+mdTable(["τ (ticks)","mode","generation mass","success mass","quality lower mass","boundary mass","cycle ticks (exact)","swap exposure","log-negativity/tick","history bins"],
      rows.map(r=>[String(r.tau),r.mode,r.generation,r.success,r.quality,r.ambiguous,r.cycle,String(r.exposure),r.rate,String(r.bins)]))+
    "\n\nAll generation failure tails and early-abort times are charged; successful composition stage duration includes the declared global causal outcome broadcast. The weighted log-negativity is evaluated per generation history, not at average fidelity. These are model-specific prepare-and-swap rates, not hardware measurements or universal policy rankings.\n"+
    `\nComplete composition bank at τ=40 ticks: ${bank.candidateCount} ordered partitions, chosen model rate ${bankEvidence.rate}, numerical strict separation ${bank.dominanceSeparated}.\n`);
}
if(import.meta.url===pathToFileURL(process.argv[1]??"").href)main();
