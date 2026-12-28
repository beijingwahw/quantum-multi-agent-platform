import { readFileSync } from 'node:fs';
import { certifyCssDistance } from '../src/research/css-distance.js';
console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(certifyCssDistance)));
