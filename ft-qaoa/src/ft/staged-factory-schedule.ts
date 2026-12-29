import {requireThat} from "../core/errors.js";
import {reducedRatio,binary64Units,DYADIC_SCALE} from "../core/dyadic.js";
import type {TFactoryDemandEvent} from "./factory-schedule.js";

export interface StagedFactoryDeadlineInput{
 readonly stages:ReadonlyArray<{id:string;durationNs:number;successNumerator:number;successDenominator:number}>;
 /** Start offsets for homogeneous independent units; each first completes stage 0. */
 readonly firstStartNs:readonly number[];
 readonly tickNs:number;
 readonly deadlineNs:number;
 readonly bufferCapacity:number;
 readonly initialInventory:number;
 readonly demands:readonly TFactoryDemandEvent[];
 readonly maxWork?:number;
 readonly maxActiveStates?:number;
}
const integer=(n:number,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const gcd=(a:bigint,b:bigint):bigint=>{while(b!==0n)[a,b]=[b,a%b];return a;};

/** Finite exact reference for stage checks with immediate restart on failure
 * (Price and Payoff, arXiv:2605.07983v1, Sec III-B). All declared stage
 * outcomes are independent conditional on reaching the stage. Outputs are
 * counted only after the last success; storage and demand are finite. */
export function exactStagedFactoryDeadline(o:StagedFactoryDeadlineInput){
 const limit=o.maxWork??2_000_000,stateLimit=o.maxActiveStates??32768;
 requireThat(integer(o.tickNs,1)&&integer(o.deadlineNs)&&o.deadlineNs%o.tickNs===0&&integer(o.deadlineNs/o.tickNs,0,4096)&&
  o.stages.length>=1&&o.stages.length<=8&&o.firstStartNs.length<=8&&integer(o.bufferCapacity,0,4096)&&
  integer(o.initialInventory,0,o.bufferCapacity)&&o.demands.length>=1&&o.demands.length<=4096&&integer(limit,1,2_000_000)&&integer(stateLimit,1,32768),
  "STAGED_FACTORY_CONTEXT","invalid bounded staged factory context");
 let q=1n;const stageIds=new Set<string>();
 const definitions=o.stages.map(s=>{
  requireThat(typeof s.id==="string"&&s.id.trim().length>0&&!stageIds.has(s.id)&&integer(s.durationNs,1)&&s.durationNs%o.tickNs===0&&
   integer(s.durationNs/o.tickNs,1,4096)&&integer(s.successDenominator,1,1_000_000)&&integer(s.successNumerator,0,s.successDenominator),
   "STAGED_FACTORY_STAGE","invalid stage success or duration");
  stageIds.add(s.id);
  const p=BigInt(s.successNumerator),d=BigInt(s.successDenominator),g=gcd(p,d);
  q=q/gcd(q,d/g)*(d/g);
  return {duration:s.durationNs/o.tickNs,p:p/g,q:d/g};
 });
 const horizon=o.deadlineNs/o.tickNs,stages=definitions.map(s=>({duration:s.duration,p:s.p*(q/s.q)}));
 requireThat(q===1n||Math.max(stages.length,(horizon+1)*o.firstStartNs.length)*q.toString(2).length<=16384,
  "STAGED_FACTORY_BITS","staged probability denominator bit budget exceeded");
 requireThat(o.firstStartNs.every(t=>integer(t)&&t%o.tickNs===0&&integer(t/o.tickNs,0,4096)),
  "STAGED_FACTORY_OFFSET","invalid aligned factory start offset");
 let nominal=0;const demandIds=new Set<string>();
 const demands=o.demands.map(d=>{
  requireThat(typeof d.id==="string"&&d.id.trim().length>0&&!demandIds.has(d.id)&&integer(d.nominalTimeNs,nominal)&&
   d.nominalTimeNs%o.tickNs===0&&integer(d.states,1),"STAGED_FACTORY_DEMAND","invalid atomic demand");
  demandIds.add(d.id);nominal=d.nominalTimeNs;return {tick:d.nominalTimeNs/o.tickNs,states:d.states};
 });
 // A single regenerative attempt reaches stage j with product of earlier
 // success probabilities. E[time to accepted output]=E[attempt time]/P(success).
 let reach=1n,reachDen=1n,attemptMoment=0n;
 const attemptDen=q**BigInt(stages.length);
 for(const s of stages){
  attemptMoment+=BigInt(s.duration)*BigInt(o.tickNs)*reach*(attemptDen/reachDen);
  reach*=s.p;reachDen*=q;
 }
 const singleUnitSuccess=reducedRatio(reach,attemptDen);
 const singleUnitMean=reach===0n?null:reducedRatio(attemptMoment,reach);
 interface Unit{stage:number;ready:number;}
 interface State{units:Unit[];next:number;stall:number;stock:number;mass:bigint;}
 const canonical=(units:Unit[])=>units.sort((a,b)=>a.ready-b.ready||a.stage-b.stage);
 const unitKey=(units:readonly Unit[])=>units.map(u=>u.stage+":"+u.ready).join(",");
 const first=canonical(o.firstStartNs.map(t=>({stage:0,ready:t/o.tickNs+stages[0]!.duration})));
 const stateKey=(units:readonly Unit[],next:number,stall:number,stock:number)=>unitKey(units)+"|"+next+":"+stall+":"+stock;
 let active=new Map<string,State>([[stateKey(first,0,0,o.initialInventory),{units:first,next:0,stall:0,stock:o.initialInventory,mass:1n}]]);
 let work=0,denominator=1n,completed=0n,moment=0n,peak=1;
 const charge=()=>{requireThat(++work<=limit,"STAGED_FACTORY_WORK","staged transition work budget exceeded");};
 const perTick=q**BigInt(first.length);
 const distribution:Array<{completionTimeNs:number;probability:ReturnType<typeof reducedRatio>}>=[];
 for(let t=0;t<=horizon;t++){
  charge();
  denominator*=perTick;completed*=perTick;moment*=perTick;
  const nextStates=new Map<string,State>();let justCompleted=0n;
  for(const state of active.values()){
   // Each unit's transition has denominator q at each tick, including an
   // idle/non-due unit. This gives a common exact denominator across paths
   // with different numbers of early-aborted stages.
   const units:Unit[]=[];
   function walk(index:number,weight:bigint,outputs:number):void{
    charge();
    if(weight===0n)return;
    if(index<state.units.length){
     const u=state.units[index]!;
     if(u.ready!==t){
      requireThat(u.ready>t,"STAGED_FACTORY_CAUSALITY","factory stage missed a completion");
      units.push(u);walk(index+1,weight*q,outputs);units.pop();return;
     }
     const s=stages[u.stage]!;
     if(s.p>0n){
      const last=u.stage===stages.length-1,next=last?0:u.stage+1;
      units.push({stage:next,ready:t+stages[next]!.duration});walk(index+1,weight*s.p,outputs+(last?1:0));units.pop();
     }
     if(s.p<q){
      units.push({stage:0,ready:t+stages[0]!.duration});walk(index+1,weight*(q-s.p),outputs);units.pop();
     }
     return;
    }
    let stock=Math.min(o.bufferCapacity,state.stock+outputs),next=state.next,stall=state.stall;
    while(next<demands.length){
     charge();const d=demands[next]!;
     if(d.tick>t-stall||d.states>stock)break;
     stock-=d.states;stall=t-d.tick;next++;
    }
    const mass=state.mass*weight;
    if(next===demands.length){justCompleted+=mass;return;}
    const sorted=canonical([...units]),key=stateKey(sorted,next,stall,stock),previous=nextStates.get(key);
    if(previous)previous.mass+=mass;else{
     requireThat(nextStates.size<stateLimit,"STAGED_FACTORY_STATES","staged active-state bound exceeded");
     nextStates.set(key,{units:sorted,next,stall,stock,mass});
    }
   }
   walk(0,1n,0);
  }
  completed+=justCompleted;moment+=justCompleted*BigInt(t)*BigInt(o.tickNs);
  if(justCompleted>0n)distribution.push({completionTimeNs:t*o.tickNs,probability:reducedRatio(justCompleted,denominator)});
  requireThat(completed+[...nextStates.values()].reduce((a,b)=>a+b.mass,0n)===denominator,
   "STAGED_FACTORY_MASS","staged factory state law lost probability");
  active=nextStates;peak=Math.max(peak,active.size);
  if(active.size===0)break;
 }
 const remainder=denominator-completed;
 return {deadlineNs:o.deadlineNs,work,peakActiveStates:peak,stateLimit,singleUnitAttemptSuccessProbability:singleUnitSuccess,
  singleUnitMeanTimeToAcceptedOutputNs:singleUnitMean,probabilityMassConserved:true as const,
  completionProbability:reducedRatio(completed,denominator),noncompletionProbability:reducedRatio(remainder,denominator),
  completionTimeDistribution:distribution,conditionalMeanCompletionNs:completed===0n?null:reducedRatio(moment,completed),
  censoredMeanTimeNs:reducedRatio(moment+remainder*BigInt(o.deadlineNs),denominator),
  homogeneousIndependentConditionalStagesOnly:true as const,physicalFidelityOrYieldVerified:false as const,hardwareAdvantageClaimAllowed:false as const};
}

export interface StagedFactoryBankInput{
 readonly candidates:ReadonlyArray<{
  readonly id:string;
  readonly stages:StagedFactoryDeadlineInput["stages"];
  readonly firstStartNs:readonly number[];
  readonly bufferCapacity:number;
  /** Fixed reserved maximum unit footprint, not dynamically reclaimed patches. */
  readonly reservedPhysicalQubitsPerUnit:number;
  readonly physicalQubitsPerStoredT:number;
  readonly epsilonPerDeliveredT:number;
 }>;
 readonly demands:readonly TFactoryDemandEvent[];
 readonly initialInventory:number;
 readonly tickNs:number;
 readonly deadlineNs:number;
 readonly requiredOnTimeNumerator:number;
 readonly requiredOnTimeDenominator:number;
 readonly maxDeclaredDistillationError:number;
 readonly maxTotalWork?:number;
}
const compare=(a:ReturnType<typeof reducedRatio>,b:ReturnType<typeof reducedRatio>)=>{
 const x=BigInt(a.numerator)*BigInt(b.denominator),y=BigInt(b.numerator)*BigInt(a.denominator);return x<y?-1:x>y?1:0;
};
/** Match the exact demand, deadline, minimum on-time probability and declared
 * delivered-state error across a finite bank of different restart protocols.
 * Compare fixed reserved footprint; no dynamic layout or yield calibration. */
export function chooseStagedFactoryBank(o:StagedFactoryBankInput){
 const limit=o.maxTotalWork??2_000_000;
 requireThat(o.candidates.length>=1&&o.candidates.length<=32&&integer(limit,1,2_000_000)&&
  integer(o.requiredOnTimeDenominator,1,1_000_000)&&integer(o.requiredOnTimeNumerator,1,o.requiredOnTimeDenominator)&&
  Number.isFinite(o.maxDeclaredDistillationError)&&o.maxDeclaredDistillationError>=0&&o.maxDeclaredDistillationError<=1,
  "STAGED_FACTORY_BANK","invalid staged factory bank chance or error context");
 const required=reducedRatio(BigInt(o.requiredOnTimeNumerator),BigInt(o.requiredOnTimeDenominator)),seen=new Set<string>();
 let work=0;
 const rows=o.candidates.map(c=>{
  requireThat(typeof c.id==="string"&&c.id.trim().length>0&&!seen.has(c.id)&&integer(c.reservedPhysicalQubitsPerUnit,1)&&
   integer(c.physicalQubitsPerStoredT,1)&&Number.isFinite(c.epsilonPerDeliveredT)&&c.epsilonPerDeliveredT>=0&&c.epsilonPerDeliveredT<=1,
   "STAGED_FACTORY_BANK","invalid or duplicate staged resource candidate");
  seen.add(c.id);
  requireThat(work<limit,"STAGED_FACTORY_WORK","staged factory bank work budget exhausted");
  const law=exactStagedFactoryDeadline({stages:c.stages,firstStartNs:c.firstStartNs,bufferCapacity:c.bufferCapacity,
   tickNs:o.tickNs,deadlineNs:o.deadlineNs,demands:o.demands,initialInventory:o.initialInventory,maxWork:limit-work});
  work+=law.work;
  const demandCount=o.demands.reduce((s,d)=>s+BigInt(d.states),0n),error=demandCount*binary64Units(c.epsilonPerDeliveredT);
  const meetsError=error<=binary64Units(o.maxDeclaredDistillationError),meetsDeadlineRisk=compare(law.completionProbability,required)>=0;
  const footprint=BigInt(c.firstStartNs.length)*BigInt(c.reservedPhysicalQubitsPerUnit)+BigInt(c.bufferCapacity)*BigInt(c.physicalQubitsPerStoredT);
  return {id:c.id,reservedPhysicalQubits:footprint.toString(),meetsError,meetsDeadlineRisk,admitted:meetsError&&meetsDeadlineRisk,
   declaredDistillationUnionBound:reducedRatio(error,DYADIC_SCALE),deadlineLaw:law};
 });
 const admitted=rows.filter(x=>x.admitted).sort((a,b)=>{
  const x=BigInt(a.reservedPhysicalQubits),y=BigInt(b.reservedPhysicalQubits);
  return x<y?-1:x>y?1:compare(b.deadlineLaw.completionProbability,a.deadlineLaw.completionProbability)||(a.id<b.id?-1:a.id>b.id?1:0);
 });
 return {work,candidates:rows,selectedId:admitted[0]?.id??null,requiredOnTimeProbability:required,
  commonDemandDeadlineAndRisk:true as const,finiteBankOnly:true as const,initialInventoryPreparationCostIncluded:false as const,
  physicalFidelityOrYieldVerified:false as const,hardwareAdvantageClaimAllowed:false as const};
}
