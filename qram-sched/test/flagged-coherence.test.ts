import test from "node:test";
import assert from "node:assert/strict";
import { flaggedCoherenceLedger } from "../src/qram/flagged-coherence.js";
import { BucketBrigadeQram } from "../src/qram/bucket.js";

test("shared-prefix moment equals independent exhaustive flagged-subset probability for 32 cases",()=>{
  for(let t=0;t<32;t++){
    const n=1+t%3,N=2**n,k=N-1;
    const entries=Array.from({length:N},(_,a)=>({address:BigInt(a),weight:BigInt(1+(a+t)%5)})).filter((_,a)=>(a+t)%3!==0);
    const p={numerator:BigInt(1+t%3),denominator:7n};
    const r=flaggedCoherenceLedger(n,{kind:"sparse",entries,maxPrefixWork:1000},p);
    const W=entries.reduce((sum,e)=>sum+e.weight,0n);
    let a=0n,b=0n;
    for(let mask=0;mask<2**k;mask++){
      let flags=0;for(let x=mask;x;x>>=1)flags+=x&1;
      const probability=p.numerator**BigInt(flags)*(p.denominator-p.numerator)**BigInt(k-flags);
      let clean=0n;
      for(const e of entries){
        let ok=true;
        for(let v=(N+Number(e.address))>>1;v;v>>=1)if(mask&(1<<(v-1)))ok=false;
        if(ok)clean+=e.weight;
      }
      a+=probability*clean;b+=probability*clean*clean;
    }
    const den=p.denominator**BigInt(k);
    assert.equal(r.acceptanceProbability.numerator*den*W,a*r.acceptanceProbability.denominator);
    assert.equal(r.unnormalizedAcceptedFidelity.numerator*den*W*W,b*r.unnormalizedAcceptedFidelity.denominator);
    assert.equal(r.acceptedEnsembleFidelity!.numerator*a*W,b*r.acceptedEnsembleFidelity!.denominator);
  }
});
test("same path flag probability, different accepted coherent fidelity",()=>{
  const p={numerator:1n,denominator:10n};
  const sparse=flaggedCoherenceLedger(3,{kind:"sparse",entries:[{address:0n,weight:1n}],maxPrefixWork:10},p);
  const dense=flaggedCoherenceLedger(3,{kind:"uniform-dense"},p);
  assert.deepEqual(sparse.acceptanceProbability,dense.acceptanceProbability);
  assert.deepEqual(sparse.acceptedEnsembleFidelity,{numerator:1n,denominator:1n});
  assert.ok(dense.acceptedEnsembleFidelity!.numerator<dense.acceptedEnsembleFidelity!.denominator);
  const huge=flaggedCoherenceLedger(128,{kind:"uniform-dense"},p);
  assert.equal(huge.totalWeight,1n<<128n);
  assert.equal(flaggedCoherenceLedger(8,{kind:"uniform-dense"},{numerator:1n,denominator:1n}).acceptedEnsembleFidelity,null);
});
test("actual forward and inverse qRAM effect both charged, restoring complex state",()=>{
  const q=new BucketBrigadeQram(3);
  for(let a=0;a<q.numCells;a++)q.write(a,a/7);
  const s=Float64Array.from({length:q.dim},(_,k)=>Math.sin(k+.2)),im=Float64Array.from({length:q.dim},(_,k)=>Math.cos(k+.3));
  const norm=Math.sqrt(s.reduce((a,v,k)=>a+v*v+im[k]!**2,0));
  for(let k=0;k<q.dim;k++){s[k]=s[k]!/norm;im[k]=im[k]!/norm;}
  const original=s.slice(),originalIm=im.slice(),before=q.totalSupportNodeTouches;
  q.applyQuery(s,im);q.applyInverseQuery(s,im);
  assert.equal(q.queryCount,2);assert.equal(q.forwardQueryCount,1);assert.equal(q.inverseQueryCount,1);
  assert.equal(q.totalSupportNodeTouches-before,14);
  for(let k=0;k<q.dim;k++){
    assert.ok(Math.abs(s[k]!-original[k]!)<1e-15);
    assert.ok(Math.abs(im[k]!-originalIm[k]!)<1e-15);
  }
});
