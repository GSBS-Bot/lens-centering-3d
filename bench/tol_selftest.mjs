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

// 参数：应含 nd（仅玻璃面）
const params = T.buildParams(sys, base);
const nds = params.filter(p => p.kind === 'nd');
chk('含折射率(nd)参数', nds.length >= 1, 'nd 参数数=' + nds.length + ' 总参数=' + params.length);

const r = T.toleranceAnalysis(sys, fields, base);
chk('名义 RMS > 0', r.nominalUm > 0, 'nominal=' + r.nominalUm?.toFixed(4) + 'µm');
chk('蒙特卡洛次数', r.monteCarlo.trials === base.trials && r.monteCarlo.values.length === base.trials);
chk('良率 0~100', r.monteCarlo.yieldPct != null && r.monteCarlo.yieldPct >= 0 && r.monteCarlo.yieldPct <= 100, 'yield=' + r.monteCarlo.yieldPct?.toFixed(1) + '%');
chk('灵敏度非空', r.sensitivity.length > 0);

// 摘要一致性：summarize(values) 与 monteCarlo 报告的统计一致
const s2 = T.summarize(r.monteCarlo.values, r.monteCarlo.thresholdUm, 20);
chk('摘要均值一致', Math.abs(s2.meanUm - r.monteCarlo.meanUm) < 1e-9);
chk('摘要 std 一致', Math.abs(s2.stdUm - r.monteCarlo.stdUm) < 1e-9);
chk('摘要良率一致', Math.abs((s2.yieldPct || 0) - (r.monteCarlo.yieldPct || 0)) < 1e-9);
chk('直方计数守恒', s2.hist.counts.reduce((a, b) => a + b, 0) === (r.monteCarlo.values.length - r.monteCarlo.nFailTrace));

// 零σ（含 nd）应复现名义
const z = T.toleranceAnalysis(sys, fields, { ...base, thiSigma: 0, rdySigma: 0, ndSigma: 0 });
const dmax = Math.max(...z.monteCarlo.values.map(v => Math.abs(v - z.nominalUm)));
chk('零σ 复现名义(含nd)', dmax < 1e-6, 'maxΔ=' + dmax.toExponential(2));

// 仅 nd 扰动应产生变化（且 sigma 非零）
const ndOnly = { ...base, includeThi: false, includeRdy: false, ndSigma: 0.002, trials: 40 };
const rn = T.toleranceAnalysis(sys, fields, ndOnly);
chk('仅 nd 扰动产生变化', rn.monteCarlo.values.some(v => Math.abs(v - rn.nominalUm) > 1e-9));
chk('仅 nd 参数集', rn.params.every(p => p.kind === 'nd'), 'params=' + rn.params.length);

// 多波长加权判据
const multi = { ...base, lambdas: [{ nm: 486.13, weight: 1 }, { nm: 587.56, weight: 2 }, { nm: 656.27, weight: 1 }], trials: 40 };
const rm = T.toleranceAnalysis(sys, fields, multi);
chk('多波长名义有限', rm.nominalUm != null && isFinite(rm.nominalUm), 'nominal=' + rm.nominalUm?.toFixed(3) + 'µm');

// 分块并统计（模拟多 Worker 合并）
const T1 = 30;
const a = T.monteCarlo(sys, fields, params, { ...base, trials: T1, seed: 11 });
const b = T.monteCarlo(sys, fields, params, { ...base, trials: T1, seed: 22 });
const merged = T.summarize(a.values.concat(b.values), 20, 20);
chk('分块合并计数正确', merged.hist.counts.reduce((x, y) => x + y, 0) === (a.values.length + b.values.length - merged.nFailTrace), 'n=' + (a.values.length + b.values.length));

// 同 seed 可复现
const p1 = T.monteCarlo(sys, fields, params, { ...base, trials: 30, seed: 5 }).values;
const p2 = T.monteCarlo(sys, fields, params, { ...base, trials: 30, seed: 5 }).values;
let same = p1.length === p2.length; for (let i = 0; same && i < p1.length; i++) if (p1[i] !== p2[i]) same = false;
chk('同 seed 可复现', same);

console.log('\n灵敏 Top5:');
for (const s of r.sensitivity.slice(0, 5)) console.log('  ' + s.label.padEnd(10) + ' σ=' + s.sigma + '  ±1σ RMS差=' + (s.dRmsUm == null ? '—' : s.dRmsUm.toFixed(3) + 'µm'));
console.log('\n' + (pass ? 'TOL SELF-TEST OK' : 'TOL SELF-TEST 有失败'));
process.exit(pass ? 0 : 1);
