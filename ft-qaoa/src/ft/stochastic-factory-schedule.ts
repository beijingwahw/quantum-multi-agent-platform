import { requireThat } from "../core/errors.js";
import { reducedRatio, binary64Units, DYADIC_SCALE } from "../core/dyadic.js";
import type { TFactoryDemandEvent } from "./factory-schedule.js";

export interface IndependentFactoryScheduleInput {
 readonly periodNs:number;
 readonly firstReadyNs:readonly number[];
 readonly bufferCapacity:number;
 readonly initialInventory:number;
 readonly demands:readonly TFactoryDemandEvent[];
 readonly deadlineNs:number;
 /** Exact common probability of one usable output per independent attempt. */
 readonly successNumerator:number;
 readonly successDenominator:number;
 /** All declared event times must align with this exact clock. */
 readonly tickNs:number;
 readonly maxWork?:number;
 readonly maxActiveStates?:number;
}
const count=(x:number,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const gcd=(a:number,b:number):number=>b===0?a:gcd(b,a%b);

/** A bounded exact finite-horizon reference for one-output fixed-duration
 * distillation attempts (Price and Payoff, arXiv:2605.07983v1, Sec III-A).
 * It enumerates the law of inventory, demand progress and propagated stall,
 * not sample trajectories or an infinite-horizon mean throughput. */
export function exactIndependentFactoryDeadline(o:IndependentFactoryScheduleInput){
 const limit=o.maxWork??2_000_000,stateLimit=o.maxActiveStates??32768;
 requireThat(count(o.periodNs,1)&&count(o.tickNs,1)&&o.periodNs%o.tickNs===0&&count(o.deadlineNs)&&o.deadlineNs%o.tickNs===0&&
  count(o.deadlineNs/o.tickNs,0,4096)&&count(o.bufferCapacity,0,4096)&&count(o.initialInventory,0,o.bufferCapacity)&&
  o.firstReadyNs.length<=32&&o.demands.length>=1&&o.demands.length<=4096&&count(limit,1,2_000_000)&&count(stateLimit,1,32768)&&
  count(o.successDenominator,1,1_000_000)&&count(o.successNumerator,0,o.successDenominator),
  "FACTORY_STOCHASTIC_CONTEXT","invalid bounded independent factory context");
 requireThat(o.firstReadyNs.every(x=>count(x,1,o.periodNs)&&x%o.tickNs===0),
  "FACTORY_STOCHASTIC_PHASE","factory attempt must align with the declared clock");
 let previous=0;const ids=new Set<string>();
 const demands=o.demands.map(d=>{
  requireThat(typeof d.id==="string"&&d.id.trim().length>0&&!ids.has(d.id)&&count(d.nominalTimeNs,previous)&&
   d.nominalTimeNs%o.tickNs===0&&count(d.states,1),
   "FACTORY_STOCHASTIC_DEMAND","invalid or unaligned atomic demand");
  previous=d.nominalTimeNs;ids.add(d.id);
  return {tick:d.nominalTimeNs/o.tickNs,states:d.states};
 });
 const horizon=o.deadlineNs/o.tickNs,period=o.periodNs/o.tickNs;
 const common=gcd(o.successNumerator,o.successDenominator);
 const p=BigInt(o.successNumerator/common),q=BigInt(o.successDenominator/common),f=q-p;
 const phases=o.firstReadyNs.map(x=>x/o.tickNs);
 const attemptCount=phases.reduce((n,t)=>n+(t>horizon?0:1+Math.floor((horizon-t)/period)),0);
 // Cap bigint width independently of state/transition count.
 requireThat(q===1n||attemptCount*q.toString(2).length<=16384,"FACTORY_STOCHASTIC_BITS","exact probability denominator bit budget exceeded");
 let work=0;
 const charge=()=>{requireThat(++work<=limit,"FACTORY_STOCHASTIC_WORK","exact factory transition work bound exceeded");};
 const weights=new Map<number,{weights:bigint[];denominator:bigint}>();
 function binomial(n:number){
  const found=weights.get(n);if(found)return found;
  const w=[1n];
  for(let j=0;j<n;j++){
   charge();w.push(0n);
   for(let i=w.length-1;i>=0;i--){charge();w[i]=w[i]!*f+(i===0?0n:w[i-1]!*p);}
  }
  const d=q**BigInt(n);
  requireThat(w.reduce((a,b)=>a+b,0n)===d,"FACTORY_STOCHASTIC_MASS","attempt distribution did not conserve probability");
  const result={weights:w,denominator:d};weights.set(n,result);return result;
 }
 interface State {next:number;stall:number;inventory:number;mass:bigint;}
 let active=new Map<string,State>([["0:0:"+o.initialInventory,{next:0,stall:0,inventory:o.initialInventory,mass:1n}]]);
 let denominator=1n,completed=0n,completionMoment=0n,peakStates=1;
 const distribution:Array<{completionTimeNs:number;probability:ReturnType<typeof reducedRatio>}>=[];
 for(let t=0;t<=horizon;t++){
  charge();
  const attempts=phases.reduce((n,a)=>n+(t>=a&&(t-a)%period===0?1:0),0);
  const b=binomial(attempts);
  denominator*=b.denominator;completed*=b.denominator;completionMoment*=b.denominator;
  const successor=new Map<string,State>();let finishedNow=0n;
  for(const state of active.values())for(let k=0;k<b.weights.length;k++){
   charge();const mass=state.mass*b.weights[k]!;if(mass===0n)continue;
   let next=state.next,stall=state.stall,inventory=Math.min(o.bufferCapacity,state.inventory+k);
   // At a clock edge production precedes all consumption. Pending demand
   // has its original arrival plus previous stalls; only the newly served
   // demand introduces its own delay into subsequent instructions.
   while(next<demands.length){
    charge();const d=demands[next]!;
    if(d.tick>t-stall||inventory<d.states)break;
    stall=t-d.tick;inventory-=d.states;next++;
   }
   if(next===demands.length){finishedNow+=mass;continue;}
   const key=next+":"+stall+":"+inventory,known=successor.get(key);
   if(known)known.mass+=mass;else{
    requireThat(successor.size<stateLimit,"FACTORY_STOCHASTIC_STATES","exact factory active-state bound exceeded");
    successor.set(key,{next,stall,inventory,mass});
   }
  }
  completed+=finishedNow;completionMoment+=finishedNow*BigInt(t)*BigInt(o.tickNs);
  if(finishedNow>0n)distribution.push({completionTimeNs:t*o.tickNs,probability:reducedRatio(finishedNow,denominator)});
  requireThat(completed+[...successor.values()].reduce((n,s)=>n+s.mass,0n)===denominator,
   "FACTORY_STOCHASTIC_MASS","finite deadline state transition lost probability");
  active=successor;peakStates=Math.max(peakStates,active.size);
  if(active.size===0)break;
 }
 const unfinished=denominator-completed;
 return {deadlineNs:o.deadlineNs,attemptCountThroughDeadline:attemptCount,work,peakActiveStates:peakStates,stateLimit,
  completionProbability:reducedRatio(completed,denominator),noncompletionProbability:reducedRatio(unfinished,denominator),
  completionTimeDistribution:distribution,
  conditionalMeanCompletionNs:completed===0n?null:reducedRatio(completionMoment,completed),
  censoredMeanTimeNs:reducedRatio(completionMoment+unfinished*BigInt(o.deadlineNs),denominator),
  probabilityMassConserved:true as const,independentFixedDurationAttemptsOnly:true as const,
  unboundedMeanCompletionCertified:false as const,logicalFidelityCertified:false as const,hardwareAdvantageClaimAllowed:false as const};
}

export interface IndependentFactoryCandidate {
 readonly id:string;
 readonly periodNs:number;
 readonly firstReadyNs:readonly number[];
 readonly bufferCapacity:number;
 readonly successNumerator:number;
 readonly successDenominator:number;
 readonly physicalQubitsPerFactory:number;
 readonly physicalQubitsPerBufferedState:number;
 readonly epsilonPerDeliveredT:number;
}
export interface IndependentFactoryBankInput {
 readonly candidates:readonly IndependentFactoryCandidate[];
 readonly initialInventory:number;
 readonly demands:readonly TFactoryDemandEvent[];
 readonly tickNs:number;
 readonly deadlineNs:number;
 readonly requiredOnTimeNumerator:number;
 readonly requiredOnTimeDenominator:number;
 readonly maxDeclaredDistillationError:number;
 readonly maxTotalWork?:number;
}
type Ratio=ReturnType<typeof reducedRatio>;
const compareRatio=(a:Ratio,b:Ratio)=>{
 const x=BigInt(a.numerator)*BigInt(b.denominator),y=BigInt(b.numerator)*BigInt(a.denominator);
 return x<y?-1:x>y?1:0;
};
/** Finite, common-deadline candidate bank: minimize declared footprint only
 * after the exact on-time probability and separate delivered-state error
 * budget pass. Never rank by conditional mean alone (selection on success). */
export function chooseIndependentFactoryBank(o:IndependentFactoryBankInput){
 const limit=o.maxTotalWork??2_000_000;
 requireThat(o.candidates.length>=1&&o.candidates.length<=64&&count(limit,1,2_000_000)&&
  count(o.requiredOnTimeDenominator,1,1_000_000)&&count(o.requiredOnTimeNumerator,1,o.requiredOnTimeDenominator)&&
  Number.isFinite(o.maxDeclaredDistillationError)&&o.maxDeclaredDistillationError>=0&&o.maxDeclaredDistillationError<=1,
  "FACTORY_STOCHASTIC_BANK","invalid bounded common risk and candidate context");
 const floor=reducedRatio(BigInt(o.requiredOnTimeNumerator),BigInt(o.requiredOnTimeDenominator));
 const seen=new Set<string>();let work=0;
 const rows=o.candidates.map(c=>{
  requireThat(typeof c.id==="string"&&c.id.trim().length>0&&!seen.has(c.id)&&count(c.physicalQubitsPerFactory,1)&&
   count(c.physicalQubitsPerBufferedState,1)&&Number.isFinite(c.epsilonPerDeliveredT)&&c.epsilonPerDeliveredT>=0&&c.epsilonPerDeliveredT<=1,
   "FACTORY_STOCHASTIC_BANK","invalid or duplicate stochastic factory candidate");
  seen.add(c.id);
  requireThat(work<limit,"FACTORY_STOCHASTIC_WORK","common candidate bank work bound exhausted");
  const result=exactIndependentFactoryDeadline({periodNs:c.periodNs,firstReadyNs:c.firstReadyNs,bufferCapacity:c.bufferCapacity,
   successNumerator:c.successNumerator,successDenominator:c.successDenominator,initialInventory:o.initialInventory,
   demands:o.demands,tickNs:o.tickNs,deadlineNs:o.deadlineNs,maxWork:limit-work});
  work+=result.work;
  const demandCount=o.demands.reduce((s,d)=>s+BigInt(d.states),0n);
  const error=demandCount*binary64Units(c.epsilonPerDeliveredT);
  const meetsError=error<=binary64Units(o.maxDeclaredDistillationError);
  const meetsDeadlineProbability=compareRatio(result.completionProbability,floor)>=0;
  const physicalQubits=BigInt(c.firstReadyNs.length)*BigInt(c.physicalQubitsPerFactory)+BigInt(c.bufferCapacity)*BigInt(c.physicalQubitsPerBufferedState);
  return {id:c.id,physicalQubits:physicalQubits.toString(),declaredDistillationUnionBound:reducedRatio(error,DYADIC_SCALE),
   meetsError,meetsDeadlineProbability,admitted:meetsError&&meetsDeadlineProbability,deadlineLaw:result};
 });
 const sorted=rows.filter(x=>x.admitted).sort((a,b)=>{
  const qa=BigInt(a.physicalQubits),qb=BigInt(b.physicalQubits);
  return qa<qb?-1:qa>qb?1:compareRatio(b.deadlineLaw.completionProbability,a.deadlineLaw.completionProbability)||(a.id<b.id?-1:a.id>b.id?1:0);
 });
 const validErrorRows=rows.filter(x=>x.meetsError);
 const pareto=validErrorRows.filter(a=>!validErrorRows.some(b=>{
  const qa=BigInt(a.physicalQubits),qb=BigInt(b.physicalQubits),p=compareRatio(b.deadlineLaw.completionProbability,a.deadlineLaw.completionProbability);
  return qb<=qa&&p>=0&&(qb<qa||p>0);
 })).map(x=>x.id);
 return {deadlineNs:o.deadlineNs,requiredOnTimeProbability:floor,candidates:rows,paretoIds:pareto,selectedId:sorted[0]?.id??null,work,
  commonDemandAndRiskContext:true as const,finiteBankOnly:true as const,initialInventoryPreparationCostIncluded:false as const,
  deliveredFidelityAssumptionVerified:false as const,hardwareAdvantageClaimAllowed:false as const};
}
