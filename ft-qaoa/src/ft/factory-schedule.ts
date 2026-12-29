import type { DeepQaoaEstimate } from "./estimate.js";
import { requireThat } from "../core/errors.js";
import {binary64Units,reducedRatio,DYADIC_SCALE,ceilNonnegativeRatio} from "../core/dyadic.js";
export interface TFactoryDemandEvent {readonly id:string;readonly nominalTimeNs:number;readonly states:number;}
export interface TFactoryScheduleInput {
  readonly periodNs:number;
  /** Each deterministic factory's first output in [1,periodNs]. */
  readonly firstReadyNs:readonly number[];
  readonly bufferCapacity:number;
  readonly initialInventory:number;
  readonly demands:readonly TFactoryDemandEvent[];
  readonly deadlineNs?:number;
  readonly maxWork?:number;
}
const isCount=(x:number,min=0)=>Number.isSafeInteger(x)&&x>=min;
const min=(a:bigint,b:bigint)=>a<b?a:b;
const ceil=(n:bigint,d:bigint)=>(n+d-1n)/d;
/** Exact deterministic finite supply baseline. Each scheduled consumption is
 * atomic, and an earlier stall shifts every subsequent nominal instruction.
 * Factories always produce on their declared clock; overflow is discarded.
 * This does not model distillation failures, patch routing or storage noise. */
export function scheduleTFactorySupply(o:TFactoryScheduleInput){
 const workLimit=o.maxWork??5_000_000;
 requireThat(isCount(o.periodNs,1)&&isCount(o.bufferCapacity)&&isCount(o.initialInventory)&&
   o.initialInventory<=o.bufferCapacity&&o.firstReadyNs.length<=128&&o.demands.length>=1&&o.demands.length<=100000&&
   isCount(workLimit,1)&&workLimit<=5_000_000&&
   (o.deadlineNs===undefined||isCount(o.deadlineNs)),
   "FACTORY_SCHEDULE_INVALID","invalid bounded factory schedule context");
 requireThat(o.firstReadyNs.every(t=>isCount(t,1)&&t<=o.periodNs),"FACTORY_PHASE_INVALID","factory first output must be within one period");
 const seen=new Set<string>();let previous=0;
 for(const e of o.demands){
  requireThat(typeof e.id==="string"&&e.id.trim().length>0&&!seen.has(e.id)&&isCount(e.nominalTimeNs)&&e.nominalTimeNs>=previous&&isCount(e.states,1),
   "FACTORY_DEMAND_INVALID","factory demands must have unique IDs, positive states, and nondecreasing nominal times");
  seen.add(e.id);previous=e.nominalTimeNs;
 }
 const period=BigInt(o.periodNs),phases=o.firstReadyNs.map(BigInt),capacity=BigInt(o.bufferCapacity),initial=BigInt(o.initialInventory);
 let work=0,inventory=initial,totalProduced=0n,wasted=0n,consumed=0n,stall=0n,last=0n;
 const tick=(units:number)=>{
  requireThat(units<=workLimit-work,"FACTORY_WORK_EXCEEDED","factory supply scheduling work bound exceeded");
  work+=units;
 };
 function producedBy(t:bigint){
  tick(phases.length+1);
  return phases.reduce((sum,p)=>sum+(t<p?0n:(t-p)/period+1n),0n);
 }
 const nominalEnd=BigInt(o.demands[o.demands.length-1]!.nominalTimeNs);
 const nominalProduction=producedBy(nominalEnd);
 const requestedTotal=o.demands.reduce((s,d)=>s+BigInt(d.states),0n);
 const ledger:Array<{id:string;nominalTimeNs:string;arrivalWithPriorStallsNs:string;servedTimeNs:string;newProduction:string;discarded:string;inventoryBeforeDemand:string;consumed:string;inventoryAfterDemand:string;additionalStallNs:string}>=[];
 let blocked:{id:string;reason:"batch-exceeds-buffer"|"no-factory-supply"}|null=null;
 function advance(t:bigint){
  const production=producedBy(t),added=production-totalProduced;
  requireThat(added>=0n&&t>=last,"FACTORY_CAUSALITY","nonmonotone factory production");
  const before=inventory+added,kept=min(before,capacity),discarded=before-kept;
  inventory=kept;totalProduced=production;wasted+=discarded;last=t;
  return {added,discarded};
 }
 for(const event of o.demands){
  tick(1);
  const need=BigInt(event.states),nominal=BigInt(event.nominalTimeNs),arrival=nominal+stall;
  if(need>capacity){blocked={id:event.id,reason:"batch-exceeds-buffer"};break;}
  const first=advance(arrival);
  let newProduction=first.added,discarded=first.discarded;
  if(inventory<need){
   if(!phases.length){blocked={id:event.id,reason:"no-factory-supply"};break;}
   const deficit=need-inventory,target=totalProduced+deficit;
   let low=arrival+1n,high=arrival+(ceil(deficit,BigInt(phases.length))+1n)*period;
   // Each whole period supplies one state per factory regardless of phases.
   requireThat(producedBy(high)>=target,"FACTORY_CAUSALITY","factory ready bound did not bracket demand");
   while(low<high){const mid=(low+high)/2n;if(producedBy(mid)>=target)high=mid;else low=mid+1n;}
   const next=advance(low);newProduction+=next.added;discarded+=next.discarded;
  }
  requireThat(inventory>=need,"FACTORY_CAUSALITY","factory demand was not met by admitted inventory");
  const before=inventory,delay=last-arrival;
  stall+=delay;inventory-=need;consumed+=need;
  ledger.push({id:event.id,nominalTimeNs:nominal.toString(),arrivalWithPriorStallsNs:arrival.toString(),servedTimeNs:last.toString(),
   newProduction:newProduction.toString(),discarded:discarded.toString(),inventoryBeforeDemand:before.toString(),
   consumed:need.toString(),inventoryAfterDemand:inventory.toString(),additionalStallNs:delay.toString()});
 }
 requireThat(initial+totalProduced===inventory+consumed+wasted,"FACTORY_CONSERVATION","factory inventory conservation failed");
 const complete=blocked===null,completion=complete?last:null;
 return {complete,blocked,work,meanSupplyAtNominalEndSufficient:initial+nominalProduction>=requestedTotal,
  nominalEndNs:nominalEnd.toString(),requestedTStates:requestedTotal.toString(),consumedTStates:consumed.toString(),
  totalProducedTStates:totalProduced.toString(),discardedTStates:wasted.toString(),remainingInventory:inventory.toString(),
  totalStallNs:stall.toString(),completionTimeNs:completion?.toString()??null,
  deadlineMet:o.deadlineNs===undefined?null:completion!==null&&completion<=BigInt(o.deadlineNs),
  events:ledger,inventoryConservationVerified:true as const,deterministicIdealFactoriesOnly:true as const,
  magicStateProductionFailuresModeled:false as const,hardwareAdvantageClaimAllowed:false as const};
}

export interface TFactoryProvisionCandidate {
 readonly id:string;
 readonly periodNs:number;
 readonly firstReadyNs:readonly number[];
 readonly bufferCapacity:number;
 readonly physicalQubitsPerFactory:number;
 readonly physicalQubitsPerBufferedState:number;
 /** Declared logical error per delivered T state. */
 readonly epsilonPerT:number;
}
export interface TFactoryProvisionInput {
 readonly candidates:readonly TFactoryProvisionCandidate[];
 readonly demands:readonly TFactoryDemandEvent[];
 readonly initialInventory:number;
 readonly deadlineNs:number;
 readonly targetDistillationError:number;
 readonly maxTotalWork?:number;
}
/** Complete finite candidate-bank comparison. Footprint includes buffer
 * storage; a deadline-feasible resource candidate must also satisfy the
 * same declared union-bound error budget. It is not a global architectural
 * optimum or a stochastic supply claim. */
export function chooseTFactoryProvision(o:TFactoryProvisionInput){
 const workLimit=o.maxTotalWork??5_000_000;
 requireThat(o.candidates.length>=1&&o.candidates.length<=128&&isCount(workLimit,1)&&workLimit<=5_000_000&&
  isCount(o.initialInventory)&&isCount(o.deadlineNs)&&Number.isFinite(o.targetDistillationError)&&o.targetDistillationError>=0&&o.targetDistillationError<=1,
  "FACTORY_BANK_INVALID","invalid bounded factory candidate bank or common error/deadline budget");
 const seen=new Set<string>();let work=0;
 const demandCount=o.demands.reduce((sum,event)=>{
  requireThat(isCount(event.states,1),"FACTORY_DEMAND_INVALID","positive integer T demand required");return sum+BigInt(event.states);
 },0n);
 const targetUnits=binary64Units(o.targetDistillationError);
 const rows=o.candidates.map(c=>{
  requireThat(typeof c.id==="string"&&c.id.trim().length>0&&!seen.has(c.id)&&isCount(c.physicalQubitsPerFactory,1)&&
   isCount(c.physicalQubitsPerBufferedState,1)&&Number.isFinite(c.epsilonPerT)&&c.epsilonPerT>=0&&c.epsilonPerT<=1,
   "FACTORY_BANK_INVALID","invalid or duplicate factory candidate");
  seen.add(c.id);
  requireThat(work<workLimit,"FACTORY_WORK_EXCEEDED","factory candidate bank work bound exhausted");
  const result=scheduleTFactorySupply({periodNs:c.periodNs,firstReadyNs:c.firstReadyNs,bufferCapacity:c.bufferCapacity,
   initialInventory:o.initialInventory,demands:o.demands,deadlineNs:o.deadlineNs,maxWork:workLimit-work});
  work+=result.work;
  const qubits=BigInt(c.firstReadyNs.length)*BigInt(c.physicalQubitsPerFactory)+BigInt(c.bufferCapacity)*BigInt(c.physicalQubitsPerBufferedState);
  const score=demandCount*binary64Units(c.epsilonPerT),meetsError=score<=targetUnits;
  return {id:c.id,factories:c.firstReadyNs.length,bufferCapacity:c.bufferCapacity,physicalQubits:qubits.toString(),
   declaredDistillationUnionBound:reducedRatio(score,DYADIC_SCALE),meetsDeclaredErrorBudget:meetsError,deadlineFeasible:result.deadlineMet===true&&meetsError,
   physicalQubitTimeNs:result.completionTimeNs===null?null:(qubits*BigInt(result.completionTimeNs)).toString(),schedule:result};
 });
 const compare=(a:typeof rows[number],b:typeof rows[number])=>{
  const qa=BigInt(a.physicalQubits),qb=BigInt(b.physicalQubits),ta=BigInt(a.schedule.completionTimeNs!),tb=BigInt(b.schedule.completionTimeNs!);
  return qa<qb?-1:qa>qb?1:ta<tb?-1:ta>tb?1:a.id<b.id?-1:a.id>b.id?1:0;
 };
 const complete=rows.filter(x=>x.schedule.complete&&x.meetsDeclaredErrorBudget);
 const frontier=complete.filter(a=>!complete.some(b=>a!==b&&BigInt(b.physicalQubits)<=BigInt(a.physicalQubits)&&
  BigInt(b.schedule.completionTimeNs!)<=BigInt(a.schedule.completionTimeNs!)&&
  (BigInt(b.physicalQubits)<BigInt(a.physicalQubits)||BigInt(b.schedule.completionTimeNs!)<BigInt(a.schedule.completionTimeNs!)))).sort(compare);
 const selected=complete.filter(x=>x.deadlineFeasible).sort(compare)[0]??null;
 return {candidateCount:rows.length,work,candidates:rows,paretoIds:frontier.map(x=>x.id),selectedId:selected?.id??null,
  sameDemandAndInitialInventory:true as const,initialInventoryPreparationCostIncluded:false as const,
  declaredDistillationErrorBudgetChecked:true as const,finiteBankOnly:true as const,hardwareAdvantageClaimAllowed:false as const};
}

/** Construct a conservative, explicitly declared demand trace from the
 * estimator's serial logical-operation timing. All T states for one
 * synthesized rotation are demanded at its start; this is not an extracted
 * gate-by-gate consumption schedule. Large circuits expose a prefix only. */
export function serialRotationFactoryDemand(
 estimate:Pick<DeepQaoaEstimate,"logicalOpsTotal"|"syndromeRoundsPerOp"|"syndromeRoundsTotal"|"wallTimeUs"|"tGatesTotal">,
 cycleTimeUs:number,maxEvents=100000,
) {
 requireThat(isCount(estimate.logicalOpsTotal,1)&&isCount(estimate.tGatesTotal)&&isCount(estimate.syndromeRoundsPerOp,1)&&
  isCount(estimate.syndromeRoundsTotal,1)&&isCount(maxEvents,1)&&maxEvents<=100000&&
  Number.isFinite(cycleTimeUs)&&cycleTimeUs>0&&
  BigInt(estimate.logicalOpsTotal)*BigInt(estimate.syndromeRoundsPerOp)===BigInt(estimate.syndromeRoundsTotal)&&
  Object.is(estimate.syndromeRoundsTotal*cycleTimeUs,estimate.wallTimeUs)&&
  estimate.tGatesTotal%estimate.logicalOpsTotal===0,
  "FACTORY_TRACE_CONTEXT","serial resource/demand context is inconsistent");
 const perRotation=estimate.tGatesTotal/estimate.logicalOpsTotal;
 const operationPeriod=ceilNonnegativeRatio(BigInt(estimate.syndromeRoundsPerOp)*binary64Units(cycleTimeUs)*1000n,DYADIC_SCALE);
 requireThat(operationPeriod>0n&&operationPeriod<=BigInt(Number.MAX_SAFE_INTEGER),"FACTORY_TRACE_CONTEXT","integer operation period exceeds supported range");
 const count=perRotation===0?0:Math.min(maxEvents,estimate.logicalOpsTotal);
 requireThat(BigInt(count)*operationPeriod<=BigInt(Number.MAX_SAFE_INTEGER),"FACTORY_TRACE_CONTEXT","serial demand horizon exceeds safe integer nanoseconds");
 const demands=Array.from({length:count},(_,i)=>({id:"rotation-"+i,nominalTimeNs:Number(BigInt(i)*operationPeriod),states:perRotation}));
 return {demands,operationPeriodNs:Number(operationPeriod),statesPerRotation:perRotation,
  rotationsInDemandTrace:count,totalLogicalRotations:estimate.logicalOpsTotal,
  completeCircuitDemand:perRotation===0||count===estimate.logicalOpsTotal,
  nominalPrefixCompletionNs:(BigInt(count)*operationPeriod).toString(),
  nominalSerialCircuitCompletionNs:(BigInt(estimate.logicalOpsTotal)*operationPeriod).toString(),
  declaredAtomicRotationStartDemand:true as const,actualGateLevelConsumptionCertified:false as const};
}
