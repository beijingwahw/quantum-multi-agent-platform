/**
 * A declared flagged-erasure channel on a query's address support.
 * Each routing prefix is independently flagged once per whole query;
 * branches sharing prefixes therefore share random failures.
 * The accepted state is projection onto addresses with no flagged
 * path prefix, followed by normalization. This is NOT a physical
 * qRAM noise theorem. Compare arXiv:2412.10318 for richer correlated
 * and coherent noise models; the model here is deliberately explicit.
 */
import {reject} from "../core/errors.js";

export type WeightedAddressSupport={readonly kind:"uniform-dense"}|
  {readonly kind:"sparse";readonly entries:ReadonlyArray<{readonly address:bigint;readonly weight:bigint}>;
   readonly maxPrefixWork:number};
interface Rational {readonly numerator:bigint;readonly denominator:bigint}
function gcd(a:bigint,b:bigint):bigint{while(b){const t=a%b;a=b;b=t;}return a;}
function fraction(n:bigint,d:bigint):Rational{const g=gcd(n,d);return {numerator:n/g,denominator:d/g};}

export interface FlaggedCoherenceLedger {
  readonly addressBits:number;
  readonly totalWeight:bigint;
  /** Weighted ordered address-pair histogram by number of shared internal prefix nodes. */
  readonly pairMassBySharedNodes:readonly bigint[];
  readonly acceptanceProbability:Rational;
  /** Probability-weighted fidelity to the ideal coherent query, on accepted outcomes. */
  readonly unnormalizedAcceptedFidelity:Rational;
  /** Fidelity of the accepted ensemble (null if acceptance is impossible). */
  readonly acceptedEnsembleFidelity:Rational|null;
}

export function flaggedCoherenceLedger(n:number,support:WeightedAddressSupport,flagProbability:Rational):FlaggedCoherenceLedger{
  if(!Number.isSafeInteger(n)||n<1||n>128||flagProbability.denominator<1n||flagProbability.numerator<0n||
    flagProbability.numerator>flagProbability.denominator||flagProbability.denominator.toString(2).length>256)
    reject("QRAM_ARG_RANGE","invalid independent flagged-erasure model");
  let W:bigint,squares:bigint[];
  const N=1n<<BigInt(n);
  if(support.kind==="uniform-dense"){
    W=N;
    squares=Array.from({length:n},(_,d)=>1n<<BigInt(2*n-d));
  }else{
    const entries=support.entries;
    if(!Number.isSafeInteger(support.maxPrefixWork)||support.maxPrefixWork<1||entries.length===0||
       entries.length>Math.floor(support.maxPrefixWork/n)) reject("QRAM_SUPPORT_BUDGET","weighted prefix census budget exceeded");
    const sorted=[...entries].sort((a,b)=>a.address<b.address?-1:a.address>b.address?1:0);
    if(sorted.some((v,i)=>v.address<0n||v.address>=N||v.weight<=0n||v.weight.toString(2).length>256||
       (i>0&&v.address===sorted[i-1]!.address)))reject("QRAM_ADDRESS_RANGE","invalid weighted address support");
    W=sorted.reduce((a,b)=>a+b.weight,0n);
    squares=Array.from({length:n},(_,d)=>{
      let prefix:bigint|undefined,weight=0n,total=0n;
      for(const e of sorted){
        const next=e.address>>BigInt(n-d);
        if(next!==prefix){total+=weight*weight;prefix=next;weight=0n;}
        weight+=e.weight;
      }
      return total+weight*weight;
    });
  }
  const hist=squares.map((s,d)=>s-(squares[d+1]??0n));
  if(hist.some(v=>v<0n)||hist.reduce((a,b)=>a+b,0n)!==W*W)
    reject("QRAM_ARG_RANGE","weighted shared-prefix invariant failed");
  const q=flagProbability.denominator,clean=q-flagProbability.numerator;
  const acceptance=fraction(clean**BigInt(n),q**BigInt(n));
  let moment=0n;
  for(let s=1;s<=n;s++)moment+=hist[s-1]!*clean**BigInt(2*n-s)*q**BigInt(s);
  const totalMoment=fraction(moment,W*W*q**BigInt(2*n));
  const ensemble=acceptance.numerator===0n?null:fraction(totalMoment.numerator*acceptance.denominator,totalMoment.denominator*acceptance.numerator);
  return {addressBits:n,totalWeight:W,pairMassBySharedNodes:hist,acceptanceProbability:acceptance,
    unnormalizedAcceptedFidelity:totalMoment,acceptedEnsembleFidelity:ensemble};
}
