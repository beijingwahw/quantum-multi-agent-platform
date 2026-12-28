/**
 * Beta 分布数值内核（零依赖、确定性）
 *
 * 提供 lgamma / logBeta / 正则化不完全 Beta（Beta CDF）/ Beta 分位数四个
 * 纯函数，支撑 Beta-Bernoulli 后验的置信下界（LCB）与逆 CDF 抽样：
 *   - lgamma：Lanczos 近似（g=7，9 系数），x<0.5 走 π/sin(πx) 反射；
 *   - logBeta(a,b) = lgamma(a)+lgamma(b)−lgamma(a+b)；
 *   - betaCdf(x,a,b) = I_x(a,b)：Lentz 修正连分式（对称分支保证
 *     I_x(a,b) + I_{1−x}(b,a) = 1 的对偶恒等式）；
 *   - betaQuantile(p,a,b)：对非负 binary64 编码二分（至多 62 步），
 *     用对数概率比较，不以固定绝对 CDF 误差吞没小尾部。
 *
 * 域纪律（入口拒绝，NumericDomainError 指名）：形状参数 a/b 必须 > 0
 * 且有限；x/p 必须落在 [0,1]。NaN/越界不得被「加工」后继续流毒。
 *
 * 实现是纯函数（无随机源、无 IO、无模块级可变状态）：同一输入永远
 * 逐位相同，可作冻结测试 pin 的锚点。
 */

import { NumericDomainError } from '../utils/errors.js';

/** Lanczos 近似常数（g=7，9 项）——公开的标准系数集 */
const LANCZOS_G = 7;
const LANCZOS_COEFFICIENTS: readonly number[] = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

/** 形状参数域守卫：a/b > 0 且有限（NaN/0/负数一律指名拒绝） */
function assertShape(name: string, value: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new NumericDomainError(
      `Beta distribution shape parameter '${name}' must be a finite positive number, got ${String(value)}`,
    );
  }
}

/** ln Γ(x)，x > 0（x < 0.5 走反射公式，保证全域一致精度） */
export function lgamma(x: number): number {
  assertShape('x', x);
  if (x < 2 ** -54) return -Math.log(x);
  if (x < 0.5) {
    // 反射：Γ(x)·Γ(1−x) = π / sin(πx)
    return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * x)) - lgamma(1 - x);
  }
  const z = x - 1;
  let series = LANCZOS_COEFFICIENTS[0]!;
  for (let i = 1; i < LANCZOS_COEFFICIENTS.length; i++) {
    series += LANCZOS_COEFFICIENTS[i]! / (z + i);
  }
  const t = z + LANCZOS_G + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(series);
}

/** ln B(a,b) = ln Γ(a) + ln Γ(b) − ln Γ(a+b) */
export function logBeta(a: number, b: number): number {
  assertShape('a', a);
  assertShape('b', b);
  if (a === 1) return -Math.log(b);
  if (b === 1) return -Math.log(a);
  const value = lgamma(a) + lgamma(b) - lgamma(a + b);
  if (!Number.isFinite(value))
    throw new NumericDomainError('logBeta: unresolved finite shape range');
  return value;
}

/** Lentz 修正连分式（betaCdf 的内核；参数约定见 Numerical Recipes betacf） */
function betacf(a: number, b: number, x: number): number {
  const MAX_ITER = 4096;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_ITER; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (!Number.isFinite(h) || !Number.isFinite(del))
      throw new NumericDomainError('Beta continued fraction left finite numeric range');
    if (Math.abs(del - 1) < EPS) {
      if (h <= 0) throw new NumericDomainError('Beta continued fraction is not positive');
      return h;
    }
  }
  throw new NumericDomainError(
    'Beta continued fraction did not converge within bounded iterations',
  );
}

/** Logarithmic direct/complement branches avoid intermediate exp underflow
 * and cancellation of small probabilities. The continued fraction is a
 * bounded numerical approximation, not an exact statistical certificate. */
function logCdf(x: number, a: number, b: number, normalizer: number): number {
  if (x <= 0) return Number.NEGATIVE_INFINITY;
  if (x >= 1) return 0;
  if (a === 1 && b === 1) return Math.log(x);
  if (b === 1) return a * Math.log(x);
  if (a === 1) return Math.log(-Math.expm1(b * Math.log1p(-x)));
  if (a === b && x === 0.5) return -Math.LN2;
  const lnBt = a * Math.log(x) + b * Math.log1p(-x) - normalizer;
  const direct = x < (a + 1) / (a + b + 2);
  const tail =
    lnBt + Math.log(direct ? betacf(a, b, x) : betacf(b, a, 1 - x)) - Math.log(direct ? a : b);
  if (Number.isNaN(tail) || tail > 1e-12)
    throw new NumericDomainError('Beta CDF left its probability domain');
  const bounded = Math.min(0, tail);
  if (direct) return bounded;
  return bounded < -Math.LN2 ? Math.log1p(-Math.exp(bounded)) : Math.log(-Math.expm1(bounded));
}

/** Beta(a,b) CDF with exact endpoints and stable one-shape-one branches. */
export function betaCdf(x: number, a: number, b: number): number {
  assertShape('a', a);
  assertShape('b', b);
  if (typeof x !== 'number' || Number.isNaN(x) || x < 0 || x > 1)
    throw new NumericDomainError(`betaCdf() x must be within [0, 1], got ${String(x)}`);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (a === b && a === 1) return x;
  if (a === 1) return -Math.expm1(b * Math.log1p(-x));
  if (b === 1) return Math.pow(x, a);
  return Math.exp(logCdf(x, a, b, logBeta(a, b)));
}

/** Inverse CDF. Bisect ordered nonnegative binary64 encodings, rather than
 * imposing a scale-blind absolute CDF error tolerance. At most 62 iterations
 * bracket the representable crossing even in a subnormal tail. Cache the
 * normalizer per query. Search x directly: reflecting an extreme skewed
 * distribution can round its tiny nonzero quantile away. */
export function betaQuantile(p: number, a: number, b: number): number {
  assertShape('a', a);
  assertShape('b', b);
  if (typeof p !== 'number' || Number.isNaN(p) || p < 0 || p > 1)
    throw new NumericDomainError(`betaQuantile() p must be within [0, 1], got ${String(p)}`);
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (a === b && a === 1) return p;
  if (a === 1) return -Math.expm1(Math.log1p(-p) / b);
  if (b === 1) return Math.pow(p, 1 / a);
  if (p === 0.5 && a === b) return 0.5;
  const target = Math.log(p),
    normalizer = logBeta(a, b);
  const view = new DataView(new ArrayBuffer(8));
  const value = (bits: bigint) => {
    view.setBigUint64(0, bits);
    return view.getFloat64(0);
  };
  let lo = 0n,
    hi = 0x3ff0000000000000n;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    const cdf = logCdf(value(mid), a, b, normalizer);
    if (cdf < target) lo = mid;
    else hi = mid;
  }
  const left = value(lo),
    right = value(hi);
  return left + (right - left) / 2;
}
