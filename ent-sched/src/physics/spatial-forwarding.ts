/**
 * Fixed vacuum-amplitude design, arXiv:2612.24437v1 Eq (2), Prop 1,
 * Appendix A. Correlated Pauli channel on the even subspace {00,11}; the
 * two spatial arms are identical for each stage (p may vary across stages).
 * Alpha=(-1/sqrt2,+1/sqrt6,-1/sqrt6,-1/sqrt6), beta=-alpha.
 * Bell populations give the binary likelihood of the complete classical
 * control record. Fidelity here is squared Bell overlap, not root fidelity.
 */
import {SchedError} from "../core/errors.js";
export interface SpatialForwardingStage {readonly p:number;readonly survival:number}
export interface SpatialForwardingRecord {
  readonly logControlRecordProbability:number;
  readonly logRouteSurvival:number;
  readonly logSurvivingRecordProbability:number;
  readonly bellPlus:number|null;
  readonly bellMinus:number|null;
  readonly bellFrame:"Phi+"|"Phi-"|null;
  readonly squaredBellOverlap:number|null;
  readonly concurrence:number|null;
}
const logadd=(a:number,b:number):number=>{
  if(a===-Infinity)return b;if(b===-Infinity)return a;
  const m=Math.max(a,b);return m+Math.log1p(Math.exp(Math.min(a,b)-m));
};
const logp=(p:number)=>p===0?-Infinity:Math.log(p);
function stageValid(s:SpatialForwardingStage):void{
  if(!Number.isFinite(s.p)||s.p<0||s.p>1||!Number.isFinite(s.survival)||s.survival<0||s.survival>1)
    throw new SchedError("SPATIAL_FORWARD_DOMAIN","invalid Pauli parameter or independent survival");
}
/** Control-plus likelihood in each Bell sector. Stable dark-sector square. */
function plusLikelihood(p:number):readonly [number,number]{
  const a=Math.sqrt((1-p)/2),b=Math.sqrt(p/18);
  const plus=(1-(-a+b)**2)/2;
  const diff=(2*p-1)/(Math.sqrt(p)+Math.sqrt(1-p)),minus=diff*diff/4;
  if(plus< -1e-14||minus< -1e-14||plus>.5+1e-14||minus>.5+1e-14)
    throw new SchedError("SPATIAL_FORWARD_INVARIANT","control likelihood outside physical interval");
  return [Math.max(0,plus),Math.max(0,minus)];
}
function finish(lp:number,lm:number,s:number):SpatialForwardingRecord{
  const z=logadd(lp,lm);
  if(z===-Infinity)return {logControlRecordProbability:z,logRouteSurvival:s,logSurvivingRecordProbability:-Infinity,
    bellPlus:null,bellMinus:null,bellFrame:null,squaredBellOverlap:null,concurrence:null};
  const a=Math.exp(lp-z),b=Math.exp(lm-z);
  return {logControlRecordProbability:z,logRouteSurvival:s,logSurvivingRecordProbability:z+s,bellPlus:a,bellMinus:b,
    bellFrame:a>=b?"Phi+":"Phi-",squaredBellOverlap:Math.min(1,Math.max(a,b)),concurrence:Math.min(1,Math.abs(a-b))};
}
export function evaluateSpatialForwardingRecord(stages:readonly SpatialForwardingStage[],record:ReadonlyArray<"+"|"-">):SpatialForwardingRecord{
  if(stages.length<1||stages.length>100000||stages.length!==record.length)
    throw new SchedError("SPATIAL_FORWARD_DOMAIN","nonempty aligned bounded stage and record sequence required");
  let lp=-Math.LN2,lm=-Math.LN2,s=0;
  for(const [i,stage] of stages.entries()){
    stageValid(stage);
    const outcome=record[i];
    if(!(["+","-"] as readonly unknown[]).includes(outcome))throw new SchedError("SPATIAL_FORWARD_DOMAIN","unknown control outcome");
    const [a,b]=plusLikelihood(stage.p);
    lp+=logp(outcome==="+"?a:1-a);lm+=logp(outcome==="+"?b:1-b);s+=logp(stage.survival);
  }
  return finish(lp,lm,s);
}
export interface SpatialForwardingRouteRequest {readonly stages:readonly SpatialForwardingStage[];readonly minSquaredBellOverlap:number;readonly maxRecordWork:number}
export interface SpatialForwardingRouteEvidence {
  readonly method:"homogeneous-count-law"|"heterogeneous-exhaustive-records";
  readonly recordsOrClasses:number;
  readonly work:number;
  readonly logSurvival:number;
  readonly controlMass:number;
  readonly qualifiedControlProbability:number;
  readonly qualifiedSurvivingProbability:number;
  readonly ambiguousControlProbability:number;
  readonly qualifiedSurvivingUpperWithAmbiguity:number;
  readonly meanFrameCorrectedSquaredOverlap:number;
  readonly conditionalQualifiedMeanOverlap:number|null;
  readonly fixedPhiPlusMeanOverlap:number;
  readonly meanConcurrence:number;
}
export function evaluateSpatialForwardingRoute(i:SpatialForwardingRouteRequest):SpatialForwardingRouteEvidence{
  const {stages,minSquaredBellOverlap:f}=i;
  if(stages.length<1||stages.length>100000||!Number.isFinite(f)||f<.5||f>1||
    !Number.isSafeInteger(i.maxRecordWork)||i.maxRecordWork<1||i.maxRecordWork>5_000_000)
    throw new SchedError("SPATIAL_FORWARD_DOMAIN","invalid bounded route evidence");
  let survival=0;for(const s of stages){stageValid(s);survival+=logp(s.survival);}
  const homo=stages.every(s=>s.p===stages[0]!.p),N=stages.length;
  let work=0,records=0,total=-Infinity,accepted=-Infinity,ambiguous=-Infinity,corrected=-Infinity,acceptedCorrected=-Infinity,concurrence=-Infinity,plusMass=-Infinity;
  const charge=()=>{if(++work>i.maxRecordWork)throw new SchedError("SPATIAL_FORWARD_BUDGET","record census exceeds work bound");};
  const aggregate=(lp:number,lm:number,multiplicity:number)=>{
    charge();records++;
    const rec=finish(lp,lm,0),z=rec.logControlRecordProbability+multiplicity;
    if(z===-Infinity)return;
    total=logadd(total,z);
    const quality=rec.squaredBellOverlap!,con=rec.concurrence!;
    corrected=logadd(corrected,z+logp(quality));concurrence=logadd(concurrence,z+logp(con));plusMass=logadd(plusMass,lp+multiplicity);
    const odds=Math.abs(lp-lm),cut=f===1?Infinity:Math.log(f)-Math.log1p(-f);
    const boundary=f>.5&&f<1&&Number.isFinite(odds)&&Math.abs(odds-cut)<=1e-12*Math.max(1,N,odds,cut);
    if(boundary)ambiguous=logadd(ambiguous,z);
    else if(f===.5||(f===1?(lp===-Infinity||lm===-Infinity):odds>cut)){
      accepted=logadd(accepted,z);acceptedCorrected=logadd(acceptedCorrected,z+logp(quality));
    }
  };
  if(homo){
    if(N+1>i.maxRecordWork)throw new SchedError("SPATIAL_FORWARD_BUDGET","homogeneous class census exceeds work bound");
    const [a,b]=plusLikelihood(stages[0]!.p);
    const times=(n:number,l:number)=>n===0?0:n*l;
    let lc=0,compensation=0;
    for(let k=0;k<=N;k++){
      aggregate(-Math.LN2+times(k,logp(a))+times(N-k,logp(1-a)),
        -Math.LN2+times(k,logp(b))+times(N-k,logp(1-b)),lc);
      if(k<N){const y=Math.log(N-k)-Math.log(k+1)-compensation,t=lc+y;compensation=(t-lc)-y;lc=t;}
    }
  }else{
    if(N>20||2**(N+1)-1+2**N>i.maxRecordWork)throw new SchedError("SPATIAL_FORWARD_BUDGET","heterogeneous record tree exceeds work bound");
    const visit=(k:number,lp:number,lm:number)=>{
      charge();
      if(k===N){aggregate(lp,lm,0);return;}
      const [a,b]=plusLikelihood(stages[k]!.p);
      visit(k+1,lp+logp(a),lm+logp(b));visit(k+1,lp+logp(1-a),lm+logp(1-b));
    };visit(0,-Math.LN2,-Math.LN2);
  }
  if(!Number.isFinite(total)||Math.abs(total)>1e-8)throw new SchedError("SPATIAL_FORWARD_INVARIANT","control law normalization failed");
  const norm=(log:number)=>Math.min(1,Math.exp(log-total));
  return {method:homo?"homogeneous-count-law":"heterogeneous-exhaustive-records",recordsOrClasses:records,work,logSurvival:survival,
    controlMass:Math.exp(total),qualifiedControlProbability:norm(accepted),qualifiedSurvivingProbability:Math.min(1,Math.exp(accepted-total+survival)),
    ambiguousControlProbability:norm(ambiguous),qualifiedSurvivingUpperWithAmbiguity:Math.min(1,Math.exp(logadd(accepted,ambiguous)-total+survival)),
    meanFrameCorrectedSquaredOverlap:norm(corrected),conditionalQualifiedMeanOverlap:accepted===-Infinity?null:Math.min(1,Math.exp(acceptedCorrected-accepted)),
    fixedPhiPlusMeanOverlap:norm(plusMass),meanConcurrence:norm(concurrence)};
}

export interface SpatialRouteCandidate{readonly id:string;readonly stages:readonly SpatialForwardingStage[];readonly stageRounds:readonly number[]}
export interface SpatialRouteBank{readonly candidates:readonly SpatialRouteCandidate[];readonly deadlineRounds:number;readonly maxArmUses:number;readonly minSquaredBellOverlap:number;readonly maxTotalRecordWork:number}
export interface SpatialRouteSelectionRow{readonly id:string;readonly rounds:number;readonly modeledArmUses:number;readonly admitted:boolean;readonly evidence?:SpatialForwardingRouteEvidence}
export function selectSpatialForwardingRoute(i:SpatialRouteBank){
  if(i.candidates.length<1||i.candidates.length>128||!Number.isSafeInteger(i.deadlineRounds)||i.deadlineRounds<1||
    !Number.isSafeInteger(i.maxArmUses)||i.maxArmUses<2||!Number.isSafeInteger(i.maxTotalRecordWork)||i.maxTotalRecordWork<1||
    i.maxTotalRecordWork>5_000_000||!Number.isFinite(i.minSquaredBellOverlap)||i.minSquaredBellOverlap<.5||i.minSquaredBellOverlap>1)
    throw new SchedError("SPATIAL_FORWARD_DOMAIN","invalid spatial candidate bank");
  const ids=new Set<string>();let work=0;
  const rows:SpatialRouteSelectionRow[]=i.candidates.map(c=>{
    if(!c.id||ids.has(c.id)||c.stages.length<1||c.stages.length>100000||c.stageRounds.length!==c.stages.length||
        c.stageRounds.some(x=>!Number.isSafeInteger(x)||x<1))throw new SchedError("SPATIAL_FORWARD_DOMAIN","invalid or duplicate spatial candidate");
    ids.add(c.id);for(const s of c.stages)stageValid(s);
    const rounds=c.stageRounds.reduce((a,b)=>a+b,0),modeledArmUses=2*c.stages.length;
    if(!Number.isSafeInteger(rounds))throw new SchedError("SPATIAL_FORWARD_DOMAIN","route round count overflow");
    const admitted=rounds<=i.deadlineRounds&&modeledArmUses<=i.maxArmUses;
    if(!admitted)return {id:c.id,rounds,modeledArmUses,admitted};
    const remaining=i.maxTotalRecordWork-work;
    if(remaining<1)throw new SchedError("SPATIAL_FORWARD_BUDGET","shared route bank budget exhausted");
    const evidence=evaluateSpatialForwardingRoute({stages:c.stages,minSquaredBellOverlap:i.minSquaredBellOverlap,maxRecordWork:remaining});
    work+=evidence.work;return {id:c.id,rounds,modeledArmUses,admitted,evidence};
  });
  const admissible=rows.filter(r=>r.evidence!==undefined).sort((a,b)=>
    b.evidence!.qualifiedSurvivingProbability-a.evidence!.qualifiedSurvivingProbability||a.rounds-b.rounds||
    a.modeledArmUses-b.modeledArmUses||(a.id<b.id?-1:a.id>b.id?1:0));
  const selected=admissible[0]??null;
  const separated=selected!==null&&admissible.slice(1).every(r=>selected.evidence!.qualifiedSurvivingProbability>r.evidence!.qualifiedSurvivingUpperWithAmbiguity+1e-12);
  return {selected,rows,work,numericalDominanceSeparated:separated,scope:"declared-spatial-forwarding-route-bank" as const};
}
export interface SpatialStageUncertainty {readonly pMin:number;readonly pMax:number;readonly survivalMin:number;readonly survivalMax:number}
export interface SpatialRecordEnvelope {
  readonly bellPlusLower:number;readonly bellPlusUpper:number;readonly frameCertified:"Phi+"|"Phi-"|null;
  readonly minimumCertifiedSquaredOverlap:number|null;readonly logSurvivalLower:number;readonly logSurvivalUpper:number;
  readonly logControlRecordMassLower:number;readonly logControlRecordMassUpper:number;
  readonly scope:"declared-stagewise-parameter-box";readonly numericalBoundaryMargin:number;
}
/** Separate sector boxes are a conservative analytic bounding construction;
 * floating evaluation has an explicit numerical separation margin, not
 * directed-rounding interval arithmetic. Fixed-design plus likelihood
 * extrema occur at endpoints or p=.9 / p=.5 respectively. */
export function boundSpatialForwardingRecord(stages:readonly SpatialStageUncertainty[],record:ReadonlyArray<"+"|"-">,minSquaredOverlap:number):SpatialRecordEnvelope{
  if(stages.length<1||stages.length>100000||stages.length!==record.length||!Number.isFinite(minSquaredOverlap)||minSquaredOverlap<.5||minSquaredOverlap>1)
    throw new SchedError("SPATIAL_FORWARD_DOMAIN","invalid bounded uncertainty record");
  let lpLo=-Math.LN2,lpHi=-Math.LN2,lmLo=-Math.LN2,lmHi=-Math.LN2,sLo=0,sHi=0;
  for(const [k,s] of stages.entries()){
    stageValid({p:s.pMin,survival:s.survivalMin});stageValid({p:s.pMax,survival:s.survivalMax});
    if(s.pMin>s.pMax||s.survivalMin>s.survivalMax||!(["+", "-"] as readonly unknown[]).includes(record[k]))
      throw new SchedError("SPATIAL_FORWARD_DOMAIN","reversed interval or invalid control record");
    const a=plusLikelihood(s.pMin),b=plusLikelihood(s.pMax),pad=8*Number.EPSILON;
    const plusLo=Math.max(0,Math.min(a[0],b[0])-pad);
    const plusHi=Math.min(1,(s.pMin<=.9&&s.pMax>=.9?.5:Math.max(a[0],b[0]))+pad);
    const minusLo=s.pMin<=.5&&s.pMax>=.5?0:Math.max(0,Math.min(a[1],b[1])-pad);
    const minusHi=s.pMin===.5&&s.pMax===.5?0:Math.min(1,Math.max(a[1],b[1])+pad);
    const isPlus=record[k]==="+";
    lpLo+=logp(isPlus?plusLo:Math.max(0,1-plusHi-pad));lpHi+=logp(isPlus?plusHi:Math.min(1,1-plusLo+pad));
    lmLo+=logp(isPlus?minusLo:Math.max(0,1-minusHi-pad));lmHi+=logp(isPlus?minusHi:Math.min(1,1-minusLo+pad));
    sLo+=logp(s.survivalMin);sHi+=logp(s.survivalMax);
  }
  const zHi=logadd(lpHi,lmHi);
  if(zHi===-Infinity)throw new SchedError("SPATIAL_FORWARD_DOMAIN","record impossible on declared box");
  const lowDen=logadd(lpLo,lmHi),highDen=logadd(lpHi,lmLo);
  const lo=lowDen===-Infinity?0:Math.exp(lpLo-lowDen),hi=highDen===-Infinity?1:Math.exp(lpHi-highDen);
  const margin=Math.min(1,16*Number.EPSILON*stages.length);
  const perfectPlus=lmHi===-Infinity&&lpLo!==-Infinity,perfectMinus=lpHi===-Infinity&&lmLo!==-Infinity;
  const lower=perfectPlus?1:Math.max(0,lo-margin),upper=perfectMinus?0:Math.min(1,hi+margin);
  const plusQualified=perfectPlus||lower>=minSquaredOverlap,minusQualified=perfectMinus||1-upper>=minSquaredOverlap;
  const frame=plusQualified?"Phi+":minusQualified?"Phi-":null;
  return {bellPlusLower:lower,bellPlusUpper:upper,frameCertified:frame,minimumCertifiedSquaredOverlap:frame==="Phi+"?lower:frame==="Phi-"?1-upper:null,
    logSurvivalLower:sLo,logSurvivalUpper:sHi,logControlRecordMassLower:logadd(lpLo,lmLo),logControlRecordMassUpper:zHi,
    scope:"declared-stagewise-parameter-box",numericalBoundaryMargin:margin};
}
