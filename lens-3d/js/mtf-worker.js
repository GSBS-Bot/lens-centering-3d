// mtf-worker.js — 离焦 MTF 的 Worker
// 作业：
//   kind='wv'  ：追一条波长在某视场的波前(OPD)，返回复瞳 + 参考球心(cx,cy)。refX/refY 由主线程传入（首波长的球心）。
//   kind='ref' ：衍射极限参考曲线 throughFocusMTF（纯数学，无追迹）。
import { System } from './model.js?v=1.5.19';
import { traceWavefront } from './trace.js?v=1.5.43';
import { throughFocusMTF } from './mtf.js?v=1.5.19';

const _sysCache = new Map();     // sysHash -> System
const _wvCache = new Map();      // key -> { ok, cx, cy, pupil }

function getSys(sysJSON, sysHash) {
  if (_sysCache.has(sysHash)) return _sysCache.get(sysHash);
  const s = System.deserialize(sysJSON);
  if (_sysCache.size > 4) _sysCache.clear();
  _sysCache.set(sysHash, s);
  return s;
}
function vkey(v) { return v ? `${(+v.xLo).toFixed(4)},${(+v.yHi).toFixed(4)},${(+v.xHi).toFixed(4)},${(+v.yLo).toFixed(4)}` : 'nil'; }
function refKey(x, y) { return (x == null ? '-' : (+x).toFixed(5)) + ',' + (y == null ? '-' : (+y).toFixed(5)); }

function wavefront(m) {
  const key = m.sysHash + '|' + m.mode + '|' + m.field + '|' + m.nGrid + '|' + m.nm + '|' + vkey(m.vigCoef) + '|' + refKey(m.refX, m.refY);
  if (_wvCache.has(key)) return _wvCache.get(key);
  const sys = getSys(m.sysJSON, m.sysHash);
  const lamUm = (m.nm || 587.56) / 1000;
  const wv = traceWavefront(sys, m.surfaceList, { mode: m.mode, field: +m.field, lambdaUm: lamUm, nGrid: m.nGrid, refX: m.refX, refY: m.refY, vigCoef: m.vigCoef });
  const r = wv.ok
    ? { ok: true, cx: wv.cx, cy: wv.cy, pupil: { re: wv.re, im: wv.im, N: wv.N, R: wv.R, nuC: wv.nuC, weight: m.weight ?? 1, lambdaUm: lamUm } }
    : { ok: false };
  if (_wvCache.size > 48) _wvCache.clear();     // 每项 ~64KB(N=64)，控制在几 MB
  _wvCache.set(key, r);
  return r;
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
    if (m.kind === 'wv') {
      const r = wavefront(m);
      self.postMessage({ id, kind: 'wv', field: m.field, nm: m.nm, ok: r.ok, cx: r.cx, cy: r.cy, pupil: r.pupil });
      return;
    }
    self.postMessage({ id, kind: m.kind || '?', ok: false });
  } catch (e) {
    self.postMessage({ id, kind: m.kind || '?', field: m.field, ok: false, error: String((e && e.message) || e) });
  }
};
