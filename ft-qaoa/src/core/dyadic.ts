/** Every finite binary64 value is an integer multiple of 2^-1074.
 * Keep resource ceilings exact; a display-rounded rate is not a count proof. */
export const DYADIC_SCALE=1n<<1074n;
export function binary64Units(value:number):bigint {
 if(!Number.isFinite(value))throw new RangeError("Nonfinite dyadic input");
 const view=new DataView(new ArrayBuffer(8));view.setFloat64(0,value);
 const bits=view.getBigUint64(0),exponent=Number((bits>>52n)&2047n),fraction=bits&((1n<<52n)-1n);
 const magnitude=exponent===0?fraction:((1n<<52n)|fraction)<<BigInt(exponent-1);
 return bits>>63n?-magnitude:magnitude;
}
export function ceilNonnegativeRatio(n:bigint,d:bigint):bigint{
 if(n<0n||d<=0n)throw new RangeError("Expected nonnegative exact resource ratio");
 return (n+d-1n)/d;
}
export function reducedRatio(n:bigint,d:bigint):{numerator:string;denominator:string}{
 if(n<0n||d<=0n)throw new RangeError("Expected nonnegative exact resource ratio");
 let a=n,b=d;while(b!==0n)[a,b]=[b,a%b];
 return {numerator:(n/a).toString(),denominator:(d/a).toString()};
}
