import {strict as assert} from "node:assert";
import {test} from "node:test";
import {evaluateSpatialForwardingRecord,evaluateSpatialForwardingRoute,selectSpatialForwardingRoute,boundSpatialForwardingRecord,type SpatialForwardingStage} from "../src/physics/spatial-forwarding.js";
type Mat=number[];
const mm=(a:Mat,b:Mat):Mat=>[a[0]!*b[0]!+a[1]!*b[2]!,a[0]!*b[1]!+a[1]!*b[3]!,a[2]!*b[0]!+a[3]!*b[2]!,a[2]!*b[1]!+a[3]!*b[3]!];
const tr=(a:Mat):Mat=>[a[0]!,a[2]!,a[1]!,a[3]!];
function kraus(p:number,sign:number,rho:Mat):Mat{
  const alpha=[-1/Math.sqrt(2),1/Math.sqrt(6),-1/Math.sqrt(6),-1/Math.sqrt(6)],beta=alpha.map(x=>-x);
  const pauli=[[1,0,0,1],[0,1,1,0],[0,-1,-1,0],[1,0,0,1]];
  const ps=[1-p,p/3,p/3,p/3],out=[0,0,0,0];
  for(let i=0;i<4;i++)for(let j=0;j<4;j++){
    const K=pauli[i]!.map((v,k)=>(beta[j]!*Math.sqrt(ps[i]!)*v+sign*alpha[i]!*Math.sqrt(ps[j]!)*pauli[j]![k]!)/2);
    const m=mm(mm(K,rho),tr(K));for(let k=0;k<4;k++)out[k]=out[k]!+m[k]!;
  }return out;
}
test("heterogeneous records match independent 16-Kraus density evolution in 32 cases",()=>{
  for(let t=0;t<32;t++){
    const stages:SpatialForwardingStage[]=Array.from({length:4},(_,k)=>({p:[0,.17,.5,.75,1][(t+k*3)%5]!,survival:.97}));
    const record=stages.map((_,k)=>(t&(1<<k))?"+":"-");let rho=[1,0,0,0];
    for(const [k,s] of stages.entries())rho=kraus(s.p,record[k]==="+"?1:-1,rho);
    const mass=rho[0]!+rho[3]!,r=evaluateSpatialForwardingRecord(stages,record);
    assert.ok(Math.abs(Math.exp(r.logControlRecordProbability)-mass)<1e-12);
    if(mass>1e-12){
      assert.ok(Math.abs(r.bellPlus!-(rho[0]!+rho[3]!+rho[1]!+rho[2]!)/(2*mass))<1e-12);
      assert.ok(Math.abs(r.concurrence!-2*Math.abs(rho[1]!)/mass)<1e-12);
    }
  }
});
test("nominal control frame and survival, zero-noise negative control",()=>{
  const N=10,stages=Array.from({length:N},()=>({p:.5,survival:.99}));
  const allPlus=evaluateSpatialForwardingRecord(stages,stages.map(()=>"+"));
  assert.equal(allPlus.bellPlus,1);
  assert.ok(Math.abs(Math.exp(allPlus.logControlRecordProbability)-.5*(4/9)**N)<1e-14);
  const r=evaluateSpatialForwardingRoute({stages,minSquaredBellOverlap:.5,maxRecordWork:100});
  assert.ok(Math.abs(r.meanFrameCorrectedSquaredOverlap-(1-.5*(5/9)**N))<1e-12);
  assert.ok(Math.abs(r.qualifiedSurvivingProbability-.99**N)<1e-12);
  assert.ok(Math.abs(r.fixedPhiPlusMeanOverlap-.5)<1e-12);
  const zero=evaluateSpatialForwardingRoute({stages:Array.from({length:1000},()=>({p:0,survival:1})),minSquaredBellOverlap:.9,maxRecordWork:1001});
  assert.equal(zero.qualifiedControlProbability,0);
  assert.ok(Math.abs(zero.meanFrameCorrectedSquaredOverlap-.5)<1e-12);
});
test("heterogeneous census equals explicit records and respects work bound",()=>{
  const stages=[{p:.2,survival:1},{p:.75,survival:.8},{p:.1,survival:.9}];
  const r=evaluateSpatialForwardingRoute({stages,minSquaredBellOverlap:.8,maxRecordWork:100});
  let mass=0,qualified=0,corrected=0;
  for(let k=0;k<8;k++){
    const v=evaluateSpatialForwardingRecord(stages,stages.map((_,j)=>(k&(1<<j))?"+":"-"));
    const p=Math.exp(v.logControlRecordProbability);mass+=p;corrected+=p*v.squaredBellOverlap!;
    if(v.squaredBellOverlap!>=.8)qualified+=p;
  }
  assert.ok(Math.abs(mass-1)<1e-12);
  assert.ok(Math.abs(r.qualifiedControlProbability-qualified)<1e-12);
  assert.ok(Math.abs(r.meanFrameCorrectedSquaredOverlap-corrected)<1e-12);
  assert.throws(()=>evaluateSpatialForwardingRoute({stages,minSquaredBellOverlap:.8,maxRecordWork:5}),/BUDGET/);
});
test("near nominal dark-sector does not imply exact Bell certificate",()=>{
  const stages=[{p:.5+1e-8,survival:1}],record=evaluateSpatialForwardingRecord(stages,["+"]);
  assert.ok(record.bellMinus!>0);
  assert.equal(evaluateSpatialForwardingRoute({stages,minSquaredBellOverlap:1,maxRecordWork:2}).qualifiedControlProbability,0);
  const nominal=evaluateSpatialForwardingRoute({stages:[{p:.5,survival:1}],minSquaredBellOverlap:1,maxRecordWork:2});
  assert.ok(Math.abs(nominal.qualifiedControlProbability-2/9)<1e-12);
});
test("route bank prices survival, target, duration and two-arm use",()=>{
  const candidate=(id:string,n:number,survival:number)=>({id,stages:Array.from({length:n},()=>({p:.5,survival})),stageRounds:Array.from({length:n},()=>1)});
  const bank={candidates:[candidate("short",5,.99),candidate("lossy",10,.5),candidate("too-long",12,.99)],deadlineRounds:10,maxArmUses:20,minSquaredBellOverlap:.9,maxTotalRecordWork:100};
  const r=selectSpatialForwardingRoute(bank);assert.equal(r.selected?.id,"short");assert.equal(r.rows[2]!.admitted,false);assert.equal(r.numericalDominanceSeparated,true);
  assert.throws(()=>selectSpatialForwardingRoute({...bank,maxTotalRecordWork:5}),/BUDGET/);
});
test("uncertain-channel boxes cover 512 independent sampled heterogeneous records",()=>{
  let seed=22;const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  for(let t=0;t<64;t++){
    const boxes=Array.from({length:4},()=>{const a=rnd(),b=rnd();return {pMin:Math.min(a,b),pMax:Math.max(a,b),survivalMin:.8,survivalMax:.99};});
    const record=boxes.map(()=>rnd()<.5?"+":"-"),r=boundSpatialForwardingRecord(boxes,record,.95);
    for(let k=0;k<8;k++){
      const actual=boxes.map(b=>({p:b.pMin+(b.pMax-b.pMin)*rnd(),survival:.8+.19*rnd()})),v=evaluateSpatialForwardingRecord(actual,record);
      assert.ok(v.bellPlus!>=r.bellPlusLower-1e-12&&v.bellPlus!<=r.bellPlusUpper+1e-12);
      assert.ok(v.logControlRecordProbability>=r.logControlRecordMassLower-1e-12&&v.logControlRecordProbability<=r.logControlRecordMassUpper+1e-12);
      assert.ok(v.logRouteSurvival>=r.logSurvivalLower-1e-12&&v.logRouteSurvival<=r.logSurvivalUpper+1e-12);
    }
  }
  const one=(pMin:number,pMax:number)=>[{pMin,pMax,survivalMin:.9,survivalMax:1}];
  assert.equal(boundSpatialForwardingRecord(one(.5,.5),["+"],1).frameCertified,"Phi+");
  assert.equal(boundSpatialForwardingRecord(one(.49,.51),["+"],.99).frameCertified,"Phi+");
  assert.equal(boundSpatialForwardingRecord(one(.49,.51),["+"],1).frameCertified,null);
  assert.equal(boundSpatialForwardingRecord(one(0,1),["+"],.99).frameCertified,null);
});
