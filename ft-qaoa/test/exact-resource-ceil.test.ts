import assert from "node:assert/strict";
import {test} from "node:test";
import {estimateDeepQaoa,DEFAULT_FT_ASSUMPTIONS} from "../src/ft/estimate.js";
import {surfaceCode} from "../src/ft/codes.js";
const model={n:2,fields:[0,0],couplings:[{j:0,k:1,w:1}]};
const input={model,code:surfaceCode(3),qaoaDepth:1};
test("fractional declared syndrome rounds round upward to cover the declared operation duration",()=>{
 const x=estimateDeepQaoa({...input,assumptions:{roundsPerOpDistanceFactor:.4}});
 assert.equal(x.syndromeRoundsPerOp,2);
 assert.equal(x.syndromeRoundsTotal,10);
});
test("mean factory count cannot round a just-over-one exact binary64 capacity demand down to one",()=>{
 const x=estimateDeepQaoa({...input,assumptions:{cycleTimeUs:96.7868213285553,tFactory:{...DEFAULT_FT_ASSUMPTIONS.tFactory,nsPerT:4536.88224977603}}});
 assert.equal(x.factoriesNeeded,2);
 assert.deepEqual(x.meanFactoryCapacityProof.requiredFactoryUnits,{numerator:"1277018825594696704",denominator:"1277018825594696625"});
 assert.equal(x.meanFactoryCapacityProof.meanThroughputOnly,true);
});
