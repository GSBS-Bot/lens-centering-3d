// bench/dec_tilt_selftest.mjs — M4 偏心/倾斜追迹回归
// 1) 零偏心/倾斜必须与共轴结果完全一致；2) 偏心/倾斜必须真正改变像点。
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(__dirname, '.tmp');
const M = await import('file://' + path.join(tmp, 'model_bench.mjs').replace(/\\/g, '/'));
const R = await import('file://' + path.join(tmp, 'core_raytrace.mjs').replace(/\\/g, '/'));

function surfaceList(sys) { return sys.surfaces.map((s, i) => ({ z: sys.surfaceZ(i) })); }
function axialTrace(sys) {
  const sl = surfaceList(sys);
  const z0 = sl[1].z - 20;
  return R.traceRay3(sys, sl, [0, 0, z0], [0, 0, 1], 587.6 / 1000, false, false);
}
let fail = 0;
const chk = (ok, msg) => { console.log((ok ? '[PASS] ' : '[FAIL] ') + msg); if (!ok) fail++; };

const base = axialTrace(M.demoSingleElement());
chk(base.ok && isFinite(base.imageX) && isFinite(base.imageY), '轴上光线追迹成功');

let z = M.demoSingleElement();
z.surfaces[1].decX = 0; z.surfaces[1].decY = 0;
z.surfaces[1].tiltX = 0; z.surfaces[1].tiltY = 0; z.surfaces[1].tiltZ = 0;
const zs = axialTrace(z);
chk(Math.abs(zs.imageX - base.imageX) < 1e-12 && Math.abs(zs.imageY - base.imageY) < 1e-12,
  '零偏心/倾斜严格复现共轴结果');

let dx = M.demoSingleElement(); dx.surfaces[1].decX = 1.0;
const rdx = axialTrace(dx);
chk(rdx.ok && Math.abs(rdx.imageX - base.imageX) > 1e-3, 'S1 偏心 X=1mm 改变像点 X (' + rdx.imageX.toFixed(4) + ')');

let dy = M.demoSingleElement(); dy.surfaces[2].decY = 0.5;
const rdy = axialTrace(dy);
chk(rdy.ok && Math.abs(rdy.imageY - base.imageY) > 1e-3, 'S2 偏心 Y=0.5mm 改变像点 Y (' + rdy.imageY.toFixed(4) + ')');

let ty = M.demoSingleElement(); ty.surfaces[1].tiltY = 1.0;
const rty = axialTrace(ty);
chk(rty.ok && Math.abs(rty.imageX - base.imageX) > 1e-3, 'S1 倾斜 Y=1° 改变像点 X (' + rty.imageX.toFixed(4) + ')');

console.log(fail ? ('\nDEC/TILT SELF-TEST FAILED: ' + fail) : '\nDEC/TILT SELF-TEST OK');
process.exitCode = fail ? 1 : 0;
