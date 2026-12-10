// bench/tol_selftest.mjs — 公差模块自测（Node）
// 用法: node bench/prep.mjs && node bench/tol_selftest.mjs
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(__dirname, '.tmp');
const M = await import('file://' + path.join(tmp, 'model_bench.mjs').replace(/\\/g, '/'));
const T = await import('file://' + path.join(tmp, 'an_tolerance.mjs').replace(/\\/g, '/'));

const sys = M.demoSingleElement();
const fields = [0, 5, 10];
const base = { trials: 60, nGrid: 11, thresholdUm: 20, seed: 7, thiSigma: 0.02, rdySigma: 0.02, lambdaUm: 0.58756 };

let pass = true;
const chk = (name, cond, info) => { console.log((cond ? '[PASS] ' : '[FAIL] ') + name + (info ? '  ' + info : '')); if (!cond) pass = false; };

const r = T.toleranceAnalysis(sys, fields, base);
chk('名义 RMS > 0', r.nominalUm > 0, 'nominal=' + r.nominalUm?.toFixed(4) + 'µm');
chk('蒙特卡洛次数', r.monteCarlo.trials === base.trials && r.monteCarlo.values.length === base.trials);
chk('良率在 0~100', r.monteCarlo.yieldPct != null && r.monteCarlo.yieldPct >= 0 && r.monteCarlo.yieldPct <= 100, 'yield=' + r.monteCarlo.yieldPct?.toFixed(1) + '%');
chk('灵敏度非空', Array.isArray(r.sensitivity) && r.sensitivity.length > 0, 'params=' + r.params.length);
chk('直方存在且计数和=有限值数', r.monteCarlo.hist && r.monteCarlo.hist.counts.reduce((a, b) => a + b, 0) === (r.monteCarlo.values.length - r.monteCarlo.nFailTrace));

// 零扰动应严格复现名义值
const z = T.toleranceAnalysis(sys, fields, { ...base, thiSigma: 0, rdySigma: 0 });
const dmax = Math.max(...z.monteCarlo.values.map(v => Math.abs(v - z.nominalUm)));
chk('零σ 复现名义值', dmax < 1e-6, 'maxΔ=' + dmax.toExponential(2));

// 同 seed 可复现
const a = T.toleranceAnalysis(sys, fields, base);
const b = T.toleranceAnalysis(sys, fields, base);
let same = a.monteCarlo.values.length === b.monteCarlo.values.length;
for (let i = 0; same && i < a.monteCarlo.values.length; i++) if (a.monteCarlo.values[i] !== b.monteCarlo.values[i]) same = false;
chk('同 seed 可复现', same);

// 扰动应改变结果（非零但不炸）
const changed = a.monteCarlo.values.some(v => Math.abs(v - a.nominalUm) > 1e-9);
chk('扰动产生变化', changed);

// 灵敏度排序单调（dRms 从大到小，忽略 null）
let mono = true;
for (let i = 1; i < a.sensitivity.length; i++) { const p0 = a.sensitivity[i - 1].dRmsUm || -1, p1 = a.sensitivity[i].dRmsUm || -1; if (p1 > p0 + 1e-12) mono = false; }
chk('灵敏度按影响降序', mono);

console.log('\n灵敏 Top3:');
for (const s of a.sensitivity.slice(0, 3)) console.log('  ' + s.label.padEnd(10) + ' σ=' + s.sigma + '  ±1σ RMS差=' + (s.dRmsUm == null ? '—' : s.dRmsUm.toFixed(3) + 'µm'));
console.log('\n' + (pass ? 'TOL SELF-TEST OK' : 'TOL SELF-TEST 有失败'));
process.exit(pass ? 0 : 1);
