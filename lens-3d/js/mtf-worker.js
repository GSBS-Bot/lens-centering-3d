// mtf-worker.js — 离焦 MTF 的 Worker
// 作业两类：
//   kind='focus'：per-field 波前采样(traceWavefront) + 离焦 OTF(throughFocusMultiColor)
//   kind='ref'  ：衍射极限参考曲线 throughFocusMTF（纯数学，无追迹）
import { System } from './model.js?v=1.5.19';
import { traceWavefront } from './trace.js?v=1.5.19';
import { throughFocusMultiColor, throughFocusMTF } from './mtf.js?v=1.5.19';

const _sysCache = new Map();     // sysHash -> System
const _pupilCache = new Map();   // key -> pupils[]

function getSys(sysJSON, sysHash) {
  if (_sysCache.has(sysHash)) return _sysCache.get(sysHash);
  const s = System.deserialize(sysJSON);
  if (_sysCache.size > 4) _sysCache.clear();
  _sysCache.set(sysHash, s);
  return s;
}
function vkey(v) { return v ? `${(+v.xLo).toFixed(4)},${(+v.yHi).toFixed(4)},${(+v.xHi).toFixed(4)},${(+v.yLo).toFixed(4)}` : 'nil'; }

function getPupils(sys, surfaceList, m) {
  const wlKey = m.wavelengths.map(w => (w.nm) + ':' + (w.weight ?? 1)).join(',');
  const key = m.sysHash + '|' + m.mode + '|' + m.field + '|' + m.nGrid + '|' + wlKey + '|' + vkey(m.vigCoef);
  if (_pupilCache.has(key)) return _pupilCache.get(key);
  const pupils = [];
  let refX, refY;                                   // 复色：各波长共用同一 OPD 参考球心
  for (const w of m.wavelengths) {
    const lamUm = (w.nm || 587.56) / 1000;
    const wv = traceWavefront(sys, surfaceList, { mode: m.mode, field: +m.field, lambdaUm: lamUm, nGrid: m.nGrid, refX, refY, vigCoef: m.vigCoef });
    if (!wv.ok) continue;
    if (refX == null) { refX = wv.cx; refY = wv.cy; }
    pupils.push({ re: wv.re, im: wv.im, N: wv.N, R: wv.R, nuC: wv.nuC, weight: w.weight ?? 1, lambdaUm: lamUm });
  }
  if (_pupilCache.size > 200) _pupilCache.clear();
  _pupilCache.set(key, pupils);
  return pupils;
}

self.onmessage = (ev) => {
  const m = ev.data || {};
  const id = m.id;
  try {
    if (m.kind === 'ref') {
      const arr = (m.s0 > 0) ? throughFocusMTF(m.N || 128, m.R || 31, m.s0, m.w20 || []) : null;
      self.postMessage({ id, kind: 'ref', ok: !!arr, arr });
      return;
    }
    const sys = getSys(m.sysJSON, m.sysHash);
    const pupils = getPupils(sys, m.surfaceList, m);
    if (!pupils.length) { self.postMessage({ id, kind: 'focus', field: m.field, ok: false }); return; }
    const { T, S } = throughFocusMultiColor(pupils, m.nu, m.dz, m.fno);
    self.postMessage({ id, kind: 'focus', field: m.field, ok: true, T, S });
  } catch (e) {
    self.postMessage({ id, kind: m.kind || 'focus', field: m.field, ok: false, error: String((e && e.message) || e) });
  }
};
