import test from "node:test";
import assert from "node:assert/strict";
import { qaeDistribution,qaeDistributionSpectral,qaeMedianError,qaeMedianErrorSpectral,groverFullSpace } from "../src/ae/ampest.js";
import { minimalPhaseQubits } from "../src/qram/payback.js";

test("Dirichlet mixture agrees with independent dense QFT, including phases close to the grid",()=>{
  for(const p of [1e-14,.001,.037,.137,.25,.49999999999,.5,.75,.937,1-1e-14]){
    for(const m of [2,4,6,8]){
      const dense=qaeDistribution(p,m),fast=qaeDistributionSpectral(p,m);
      const err=dense.reduce((a,v,j)=>a+Math.abs(v-fast[j]!),0);
      assert.ok(err<2e-11,String(err));
      assert.ok(Math.abs(qaeMedianError(p,m)-qaeMedianErrorSpectral(p,m))<1e-11);
    }
  }
  assert.equal(qaeDistributionSpectral(0,8)[0],1);
  assert.equal(qaeDistributionSpectral(1,8)[128],1);
});
test("large phase reference is bounded and fine resolution never allocates the grid",()=>{
  const p=.137;
  assert.ok(qaeMedianErrorSpectral(p,30)<1e-8);
  const m=minimalPhaseQubits(1e-7);
  assert.ok(m>10&&m<=30);
  assert.throws(()=>qaeDistribution(p,25),/materialized/);
  assert.throws(()=>groverFullSpace(30,[1],0),/work budget/);
});
