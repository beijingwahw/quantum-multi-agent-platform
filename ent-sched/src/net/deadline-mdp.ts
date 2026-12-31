/**
 * Exact finite-horizon joint discard/swap control in a homogeneous
 * one-left/one-right-memory repeater chain. Inspired by Chalkias et al.
 * arXiv:2612.19476v1 Definition 1, but the objective is deadline success,
 * not infinite-horizon mean delivery time, and our explicit strict
 * delivered-age cap rejects an overage joint chain component.
 *
 * Physical round: generation on free directional memories; simultaneous
 * chosen swaps; delivery only if certified age < cutoff; voluntary
 * discard; increment ages and drop expired links. A connected component
 * of swaps succeeds only if all of its local BSMs succeed. Disjoint
 * components are independent. This is not the endpoint-age engine.
 */
import {SchedError} from "../core/errors.js";

export interface AgeLink {readonly left:number;readonly right:number;readonly age:number}
export type SwapDiscardMode="joint"|"forced-swap"|"never-discard"|"swap-asap";
export interface ExactChance{readonly numerator:bigint;readonly denominator:bigint}
export interface DeadlineMdpInput{
  readonly nodes:number;
  readonly cutoff:number;
  readonly rounds:number;
  readonly elementary:ExactChance;
  readonly swap:ExactChance;
  readonly mode:SwapDiscardMode;
  readonly initial?:readonly AgeLink[];
  readonly maxStates:number;
  readonly maxWork:number;
  readonly maxBits:number;
  readonly includePolicy?:boolean;
}
export interface DeadlineMdpEvidence{
  readonly successNumerator:bigint;
  readonly successDenominator:bigint;
  readonly mode:SwapDiscardMode;
  readonly states:number;
  readonly work:number;
  readonly model:"additive-age-simultaneous-swaps-strict-deadline";
  readonly policy?:DeadlineDecisionPolicy;
}
const canonical=(links:readonly AgeLink[])=>[...links].sort((a,b)=>a.left-b.left||a.right-b.right||a.age-b.age);
const key=(links:readonly AgeLink[])=>canonical(links).map(x=>`${x.left},${x.right},${x.age}`).join(";");
const bitCount=(mask:number)=>{let n=0;while(mask){mask&=mask-1;n++;}return n;};
function gcd(a:bigint,b:bigint):bigint{while(b){const t=a%b;a=b;b=t;}return a;}

/** Resolve selected swap nodes against the PRE-swap topology. All selected
 * nodes connected by a shared link belong to one joint component. */
export function resolveSimultaneousSwaps(nodes:number,cutoff:number,links:readonly AgeLink[],selected:readonly number[],successes:readonly boolean[]):AgeLink[]{
  if(!Number.isSafeInteger(nodes)||nodes<2||nodes>6||!Number.isSafeInteger(cutoff)||cutoff<1||cutoff>12)
    throw new SchedError("DEADLINE_MDP_PARAM","invalid simultaneous swap domain");
  validState(links,nodes,cutoff);
  const left=new Map(links.map((l,k)=>[l.right,k]));
  const right=new Map(links.map((l,k)=>[l.left,k]));
  if(selected.length!==successes.length||new Set(selected).size!==selected.length)
    throw new SchedError("DEADLINE_MDP_ACTION","swap outcome identity mismatch");
  const root=links.map((_,k)=>k);
  const find=(x:number):number=>{while(root[x]!==x)x=root[x]!;return x;};
  for(const v of selected){
    const a=left.get(v),b=right.get(v);
    if(!Number.isSafeInteger(v)||v<=0||v>=nodes-1||a===undefined||b===undefined||links[a]!.age+links[b]!.age>=cutoff)
      throw new SchedError("DEADLINE_MDP_ACTION","ineligible simultaneous swap");
    root[find(a)]=find(b);
  }
  const groups=new Map<number,AgeLink[]>();
  links.forEach((l,k)=>{const r=find(k),g=groups.get(r);if(g)g.push(l);else groups.set(r,[l]);});
  const failures=new Set<number>();
  selected.forEach((v,k)=>{if(!successes[k])failures.add(find(left.get(v)!));});
  const result:AgeLink[]=[];
  for(const [r,g] of groups){
    if(failures.has(r))continue;
    const age=g.reduce((s,l)=>s+l.age,0);
    if(age>=cutoff)continue; // explicit strict combined-age quality admission
    result.push({left:Math.min(...g.map(l=>l.left)),right:Math.max(...g.map(l=>l.right)),age});
  }
  return canonical(result);
}
function validState(s:readonly AgeLink[],N:number,c:number):void{
  const l=new Set<number>(),r=new Set<number>();
  for(const a of s){
    if(!Number.isSafeInteger(a.left)||!Number.isSafeInteger(a.right)||!Number.isSafeInteger(a.age)||
      a.left<0||a.right>=N||a.left>=a.right||a.age<0||a.age>=c||l.has(a.right)||r.has(a.left))
      throw new SchedError("DEADLINE_MDP_STATE","invalid directional memory or age");
    l.add(a.right);r.add(a.left);
  }
}
function validChance(p:ExactChance,bits:number):boolean{
  return p.denominator>=1n&&p.numerator>=0n&&p.numerator<=p.denominator&&p.denominator.toString(2).length<=bits;
}
export function optimizeDeadlineMdp(i:DeadlineMdpInput):DeadlineMdpEvidence{
  const {nodes:N,cutoff:c,rounds:H}=i,p=i.elementary,q=i.swap;
  if(!Number.isSafeInteger(N)||N<2||N>6||!Number.isSafeInteger(c)||c<1||c>12||
    !Number.isSafeInteger(H)||H<1||H>20||!Number.isSafeInteger(i.maxStates)||i.maxStates<1||i.maxStates>200000||
    !Number.isSafeInteger(i.maxWork)||i.maxWork<1||i.maxWork>5_000_000||
    !Number.isSafeInteger(i.maxBits)||i.maxBits<8||i.maxBits>65536||!validChance(p,i.maxBits)||!validChance(q,i.maxBits)||
    !(["joint","forced-swap","never-discard","swap-asap"] as readonly string[]).includes(i.mode))
    throw new SchedError("DEADLINE_MDP_PARAM","invalid bounded deadline model");
  const initial=i.initial??[];validState(initial,N,c);
  let work=0;
  const charge=(...v:bigint[])=>{
    if(++work>i.maxWork||v.some(x=>x.toString(2).length>i.maxBits))
      throw new SchedError("DEADLINE_MDP_BUDGET","exact deadline budget exceeded");
  };
  const G=p.denominator**BigInt(N-1),S=q.denominator**BigInt(N-2),D=G*S;
  const powers=[1n];
  for(let t=1;t<=H;t++){const n=powers[t-1]!*D;charge(n);powers.push(n);}
  const memo=new Map<string,bigint>();
  const swapDecisions=new Map<string,readonly number[]>(),discardDecisions=new Map<string,readonly number[]>();
  const delivered=(s:readonly AgeLink[])=>s.some(a=>a.left===0&&a.right===N-1&&a.age<c);
  const forced=i.mode==="forced-swap"||i.mode==="swap-asap";
  const noDiscard=i.mode==="never-discard"||i.mode==="swap-asap";
  const choices=(length:number,fixed:boolean,mask:number)=>fixed?[mask]:Array.from({length:2**length},(_,x)=>x);
  const outcomeWeight=(p:ExactChance,attempted:number,total:number,wins:number)=>
    p.numerator**BigInt(wins)*(p.denominator-p.numerator)**BigInt(attempted-wins)*p.denominator**BigInt(total-attempted);
  function V(s:readonly AgeLink[],h:number):bigint{
    if(delivered(s))return powers[h]!;
    if(h===0)return 0n;
    const stateKey=h+"|"+key(s),cached=memo.get(stateKey);
    if(cached!==undefined)return cached;
    if(memo.size>=i.maxStates)throw new SchedError("DEADLINE_MDP_BUDGET","state count exceeded");
    // Reserve memo slot before descending; h strictly decreases.
    memo.set(stateKey,0n);charge();
    const free=Array.from({length:N-1},(_,v)=>v).filter(v=>!s.some(l=>l.left===v||l.right===v+1));
    let result=0n;
    for(let g=0;g<2**free.length;g++){
      const wg=outcomeWeight(p,free.length,N-1,bitCount(g));charge(wg);
      if(wg===0n)continue;
      const x=canonical([...s,...free.filter((_,k)=>(g&(1<<k))!==0).map(v=>({left:v,right:v+1,age:0}))]);
      const eligible=Array.from({length:N-2},(_,v)=>v+1).filter(v=>{
        const a=x.find(l=>l.right===v),b=x.find(l=>l.left===v);
        return a!==undefined&&b!==undefined&&a.age+b.age<c;
      });
      let best=-1n,bestSelection:readonly number[]=[];
      for(const sm of choices(eligible.length,forced,2**eligible.length-1)){
        const selected=eligible.filter((_,k)=>(sm&(1<<k))!==0);
        let branch=0n;
        for(let o=0;o<2**selected.length;o++){
          const ws=outcomeWeight(q,selected.length,N-2,bitCount(o));charge(ws);
          if(ws===0n)continue;
          const y=resolveSimultaneousSwaps(N,c,x,selected,selected.map((_,k)=>(o&(1<<k))!==0));
          if(delivered(y)){branch+=ws*powers[h-1]!;continue;}
          let bestDiscard=-1n,bestDiscardMask=0;
          for(const dm of choices(y.length,noDiscard,0)){
            charge();
            const next=y.filter((l,k)=>(dm&(1<<k))===0&&l.age+1<c).map(l=>({...l,age:l.age+1}));
            const value=V(next,h-1);
            if(value>bestDiscard){bestDiscard=value;bestDiscardMask=dm;}
          }
          if(i.includePolicy)discardDecisions.set(h+"|"+key(y),y.flatMap((_,k)=>(bestDiscardMask&(1<<k))!==0?[k]:[]));
          branch+=ws*bestDiscard;charge(branch);
        }
        if(branch>best){best=branch;bestSelection=selected;}
      }
      if(i.includePolicy)swapDecisions.set(h+"|"+key(x),bestSelection);
      if(memo.size+swapDecisions.size+discardDecisions.size>i.maxStates)throw new SchedError("DEADLINE_MDP_BUDGET","policy decision count exceeded");
      result+=wg*best;charge(result);
    }
    if(result<0n||result>powers[h]!)throw new SchedError("DEADLINE_MDP_INVARIANT","probability escaped normalization");
    memo.set(stateKey,result);return result;
  }
  const numerator=V(initial,H),denominator=powers[H]!,d=gcd(numerator,denominator);
  return {successNumerator:numerator/d,successDenominator:denominator/d,mode:i.mode,states:memo.size,work,model:"additive-age-simultaneous-swaps-strict-deadline",
    ...(i.includePolicy?{policy:{swaps:[...swapDecisions].map(([state,action])=>({state,action})),discards:[...discardDecisions].map(([state,action])=>({state,action}))}}:{})};
}

export interface DeadlineDecisionPolicy {
  readonly swaps:ReadonlyArray<{readonly state:string;readonly action:readonly number[]}>;
  /** Index in the canonical sorted post-swap state, not a physical pair ID. */
  readonly discards:ReadonlyArray<{readonly state:string;readonly action:readonly number[]}>;
}
/**
 * Independent forward distribution replay of a frozen finite Bellman policy.
 * It recomputes physical branches and validates every reachable action;
 * no Bellman maximization or value-table reuse occurs in the replay.
 */
export function replayDeadlinePolicy(i:DeadlineMdpInput,policy:DeadlineDecisionPolicy):ExactChance{
  const {nodes:N,cutoff:c,rounds:H}=i,p=i.elementary,q=i.swap;
  if(!Number.isSafeInteger(N)||N<2||N>6||!Number.isSafeInteger(c)||c<1||c>12||
    !Number.isSafeInteger(H)||H<1||H>20||!Number.isSafeInteger(i.maxWork)||i.maxWork<1||i.maxWork>5_000_000||
    !Number.isSafeInteger(i.maxBits)||i.maxBits<8||i.maxBits>65536||!validChance(p,i.maxBits)||!validChance(q,i.maxBits)||
    !Number.isSafeInteger(i.maxStates)||i.maxStates<1||i.maxStates>200000||policy.swaps.length+policy.discards.length>i.maxStates||
    !(["joint","forced-swap","never-discard","swap-asap"] as readonly string[]).includes(i.mode))
    throw new SchedError("DEADLINE_MDP_PARAM","invalid forward replay contract");
  const initial=canonical(i.initial??[]);validState(initial,N,c);
  const swaps=new Map(policy.swaps.map(v=>[v.state,v.action])),discards=new Map(policy.discards.map(v=>[v.state,v.action]));
  if(swaps.size!==policy.swaps.length||discards.size!==policy.discards.length)
    throw new SchedError("DEADLINE_MDP_ACTION","duplicate policy state");
  const G=p.denominator**BigInt(N-1),S=q.denominator**BigInt(N-2),D=G*S;
  const powers=[1n];let work=0;
  const charge=(...v:bigint[])=>{
    if(++work>i.maxWork||v.some(x=>x.toString(2).length>i.maxBits))throw new SchedError("DEADLINE_MDP_BUDGET","forward replay budget exceeded");
  };
  for(let t=1;t<=H;t++){powers.push(powers[t-1]!*D);charge(powers[t]!);}
  const weight=(r:ExactChance,m:number,all:number,k:number)=>r.numerator**BigInt(k)*(r.denominator-r.numerator)**BigInt(m-k)*r.denominator**BigInt(all-m);
  const delivered=(s:readonly AgeLink[])=>s.some(l=>l.left===0&&l.right===N-1);
  if(delivered(initial))return {numerator:1n,denominator:1n};
  let current=new Map<string,{links:readonly AgeLink[];mass:bigint}>([[key(initial),{links:initial,mass:1n}]]);
  let success=0n;
  for(let h=H;h>0;h--){
    const next=new Map<string,{links:readonly AgeLink[];mass:bigint}>();
    for(const {links:s,mass} of current.values()){
      const free=Array.from({length:N-1},(_,v)=>v).filter(v=>!s.some(l=>l.left===v||l.right===v+1));
      for(let g=0;g<2**free.length;g++){
        const wg=weight(p,free.length,N-1,bitCount(g));charge(wg);
        if(wg===0n)continue;
        const x=canonical([...s,...free.filter((_,k)=>(g&(1<<k))!==0).map(v=>({left:v,right:v+1,age:0}))]);
        const action=swaps.get(h+"|"+key(x));
        if(action===undefined)throw new SchedError("DEADLINE_MDP_ACTION","missing conditional swap policy");
        const eligible=Array.from({length:N-2},(_,v)=>v+1).filter(v=>{
          const a=x.find(l=>l.right===v),b=x.find(l=>l.left===v);
          return a!==undefined&&b!==undefined&&a.age+b.age<c;
        });
        if(action.some(v=>!eligible.includes(v))||new Set(action).size!==action.length||
          ((i.mode==="forced-swap"||i.mode==="swap-asap")&&action.length!==eligible.length))
          throw new SchedError("DEADLINE_MDP_ACTION","invalid replayed swap choice");
        for(let o=0;o<2**action.length;o++){
          const ws=weight(q,action.length,N-2,bitCount(o)),branch=mass*wg*ws;charge(branch);
          if(branch===0n)continue;
          const y=resolveSimultaneousSwaps(N,c,x,action,action.map((_,k)=>(o&(1<<k))!==0));
          if(delivered(y)){success+=branch*powers[h-1]!;charge(success);continue;}
          const discard=discards.get(h+"|"+key(y));
          if(discard===undefined)throw new SchedError("DEADLINE_MDP_ACTION","missing replayed discard choice");
          if(new Set(discard).size!==discard.length||discard.some(k=>!Number.isSafeInteger(k)||k<0||k>=y.length)||
             ((i.mode==="never-discard"||i.mode==="swap-asap")&&discard.length!==0))
            throw new SchedError("DEADLINE_MDP_ACTION","invalid or missing replayed discard choice");
          const kept=y.filter((l,k)=>!discard.includes(k)&&l.age+1<c).map(l=>({...l,age:l.age+1}));
          const k=key(kept),previous=next.get(k);
          const m=(previous?.mass??0n)+branch;charge(m);
          next.set(k,{links:kept,mass:m});
        }
      }
    }
    if(next.size>i.maxStates)throw new SchedError("DEADLINE_MDP_BUDGET","forward state count exceeded");
    current=next;
  }
  const den=powers[H]!;
  if(success+Array.from(current.values()).reduce((s,x)=>s+x.mass,0n)!==den)
    throw new SchedError("DEADLINE_MDP_INVARIANT","forward probability failed conservation");
  const g=gcd(success,den);return {numerator:success/g,denominator:den/g};
}
