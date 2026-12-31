/**
 * Prepare-and-swap exposure model inspired by arXiv:2610.07991v1 Sec II.
 * Explicitly separates physical successful generation from readiness,
 * global readiness broadcast, BSM processing and causal outcome herald.
 * The generation deadline and strict global-broadcast barriers are local
 * modeling choices. This is not the reactive or endpoint-age engine.
 */
import {SchedError} from "../core/errors.js";
export interface RationalChance{readonly numerator:bigint;readonly denominator:bigint}
export interface GenerationLink{
  readonly probability:RationalChance;
  readonly attemptTicks:number;
  readonly birthOffsetTicks:number;
  readonly initialWerner:number;
}
export interface CompositionStage{
  /** Each group merges a contiguous set of current segments, via all internal BSMs. */
  readonly groups:ReadonlyArray<{readonly left:number;readonly right:number}>;
  readonly processTicks:number;
  readonly heraldTicks:number;
}
export interface PrepareSwapExposureRequest{
  /** Strictly increasing integer positions, one propagation-distance unit per tick. */
  readonly positions:readonly number[];
  readonly links:readonly GenerationLink[];
  readonly generationDeadlineTicks:number;
  readonly globalReadyBroadcastTicks:number;
  readonly restartBroadcastTicks:number;
  readonly swapSuccess:RationalChance;
  readonly stages:readonly CompositionStage[];
  /** Effective pair-exposure decoherence time in ticks. */
  readonly tauTicks:number;
  readonly minSquaredBellOverlap:number;
  readonly maxBins:number;
  readonly maxWork:number;
  readonly maxBits:number;
}
interface Segment {left:number;right:number}
export interface SwapStageExposure {
  readonly prePairs:number;
  readonly postPairs:number;
  readonly bsmCount:number;
  readonly processTicks:number;
  readonly heraldTicks:number;
  readonly requiredGlobalHeraldTicks:number;
  readonly successfulExposureTicks:number;
}
export interface PrepareSwapExposureEvidence{
  readonly generationSuccess:RationalChance;
  readonly completeSuccess:RationalChance;
  readonly qualityQualifiedSuccessLower:RationalChance;
  readonly qualityBoundaryMass:RationalChance;
  readonly expectedCycleTicks:RationalChance;
  readonly expectedLogNegativityPerCycle:number;
  readonly logNegativityRatePerTick:number;
  readonly successfulSwapExposureTicks:number;
  readonly stageLedger:readonly SwapStageExposure[];
  readonly historyBins:number;
  readonly work:number;
  readonly scope:"finite-prepare-swap-with-global-herald-barriers";
}
function gcd(a:bigint,b:bigint):bigint{while(b){[a,b]=[b,a%b];}return a;}
function fraction(n:bigint,d:bigint):RationalChance{if(d<=0n)throw new SchedError("EXPOSURE_INVARIANT","invalid denominator");const g=gcd(n,d);return {numerator:n/g,denominator:d/g};}
function toNumber(n:bigint,d:bigint):number{
  if(n===0n)return 0;
  const a=Math.max(0,n.toString(2).length-52),b=Math.max(0,d.toString(2).length-52);
  return Number(n>>BigInt(a))/Number(d>>BigInt(b))*2**(a-b);
}
const integer=(x:number,lo:number,hi:number)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
function validChance(p:RationalChance,maxBits:number):boolean{
  return p.denominator>0n&&p.numerator>=0n&&p.numerator<=p.denominator&&p.denominator.toString(2).length<=maxBits;
}
export function evaluatePrepareSwapExposure(i:PrepareSwapExposureRequest):PrepareSwapExposureEvidence{
  const L=i.links.length,positions=i.positions,D=i.generationDeadlineTicks;
  if(!integer(L,1,32)||positions.length!==L+1||positions.some((x,k)=>!integer(x,0,1_000_000_000)||(k>0&&x<=positions[k-1]!))||
    !integer(D,1,1_000_000_000)||!integer(i.maxBins,1,100000)||!integer(i.maxWork,1,5_000_000)||!integer(i.maxBits,32,65536)||
    !Number.isFinite(i.tauTicks)||i.tauTicks<=0||!Number.isFinite(i.minSquaredBellOverlap)||i.minSquaredBellOverlap<.25||i.minSquaredBellOverlap>1||
    !validChance(i.swapSuccess,i.maxBits))
    throw new SchedError("EXPOSURE_PARAM","invalid finite preparation exposure contract");
  const diameter=positions[L]!-positions[0]!;
  if(!integer(i.globalReadyBroadcastTicks,diameter,1_000_000_000)||!integer(i.restartBroadcastTicks,diameter,1_000_000_000))
    throw new SchedError("EXPOSURE_CAUSAL","global readiness or restart broadcast insufficient for declared chain");
  let work=0;
  const charge=(...values:bigint[])=>{
    if(++work>i.maxWork||values.some(v=>v.toString(2).length>i.maxBits))throw new SchedError("EXPOSURE_BUDGET","exact history budget exceeded");
  };
  for(const l of i.links){
    if(!validChance(l.probability,i.maxBits)||!integer(l.attemptTicks,1,D)||
      !integer(l.birthOffsetTicks,0,l.attemptTicks)||!Number.isFinite(l.initialWerner)||l.initialWerner<0||l.initialWerner>1||
      Math.floor(D/l.attemptTicks)>512)
      throw new SchedError("EXPOSURE_PARAM","invalid link or excessive geometric attempts");
  }
  if(i.stages.length>L-1)throw new SchedError("EXPOSURE_PARAM","too many composition stages");
  let segments:Segment[]=Array.from({length:L},(_,k)=>({left:k,right:k+1}));
  const ledger:SwapStageExposure[]=[];
  let swapExposure=0,swaps=0;
  for(const stage of i.stages){
    if(!integer(stage.processTicks,0,1_000_000_000)||!integer(stage.heraldTicks,0,1_000_000_000)||
      stage.groups.length<1||stage.groups.length>segments.length)
      throw new SchedError("EXPOSURE_PARAM","invalid composition stage");
    const used=new Set<number>();const merged:Segment[]=[];
    let bsmCount=0,required=0;
    for(const group of stage.groups){
      charge();
      const start=segments.findIndex(s=>s.left===group.left),end=segments.findIndex(s=>s.right===group.right);
      if(start<0||end<=start)throw new SchedError("EXPOSURE_CAUSAL","noncontiguous or unavailable swap group");
      for(let k=start;k<=end;k++){
        if(used.has(k)|| (k>start&&segments[k-1]!.right!==segments[k]!.left))
          throw new SchedError("EXPOSURE_CAUSAL","stage reuses segment or has a gap");
        used.add(k);
        if(k<end){
          const v=positions[segments[k]!.right]!;
          // Global abort/readiness decision at every node must receive BSM status.
          required=Math.max(required,v-positions[0]!,positions[L]!-v);
        }
      }
      bsmCount+=end-start;merged.push({left:group.left,right:group.right});
    }
    if(stage.heraldTicks<required)
      throw new SchedError("EXPOSURE_CAUSAL","swap herald arrives before global causality permits");
    const pre=segments.length;
    segments=[...segments.filter((_,k)=>!used.has(k)),...merged].sort((a,b)=>a.left-b.left);
    const post=segments.length,exposure=pre*stage.processTicks+post*stage.heraldTicks;
    if(!Number.isSafeInteger(exposure+swapExposure))throw new SchedError("EXPOSURE_BUDGET","storage exposure integer overflow");
    swapExposure+=exposure;swaps+=bsmCount;
    ledger.push({prePairs:pre,postPairs:post,bsmCount,processTicks:stage.processTicks,heraldTicks:stage.heraldTicks,
      requiredGlobalHeraldTicks:required,successfulExposureTicks:exposure});
  }
  if(segments.length!==1||segments[0]!.left!==0||segments[0]!.right!==L||swaps!==L-1)
    throw new SchedError("EXPOSURE_CAUSAL","composition does not establish the unique end-to-end segment");

  // Exact joint first-success law; no conditioning away deadline failures.
  let den=1n,hist=new Map<string,bigint>([["0,0",1n]]);
  for(const l of i.links){
    const K=Math.floor(D/l.attemptTicks),p=l.probability.numerator,d=l.probability.denominator,q=d-p;
    if(K*d.toString(2).length>i.maxBits)throw new SchedError("EXPOSURE_BUDGET","geometric denominator budget exceeded");
    const ld=d**BigInt(K);charge(ld);
    const outcomes=Array.from({length:K},(_,index)=>{
      const k=index+1,mass=p*q**BigInt(k-1)*d**BigInt(K-k);
      charge(mass);return {mass,ready:k*l.attemptTicks,birth:(k-1)*l.attemptTicks+l.birthOffsetTicks};
    });
    const next=new Map<string,bigint>();
    for(const [key,w] of hist){
      const [ready,birth]=key.split(",").map(Number);
      for(const o of outcomes){
        charge();if(o.mass===0n)continue;
        const k=Math.max(ready!,o.ready)+","+(birth!+o.birth);
        if(!next.has(k)&&next.size===i.maxBins)throw new SchedError("EXPOSURE_BUDGET","generation history bins exceeded");
        const v=(next.get(k)??0n)+w*o.mass;charge(v);next.set(k,v);
      }
    }
    den*=ld;charge(den);hist=next;
  }
  const genMass=[...hist.values()].reduce((a,b)=>a+b,0n);
  if(genMass>den)throw new SchedError("EXPOSURE_INVARIANT","generation mass exceeds one");
  let genTime=(den-genMass)*BigInt(D),negativity=0,quality=0n,ambiguous=0n;
  const logInitial=i.links.reduce((s,l)=>s+Math.log(l.initialWerner),0);
  for(const [key,w] of hist){
    charge();const [maxReady,sumBirth]=key.split(",").map(Number),ready=maxReady!+i.globalReadyBroadcastTicks;
    const exposure=L*ready-sumBirth!+swapExposure;
    if(!Number.isSafeInteger(exposure)||exposure<0)throw new SchedError("EXPOSURE_INVARIANT","invalid successful exposure");
    genTime+=w*BigInt(ready);
    const exponent=logInitial-exposure/i.tauTicks,werner=Math.exp(exponent),F=(1+3*werner)/4;
    negativity+=toNumber(w,den)*Math.max(0,Math.log2(2*F));
    // Numeric quality boundary is withheld rather than silently rounded
    // into a success. Perfect exact state is a separate analytic case.
    if(i.minSquaredBellOverlap===.25 || (i.minSquaredBellOverlap===1&&logInitial===0&&exposure===0)||
      F>i.minSquaredBellOverlap+1e-12)quality+=w;
    else if(Math.abs(F-i.minSquaredBellOverlap)<=1e-12)ambiguous+=w;
  }
  const q=i.swapSuccess.numerator,qd=i.swapSuccess.denominator;
  const swapDen=qd**BigInt(swaps),swapNum=q**BigInt(swaps);charge(swapDen,swapNum);
  let stageTime=0n,prior=0;
  for(const stage of ledger){
    // Every execution that reaches this stage pays all processing and
    // globally heralded status, even if this stage aborts.
    stageTime+=BigInt(stage.processTicks+stage.heraldTicks)*q**BigInt(prior)*qd**BigInt(swaps-prior);
    prior+=stage.bsmCount;charge(stageTime);
  }
  const cycleNum=genTime*swapDen+genMass*stageTime+den*swapDen*BigInt(i.restartBroadcastTicks),cycleDen=den*swapDen;
  charge(cycleNum,cycleDen);
  const expectedNegativity=negativity*toNumber(swapNum,swapDen),cycle=toNumber(cycleNum,cycleDen);
  if(cycle<=0||!Number.isFinite(cycle))throw new SchedError("EXPOSURE_INVARIANT","invalid expected cycle duration");
  return {generationSuccess:fraction(genMass,den),completeSuccess:fraction(genMass*swapNum,cycleDen),
    qualityQualifiedSuccessLower:fraction(quality*swapNum,cycleDen),qualityBoundaryMass:fraction(ambiguous*swapNum,cycleDen),
    expectedCycleTicks:fraction(cycleNum,cycleDen),expectedLogNegativityPerCycle:expectedNegativity,logNegativityRatePerTick:expectedNegativity/cycle,
    successfulSwapExposureTicks:swapExposure,stageLedger:ledger,historyBins:hist.size,work,scope:"finite-prepare-swap-with-global-herald-barriers"};
}

export interface PrepareSwapScheduleBank{
  readonly base:Omit<PrepareSwapExposureRequest,"stages">;
  readonly processTicksPerStage:number;
  readonly extraHeraldTicks:number;
  readonly maxCandidatePlans:number;
  readonly maxTotalWork:number;
  readonly objective:"log-negativity-rate"|"quality-qualified-rate";
}
export interface PrepareSwapScheduleRow{
  readonly stages:readonly CompositionStage[];
  readonly evidence:PrepareSwapExposureEvidence;
  readonly qualityQualifiedRateLower:RationalChance;
  readonly qualityQualifiedRateUpperWithBoundary:RationalChance;
}
/** Enumerate every ordered partition of the internal BSM boundaries into
 * nonempty simultaneous stages, under the same declared global barrier.
 * No empty idle stages: they add exposure/time with no new success event.
 * Exact qualified-rate comparisons refer to the finite conservative quality
 * event; log-negativity comparisons remain numerical.
 */
export function selectPrepareSwapSchedule(i:PrepareSwapScheduleBank){
  const {base}=i,L=base.links.length;
  if(!integer(L,1,6)||!integer(i.processTicksPerStage,0,1_000_000_000)||!integer(i.extraHeraldTicks,0,1_000_000_000)||
    !integer(i.maxCandidatePlans,1,4096)||!integer(i.maxTotalWork,1,5_000_000)||
    !(["log-negativity-rate","quality-qualified-rate"] as readonly string[]).includes(i.objective))
    throw new SchedError("EXPOSURE_PARAM","invalid bounded composition schedule bank");
  let work=0;
  const rows:PrepareSwapScheduleRow[]=[];
  const charge=()=>{if(++work>i.maxTotalWork)throw new SchedError("EXPOSURE_BUDGET","shared schedule bank work exceeded");};
  function visit(boundaries:readonly number[],stages:readonly CompositionStage[]):void{
    charge();
    if(boundaries.length===2){
      if(rows.length>=i.maxCandidatePlans)throw new SchedError("EXPOSURE_BUDGET","candidate schedule census exceeded");
      const remaining=i.maxTotalWork-work;
      if(remaining<1)throw new SchedError("EXPOSURE_BUDGET","schedule bank exhausted");
      const r=evaluatePrepareSwapExposure({...base,stages,maxWork:Math.min(base.maxWork,remaining)});
      work+=r.work;
      const low=r.qualityQualifiedSuccessLower,extra=r.qualityBoundaryMass,t=r.expectedCycleTicks;
      const lower=fraction(low.numerator*t.denominator,low.denominator*t.numerator);
      const upper=fraction((low.numerator*extra.denominator+extra.numerator*low.denominator)*t.denominator,
        low.denominator*extra.denominator*t.numerator);
      rows.push({stages,evidence:r,qualityQualifiedRateLower:lower,qualityQualifiedRateUpperWithBoundary:upper});
      return;
    }
    const internal=boundaries.length-2;
    for(let mask=1;mask<2**internal;mask++){
      charge();
      const groups:Array<{left:number;right:number}>=[];
      let begin=-1,required=0;
      for(let k=1;k<boundaries.length-1;k++){
        if(mask&(1<<(k-1))){
          if(begin<0)begin=k;
          const pos=base.positions[boundaries[k]!]!;
          required=Math.max(required,pos-base.positions[0]!,base.positions[L]!-pos);
        }else if(begin>=0){
          groups.push({left:boundaries[begin-1]!,right:boundaries[k]!});begin=-1;
        }
      }
      if(begin>=0)groups.push({left:boundaries[begin-1]!,right:boundaries[boundaries.length-1]!});
      const stage={groups,processTicks:i.processTicksPerStage,heraldTicks:required+i.extraHeraldTicks};
      visit(boundaries.filter((_,k)=>k===0||k===boundaries.length-1||!(mask&(1<<(k-1)))),[...stages,stage]);
    }
  }
  visit(Array.from({length:L+1},(_,k)=>k),[]);
  const ratioCompare=(a:RationalChance,b:RationalChance)=>{
    const v=a.numerator*b.denominator-b.numerator*a.denominator;return v<0n?-1:v>0n?1:0;
  };
  const score=(a:PrepareSwapScheduleRow,b:PrepareSwapScheduleRow)=>
    i.objective==="quality-qualified-rate"?ratioCompare(a.qualityQualifiedRateLower,b.qualityQualifiedRateLower):
      a.evidence.logNegativityRatePerTick-b.evidence.logNegativityRatePerTick;
  const best=rows.reduce((a,b)=>score(b,a)>0?b:a);
  const separated=rows.filter(v=>v!==best).every(v=>i.objective==="quality-qualified-rate"?
    ratioCompare(best.qualityQualifiedRateLower,v.qualityQualifiedRateUpperWithBoundary)>0:
    best.evidence.logNegativityRatePerTick>v.evidence.logNegativityRatePerTick+1e-12);
  return {selected:best,candidateCount:rows.length,rows,work,completeOrderedStagePartitions:true as const,
    dominanceSeparated:separated,objective:i.objective};
}
