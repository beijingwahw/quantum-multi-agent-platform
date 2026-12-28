import { readFileSync } from 'node:fs';
import { findCertifiedBuresWitness } from '../src/research/bures-residual-certificate.js';
const inputs = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(inputs.map(findCertifiedBuresWitness)));
