// analysis/tolerance.js — 公差分析 + 补偿器（Zemax 式：移动镜组/像面，支持多个、限位、统计、变物距对焦）
// 扰动：各折射面的 厚度(thi) / 曲率半径(radius) / 折射率(nd，按玻璃 nd 相对缩放)。
// 判据：点列 RMS（多波长加权 → 逐视场 → 视场均方根），单位 mm。
// 补偿：每个样本先解补偿器（多个 δ，坐标下降+黄金分割，带 ±limit）到最佳对焦，再评估残余 RMS。
// 纯计算、无 DOM，可在 Worker/Node 直接跑。
import { System } from '../model.js?v=0.8.4';
import { traceSpot } from './spot.js?v=1.5.17';
import { indexOf } from '../core/glass.js?v=1.5.16';

const LAM_D = 0.58756, LAM_F = 0.48613, LAM_C = 0.65627;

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
function normalizeLambdas(cfg) {
  if (cfg.lambdas && cfg.lambdas.length) return cfg.lambdas.map(w => ({ nm: +w.nm || 587.56, w: (w.weight == null ? 1 : +w.weight) }));
  return [{ nm: (cfg.lambdaUm ? cfg.lambdaUm * 1000 : 587.56), w: 1 }];
}
function merit(sys, sl, fields, o) {
  const lams = o.lambdas, vc = o.vigCoefs || null;
  let acc = 0, k = 0;
  for (let fi = 0; fi < fields.length; fi++) {
    let fw = 0, f2 = 0;
    for (const lam of lams) {
      if (!(lam.w > 0)) continue;
      const sp = traceSpot(sys, sl, { mode: o.mode, field: +fields[fi], lambdaUm: lam.nm / 1000, nGrid: o.nGrid, vigCoef: vc ? vc[fi] : null });
      const r = rmsOf(sp && sp.points);
      if (r == null) continue;
      f2 += lam.w * r * r; fw += lam.w;
    }
    if (fw > 0) { acc += f2 / fw; k++; }
  }
  return k ? Math.sqrt(acc / k) : null;
}

// ---- 补偿器（Zemax 式：移动镜组 / 移动像面；多个、带限位）----
function compLimit(v) { return (v != null && isFinite(v) && v > 0) ? +v : 0.5; }
export function normalizedComps(sys, cfg) {
  let arr = null;
  if (cfg && Array.isArray(cfg.compensators)) arr = cfg.compensators;
  else if (cfg && cfg.compensator) arr = [cfg.compensator];
  else if (Array.isArray(sys.compensators)) arr = sys.compensators;
  if (!arr) return [];
  const n = sys.surfaces.length;
  const out = [];
  for (const c of arr) {
    if (!c || c.enabled === false) continue;
    const range = compLimit(c.limit != null ? c.limit : c.range);
    if (c.type === 'image' || c.mode === 'image') { out.push({ type: 'image', range, delta: 0 }); continue; }
    const a = Math.round(+(c.start != null ? c.start : c.groupStart) || 0);
    const b = Math.round(+(c.end != null ? c.end : c.groupEnd) || 0);
    if (a >= 2 && b >= a && b <= n - 2) out.push({ type: 'group', a, b, range, delta: 0 });
  }
  return out;
}
export function descComps(comps) { return comps.map(c => c.type === 'image' ? { type: 'image' } : { type: 'group', a: c.a, b: c.b }); }
function captureComps(sys, comps) {
  const n = sys.surfaces.length;
  for (const c of comps) {
    if (c.type === 'group') { c.baseA = sys.surfaces[c.a - 1].thi; c.baseB = sys.surfaces[c.b].thi; }
    else { c.baseI = sys.surfaces[n - 2].thi; }
    c.delta = 0;
  }
}
function setComp(sys, c, d) {
  const n = sys.surfaces.length;
  if (c.type === 'group') { sys.surfaces[c.a - 1].thi = c.baseA + d; sys.surfaces[c.b].thi = c.baseB - d; }
  else { sys.surfaces[n - 2].thi = c.baseI + d; }
}
function solveComps(sys, fields, o, comps, keep) {
  if (!comps.length) return { m: merit(sys, buildSL(sys), fields, o), deltas: [] };
  captureComps(sys, comps);
  for (const c of comps) setComp(sys, c, 0);
  const evalM = () => { const v = merit(sys, buildSL(sys), fields, o); return (v == null ? 1e30 : v); };
  const G = 0.6180339887498949;
  const search1d = (fn, lo, hi) => {
    let c1 = hi - G * (hi - lo), c2 = lo + G * (hi - lo);
    let f1 = fn(c1), f2 = fn(c2);
    for (let k = 0; k < 16; k++) {
      if (f1 < f2) { hi = c2; c2 = c1; f2 = f1; c1 = hi - G * (hi - lo); f1 = fn(c1); }
      else { lo = c1; c1 = c2; f1 = f2; c2 = lo + G * (hi - lo); f2 = fn(c2); }
      if (Math.abs(hi - lo) < 1e-4) break;
    }
    return (lo + hi) / 2;
  };
  for (let it = 0; it < 3; it++) {
    for (const c of comps) {
      const d = search1d((dd) => { setComp(sys, c, dd); return evalM(); }, -c.range, c.range);
      c.delta = d; setComp(sys, c, d);
    }
  }
  const m = evalM();
  const deltas = comps.map(c => c.delta);
  if (!keep) for (const c of comps) setComp(sys, c, 0);
  return { m: (m >= 1e29 ? null : m), deltas };
}
export function compStat(arr) {
  const c = (arr || []).filter(v => isFinite(v));
  if (!c.length) return { meanUm: null, stdUm: null, maxAbsUm: null };
  const mean = c.reduce((a, b) => a + b, 0) / c.length;
  const std = Math.sqrt(c.reduce((a, b) => a + (b - mean) * (b - mean), 0) / c.length);
  return { meanUm: mean, stdUm: std, maxAbsUm: Math.max.apply(null, c.map(v => Math.abs(v))) };
}

// ---- 扰动参数 ----
export function buildParams(sys, cfg = {}) {
  const thiS = (cfg.thiSigma != null) ? +cfg.thiSigma : 0.02;
  const rdyS = (cfg.rdySigma != null) ? +cfg.rdySigma : 0.02;
  const ndS = (cfg.ndSigma != null) ? +cfg.ndSigma : 0.0005;
  const out = [];
  const n = sys.surfaces.length;
  for (let i = 1; i <= n - 2; i++) {
    const s = sys.surfaces[i];
    if (cfg.includeThi !== false && isFinite(s.thi)) out.push({ surf: i, kind: 'thi', sigma: thiS, base: s.thi });
    if (cfg.includeRdy !== false && isFinite(s.radius) && s.radius !== 0) out.push({ surf: i, kind: 'rdy', sigma: rdyS, base: s.radius });
    if (cfg.includeNd !== false && s.glass) {
      const nd = indexOf(s.glass, LAM_D);
      if (isFinite(nd) && nd > 1.0001) {
        const nF = indexOf(s.glass, LAM_F), nC = indexOf(s.glass, LAM_C);
        const vd = (nF - nC) > 1e-9 ? (nd - 1) / (nF - nC) : 60;
        out.push({ surf: i, kind: 'nd', sigma: ndS, base: nd, vd, glass0: s.glass });
      }
    }
  }
  return out;
}
function applyPerturb(sys, prm, delta) {
  const s = sys.surfaces[prm.surf];
  if (prm.kind === 'thi') s.thi = prm.base + delta;
  else if (prm.kind === 'rdy') s.radius = prm.base + delta;
  else if (prm.kind === 'nd') { const nd2 = prm.base * (1 + delta); s.glass = 'TOL ' + nd2.toFixed(6) + '/' + prm.vd.toFixed(3); }
}
function restorePerturb(sys, prm) {
  const s = sys.surfaces[prm.surf];
  if (prm.kind === 'thi') s.thi = prm.base;
  else if (prm.kind === 'rdy') s.radius = prm.base;
  else if (prm.kind === 'nd') s.glass = prm.glass0;
}
function label(sys, prm) { return 'S' + prm.surf + ' ' + (prm.kind === 'thi' ? '厚度' : prm.kind === 'rdy' ? '半径' : 'nd'); }
function opt(cfg) { return { mode: cfg.mode || (cfg._fmode || 'angle'), lambdas: normalizeLambdas(cfg), nGrid: cfg.nGrid || 11, vigCoefs: cfg.vigCoefs || null }; }

export function nominalRmsUm(sys, fields, cfg = {}) {
  const o = opt(cfg); o.mode = cfg.mode || 'angle';
  const r = solveComps(sys, fields, o, normalizedComps(sys, cfg));
  return r.m == null ? null : r.m * 1000;
}

export function sensitivity(sys, fields, params, cfg = {}) {
  const o = opt(cfg); o.mode = cfg.mode || 'angle';
  const work = cloneSys(sys);
  const comps = normalizedComps(work, cfg);
  const rows = [];
  for (const prm of params) {
    applyPerturb(work, prm, +prm.sigma); const mP = solveComps(work, fields, o, comps).m;
    applyPerturb(work, prm, -prm.sigma); const mN = solveComps(work, fields, o, comps).m;
    restorePerturb(work, prm);
    const pU = mP == null ? null : mP * 1000, nU = mN == null ? null : mN * 1000;
    rows.push({ surf: prm.surf, kind: prm.kind, label: label(sys, prm), sigma: prm.sigma, rmsPlusUm: pU, rmsMinusUm: nU, dRmsUm: (pU != null && nU != null) ? Math.abs(pU - nU) / 2 : null });
  }
  rows.sort((a, b) => (b.dRmsUm || 0) - (a.dRmsUm || 0));
  return rows;
}

export function summarize(values, thresholdUm, bins) {
  const finite = values.filter(v => isFinite(v));
  const sorted = finite.slice().sort((a, b) => a - b);
  const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
  const std = (sorted.length && mean != null) ? Math.sqrt(sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / sorted.length) : null;
  const q = (p) => sorted.length ? sorted[Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p)))] : null;
  const thr = (thresholdUm != null && isFinite(thresholdUm)) ? +thresholdUm : null;
  let pass = null, yieldPct = null;
  if (thr != null) { pass = finite.reduce((a, v) => a + (v <= thr ? 1 : 0), 0); yieldPct = values.length ? (pass / values.length) * 100 : null; }
  let hist = null;
  if (sorted.length) {
    const lo = sorted[0], hi = sorted[sorted.length - 1], nb = Math.max(8, Math.min(40, bins || 20));
    const w = (hi - lo) / nb || 1;
    hist = { lo, hi, bins: nb, counts: new Array(nb).fill(0) };
    for (const v of sorted) { let b = Math.floor((v - lo) / w); if (b < 0) b = 0; if (b >= nb) b = nb - 1; hist.counts[b]++; }
  }
  return { thresholdUm: thr, yieldPct, meanUm: mean, stdUm: std, bestUm: sorted.length ? sorted[0] : null, worstUm: sorted.length ? sorted[sorted.length - 1] : null, p5Um: q(0.05), p50Um: q(0.5), p95Um: q(0.95), nFailTrace: values.length - finite.length, hist };
}

export function monteCarlo(sys, fields, params, cfg = {}) {
  const trials = Math.max(1, Math.min(20000, cfg.trials || 200)) | 0;
  const seed = (cfg.seed == null ? 12345 : cfg.seed) >>> 0;
  const o = opt(cfg); o.mode = cfg.mode || 'angle';
  const work = cloneSys(sys);
  const comps = normalizedComps(work, cfg);
  const descs = descComps(comps);
  const compRaw = comps.map(() => []);
  const rng = mulberry32(seed), gauss = makeGauss(rng);
  const vals = [];
  for (let t = 0; t < trials; t++) {
    for (const prm of params) applyPerturb(work, prm, prm.sigma * gauss());
    const r = solveComps(work, fields, o, comps);
    for (const prm of params) restorePerturb(work, prm);
    vals.push(r.m == null ? Infinity : r.m * 1000);
    for (let j = 0; j < comps.length; j++) compRaw[j].push(r.deltas[j] * 1000);
  }
  const s = summarize(vals, cfg.thresholdUm, cfg.bins);
  const out = Object.assign({ trials, seed, values: vals, compDesc: descs, compRaw }, s);
  out.compStats = compRaw.map(compStat);
  return out;
}

export function toleranceAnalysis(sys, fields, cfg = {}) {
  const flds = (fields && fields.length) ? fields : [0];
  const params = (cfg.params && cfg.params.length) ? cfg.params : buildParams(sys, cfg);
  const nominalUm = nominalRmsUm(sys, flds, cfg);
  const sens = sensitivity(sys, flds, params, cfg);
  const mcCfg = { ...cfg };
  if (mcCfg.thresholdUm == null && nominalUm != null) mcCfg.thresholdUm = nominalUm * (cfg.thresholdMul || 2);
  const mc = monteCarlo(sys, flds, params, mcCfg);
  return { fields: flds.map(Number), params, nominalUm, thresholdUm: mc.thresholdUm, sensitivity: sens, monteCarlo: mc };
}

// ---- 变物距对焦：扫物距，用补偿器(镜组/像面)保持最佳对焦，输出凸轮曲线 ----
export function objectDistanceFocus(sys, fields, cfg = {}) {
  const objStart = (cfg.objStart != null && isFinite(cfg.objStart)) ? +cfg.objStart : 1000;
  const objEnd = (cfg.objEnd != null && isFinite(cfg.objEnd)) ? +cfg.objEnd : 5000;
  const steps = Math.max(2, Math.min(41, cfg.objSteps || 9)) | 0;
  const baseComps = normalizedComps(sys, cfg);
  const out = { obj: [], rms: [], perComp: baseComps.map(() => []), compDesc: descComps(baseComps) };
  // 对焦判据：中心视场（|值|最小，通常 0）光斑 RMS 最小
  let ci = 0, cb = Infinity;
  for (let i = 0; i < fields.length; i++) { const a = Math.abs(+fields[i] || 0); if (a < cb) { cb = a; ci = i; } }
  const centerFields = [+fields[ci] || 0];
  const o = opt(cfg); o.mode = cfg.mode || 'angle';
  if (o.vigCoefs && o.vigCoefs.length) o.vigCoefs = [o.vigCoefs[ci] || null];
  const work = cloneSys(sys);
  for (let k = 0; k < steps; k++) {
    const D = objStart + (objEnd - objStart) * k / (steps - 1);
    // 物距=物面厚度（与 LDM 一致；同步 objectDist 供追迹使用）
    if (work.surfaces[0]) work.surfaces[0].thi = D;
    work.objectDist = D;
    const cs = normalizedComps(work, cfg);
    const r = solveComps(work, centerFields, o, cs);
    out.obj.push(D);
    out.rms.push(r.m == null ? null : r.m * 1000);
    for (let j = 0; j < cs.length; j++) out.perComp[j].push(r.deltas[j] * 1000);
  }
  return out;
}

// 对焦：按当前物距(物面厚度)求中心视场光斑最小的补偿器行程，并"保留"到 sys（直接移动镜组/像面）
export function focusComps(sys, fields, cfg = {}) {
  let ci = 0, cb = Infinity;
  for (let i = 0; i < fields.length; i++) { const a = Math.abs(+fields[i] || 0); if (a < cb) { cb = a; ci = i; } }
  const centerFields = [+fields[ci] || 0];
  const o = opt(cfg); o.mode = cfg.mode || 'angle';
  if (o.vigCoefs && o.vigCoefs.length) o.vigCoefs = [o.vigCoefs[ci] || null];
  const comps = normalizedComps(sys, cfg);
  if (!comps.length) {
    const range = (cfg.imageRange != null && isFinite(cfg.imageRange) && cfg.imageRange > 0) ? +cfg.imageRange : 20;
    comps.push({ type: 'image', range, delta: 0 });
  }
  const r = solveComps(sys, centerFields, o, comps, true);   // keep=true：把结果留在 sys 上
  return { meritUm: (r.m == null ? null : r.m * 1000), deltas: r.deltas, compDesc: descComps(comps) };
}

export const __internal = { cloneSys, buildSL, rmsOf, merit, applyPerturb, restorePerturb, mulberry32, makeGauss };
