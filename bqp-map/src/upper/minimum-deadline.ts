/**
 * A finite query-deadline reference for threshold minimum finding, inspired
 * by DH/BBHT but not presented as their theorem-optimal algorithm.
 * Choose j uniformly from [0,min(m,B)-1], apply j fresh Grover iterations,
 * measure, and spend one comparison query. Never read a rank or a mark
 * count to choose j. Every attempt costs j+1, so the remaining budget
 * decreases even when no better value is found.
 *
 * On a declared finite rank/tie profile the law is exact rational:
 * amplitudes are integers divided by N^j sqrt(N), and all marked
 * indices have equal probability. Dynamic programming evaluates success
 * at the deadline, not a posthoc "minimum declared" from missed samples.
 */
interface Fraction { n: bigint; d: bigint }
const ZERO: Fraction = {n:0n,d:1n};
const ONE: Fraction = {n:1n,d:1n};
function gcd(a:bigint,b:bigint):bigint { while(b!==0n){ const t=a%b;a=b;b=t; }return a; }

class RationalBudget {
  work=0;
  constructor(readonly maxWork:number,readonly maxBits:number){}
  charge(n:bigint,d:bigint):void{
    if(++this.work>this.maxWork || n.toString(2).length>this.maxBits || d.toString(2).length>this.maxBits)
      throw new RangeError("minimum deadline rational budget exceeded");
  }
  fraction(n:bigint,d:bigint):Fraction{
    this.charge(n,d);
    const g=gcd(n,d);
    return {n:n/g,d:d/g};
  }
  add(a:Fraction,b:Fraction):Fraction{
    const g=gcd(a.d,b.d);
    return this.fraction(a.n*(b.d/g)+b.n*(a.d/g),a.d*(b.d/g));
  }
  multiply(a:Fraction,b:Fraction):Fraction{
    const g=gcd(a.n,b.d), h=gcd(b.n,a.d);
    return this.fraction((a.n/g)*(b.n/h),(a.d/h)*(b.d/g));
  }
}

export interface DeadlinePolicy {
  /** Query budget includes the initial threshold read and every comparison. */
  readonly queries: number;
  /** Uniformly choose 0 <= j < min(iterationWindow, remaining). */
  readonly iterationWindow: number;
  readonly maxRationalWork: number;
  readonly maxRationalBits: number;
}

export interface DeadlineLaw {
  readonly minimumSuccessNumerator: string;
  readonly minimumSuccessDenominator: string;
  readonly thresholdGroupCounts: readonly number[];
  readonly rationalWork: number;
}

function validate(values:readonly number[],p:DeadlinePolicy):void {
  if(values.length===0 || values.length>32 || values.some(v=>!Number.isFinite(v)) ||
    !Number.isSafeInteger(p.queries)||p.queries<1||p.queries>128||
    !Number.isSafeInteger(p.iterationWindow)||p.iterationWindow<1||p.iterationWindow>32||
    !Number.isSafeInteger(p.maxRationalWork)||p.maxRationalWork<1||
    !Number.isSafeInteger(p.maxRationalBits)||p.maxRationalBits<16)
    throw new RangeError("invalid minimum deadline reference domain");
}

/** Exact probability of sampling any particular marked index after j rounds. */
function markedIndividual(N:number,t:number,j:number,rb:RationalBudget):Fraction{
  const bn=BigInt(N), bt=BigInt(t);
  let a=1n,b=1n,den=bn;
  for(let q=0;q<j;q++){
    const twiceMean=2n*(-bt*a+(bn-bt)*b);
    const na=twiceMean+bn*a, nb=twiceMean-bn*b;
    a=na;b=nb;den*=bn*bn;
    rb.charge(a,den);
    rb.charge(b,den);
  }
  // Normalization is an exact algebraic invariant, even for an empty mark set.
  if(bt*a*a+(bn-bt)*b*b!==den)throw new Error("Grover rational mass invariant");
  return rb.fraction(a*a,den);
}

export function finiteMinimumDeadlineLaw(values:readonly number[],p:DeadlinePolicy):DeadlineLaw{
  validate(values,p);
  const rb=new RationalBudget(p.maxRationalWork,p.maxRationalBits),N=values.length;
  const sorted=[...values].sort((a,b)=>a-b), groupValues=[...new Set(sorted)];
  const counts=groupValues.map(v=>sorted.filter(x=>x===v).length);
  const prefix=counts.map((_,g)=>counts.slice(0,g).reduce((a,b)=>a+b,0));
  const probs=prefix.map(t=>Array.from({length:Math.min(p.iterationWindow,p.queries)},(_,j)=>markedIndividual(N,t,j,rb)));
  const rows:Fraction[][]=[counts.map((_,g)=>g===0?ONE:ZERO)];
  for(let remaining=1;remaining<p.queries;remaining++){
    const m=Math.min(p.iterationWindow,remaining);
    rows.push(counts.map((_,g)=>{
      if(g===0)return ONE;
      let sum=ZERO;
      for(let j=0;j<m;j++){
        const previous=rows[remaining-j-1]!;
        const one=probs[g]![j]!;
        const miss=rb.fraction(one.d-BigInt(prefix[g]!)*one.n,one.d);
        let term=rb.multiply(miss,previous[g]!);
        for(let k=0;k<g;k++){
          const group=rb.fraction(BigInt(counts[k]!)*one.n,one.d);
          term=rb.add(term,rb.multiply(group,previous[k]!));
        }
        sum=rb.add(sum,term);
      }
      return rb.multiply(sum,rb.fraction(1n,BigInt(m)));
    }));
  }
  let success=ZERO;
  for(let g=0;g<counts.length;g++)success=rb.add(success,rb.multiply(rows[p.queries-1]![g]!,rb.fraction(BigInt(counts[g]!),BigInt(N))));
  return {minimumSuccessNumerator:success.n.toString(),minimumSuccessDenominator:success.d.toString(),thresholdGroupCounts:counts,rationalWork:rb.work};
}

export interface DeadlineDraw {
  /** Independent uniform integer in [0,n), supplied by the caller. */
  integer(n:number):number;
  /** Independent uniform [0,1), supplied by the caller. */
  unit():number;
}
export interface DeadlineRun {
  readonly index:number;
  readonly value:number;
  readonly abstractQueries:number;
  /** Algorithm-path classical array reads; upfront input validation is separate. */
  readonly simulatorValueReads:number;
  readonly attempts:number;
  readonly termination:"query-budget-exhausted";
}

/** Actual finite full-state simulation. No minimum/referee read inside it. */
export function simulateMinimumDeadline(values:readonly number[],p:DeadlinePolicy,random:DeadlineDraw):DeadlineRun{
  validate(values,p);
  const n=values.length;
  const uniformInt=(m:number):number=>{
    const k=random.integer(m);if(!Number.isSafeInteger(k)||k<0||k>=m)throw new RangeError("invalid random integer");return k;
  };
  let index=uniformInt(n),value=values[index]!,queries=1,reads=1,attempts=0;
  while(queries<p.queries){
    const j=uniformInt(Math.min(p.iterationWindow,p.queries-queries));
    const psi=new Float64Array(n).fill(1/Math.sqrt(n));
    for(let s=0;s<j;s++){
      for(let x=0;x<n;x++){reads++;if(values[x]!<value)psi[x]=-psi[x]!;}
      let mean=0;for(const a of psi)mean+=a;mean/=n;
      for(let x=0;x<n;x++)psi[x]=2*mean-psi[x]!;
    }
    const r=random.unit();
    if(!Number.isFinite(r)||r<0||r>=1)throw new RangeError("invalid random unit");
    const total=psi.reduce((a,b)=>a+b*b,0);
    if(!Number.isFinite(total)||Math.abs(total-1)>1e-10)throw new Error("invalid simulated Born mass");
    let sample=r*total, chosen=n-1;
    while(chosen>0 && psi[chosen]===0)chosen--;
    for(let x=0;x<n;x++){sample-=psi[x]!**2;if(sample<0){chosen=x;break;}}
    reads++; const v=values[chosen]!;
    if(v<value){index=chosen;value=v;}
    queries+=j+1;attempts++;
  }
  return {index,value,abstractQueries:queries,simulatorValueReads:reads,attempts,termination:"query-budget-exhausted"};
}

export interface DeadlineWindowBank {
  readonly N:number;
  readonly queryBudget:number;
  readonly windows:readonly number[];
  readonly maxProfiles:number;
  readonly maxTotalRationalWork:number;
  readonly maxRationalBits:number;
}
export interface DeadlineWindowEvidence {
  readonly window:number;
  readonly worstSuccessNumerator:string;
  readonly worstSuccessDenominator:string;
  readonly worstTieProfile:readonly number[];
}
export interface DeadlineWindowSelection {
  readonly selected:DeadlineWindowEvidence;
  readonly all:readonly DeadlineWindowEvidence[];
  readonly profiles:number;
  readonly rationalWork:number;
}
function compare(a:DeadlineWindowEvidence,b:DeadlineWindowEvidence):number {
  const delta=BigInt(a.worstSuccessNumerator)*BigInt(b.worstSuccessDenominator)-
    BigInt(b.worstSuccessNumerator)*BigInt(a.worstSuccessDenominator);
  return delta<0n?-1:delta>0n?1:0;
}

/**
 * Before the actual unknown input, freeze a fixed window with the best
 * worst-case ideal deadline success over every ordered tie composition.
 * No input-dependent rank counts are used by the deployed policy.
 */
export function selectMinimumDeadlineWindow(bank:DeadlineWindowBank):DeadlineWindowSelection{
  const {N,queryBudget,windows,maxProfiles,maxTotalRationalWork,maxRationalBits}=bank;
  if(!Number.isSafeInteger(N)||N<1||N>10||windows.length===0||windows.length>32||
    new Set(windows).size!==windows.length||windows.some(w=>!Number.isSafeInteger(w)||w<1||w>32)||
    !Number.isSafeInteger(maxProfiles)||maxProfiles<1||
    !Number.isSafeInteger(maxTotalRationalWork)||maxTotalRationalWork<1)
    throw new RangeError("invalid minimum window bank");
  const profiles=2**(N-1);
  if(profiles>maxProfiles)throw new RangeError("minimum window profile budget exceeded");
  let work=0;
  const all=[...windows].sort((a,b)=>a-b).map(window=>{
    let worst:DeadlineWindowEvidence|undefined;
    for(let cuts=0;cuts<profiles;cuts++){
      const values=[0];
      for(let i=1;i<N;i++)values.push(values[i-1]!+((cuts>>(i-1))&1));
      const remaining=maxTotalRationalWork-work;
      if(remaining<1)throw new RangeError("minimum window rational budget exceeded");
      const r=finiteMinimumDeadlineLaw(values,{queries:queryBudget,iterationWindow:window,maxRationalWork:remaining,maxRationalBits});
      work+=r.rationalWork;
      const evidence={window,worstSuccessNumerator:r.minimumSuccessNumerator,worstSuccessDenominator:r.minimumSuccessDenominator,worstTieProfile:r.thresholdGroupCounts};
      if(worst===undefined||compare(evidence,worst)<0)worst=evidence;
    }
    return worst!;
  });
  const selected=all.reduce((best,v)=>compare(v,best)>0?v:best);
  return {selected,all,profiles,rationalWork:work};
}
