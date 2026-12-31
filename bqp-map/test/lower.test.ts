import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bbbvCheck, bbbvExactAnchor } from "../src/lower/bbbv.js";
import { exhaustiveDecisionTrees, randomTreeSpotCheck, sequentialScanSuccess } from "../src/lower/classical.js";
import { groverRun } from "../src/upper/grover.js";

describe("T3 walls", () => {
  it("full decision-tree enumeration: max uniform success = q/N exactly, cap universal", () => {
    for (const [N, q] of [
      [4, 1],
      [4, 2],
      [4, 3],
      [8, 2],
      [6, 3],
    ] as const) {
      const s = exhaustiveDecisionTrees(N, q);
      assert.ok(s.allWithinCap, `cap violated N=${N} q=${q}`);
      assert.ok(Math.abs(s.maxUniform - q / N) <= 1e-12, `max ${s.maxUniform} != ${q / N}`);
      assert.equal(s.worstCaseSuccess, 0); // q < N: no certainty
    }
  });

  it("at q = N the scan tree reaches worst-case certainty", () => {
    for (const [N, q] of [
      [2, 2],
      [3, 3],
    ] as const) {
      const s = exhaustiveDecisionTrees(N, q);
      assert.equal(s.worstCaseSuccess, 1);
      assert.ok(Math.abs(s.maxUniform - 1) <= 1e-12);
    }
    assert.equal(sequentialScanSuccess(64).worstCase, 1);
  });

  it("random deep trees never escape the cap (Yao ingredient)", () => {
    for (const q of [2, 4, 6]) {
      const spot = randomTreeSpotCheck(64, q, 4000, 7000 + q);
      assert.ok(spot.maxUniform <= spot.cap + 1e-12);
    }
  });

  it("BBBV hybrid lemma and corollary hold on exact evolutions", () => {
    for (const q of [1, 2, 4, 8, 12, 16]) {
      const c = bbbvCheck(128, q);
      assert.ok(c.lemmaHolds, `lemma N=128 q=${q}: ${c.maxDist} > ${c.hybridBound}`);
      assert.ok(c.corollaryHolds, `corollary N=128 q=${q}`);
      assert.ok(c.tightness <= 1 + 1e-9);
    }
  });

  it("q=1 anchor: max distance is EXACTLY 2/sqrt(N)", () => {
    for (const N of [64, 256, 1024]) {
      assert.ok(bbbvExactAnchor(N), `anchor failed at N=${N}`);
    }
  });

  it("q=0 tightness of the corollary: success = 1/N = (2*0+1)^2/N", () => {
    const c = bbbvCheck(256, 0);
    assert.ok(Math.abs(c.maxSuccess - 1 / 256) <= 1e-15);
  });

  it("Grover success at k* sits under the BBBV corollary cap (T2/T3 consistency)", () => {
    const N = 1024;
    const r = groverRun(N, [900]);
    const c = bbbvCheck(N, r.k);
    assert.ok(r.successExact <= c.corollaryBound + 1e-12);
  });

  it("the cap is quadratically far from what exhaustive classical needs", () => {
    // reaching success ~1 under the cap needs q ~ sqrt(N)/2, vs N classically
    const N = 1024;
    const c = bbbvCheck(N, 16);
    assert.ok(c.corollaryBound >= 0.95); // (2*16+1)^2/1024 = 1.084 -> capped by 1 in reality
    const r = groverRun(N, [7]);
    assert.ok(r.k < 0.8 * Math.sqrt(N));
  });
});

import { classicalOutputSearchCap, exhaustiveOutputPaths } from "../src/lower/classical.js";
import { weightedHybridCheck, type QueryGate } from "../src/lower/weighted-hybrid.js";

describe("model-specific output search and weighted general hybrid", () => {
  it("output may guess one item without a query, certainty at N-1", () => {
    for (let N = 1; N <= 7; N++) for (let q = 0; q <= Math.min(N, 4); q++) {
      const s = exhaustiveOutputPaths(N,q);
      assert.equal(s.trees, N**(q+1));
      assert.equal(s.maxUniform, classicalOutputSearchCap(N,q));
      assert.equal(s.worstCaseSuccess, Number(q >= N-1));
      assert.ok(s.allWithinCap);
    }
    assert.equal(exhaustiveDecisionTrees(4, 0).maxUniform, 0);
    assert.equal(classicalOutputSearchCap(4, 0), .25);
    assert.throws(()=>exhaustiveOutputPaths(10,8), /budget/);
  });
  it("asymmetric query/output refutes the universal pointwise symmetric cap", () => {
    const noQuery = weightedHybridCheck({N:16,workspace:1,initialBasis:3,layers:[[]],maxWork:10000});
    assert.equal(noQuery.maxSuccess,1);
    assert.equal(noQuery.averageSuccess,1/16);
    assert.ok(noQuery.numericalChecksHold);
    const oneQuery = weightedHybridCheck({N:16,workspace:2,initialBasis:6,layers:[[],[]],maxWork:10000});
    assert.equal(oneQuery.marks[3]!.distance,2);
    assert.equal(oneQuery.marks[3]!.weightedBound,2);
    assert.ok(oneQuery.marks[3]!.distance > 2/Math.sqrt(16));
    assert.ok(oneQuery.numericalChecksHold);
  });
  it("64 distinct seeded complex circuits satisfy weighted and aggregate inequalities", () => {
    let seed=817;
    const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
    for(let t=0;t<64;t++){
      const N=2+t%12, workspace=1+t%3, dim=N*workspace;
      const layers:QueryGate[][]=Array.from({length:1+t%5},()=>Array.from({length:dim*2},()=>{
        const a=Math.floor(rnd()*dim), b=(a+1+Math.floor(rnd()*(dim-1)))%dim, angle=(rnd()-.5)*8;
        return rnd()<.5?{kind:"phase",a,angle}:{kind:"rotate",a,b,angle};
      }));
      const r=weightedHybridCheck({N,workspace,initialBasis:t%dim,layers,maxWork:1000000});
      assert.ok(r.numericalChecksHold, JSON.stringify(r));
    }
  });
  it("work and malformed gates fail before evolution",()=>{
    assert.throws(()=>weightedHybridCheck({N:16,workspace:2,initialBasis:0,layers:[[],[]],maxWork:1}), /work/);
    assert.throws(()=>weightedHybridCheck({N:2,workspace:1,initialBasis:0,layers:[[{kind:"rotate",a:0,b:0,angle:0}]],maxWork:100}), /gate/);
  });
});
