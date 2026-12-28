import {
  rationalPiTrigIntervals,
  TRIG_INTERVAL_SCALE,
} from '../src/utils/rational-trig-interval.js';
let seed = 2436;
const draw = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return BigInt(seed);
};
const cases = [];
for (let i = 0; i < 256; i++) {
  const den = i % 4 === 0 ? (1n << 128n) * 1_000_000_000_000n : 1n + draw() * (1n + draw());
  const num = i % 4 === 0 ? 1n + draw() : draw() * draw() * (i % 2 === 0 ? -1n : 1n);
  const r = rationalPiTrigIntervals(num, den);
  cases.push({
    numerator: num.toString(),
    denominator: den.toString(),
    cos: [r.cos.lower.toString(), r.cos.upper.toString()],
    sin: [r.sin.lower.toString(), r.sin.upper.toString()],
  });
}
console.log(JSON.stringify({ scale: TRIG_INTERVAL_SCALE.toString(), cases }));
