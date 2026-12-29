/**
 * Finite numerical-estimator selection and rank-cap reference, following
 * arXiv:2611.26606v1 Sec 3 and Lemma 5.3. The complete declared categorical
 * law is an offline verifier, not an additional oracle accessible to a
 * deployed selection algorithm. We analyze a fixed fresh-Grover proposal
 * policy, not reproduce the paper's optimized reusable QSP algorithm.
 */
export interface Ratio {readonly n:bigint;readonly d:bigint}
const zero:Ratio={n:0n,d:1n},one:Ratio={n:1n,d:1n};
function gcd(a:bigint,b:bigint):bigint{while(b){const t=a%b;a=b;b=t;}return a;}
function cmp(a:Ratio,b:Ratio):number{const x=a.n*b.d-b.n*a.d;return x<0n?-1:x>0n?1:0;}
class Budget {
  work=0;
  constructor(readonly max:number,readonly bits:number){}
  charge(...v:bigint[]):void{
    if(++this.work>this.max||v.some(x=>(x<0n?-x:x).toString(2).length>this.bits))
      throw new RangeError("numerical estimator exact budget exceeded");
  }
  ratio(n:bigint,d:bigint):Ratio{
    this.charge(n,d);if(n<0n||d<=0n)throw new Error("invalid probability fraction");
    const g=gcd(n,d);return {n:n/g,d:d/g};
  }
  add(a:Ratio,b:Ratio):Ratio{const g=gcd(a.d,b.d);return this.ratio(a.n*(b.d/g)+b.n*(a.d/g),a.d*(b.d/g));}
  mul(a:Ratio,b:Ratio):Ratio{const g=gcd(a.n,b.d),h=gcd(b.n,a.d);return this.ratio(a.n/g*(b.n/h),a.d/h*(b.d/g));}
  sub(a:Ratio,b:Ratio):Ratio{return this.ratio(a.n*b.d-b.n*a.d,a.d*b.d);}
  pow(a:Ratio,t:number):Ratio{
    let v=one;for(let i=0;i<t;i++)v=this.mul(v,a);return v;
  }
}

export interface EstimatorLabel{
  readonly id:string;
  readonly trueValue:bigint;
  readonly priorWeight:bigint;
  readonly estimates:ReadonlyArray<{readonly score:bigint;readonly weight:bigint}>;
}
export interface EstimatorSelectionModel {
  readonly labels:readonly EstimatorLabel[];
  readonly epsilon:bigint;
  readonly quantileMass:Ratio;
  /** 1/3 < gamma < alpha < beta < 1/2. */
  readonly gamma:Ratio;
  readonly alpha:Ratio;
  readonly beta:Ratio;
  readonly validationSamples:number;
  /** Both at-most and at-least counts must reach k, ties count twice. */
  readonly validationCount:number;
  readonly trials:number;
  readonly groverIterations:number;
  readonly rankCap:Ratio;
  readonly independence:"fresh-conditional-sector-estimates";
  readonly maxWork:number;
  readonly maxBits:number;
}
interface Atom {
  readonly label:string;
  readonly score:bigint;
  readonly truth:bigint;
  readonly weight:bigint;
  readonly below:bigint;
  readonly equal:bigint;
  readonly above:bigint;
  readonly total:bigint;
  readonly acceptable:boolean;
  readonly good:boolean;
  readonly validation:Ratio;
}
export interface EstimatorSelectionEvidence{
  readonly quantile:bigint;
  readonly initialGoodLowMass:Ratio;
  readonly accuracyPromise:true;
  readonly outputSuccess:Ratio;
  readonly jointAccurateQuantileSuccess:Ratio;
  readonly noIncumbent:Ratio;
  readonly rankFailure:Ratio;
  readonly rankFailureUpper:Ratio;
  readonly minimumConditionalProposalScale:Ratio;
  readonly minimumAcceptableValidation:Ratio;
  readonly maxInaccurateValidation:Ratio;
  readonly maxBelowGammaValidation:Ratio;
  readonly work:number;
  readonly atoms:ReadonlyArray<{
    readonly label:string;readonly score:bigint;readonly trueValue:bigint;readonly acceptable:boolean;readonly good:boolean;
    readonly atMost:Ratio;readonly atLeast:Ratio;readonly validation:Ratio;readonly finalMass:Ratio;
  }>;
}
/** Exact joint multinomial acceptance. Two binomial indicators are correlated
 * on every trial: an estimate equal to y counts in BOTH tails. */
function jointValidation(less:bigint,equal:bigint,greater:bigint,N:number,k:number,b:Budget):Ratio{
  const total=less+equal+greater;
  const powers=(v:bigint):bigint[]=>{
    const out=[1n];
    for(let i=1;i<=N;i++){const x=out[i-1]!*v;b.charge(x);out.push(x);}
    return out;
  };
  const lp=powers(less),ep=powers(equal),gp=powers(greater),tp=powers(total);
  const binomial:bigint[][]=[[1n]];
  for(let n=1;n<=N;n++) {
    const previous=binomial[n-1]!;
    binomial.push(Array.from({length:n+1},(_,k)=>{
      const x=(previous[k-1]??0n)+(previous[k]??0n);b.charge(x);return x;
    }));
  }
  let sum=0n;
  for(let l=0;l<=N;l++)for(let e=0;e<=N-l;e++){
    const g=N-l-e;
    b.charge(sum,lp[l]!,ep[e]!,gp[g]!);
    if(l+e>=k&&g+e>=k){sum+=binomial[N]![l]!*binomial[N-l]![e]!*lp[l]!*ep[e]!*gp[g]!;b.charge(sum);}
  }
  return b.ratio(sum,tp[N]!);
}
/** Common multiplication factor of original marked-pair Born weights after
 * j ideal Grover iterations, exactly rational in the declared marked mass. */
function proposalScale(z:bigint,D:bigint,j:number,b:Budget):Ratio{
  if(z===0n)return zero;
  let a=1n,c=1n,den=1n;
  for(let t=0;t<j;t++){
    const twice=2n*(-z*a+(D-z)*c);
    const na=twice+D*a,nc=twice-D*c;
    a=na;c=nc;den*=D;
    b.charge(a,c,den);
  }
  if(z*a*a+(D-z)*c*c!==D*den*den)throw new Error("proposal normalization violated");
  return b.ratio(a*a,den*den);
}
export function evaluateEstimatorSelection(i:EstimatorSelectionModel):EstimatorSelectionEvidence{
  const {labels,epsilon}=i;
  const independence:unknown=i.independence;
  if(independence!=="fresh-conditional-sector-estimates"||labels.length<1||labels.length>64||epsilon<0n||
    !Number.isSafeInteger(i.maxWork)||i.maxWork<1||i.maxWork>5_000_000||
    !Number.isSafeInteger(i.maxBits)||i.maxBits<16||i.maxBits>65536||
    !Number.isSafeInteger(i.validationSamples)||i.validationSamples<1||i.validationSamples>128||
    !Number.isSafeInteger(i.validationCount)||i.validationCount<1||i.validationCount>i.validationSamples||
    !Number.isSafeInteger(i.trials)||i.trials<1||i.trials>64||
    !Number.isSafeInteger(i.groverIterations)||i.groverIterations<0||i.groverIterations>16)throw new RangeError("invalid numerical estimator selection context");
  const b=new Budget(i.maxWork,i.maxBits);
  const p=b.ratio(i.quantileMass.n,i.quantileMass.d),rankCap=b.ratio(i.rankCap.n,i.rankCap.d);
  const gamma=b.ratio(i.gamma.n,i.gamma.d),alpha=b.ratio(i.alpha.n,i.alpha.d),beta=b.ratio(i.beta.n,i.beta.d);
  if(cmp(p,zero)<=0||cmp(p,one)>0||cmp(rankCap,zero)<=0||cmp(rankCap,one)>0||
    cmp(gamma,{n:1n,d:3n})<=0||cmp(alpha,gamma)<=0||cmp(beta,alpha)<=0||cmp(beta,{n:1n,d:2n})>=0)
    throw new RangeError("invalid probability thresholds");
  const seen=new Set<string>();let P=0n,LCM=1n,count=0;
  const totals=labels.map(label=>{
    if(!label.id||seen.has(label.id)||label.priorWeight<=0n||label.estimates.length===0||label.estimates.length>128)
      throw new RangeError("invalid estimator label");
    seen.add(label.id);P+=label.priorWeight;
    const scores=new Set<bigint>();let total=0n,accurate=0n;
    for(const e of label.estimates){
      if(e.weight<=0n||scores.has(e.score))throw new RangeError("invalid estimate atom");
      b.charge(label.priorWeight,label.trueValue,e.score,e.weight);
      scores.add(e.score);total+=e.weight;
      if(e.score>=label.trueValue-epsilon&&e.score<=label.trueValue+epsilon)accurate+=e.weight;
    }
    if(3n*accurate<2n*total)throw new RangeError("numerical estimator accuracy promise violated");
    LCM=LCM/gcd(LCM,total)*total;b.charge(LCM,P);
    count+=label.estimates.length;if(count>256)throw new RangeError("estimator atom budget exceeded");
    return total;
  });
  const D=P*LCM;b.charge(D,epsilon);
  let quantile=0n,cumulative=0n;
  for(const label of [...labels].sort((a,b)=>a.trueValue<b.trueValue?-1:a.trueValue>b.trueValue?1:0)){
    cumulative+=label.priorWeight;quantile=label.trueValue;if(cumulative*p.d>=P*p.n)break;
  }
  const atoms:Atom[]=labels.flatMap((label,idx)=>{
    const total=totals[idx]!;
    return label.estimates.map(e=>{
      const below=label.estimates.reduce((sum,x)=>sum+(x.score<e.score?x.weight:0n),0n);
      const above=total-below-e.weight;
      const tail=b.ratio((below<above?below:above)+e.weight,total);
      const acceptable=cmp(tail,alpha)>0,good=cmp(tail,beta)>=0;
      if((acceptable||good)&&(e.score<label.trueValue-epsilon||e.score>label.trueValue+epsilon))
        throw new Error("accuracy implication violated");
      return {label:label.id,score:e.score,truth:label.trueValue,weight:label.priorWeight*e.weight*(LCM/total),
        below,equal:e.weight,above,total,acceptable,good,
        validation:jointValidation(below,e.weight,above,i.validationSamples,i.validationCount,b)};
    });
  });
  const lowGood=b.ratio(atoms.reduce((s,a)=>s+(a.good&&a.score<=quantile+epsilon?a.weight:0n),0n),D);
  // Check Lemma 3.1's finite atom/tie lower bound on the declared law.
  const lower=b.mul(b.sub(one,b.mul({n:2n,d:1n},beta)),p);
  if(cmp(lowGood,lower)<0)throw new Error("good low quantile mass invariant");
  const states=atoms.length+1; // final state = no incumbent (+infinity)
  const under=(a:Atom,from:number):boolean=>from===atoms.length||a.score<atoms[from]!.score;
  const rank=Array.from({length:states},(_,from)=>b.ratio(atoms.reduce((s,a)=>s+(under(a,from)&&a.acceptable?a.weight:0n),0n),D));
  let minimumScale:Ratio|undefined;
  const transitions=Array.from({length:states},(_,from)=>{
    const z=atoms.reduce((s,a)=>s+(under(a,from)?a.weight:0n),0n);
    const scale=proposalScale(z,D,i.groverIterations,b);
    if(cmp(rank[from]!,rankCap)>0&&(minimumScale===undefined||cmp(scale,minimumScale)<0))minimumScale=scale;
    let accepted=zero;
    const row:Ratio[]=atoms.map(a=>{
      const mass=under(a,from)?b.mul(b.mul(b.ratio(a.weight,D),scale),a.validation):zero;
      accepted=b.add(accepted,mass);return mass;
    });
    row.push(zero);
    row[from]=b.add(row[from]!,b.sub(one,accepted));
    return row;
  });
  let distribution:Ratio[]=Array.from({length:states},(_,k)=>k===atoms.length?one:zero);
  for(let t=0;t<i.trials;t++){
    const next:Ratio[]=Array.from({length:states},()=>zero);
    for(let from=0;from<states;from++)if(distribution[from]!.n>0n)
      for(let to=0;to<states;to++)if(transitions[from]![to]!.n>0n)
        next[to]=b.add(next[to]!,b.mul(distribution[from]!,transitions[from]![to]!));
    distribution=next;
  }
  const sumWhen=(predicate:(a:Atom)=>boolean)=>atoms.reduce((s,a,j)=>predicate(a)?b.add(s,distribution[j]!):s,zero);
  const accurate=(a:Atom)=>a.score>=a.truth-epsilon&&a.score<=a.truth+epsilon;
  const minimumValidation=atoms.filter(a=>a.acceptable).reduce((v,a)=>cmp(a.validation,v)<0?a.validation:v,one);
  const maxInaccurateValidation=atoms.filter(a=>!accurate(a)).reduce((v,a)=>cmp(a.validation,v)>0?a.validation:v,zero);
  const maxBelowGammaValidation=atoms.filter(a=>cmp(b.ratio((a.below<a.above?a.below:a.above)+a.equal,a.total),gamma)<=0).reduce((v,a)=>cmp(a.validation,v)>0?a.validation:v,zero);
  const failure=distribution.reduce((s,v,j)=>cmp(rank[j]!,rankCap)>0?b.add(s,v):s,zero);
  const scale=minimumScale??zero;
  const hit=b.mul(b.mul(scale,minimumValidation),rankCap);
  const capUpper=minimumScale===undefined?zero:b.pow(b.sub(one,hit),i.trials);
  if(cmp(failure,capUpper)>0)throw new Error("rank cap bound violated");
  if(cmp(distribution.reduce((s,v)=>b.add(s,v),zero),one)!==0)throw new Error("final distribution fails normalization");
  const outputSuccess=sumWhen(a=>a.truth<=quantile+2n*epsilon);
  const jointAccurateQuantileSuccess=sumWhen(a=>accurate(a)&&a.truth<=quantile+2n*epsilon);
  const atomEvidence=atoms.map((a,j)=>({label:a.label,score:a.score,trueValue:a.truth,acceptable:a.acceptable,good:a.good,
    atMost:b.ratio(a.below+a.equal,a.total),atLeast:b.ratio(a.above+a.equal,a.total),validation:a.validation,finalMass:distribution[j]!}));
  return {quantile,initialGoodLowMass:lowGood,accuracyPromise:true,outputSuccess,jointAccurateQuantileSuccess,
    noIncumbent:distribution[atoms.length]!,rankFailure:failure,rankFailureUpper:capUpper,
    minimumConditionalProposalScale:scale,minimumAcceptableValidation:minimumValidation,maxInaccurateValidation,
    maxBelowGammaValidation,work:b.work,atoms:atomEvidence};
}

export interface ScoreValidationBank{
  readonly lowTail:Ratio;
  readonly highTail:Ratio;
  readonly maxFalseAccept:Ratio;
  readonly minCompleteness:Ratio;
  readonly sampleCounts:readonly number[];
  readonly maxWork:number;
  readonly maxBits:number;
}
export interface ScoreValidationPlan{
  readonly samples:number;
  readonly requiredEachTail:number;
  readonly falseAcceptUpper:Ratio;
  readonly completenessLower:Ratio;
  readonly lowTail:Ratio;
  readonly highTail:Ratio;
  readonly work:number;
}
/** Lemma 3.3, exact binomial sufficiency on a predeclared sample-count bank.
 * The two tail indicators need not be independent; completeness uses union
 * bound and soundness uses the single deficient tail. */
export function selectScoreValidationPlan(i:ScoreValidationBank):ScoreValidationPlan|null{
  if(!Number.isSafeInteger(i.maxWork)||i.maxWork<1||i.maxWork>5_000_000||
    !Number.isSafeInteger(i.maxBits)||i.maxBits<16||i.maxBits>65536||
    i.sampleCounts.length===0||i.sampleCounts.length>128||new Set(i.sampleCounts).size!==i.sampleCounts.length||
    i.sampleCounts.some(n=>!Number.isSafeInteger(n)||n<1||n>1024))throw new RangeError("invalid validation plan bank");
  const b=new Budget(i.maxWork,i.maxBits);
  const lo=b.ratio(i.lowTail.n,i.lowTail.d),hi=b.ratio(i.highTail.n,i.highTail.d),
    falseAccept=b.ratio(i.maxFalseAccept.n,i.maxFalseAccept.d),completeness=b.ratio(i.minCompleteness.n,i.minCompleteness.d);
  if(cmp(lo,zero)<=0||cmp(hi,lo)<=0||cmp(hi,one)>=0||cmp(falseAccept,zero)<=0||
    cmp(falseAccept,one)>=0||cmp(completeness,zero)<=0||cmp(completeness,one)>=0)throw new RangeError("invalid validation confidence thresholds");
  function prefix(n:number,p:Ratio):{cdf:bigint[];den:bigint}{
    const q=p.d-p.n,den=p.d**BigInt(n);b.charge(den);
    let term=q**BigInt(n),cumulative=0n;
    const cdf=[0n];
    for(let k=0;k<=n;k++){
      cumulative+=term;b.charge(cumulative,term);cdf.push(cumulative);
      if(k<n){
        const numerator=term*BigInt(n-k)*p.n,divisor=BigInt(k+1)*q;
        if(numerator%divisor!==0n)throw new Error("binomial recurrence not integral");
        term=numerator/divisor;
      }
    }
    if(cumulative!==den)throw new Error("binomial mass mismatch");
    return {cdf,den};
  }
  for(const n of [...i.sampleCounts].sort((a,b)=>a-b)){
    const low=prefix(n,lo),high=prefix(n,hi);
    for(let k=1;k<=n;k++){
      const top=b.ratio(low.den-low.cdf[k]!,low.den);
      if(cmp(top,falseAccept)>0)continue;
      // union bound may be negative; zero is always a valid lower bound
      const lower=b.ratio(high.den>2n*high.cdf[k]!?high.den-2n*high.cdf[k]!:0n,high.den);
      if(cmp(lower,completeness)>=0)return {samples:n,requiredEachTail:k,falseAcceptUpper:top,completenessLower:lower,lowTail:lo,highTail:hi,work:b.work};
      break; // larger k can only worsen completeness
    }
  }
  return null;
}

export interface FrozenScoreTrial{
  readonly contextId:string;
  readonly label:string;
  readonly score:bigint;
  readonly scoreFrozenAt:number;
  readonly independence:"fresh-conditional-sector-estimates";
  readonly measurements:ReadonlyArray<{readonly id:string;readonly contextId:string;readonly label:string;readonly sampledAt:number;readonly score:bigint}>;
}
export function validateFrozenScore(plan:ScoreValidationPlan,trial:FrozenScoreTrial){
  const independence:unknown=trial.independence;
  if(!trial.contextId||!trial.label||!Number.isSafeInteger(trial.scoreFrozenAt)||trial.scoreFrozenAt<0||
    independence!=="fresh-conditional-sector-estimates"||!Number.isSafeInteger(plan.samples)||plan.samples<1||plan.samples>1024||
    !Number.isSafeInteger(plan.requiredEachTail)||plan.requiredEachTail<1||plan.requiredEachTail>plan.samples||
    trial.measurements.length!==plan.samples)throw new RangeError("invalid frozen validation cohort");
  const ids=new Set<string>();let atMost=0,atLeast=0;
  for(const m of trial.measurements){
    if(!m.id||ids.has(m.id)||m.contextId!==trial.contextId||m.label!==trial.label||
      !Number.isSafeInteger(m.sampledAt)||m.sampledAt<=trial.scoreFrozenAt)throw new RangeError("nonfresh or mismatched validation sample");
    ids.add(m.id);
    if(m.score<=trial.score)atMost++;
    if(m.score>=trial.score)atLeast++;
  }
  return {accepted:atMost>=plan.requiredEachTail&&atLeast>=plan.requiredEachTail,atMost,atLeast,samples:plan.samples,
    evidence:"count-only-under-declared-freshness" as const};
}
