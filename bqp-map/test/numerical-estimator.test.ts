import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateEstimatorSelection, selectScoreValidationPlan, validateFrozenScore, type EstimatorSelectionModel, type Ratio } from "../src/upper/numerical-estimator.js";
const num=(r:Ratio)=>Number(r.n)/Number(r.d);
const base:EstimatorSelectionModel={
  labels:[
    {id:"a",trueValue:0n,priorWeight:1n,estimates:[{score:0n,weight:2n},{score:4n,weight:1n}]},
    {id:"b",trueValue:4n,priorWeight:1n,estimates:[{score:-1n,weight:1n},{score:4n,weight:2n}]},
  ],epsilon:0n,quantileMass:{n:1n,d:2n},gamma:{n:7n,d:20n},alpha:{n:2n,d:5n},beta:{n:9n,d:20n},
  validationSamples:4,validationCount:2,trials:3,groverIterations:1,rankCap:{n:1n,d:5n},
  independence:"fresh-conditional-sector-estimates",maxBits:20000,maxWork:1000000,
};
test("tied estimates count in both tails, bad low scores are not a minimum certificate",()=>{
  const r=evaluateEstimatorSelection(base);
  assert.equal(r.quantile,0n);
  assert.equal(num(r.initialGoodLowMass),1/3);
  const bad=r.atoms.find(a=>a.label==="b"&&a.score===-1n)!;
  assert.equal(bad.acceptable,false);
  // Acceptance iff >=2 of 4 samples hit the bad value (1/3),
  // ties satisfy both tails simultaneously. 33/81.
  assert.deepEqual(bad.validation,{n:11n,d:27n});
  const good=r.atoms.find(a=>a.label==="a"&&a.score===0n)!;
  assert.equal(good.acceptable,true);
  assert.equal(num(good.validation),8/9);
  assert.ok(num(r.rankFailure)<=num(r.rankFailureUpper)+1e-12);
});
test("independent direct dense proposal and exhaustive validation simulation matches exact finite law",()=>{
  // Each state is a retained pair or no incumbent. Enumerate all 4^4
  // validation outcome strings, then dense amplitude amplification for
  // every threshold, using actual label-specific weights.
  const atom=[{score:0,truth:0,w:2/6,ys:[0,4],ps:[2/3,1/3]},
    {score:4,truth:0,w:1/6,ys:[0,4],ps:[2/3,1/3]},
    {score:-1,truth:4,w:1/6,ys:[-1,4],ps:[1/3,2/3]},
    {score:4,truth:4,w:2/6,ys:[-1,4],ps:[1/3,2/3]}];
  const valid=atom.map(a=>{
    let result=0;
    for(let mask=0;mask<16;mask++){
      let l=0,g=0,p=1;
      for(let k=0;k<4;k++){const j=(mask>>k)&1,y=a.ys[j]!;p*=a.ps[j]!;l+=Number(y<=a.score);g+=Number(y>=a.score);}
      if(l>=2&&g>=2)result+=p;
    }return result;
  });
  for(let j=0;j<4;j++)for(let trials=1;trials<=5;trials++){
    const expected=new Array<number>(5).fill(0);expected[4]=1;
    let current=expected;
    for(let t=0;t<trials;t++){
      const next=new Array<number>(5).fill(0);
      for(let from=0;from<5;from++){
        const active=atom.map(a=>from===4||a.score<atom[from]!.score);
        const seed=atom.map(a=>Math.sqrt(a.w)),psi=[...seed];
        for(let k=0;k<j;k++){
          for(let a=0;a<4;a++)if(active[a])psi[a]=-psi[a]!;
          const dot=seed.reduce((s,v,a)=>s+v*psi[a]!,0);
          for(let a=0;a<4;a++)psi[a]=2*seed[a]!*dot-psi[a]!;
        }
        let changed=0;
        for(let to=0;to<4;to++)if(active[to]){
          const mass=psi[to]!**2*valid[to]!;changed+=mass;next[to]=next[to]!+current[from]!*mass;
        }
        next[from]=next[from]!+current[from]!*(1-changed);
      }current=next;
    }
    const r=evaluateEstimatorSelection({...base,groverIterations:j,trials});
    assert.ok(r.atoms.every((a,k)=>Math.abs(num(a.finalMass)-current[k]!)<1e-12));
    assert.ok(Math.abs(num(r.noIncumbent)-current[4]!)<1e-12);
  }
});
test("indistinguishable objective worlds establish 2-epsilon floor",()=>{
  const a={...base,epsilon:1n,labels:[
    {id:"x",trueValue:0n,priorWeight:1n,estimates:[{score:1n,weight:1n}]},
    {id:"y",trueValue:2n,priorWeight:1n,estimates:[{score:1n,weight:1n}]},
  ]};
  const b={...a,labels:a.labels.map(x=>({...x,trueValue:2n-x.trueValue}))};
  const left=evaluateEstimatorSelection(a),right=evaluateEstimatorSelection(b);
  assert.deepEqual(left.atoms.map(x=>x.finalMass),right.atoms.map(x=>x.finalMass));
  assert.equal(num(left.atoms[0]!.finalMass),.5);
  assert.equal(num(right.atoms[1]!.finalMass),.5);
  assert.equal(num(left.outputSuccess),1);
  assert.throws(()=>evaluateEstimatorSelection({...a,epsilon:0n}),/accuracy promise/);
});

test("calibrate fresh validation counts at exact declared confidence and enforce source/freeze",()=>{
  const bank={lowTail:{n:1n,d:3n},highTail:{n:9n,d:20n},maxFalseAccept:{n:1n,d:20n},
    minCompleteness:{n:9n,d:10n},sampleCounts:[8,32,64,128,256,512,1024],maxWork:1000000,maxBits:30000};
  const plan=selectScoreValidationPlan(bank);
  assert.ok(plan);
  assert.ok(plan.falseAcceptUpper.n*20n<=plan.falseAcceptUpper.d);
  assert.ok(plan.completenessLower.n*10n>=plan.completenessLower.d*9n);
  assert.equal(selectScoreValidationPlan({...bank,sampleCounts:[8,32]}),null);
  const trial={contextId:"oracle-v1",label:"a",score:2n,scoreFrozenAt:100,independence:"fresh-conditional-sector-estimates" as const,
    measurements:Array.from({length:plan.samples},(_,k)=>({id:String(k),contextId:"oracle-v1",label:"a",sampledAt:101+k,score:2n}))};
  const r=validateFrozenScore(plan,trial);
  assert.ok(r.accepted);assert.equal(r.atMost,plan.samples);assert.equal(r.atLeast,plan.samples);
  assert.throws(()=>validateFrozenScore(plan,{...trial,measurements:trial.measurements.map(m=>({...m,id:"duplicate"}))}),/nonfresh/);
  assert.throws(()=>validateFrozenScore(plan,{...trial,measurements:trial.measurements.map(m=>({...m,sampledAt:99}))}),/nonfresh/);
});
