import { readFileSync } from 'node:fs';
import { buildTwistedBicycleCode } from '../src/research/twisted-bicycle.js';
console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(buildTwistedBicycleCode)));
