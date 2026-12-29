import test from "node:test";
import assert from "node:assert/strict";
import { planMatchedReadout,qaeMedianFailureUpper,type MatchedReadoutInput } from "../src/qram/matched-readout.js";
import { qaeDistribution,qaeEstimate } from "../src/ae/ampest.js";
const config=(n:number,epsDen:bigint,deltaDen:bigint):MatchedReadoutInput=>({addressBits:n,epsilon:{numerator:1n,denominator:epsDen},delta:{numerator:1n,denominator:deltaDen},maxPhaseBits:40,maxRepetitions:511,maxCoherentGroverCalls:1n<<40n});

test("exact majority-failure rational matches exhaustive independent Bernoulli events",()=>{
  for(let r=1;r<=9;r+=2){
    let numerator=0n;
    for(let mask=0;mask<2**r;mask++){
      let failures=0;for(let x=mask;x;x>>=1)failures+=x&1;
      if(failures*2>r)numerator+=19n**BigInt(failures)*81n**BigInt(r-failures);
    }
    assert.deepEqual(qaeMedianFailureUpper(r),{numerator,denominator:100n**BigInt(r)});
  }
});
test("uniform QAE accuracy bound and matched confidence checked on independent small DFT grid",()=>{
  const p=planMatchedReadout(config(20,10n,20n));
  const eps=.1;
  for(let k=1;k<40;k++){
    const a=k/40,dist=qaeDistribution(a,p.phaseBits);
    let pass=0;for(let j=0;j<dist.length;j++)if(Math.abs(qaeEstimate(j,p.phaseBits)-a)<=eps)pass+=dist[j]!;
    assert.ok(pass>=.81-1e-12,String(pass));
  }
  assert.ok(p.medianFailureUpper.numerator*20n<=p.medianFailureUpper.denominator);
  assert.ok(p.absoluteErrorUpper.numerator*10n<=p.absoluteErrorUpper.denominator);
  assert.equal(p.totalQramCalls,BigInt(p.repetitions)*(2n*p.resolution-1n));
  assert.equal(p.statePreparations-p.inverseStatePreparations,BigInt(p.repetitions));
  assert.equal(p.pathTariffPerEstimate,p.totalQramCalls*20n);
  assert.equal(p.denseSupportTariffPerEstimate,p.totalQramCalls*((1n<<20n)-1n));
});
test("stronger exact scan baseline, depth cap and matched tariff thresholds",()=>{
  const small=planMatchedReadout(config(4,100n,20n));
  assert.equal(small.classicalStrategy,"exact-scan");
  assert.equal(small.classicalChosenReads,16n);
  assert.equal(small.pathSustainedPaybackTasks,null);
  const high=planMatchedReadout(config(30,10000n,20n));
  const t=high.pathSustainedPaybackTasks;
  assert.ok(t!==null && t>0n);
  assert.ok(high.quantumInitialLoadTariff+t*high.pathTariffPerEstimate<=high.classicalInitialLoadTariff+t*high.classicalChosenReads);
  assert.ok(high.quantumInitialLoadTariff+(t-1n)*high.pathTariffPerEstimate>high.classicalInitialLoadTariff+(t-1n)*high.classicalChosenReads);
  assert.equal(high.denseSustainedPaybackTasks,null);
  assert.throws(()=>planMatchedReadout({...config(20,100n,20n),maxCoherentGroverCalls:2n}),/depth budget/);
  assert.throws(()=>planMatchedReadout({...config(20,100n,20n),maxRepetitions:1}),/confidence budget/);
});
