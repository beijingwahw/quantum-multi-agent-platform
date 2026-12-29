/**
 * Matched accuracy/confidence and preparation ledger for amplitude-encoded
 * readout (Bezděk–Köppl–Wohlmuth, arXiv:2612.35380v1, Sec 2.2–2.4, Eq 13,
 * 16–19; BHMT quant-ph/0005055 Thm 12).
 * This is an ideal, conservative sufficient budget, not an optimized
 * runtime claim. Exact rational arithmetic avoids rounding a confidence
 * or a resource count in the unsafe direction.
 */
import { reject } from "../core/errors.js";

export interface PositiveFraction {readonly numerator:bigint;readonly denominator:bigint}
export interface MatchedReadoutInput {
  readonly addressBits:number;
  readonly epsilon:PositiveFraction;
  readonly delta:PositiveFraction;
  readonly maxPhaseBits:number;
  readonly maxRepetitions:number;
  readonly maxCoherentGroverCalls:bigint;
}
export interface MatchedReadoutPlan {
  readonly phaseBits:number;
  readonly resolution:bigint;
  readonly repetitions:number;
  readonly medianFailureUpper:PositiveFraction;
  readonly absoluteErrorUpper:PositiveFraction;
  readonly controlledGroverCallsPerRun:bigint;
  readonly statePreparations:bigint;
  readonly inverseStatePreparations:bigint;
  readonly totalQramCalls:bigint;
  readonly classicalHoeffdingSamples:bigint;
  readonly classicalExactScanReads:bigint;
  readonly classicalChosenReads:bigint;
  readonly classicalStrategy:"exact-scan"|"hoeffding";
  readonly pathTariffPerEstimate:bigint;
  readonly denseSupportTariffPerEstimate:bigint;
  readonly quantumInitialLoadTariff:bigint;
  readonly classicalInitialLoadTariff:bigint;
  readonly pathSustainedPaybackTasks:bigint|null;
  readonly denseSustainedPaybackTasks:bigint|null;
}

const valid=(x:PositiveFraction):boolean=>x.numerator>0n&&x.denominator>x.numerator&&
  x.denominator.toString(2).length<=512;
function ceilDiv(a:bigint,b:bigint):bigint{return (a+b-1n)/b;}
function le(a:PositiveFraction,b:PositiveFraction):boolean{return a.numerator*b.denominator<=b.numerator*a.denominator;}

/** Exact binomial *upper* tail for majority failures at failure p<=19/100. */
export function qaeMedianFailureUpper(repetitions:number):PositiveFraction{
  if(!Number.isSafeInteger(repetitions)||repetitions<1||repetitions>511||repetitions%2!==1)
    reject("QRAM_ARG_RANGE","odd repetitions in [1,511]");
  const r=BigInt(repetitions);
  let result=0n,choose=1n;
  for(let i=0n;i<=r;i++){
    if(i*2n>r)result+=choose*19n**i*81n**(r-i);
    if(i<r)choose=choose*(r-i)/(i+1n);
  }
  return {numerator:result,denominator:100n**r};
}

/** For pi<22/7 and sqrt(a(1-a))<=1/2. */
function uniformQaeErrorUpper(M:bigint):PositiveFraction{
  return {numerator:154n*M+484n,denominator:49n*M*M};
}

/** ln(2/delta) <= (7/10) ceil(log2(2/delta)); exact sufficient bound. */
function classicalSamples(eps:PositiveFraction,delta:PositiveFraction):bigint{
  let power=1n,k=0n;
  while(power*delta.numerator<2n*delta.denominator){power*=2n;k++;}
  return ceilDiv(7n*k*eps.denominator*eps.denominator,20n*eps.numerator*eps.numerator);
}

/** Least nonnegative integer T for which Q(t)<=C(t) for every t>=T. */
function sustainedPayback(loadQ:bigint,loadC:bigint,perQ:bigint,perC:bigint):bigint|null{
  if(perQ>perC)return null;
  if(loadQ<=loadC)return 0n;
  if(perQ===perC)return null;
  return ceilDiv(loadQ-loadC,perC-perQ);
}

export function planMatchedReadout(i:MatchedReadoutInput):MatchedReadoutPlan{
  if(!valid(i.epsilon)||!valid(i.delta)||!Number.isSafeInteger(i.addressBits)||i.addressBits<1||i.addressBits>128||
    !Number.isSafeInteger(i.maxPhaseBits)||i.maxPhaseBits<1||i.maxPhaseBits>60||
    !Number.isSafeInteger(i.maxRepetitions)||i.maxRepetitions<1||i.maxRepetitions>511||
    i.maxCoherentGroverCalls<1n)reject("QRAM_ARG_RANGE","invalid matched readout contract");
  let m=1,M=2n;
  while(!le(uniformQaeErrorUpper(M),i.epsilon)){
    if(m===i.maxPhaseBits)reject("QRAM_SUPPORT_BUDGET","phase resolution cannot meet error budget");
    m++;M*=2n;
  }
  const G=M-1n;
  if(G>i.maxCoherentGroverCalls)reject("QRAM_SUPPORT_BUDGET","coherent Grover depth budget exceeded");
  let repetitions=1, failure=qaeMedianFailureUpper(repetitions);
  while(!le(failure,i.delta)){
    repetitions+=2;
    if(repetitions>i.maxRepetitions)reject("QRAM_SUPPORT_BUDGET","median repetitions cannot meet confidence budget");
    failure=qaeMedianFailureUpper(repetitions);
  }
  const r=BigInt(repetitions),forward=r*M,inverse=r*G,total=forward+inverse;
  const N=1n<<BigInt(i.addressBits), n=BigInt(i.addressBits);
  const sample=classicalSamples(i.epsilon,i.delta),classical=N<=sample?N:sample;
  const path=total*n,dense=total*(N-1n),loadQ=N*n;
  return {phaseBits:m,resolution:M,repetitions,medianFailureUpper:failure,absoluteErrorUpper:uniformQaeErrorUpper(M),
    controlledGroverCallsPerRun:G,statePreparations:forward,inverseStatePreparations:inverse,totalQramCalls:total,
    classicalHoeffdingSamples:sample,classicalExactScanReads:N,classicalChosenReads:classical,
    classicalStrategy:N<=sample?"exact-scan":"hoeffding",pathTariffPerEstimate:path,denseSupportTariffPerEstimate:dense,
    quantumInitialLoadTariff:loadQ,classicalInitialLoadTariff:N,pathSustainedPaybackTasks:sustainedPayback(loadQ,N,path,classical),
    denseSustainedPaybackTasks:sustainedPayback(loadQ,N,dense,classical)};
}
