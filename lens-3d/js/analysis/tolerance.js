// analysis/tolerance.js — 公差分析（旋转对称 MVP）
// 扰动：各折射面的 厚度(thi) / 曲率半径(radius)；判据：点列 RMS（逐视场，取均方根聚合，单位 mm）。
// 提供：名义值、灵敏度(±1σ)、蒙特卡洛(直方/良率/分位)。不含偏心/倾斜与折射率扰动（后续 M4/扩展）。
// 纯计算、无 DOM，可在 Worker/Node 直接跑。
import { System } from '../model.js?v=0.8.4';
import { traceSpot } from './spot.js?v=1.5.16';

// ---- 可复现随机数（mulberry32）+ 标准正态（Box-Muller）----
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeGauss(rng) {
  let spare = null;
  return function () {
    if (spare != null) { const v = spare; spare = null; return v; }
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    const mag = Math.sqrt(-2 * Math.log(u));
    spare = mag * Math.sin(2 * Math.PI * v);
    return mag * Math.cos(2 * Math.PI * v);
  };
}

function cloneSys(sys) { return System.deserialize(JSON.parse(sys.serialize())); }

// 与 bench 一致的 surfaceList 构建（顶点 z 以像面为 0）
function buildSL(sys) {
  const n = sys.surfaces.length, zS = -sys.surfaceZ(n - 1), a = [];
  for (let i = 0; i < n; i++) { const s = sys.surfaces[i]; a.push({ idx: i, z: sys.surfaceZ(i) + zS, semi: s.semi, mSemi: s.mSemi, type: s.type }); }
  return a;
}
function rmsOf(points) {
  if (!points || points.length < 2) return null;
  let cx = 0, cy = 0;
  for (const p of points) { cx += p[0]; cy += p[1]; }
  cx /= points.length; cy /= points.length;
  let s = 0;
  for (const p of points) { const dx = p[0] - cx, dy = p[1] - cy; s += dx * dx + dy * dy; }
  return Math.sqrt(s / points.length);
}
// 聚合判据：各视场 RMS 的均方根（mm）；任一视场全部光线丢失则返回 null
function merit(sys, sl, fields, o) {
  let acc = 0, k = 0;
  for (let fi = 0; fi < fields.length; fi++) {
    const sp = traceSpot(sys, sl, { mode: o.mode, field: +fields[fi], lambdaUm: o.lambdaUm, nGrid: o.nGrid, vigCoef: o.vigCoefs ? o.vigCoefs[fi] : null });
    const r = rmsOf(sp && sp.points);
    if (r == null) continue;
    acc += r * r; k++;
  }
  return k ? Math.sqrt(acc / k) : null;
}

function getP(sys, prm) { const s = sys.surfaces[prm.surf]; return prm.kind === 'thi' ? s.thi : s.radius; }
function setP(sys, prm, v) { const s = sys.surfaces[prm.surf]; if (prm.kind === 'thi') s.thi = v; else s.radius = v; }

// 生成默认扰动参数（跳过 物面0 与 像面末面；半径=0 的平面不做半径扰动）
export function buildParams(sys, cfg = {}) {
  const thiS = (cfg.thiSigma != null) ? +cfg.thiSigma : 0.02;   // mm
  const rdyS = (cfg.rdySigma != null) ? +cfg.rdySigma : 0.02;   // mm
  const out = [];
  const n = sys.surfaces.length;
  for (let i = 1; i <= n - 2; i++) {
    const s = sys.surfaces[i];
    if (cfg.includeThi !== false && isFinite(s.thi)) out.push({ surf: i, kind: 'thi', sigma: thiS });
    if (cfg.includeRdy !== false && isFinite(s.radius) && s.radius !== 0) out.push({ surf: i, kind: 'rdy', sigma: rdyS });
  }
  return out;
}
function label(sys, prm) { return 'S' + prm.surf + ' ' + (prm.kind === 'thi' ? '厚度' : '半径'); }

export function nominalRmsUm(sys, fields, cfg = {}) {
  const o = { mode: cfg.mode || sys.fmode || 'angle', lambdaUm: cfg.lambdaUm || 0.58756, nGrid: cfg.nGrid || 11, vigCoefs: cfg.vigCoefs || null };
  const sl = buildSL(sys);
  const m = merit(sys, sl, fields, o);
  return m == null ? null : m * 1000;
}

// 灵敏度：每个参数 ±1σ 的判据变化（µm），按影响排序
export function sensitivity(sys, fields, params, cfg = {}) {
  const o = { mode: cfg.mode || sys.fmode || 'angle', lambdaUm: cfg.lambdaUm || 0.58756, nGrid: cfg.nGrid || 11, vigCoefs: cfg.vigCoefs || null };
  const work = cloneSys(sys);
  const rows = [];
  for (const prm of params) {
    const v0 = getP(work, prm), sig = prm.sigma;
    setP(work, prm, v0 + sig); const mP = merit(work, buildSL(work), fields, o);
    setP(work, prm, v0 - sig); const mN = merit(work, buildSL(work), fields, o);
    setP(work, prm, v0);
    const pU = mP == null ? null : mP * 1000, nU = mN == null ? null : mN * 1000;
    const d = (pU != null && nU != null) ? Math.abs(pU - nU) / 2 : null;   // µm / 1σ
    rows.push({ surf: prm.surf, kind: prm.kind, label: label(sys, prm), sigma: sig, rmsPlusUm: pU, rmsMinusUm: nU, dRmsUm: d });
  }
  rows.sort((a, b) => (b.dRmsUm || 0) - (a.dRmsUm || 0));
  return rows;
}

// 蒙特卡洛：同时扰动全部参数（独立正态），返回每次 RMS(µm)、良率、分位、直方
export function monteCarlo(sys, fields, params, cfg = {}) {
  const trials = Math.max(1, Math.min(20000, cfg.trials || 200)) | 0;
  const seed = (cfg.seed == null ? 12345 : cfg.seed) >>> 0;
  const o = { mode: cfg.mode || sys.fmode || 'angle', lambdaUm: cfg.lambdaUm || 0.58756, nGrid: cfg.nGrid || 11, vigCoefs: cfg.vigCoefs || null };
  const work = cloneSys(sys);
  const rng = mulberry32(seed), gauss = makeGauss(rng);
  const vals = [];
  for (let t = 0; t < trials; t++) {
    const saved = [];
    for (const prm of params) { const v0 = getP(work, prm); saved.push([prm, v0]); setP(work, prm, v0 + prm.sigma * gauss()); }
    const m = merit(work, buildSL(work), fields, o);
    for (const [prm, v0] of saved) setP(work, prm, v0);
    vals.push(m == null ? Infinity : m * 1000);
  }
  const finite = vals.filter(v => isFinite(v));
  const sorted = finite.slice().sort((a, b) => a - b);
  const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
  const std = (sorted.length && mean != null) ? Math.sqrt(sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / sorted.length) : null;
  const q = (p) => sorted.length ? sorted[Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p)))] : null;
  const thr = (cfg.thresholdUm != null && isFinite(cfg.thresholdUm)) ? +cfg.thresholdUm : null;
  let pass = null, yieldPct = null;
  if (thr != null) { pass = finite.reduce((a, v) => a + (v <= thr ? 1 : 0), 0); yieldPct = trials ? (pass / trials) * 100 : null; }
  // 直方（仅有限值）
  let hist = null;
  if (sorted.length) {
    const lo = sorted[0], hi = sorted[sorted.length - 1], nb = Math.max(8, Math.min(40, cfg.bins || 20));
    const w = (hi - lo) / nb || 1;
    hist = { lo, hi, bins: nb, counts: new Array(nb).fill(0) };
    for (const v of sorted) { let b = Math.floor((v - lo) / w); if (b < 0) b = 0; if (b >= nb) b = nb - 1; hist.counts[b]++; }
  }
  return {
    trials, seed, thresholdUm: thr, yieldPct,
    meanUm: mean, stdUm: std,
    bestUm: sorted.length ? sorted[0] : null, worstUm: sorted.length ? sorted[sorted.length - 1] : null,
    p5Um: q(0.05), p50Um: q(0.5), p95Um: q(0.95),
    nFailTrace: vals.length - finite.length,
    values: vals, hist,
  };
}

// 一次性跑：名义 + 灵敏度 + 蒙特卡洛
export function toleranceAnalysis(sys, fields, cfg = {}) {
  const flds = (fields && fields.length) ? fields : [0];
  const params = (cfg.params && cfg.params.length) ? cfg.params : buildParams(sys, cfg);
  const nominalUm = nominalRmsUm(sys, flds, cfg);
  const sens = sensitivity(sys, flds, params, cfg);
  const mcCfg = { ...cfg };
  if (mcCfg.thresholdUm == null && nominalUm != null) mcCfg.thresholdUm = nominalUm * (cfg.thresholdMul || 2);  // 默认 2×名义
  const mc = monteCarlo(sys, flds, params, mcCfg);
  return { fields: flds.map(Number), params, nominalUm, thresholdUm: mc.thresholdUm, sensitivity: sens, monteCarlo: mc };
}

export const __internal = { cloneSys, buildSL, rmsOf, merit, mulberry32, makeGauss };
