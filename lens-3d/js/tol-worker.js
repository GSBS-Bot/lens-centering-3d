// tol-worker.js — 公差分析 Worker：主线程发系统快照 + 视场 + 配置，这里重建 System 并跑 toleranceAnalysis
import { System } from './model.js?v=0.8.4';
import { toleranceAnalysis } from './analysis/tolerance.js?v=1.5.30';

self.onmessage = (ev) => {
  const m = ev.data || {};
  const id = m.id;
  try {
    const sys = System.deserialize(m.sysJSON);
    const res = toleranceAnalysis(sys, m.fields || [0], m.cfg || {});
    self.postMessage({ id, ok: true, res });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
};
