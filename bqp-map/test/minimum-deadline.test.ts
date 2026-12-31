import assert from "node:assert/strict";
import { test } from "node:test";
import { finiteMinimumDeadlineLaw, selectMinimumDeadlineWindow, simulateMinimumDeadline, type DeadlinePolicy } from "../src/upper/minimum-deadline.js";
import { Rng } from "../src/core/rng.js";
const policy=(queries:number,iterationWindow=3):DeadlinePolicy=>({queries,iterationWindow,maxRationalWork:1000000,maxRationalBits:100000});
const probability=(r:ReturnType<typeof finiteMinimumDeadlineLaw>):number=>Number(r.minimumSuccessNumerator)/Number(r.minimumSuccessDenominator);

// Independent oracle: enumerate initial index, each j and each measured
// basis index using dense diffusion, with no rank grouping or fractions.
function brute(values:readonly number[],remaining:number,m:number,index:number):number{
  if(remaining===0)return Number(values[index]===Math.min(...values));
  let result=0;
  for(let j=0;j<Math.min(m,remaining);j++){
    const n=values.length, state=new Float64Array(n).fill(1/Math.sqrt(n));
    for(let k=0;k<j;k++){
      const flipped=state.map((v,x)=>values[x]!<values[index]!?-v:v);
      for(let x=0;x<n;x++)state[x]=flipped.reduce((a,v,y)=>a+(2/n-Number(x===y))*v,0);
    }
    for(let x=0;x<n;x++)
      result+=state[x]!**2*brute(values,remaining-j-1,m,values[x]!<values[index]!?x:index)/Math.min(m,remaining);
  }
  return result;
}

test("exact rank/tie law agrees with 36 independently enumerated dense query trees",()=>{
  for(let i=0;i<36;i++){
    const n=2+i%3,values=Array.from({length:n},(_,x)=>(x*(i+1)+x*x+i)%5);
    const p=policy(1+i%5,1+i%3);
    const r=finiteMinimumDeadlineLaw(values,p);
    const expected=values.reduce((a,_,x)=>a+brute(values,p.queries-1,p.iterationWindow,x),0)/n;
    assert.ok(Math.abs(probability(r)-expected)<1e-12,JSON.stringify({r,expected,values,p}));
  }
});
test("query budget one cannot imply certainty; tied minima and exact all-tie identity",()=>{
  assert.equal(probability(finiteMinimumDeadlineLaw([1,2,2,3],policy(1))),.25);
  assert.equal(probability(finiteMinimumDeadlineLaw([1,1,2,3],policy(1))),.5);
  assert.equal(probability(finiteMinimumDeadlineLaw([2,2,2],policy(20))),1);
  assert.throws(()=>finiteMinimumDeadlineLaw([1,2,3],{...policy(5),maxRationalWork:1}),/budget/);
});
test("actual read accounting, hard query ceiling and seeded outcomes match ideal finite law",()=>{
  const values=[5,1,4,1,3,2,5,7],p=policy(7,3);
  let hits=0;
  const trials=10000,rng=new Rng(8173);
  for(let t=0;t<trials;t++){
    const r=simulateMinimumDeadline(values,p,{integer:n=>rng.int(n),unit:()=>rng.next()});
    assert.equal(r.abstractQueries,p.queries);
    // Each iteration reads every basis value, each comparison reads one.
    assert.equal(r.simulatorValueReads, 1+r.attempts+values.length*(p.queries-r.attempts-1));
    assert.equal(r.value,values[r.index]);
    hits+=Number(r.value===1);
  }
  assert.ok(Math.abs(hits/trials-probability(finiteMinimumDeadlineLaw(values,p)))<.02);
});

test("freeze a minimax window before the unknown input; exhaustive ordered ties",()=>{
  const selection=selectMinimumDeadlineWindow({N:4,queryBudget:5,windows:[3,1,2],maxProfiles:8,maxTotalRationalWork:1000000,maxRationalBits:100000});
  assert.equal(selection.profiles,8);
  for(const candidate of selection.all){
    let worst=1;
    for(let a=0;a<2;a++)for(let b=0;b<2;b++)for(let c=0;c<2;c++){
      const v=[0,a,a+b,a+b+c];
      const prob=v.reduce((s,_,x)=>s+brute(v,4,candidate.window,x),0)/4;
      worst=Math.min(worst,prob);
    }
    assert.ok(Math.abs(Number(candidate.worstSuccessNumerator)/Number(candidate.worstSuccessDenominator)-worst)<1e-12);
  }
  const result=Number(selection.selected.worstSuccessNumerator)/Number(selection.selected.worstSuccessDenominator);
  assert.ok(selection.all.every(c=>Number(c.worstSuccessNumerator)/Number(c.worstSuccessDenominator)<=result+1e-12));
  assert.throws(()=>selectMinimumDeadlineWindow({N:5,queryBudget:2,windows:[1],maxProfiles:8,maxTotalRationalWork:1000,maxRationalBits:1000}),/profile budget/);
  assert.throws(()=>selectMinimumDeadlineWindow({N:4,queryBudget:5,windows:[1,2],maxProfiles:8,maxTotalRationalWork:10,maxRationalBits:1000}),/budget/);
});
