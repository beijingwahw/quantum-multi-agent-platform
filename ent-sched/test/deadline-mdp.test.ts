import {strict as assert} from "node:assert";
import {test} from "node:test";
import {optimizeDeadlineMdp,replayDeadlinePolicy,resolveSimultaneousSwaps,type DeadlineMdpInput,type SwapDiscardMode} from "../src/net/deadline-mdp.js";

const input=(nodes:number,cutoff:number,rounds:number,mode:SwapDiscardMode):DeadlineMdpInput=>({nodes,cutoff,rounds,mode,
  elementary:{numerator:1n,denominator:2n},swap:{numerator:2n,denominator:3n},maxStates:100000,maxWork:5000000,maxBits:30000});
const p=(r:ReturnType<typeof optimizeDeadlineMdp>)=>Number(r.successNumerator)/Number(r.successDenominator);

test("one-round success and connected swap failure, plus strict total age gate",()=>{
  for(let N=2;N<=5;N++){
    const r=optimizeDeadlineMdp(input(N,4,1,"joint"));
    assert.ok(Math.abs(p(r)-.5**(N-1)*(2/3)**(N-2))<1e-14);
  }
  const path=[{left:0,right:1,age:1},{left:1,right:2,age:1},{left:2,right:3,age:1}];
  assert.deepEqual(resolveSimultaneousSwaps(4,5,path,[1,2],[true,false]),[]);
  assert.deepEqual(resolveSimultaneousSwaps(4,5,path,[1,2],[true,true]),[{left:0,right:3,age:3}]);
  assert.deepEqual(resolveSimultaneousSwaps(4,3,path,[1,2],[true,true]),[]);
});
test("independent two-link deadline recurrence across 36 cutoff/probability controls",()=>{
  // Independent state only stores two elementary ages (-1 empty); every
  // post-generation action can swap if combined age is valid, or discard
  // immediately. This does not use the joint component resolver.
  function reference(a:number,b:number,h:number,c:number,pg:number,ps:number,mode:SwapDiscardMode):number{
    if(h===0)return 0;
    let total=0;
    const ga=a<0?[[-1,1-pg],[0,pg]]:[[a,1]],gb=b<0?[[-1,1-pg],[0,pg]]:[[b,1]];
    const future=(x:number,y:number)=>{
      const choices=mode==="never-discard"||mode==="swap-asap"?[[x,y]]:[[x,y],[-1,y],[x,-1],[-1,-1]];
      return Math.max(...choices.map(([u,v])=>reference(u!<0||u!+1>=c?-1:u!+1,v!<0||v!+1>=c?-1:v!+1,h-1,c,pg,ps,mode)));
    };
    for(const [x,wx] of ga)for(const [y,wy] of gb){
      let value=future(x!,y!);
      if(x!>=0&&y!>=0&&x!+y!<c){
        const swap=ps+(1-ps)*reference(-1,-1,h-1,c,pg,ps,mode);
        value=mode==="forced-swap"||mode==="swap-asap"?swap:Math.max(swap,value);
      }
      total+=wx!*wy!*value;
    }return total;
  }
  for(const mode of ["joint","forced-swap","never-discard","swap-asap"] as const)
    for(let c=1;c<=3;c++)for(let h=1;h<=3;h++){
      assert.ok(Math.abs(p(optimizeDeadlineMdp(input(3,c,h,mode)))-reference(-1,-1,h,c,.5,2/3,mode))<1e-14);
    }
});
test("joint optimum dominates both restricted classes and fixed ASAP with equal budget",()=>{
  for(const c of [2,3,4])for(const h of [2,3,4]){
    const joint=p(optimizeDeadlineMdp(input(4,c,h,"joint")));
    const forced=p(optimizeDeadlineMdp(input(4,c,h,"forced-swap")));
    const never=p(optimizeDeadlineMdp(input(4,c,h,"never-discard")));
    const asap=p(optimizeDeadlineMdp(input(4,c,h,"swap-asap")));
    assert.ok(joint>=Math.max(forced,never)-1e-14);
    assert.ok(Math.min(forced,never)>=asap-1e-14);
  }
  assert.throws(()=>optimizeDeadlineMdp({...input(5,4,5,"joint"),maxWork:10}),/BUDGET/);
});

test("joint control can strictly improve both restricted optima at the same deadline; independent policy replay",()=>{
  const base={...input(4,2,3,"joint"),elementary:{numerator:1n,denominator:4n},swap:{numerator:1n,denominator:4n},includePolicy:true};
  const expected=[8247601n,7888177n,7933105n,7564465n];
  for(const [k,mode] of (["joint","forced-swap","never-discard","swap-asap"] as const).entries()){
    const config={...base,mode},r=optimizeDeadlineMdp(config);
    assert.equal(r.successNumerator,expected[k]);
    assert.equal(r.successDenominator,1073741824n);
    assert.deepEqual(replayDeadlinePolicy(config,r.policy!),{numerator:r.successNumerator,denominator:r.successDenominator});
  }
  const policy=optimizeDeadlineMdp(base).policy!;
  assert.throws(()=>replayDeadlinePolicy(base,{...policy,swaps:[]}),/missing conditional/);
});

test("same one-pair inventory has strictly different optimal retain/discard actions at different ages",()=>{
  // At the post-swap discard decision, keeping age 0 or age 1 produces
  // next-round age 1 or age 2; discarding either produces empty inventory.
  // Both contexts have two future rounds and identical physical parameters.
  const config={...input(4,3,2,"joint"),elementary:{numerator:3n,denominator:8n},swap:{numerator:1n,denominator:8n}};
  const empty=optimizeDeadlineMdp(config),fresh=optimizeDeadlineMdp({...config,initial:[{left:0,right:1,age:1}]}),
    old=optimizeDeadlineMdp({...config,initial:[{left:0,right:1,age:2}]});
  const den=134217728n;
  const units=(r:ReturnType<typeof optimizeDeadlineMdp>)=>{assert.equal(den%r.successDenominator,0n);return r.successNumerator*(den/r.successDenominator);};
  assert.equal(units(empty),505170n);assert.equal(units(fresh),701541n);assert.equal(units(old),491661n);
  // Equal hidden-age mixture. A count-only controller must pick one common
  // action (randomization cannot improve over its best deterministic action).
  assert.equal(units(fresh)+units(empty)-(units(fresh)+units(old)),13509n);
  assert.ok(units(fresh)>units(empty)&&units(old)<units(empty));
});
