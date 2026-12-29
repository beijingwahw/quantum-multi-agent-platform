import test from "node:test";
import assert from "node:assert/strict";
import { independentFlaggedSupport, routeSupportCensus, walkerResourceLedger } from "../src/qram/route-support.js";
import { BucketBrigadeQram, queryFailureProb } from "../src/qram/bucket.js";
import { QramError } from "../src/core/errors.js";

test("exact union of occupied prefixes vs independent heap walk, all small supports",()=>{
  for(let n=1;n<=4;n++)for(let trial=1;trial<Math.min(2**(2**n),512);trial++){
    const addresses=Array.from({length:2**n},(_,a)=>a).filter(a=>(trial>>a)&1);
    const nodes=new Set<number>();
    for(const a of addresses)for(let x=(2**n+a)>>1;x;x>>=1)nodes.add(x);
    const c=routeSupportCensus(n,{kind:"sparse",addresses:addresses.map(BigInt),maxPrefixWork:1000});
    assert.equal(c.distinctRoutingNodes,BigInt(nodes.size));
    const q=new BucketBrigadeQram(n),s=new Float64Array(q.dim),im=new Float64Array(q.dim);
    for(const a of addresses)s[2*a]=1/Math.sqrt(addresses.length);
    q.applyQuery(s,im);
    assert.equal(q.lastSupportNodeTouches,nodes.size);
    assert.equal(q.totalActivations,n);
  }
});
test("dense support, per-path flags, and carrier footprint are separate",()=>{
  const d=routeSupportCensus(20,{kind:"dense"});
  assert.equal(d.distinctRoutingNodes,1048575n);
  assert.equal(d.perAddressPathNodes,20);
  const f=independentFlaggedSupport(20,{kind:"dense"},1e-6);
  assert.ok(f.anyOccupiedPrefixFlagged>.64);
  assert.ok(f.randomAddressPathFlagged<.000021);
  assert.equal(f.randomAddressPathFlagged,queryFailureProb("bucket-brigade",20,1e-6));
  const dual=walkerResourceLedger("dual-rail-short",20,8,{kind:"dense"});
  const qudit=walkerResourceLedger("qudit-short",20,8,{kind:"dense"});
  assert.equal(dual.carriers,84n);
  assert.equal(dual.paperDepth,316n);
  assert.equal(dual.stationaryRoutingGates,6291450n);
  assert.equal(qudit.carriers,28n);
  assert.equal(qudit.carrierDimension,4);
  assert.equal(qudit.paperDepth,116n);
  assert.equal(qudit.memoryBits,8388608n);
  assert.equal(walkerResourceLedger("dual-rail-long",20,8,{kind:"dense"}).paperDepth,378n);
});
test("transactional rejection: malformed state, cell, aliases and tiny support",()=>{
  const q=new BucketBrigadeQram(3),s=new Float64Array(q.dim),im=new Float64Array(q.dim);s[0]=1;s[14]=Number.MIN_VALUE;
  q.applyQuery(s,im);
  assert.equal(q.lastSupportNodeTouches,5);
  const before=s.slice();
  assert.throws(()=> { q.applyQuery(s,s); },QramError);
  q.cells[7]=NaN;
  assert.throws(()=> { q.applyQuery(s,im); },QramError);
  assert.deepEqual(s,before);
  assert.equal(q.queryCount,1);
  assert.throws(()=> { q.write(7,NaN); },QramError);
  assert.throws(()=>routeSupportCensus(5,{kind:"sparse",addresses:[1n,1n],maxPrefixWork:100}),QramError);
  assert.throws(()=>routeSupportCensus(5,{kind:"sparse",addresses:[1n],maxPrefixWork:1}),QramError);
});
