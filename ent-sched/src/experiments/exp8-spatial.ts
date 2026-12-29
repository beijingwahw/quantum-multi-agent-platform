import {pathToFileURL} from "node:url";
import {evaluateSpatialForwardingRoute,selectSpatialForwardingRoute,boundSpatialForwardingRecord} from "../physics/spatial-forwarding.js";
import {mdTable,writeReport} from "./common.js";
function main():void{
  const rows=[0,.5,.75,1].flatMap(p=>[2,5,10,20].map(n=>{
    const r=evaluateSpatialForwardingRoute({stages:Array.from({length:n},()=>({p,survival:.99})),minSquaredBellOverlap:.9,maxRecordWork:1000});
    const fmt=(x:number)=>x.toFixed(12);
    return {p,stages:n,qualified:fmt(r.qualifiedControlProbability),qualifiedSurviving:fmt(r.qualifiedSurvivingProbability),meanCorrected:fmt(r.meanFrameCorrectedSquaredOverlap),
      fixedPhiPlus:fmt(r.fixedPhiPlusMeanOverlap),concurrence:fmt(r.meanConcurrence),ambiguity:fmt(r.ambiguousControlProbability)};
  }));
  const c=(id:string,n:number,survival:number)=>({id,stages:Array.from({length:n},()=>({p:.5,survival})),stageRounds:Array.from({length:n},()=>1)});
  const bank=selectSpatialForwardingRoute({candidates:[c("short",5,.99),c("lossy",10,.5),c("too-long",12,.99)],
    deadlineRounds:10,maxArmUses:20,minSquaredBellOverlap:.9,maxTotalRecordWork:1000});
  const bankRows=bank.rows.map(r=>({id:r.id,rounds:r.rounds,armUses:r.modeledArmUses,admitted:r.admitted,qualified:r.evidence?.qualifiedSurvivingProbability.toFixed(12)??null}));
  const boxes=[[.5,.5],[.49,.51],[0,1]].map(([pMin,pMax])=>{
    const r=boundSpatialForwardingRecord([{pMin:pMin!,pMax:pMax!,survivalMin:.9,survivalMax:1}],["+"],.99);
    return {pMin,pMax,plusLower:r.bellPlusLower.toFixed(12),plusUpper:r.bellPlusUpper.toFixed(12),frame:r.frameCertified};
  });
  writeReport("exp8-spatial",{source:"arXiv:2612.24437v1",fidelityConvention:"squared Bell overlap",rows,bank:bankRows,selected:bank.selected?.id??null,boxes},
    "# EXP8 — Spatial-superposition forwarding: complete control-record law\n\n"+
    mdTable(["p","stages","qualified control mass","qualified surviving mass","mean corrected overlap","fixed Phi+ overlap","mean concurrence","ambiguous mass"],
      rows.map(r=>[String(r.p),String(r.stages),r.qualified,r.qualifiedSurviving,r.meanCorrected,r.fixedPhiPlus,r.concurrence,r.ambiguity]))+
    "\n\n"+mdTable(["candidate","duration","arm uses","admitted","qualified surviving mass"],bankRows.map(r=>[r.id,String(r.rounds),String(r.armUses),String(r.admitted),r.qualified??"not admitted"]))+
    "\n\n"+mdTable(["p min","p max","Phi+ lower","Phi+ upper","frame at 0.99"],boxes.map(r=>[String(r.pMin),String(r.pMax),r.plusLower,r.plusUpper,r.frame??"unresolved"]))+
    `\n\nSelected declared spatial route: ${bank.selected?.id??"none"}. Includes postselection/control mass, frame information and independent survival. Parameter boxes are numerical conservative envelopes, not hardware certificates. No measured throughput or repeater-mode superiority is claimed.\n`);
}
if(import.meta.url===pathToFileURL(process.argv[1]??"").href)main();
