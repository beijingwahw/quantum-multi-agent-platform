/**
 * Exact routing-support census. A bucket brigade's per-basis-path depth is n,
 * but a coherent superposition occupies every prefix in its support.
 * The number of distinct stationary nodes is not the number of walkers.
 * Resource distinctions follow De Riso et al., arXiv:2609.40020v1,
 * Secs VII–IX; this census is a combinatorial support model, not a noise channel.
 */
import { reject } from "../core/errors.js";

export type AddressSupport = {readonly kind:"dense"} |
  {readonly kind:"sparse";readonly addresses:readonly bigint[];readonly maxPrefixWork:number};

export interface RouteSupportCensus {
  readonly addressBits:number;
  readonly addresses:bigint;
  readonly occupiedByDepth:readonly bigint[];
  readonly distinctRoutingNodes:bigint;
  readonly perAddressPathNodes:number;
  readonly installedRoutingNodes:bigint;
}

export function routeSupportCensus(n:number,support:AddressSupport):RouteSupportCensus {
  if(!Number.isSafeInteger(n)||n<1||n>128)reject("QRAM_ARG_RANGE","support address bits in [1,128]");
  const capacity=1n<<BigInt(n);
  let occupied:bigint[], addresses:bigint;
  if(support.kind==="dense"){
    addresses=capacity;
    occupied=Array.from({length:n},(_,d)=>1n<<BigInt(d));
  }else{
    if(!Number.isSafeInteger(support.maxPrefixWork)||support.maxPrefixWork<1||
       support.addresses.length===0||support.addresses.length>Math.floor(support.maxPrefixWork/n))
      reject("QRAM_SUPPORT_BUDGET","sparse prefix census budget exceeded or empty support");
    const sorted=[...support.addresses].sort((a,b)=>a<b?-1:a>b?1:0);
    if(sorted.some((v,i)=>v<0n||v>=capacity||(i>0&&v===sorted[i-1])))
      reject("QRAM_ADDRESS_RANGE","unique sparse addresses within declared register");
    addresses=BigInt(sorted.length);
    occupied=Array.from({length:n},(_,d)=>{
      let previous:bigint|undefined,count=0n;
      for(const a of sorted){
        const prefix=a>>BigInt(n-d);
        if(prefix!==previous){count++;previous=prefix;}
      }
      return count;
    });
  }
  return {addressBits:n,addresses,occupiedByDepth:occupied,distinctRoutingNodes:occupied.reduce((a,b)=>a+b,0n),
    perAddressPathNodes:n,installedRoutingNodes:capacity-1n};
}

/** Rigorous distinction under a DECLARED independent flagged-node model.
 * "Any occupied prefix flagged" is a different event from "random measured
 * address path flagged". Neither is automatically entanglement infidelity.
 */
export function independentFlaggedSupport(n:number,support:AddressSupport,p:number):{
  readonly anyOccupiedPrefixFlagged:number;
  readonly randomAddressPathFlagged:number;
}{
  if(!Number.isFinite(p)||p<0||p>1)reject("QRAM_P_RANGE","node flag p in [0,1]");
  const census=routeSupportCensus(n,support);
  const failure=(k:number):number=>p===0?0:p===1?1:-Math.expm1(k*Math.log1p(-p));
  return {anyOccupiedPrefixFlagged:failure(Number(census.distinctRoutingNodes)),
    randomAddressPathFlagged:failure(census.perAddressPathNodes)};
}

export type WalkerVariant="dual-rail-long"|"dual-rail-short"|"qudit-short";
export interface WalkerResourceRow {
  readonly variant:WalkerVariant;
  readonly evidence:"analytical-architecture-model";
  readonly carriers:bigint;
  readonly carrierDimension:2|4;
  readonly stationaryTrees:1|2;
  readonly stationaryRoutingGates:bigint;
  readonly occupiedRoutingGateCountUpper:bigint;
  readonly occupiedTreePrefixes:bigint;
  readonly pathExtentPerTree:bigint;
  readonly paperDepth:bigint;
  readonly memoryCells:bigint;
  readonly memoryBits:bigint;
}

/**
 * Exact integer formulas from VII.1.4, VII.2.4, VIII.2 and Table I of
 * arXiv:2609.40020v1; use the specified carrier-count convention (including
 * the long-range dual-rail flag walker). Two trees do not imply twice the
 * data capacity. No measured operation durations, noise or memory-load
 * cost are inferred, and paperDepth retains the paper's step convention.
 */
export function walkerResourceLedger(variant:WalkerVariant,n:number,m:number,support:AddressSupport):WalkerResourceRow{
  const census=routeSupportCensus(n,support);
  if(!Number.isSafeInteger(m)||m<1)reject("QRAM_ARG_RANGE","positive integer message width");
  if(!(["dual-rail-long","dual-rail-short","qudit-short"] as readonly string[]).includes(variant))
    reject("QRAM_ARG_RANGE","unknown walker architecture");
  const a=BigInt(n),b=BigInt(m), memoryCells=1n<<a, gates=census.installedRoutingNodes;
  const common={variant,evidence:"analytical-architecture-model" as const,occupiedTreePrefixes:census.distinctRoutingNodes,memoryCells,memoryBits:memoryCells*b};
  if(variant==="dual-rail-long") return {...common,carriers:a+b+1n,carrierDimension:2,stationaryTrees:2,
    stationaryRoutingGates:4n*gates,occupiedRoutingGateCountUpper:4n*census.distinctRoutingNodes,
    pathExtentPerTree:(a*a+2n*a*b-a)/2n,paperDepth:(a*a+2n*a*b+a+2n*b)/2n};
  if(variant==="dual-rail-short")return {...common,carriers:3n*(a+b),carrierDimension:2,stationaryTrees:2,
    stationaryRoutingGates:6n*gates,occupiedRoutingGateCountUpper:6n*census.distinctRoutingNodes,
    pathExtentPerTree:4n*a,paperDepth:13n*a+7n*b};
  return {...common,carriers:a+b,carrierDimension:4,stationaryTrees:1,
    stationaryRoutingGates:3n*gates,occupiedRoutingGateCountUpper:3n*census.distinctRoutingNodes,
    pathExtentPerTree:2n*a,paperDepth:5n*a+2n*b};
}
