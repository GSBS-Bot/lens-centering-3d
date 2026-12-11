// tol-worker.js — 公差分析的 Worker
// 作业：
//   kind='analyze'：buildParams + 名义RMS + 灵敏度（一次，供主线程拿 params/阈值）
//   kind='chunk'  ：蒙特卡洛一个分块（按传入 params/trials/seed），返回 values(µm)
//   kind='full'   ：一次性完整（回退/调试用）
import { System } from './model.js?v=0.8.4';
import { buildParams, nominalRmsUm, sensitivity, monteCarlo, toleranceAnalysis } from './analysis/tolerance.js?v=1.5.38';

self.onmessage = (ev) => {
  const m = ev.data || {};
  const id = m.id;
  try {
    const sys = System.deserialize(m.sysJSON);
    const fields = m.fields || [0];
    const cfg = m.cfg || {};
    if (m.kind === 'analyze') {
      const params = buildParams(sys, cfg);
      const nominalUm = nominalRmsUm(sys, fields, cfg);
      const sens = sensitivity(sys, fields, params, cfg);
      const thresholdUm = (cfg.thresholdUm != null) ? cfg.thresholdUm : (nominalUm != null ? nominalUm * (cfg.thresholdMul || 2) : null);
      self.postMessage({ id, ok: true, kind: 'analyze', params, nominalUm, thresholdUm, sensitivity: sens });
      return;
    }
    if (m.kind === 'chunk') {
      const mc = monteCarlo(sys, fields, m.params || [], cfg);
      self.postMessage({ id, ok: true, kind: 'chunk', values: mc.values, comps: mc.comps, compMode: mc.compMode });
      return;
    }
    if (m.kind === 'full') {
      const res = toleranceAnalysis(sys, fields, cfg);
      self.postMessage({ id, ok: true, kind: 'full', res });
      return;
    }
    self.postMessage({ id, ok: false, error: 'unknown kind' });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
};
