// tol-worker.js — 公差分析的 Worker
//   kind='analyze'：buildParams + 名义RMS + 灵敏度
//   kind='chunk'  ：蒙特卡洛一个分块，返回 values + 各补偿器行程(compRaw)（主线程合并统计）
//   kind='sweep'  ：变物距对焦扫描（objectDistanceFocus）
//   kind='full'   ：完整（回退/调试）
import { System } from './model.js?v=0.8.4';
import { buildParams, nominalRmsUm, sensitivity, monteCarlo, toleranceAnalysis, objectDistanceFocus } from './analysis/tolerance.js?v=1.5.43';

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
      self.postMessage({ id, ok: true, kind: 'chunk', values: mc.values, compDesc: mc.compDesc, compRaw: mc.compRaw });
      return;
    }
    if (m.kind === 'sweep') {
      const r = objectDistanceFocus(sys, fields, cfg);
      self.postMessage({ id, ok: true, kind: 'sweep', sweep: r });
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
