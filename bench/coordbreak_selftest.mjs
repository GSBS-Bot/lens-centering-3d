// bench/coordbreak_selftest.mjs — Zemax 坐标断点(COORDBRK) 导入回归
// 断言：断点面被移除；其后表面按断点偏心/倾斜；反向断点把倾角归零。
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(__dirname, '.tmp');
const I = await import('file://' + path.join(tmp, 'import_bench.mjs').replace(/\\/g, '/'));

let fail = 0;
const chk = (ok, msg) => { console.log((ok ? '[PASS] ' : '[FAIL] ') + msg); if (!ok) fail++; };

const txt = [
  'VERS 1', 'MODE SEQ', 'NAME cb', 'UNIT MM',
  'SURF 0', '  TYPE STANDARD', '  DISZ INFINITY',
  'SURF 1', '  TYPE COORDBRK', '  DISZ 0',
  '  PARM 1 0.5', '  PARM 2 0.3', '  PARM 3 1', '  PARM 4 0', '  PARM 5 0', '  PARM 6 0',
  'SURF 2', '  TYPE STANDARD', '  CURV 0', '  DISZ 5', '  GLAS N-BK7 0 0 1.5168 64.17 0', '  DIAM 10',
  'SURF 3', '  TYPE STANDARD', '  CURV 0', '  DISZ 10', '  DIAM 10',
  'SURF 4', '  TYPE COORDBRK', '  DISZ 0',
  '  PARM 1 -0.5', '  PARM 2 -0.3', '  PARM 3 -1', '  PARM 4 0', '  PARM 5 0', '  PARM 6 1',
  'SURF 5', '  TYPE STANDARD', '  CURV 0', '  DISZ 40', '  DIAM 10',
].join('\r\n');

const sys = I.importFile('cb.zmx', txt);
chk(!!sys, '导入成功');
chk(sys.surfaces.length === 4, '坐标断点面已移除 (面数=' + (sys.surfaces ? sys.surfaces.length : '-') + ')');
const s1 = sys.surfaces[1];
chk(Math.abs(s1.decX - 0.5) < 1e-6 && Math.abs(s1.decY - 0.3) < 1e-6, '断点后表面 dec=(0.5,0.3)');
chk(Math.abs(s1.tiltX - 1) < 1e-6, '断点后表面 tiltX=1°');
const after = sys.surfaces[sys.surfaces.length - 1];   // 反向断点之后的像面
chk(Math.abs(after.tiltX) < 1e-6 && Math.abs(after.tiltY) < 1e-6 && Math.abs(after.tiltZ) < 1e-6,
  '反向断点后倾角归零');

// 无断点文件不受影响
const plain = ['SURF 0', '  TYPE STANDARD', '  DISZ INFINITY',
  'SURF 1', '  TYPE STANDARD', '  CURV 0.02', '  DISZ 5', '  GLAS N-BK7 0 0 1.5168 64.17 0', '  DIAM 10',
  'SURF 2', '  TYPE STANDARD', '  CURV 0', '  DISZ 40', '  DIAM 10'].join('\r\n');
const sys2 = I.importFile('plain.zmx', plain);
chk(sys2.surfaces.length === 3 && sys2.surfaces[1].decX === 0 && sys2.surfaces[1].decY === 0, '无断点文件面数/偏心不变');

console.log(fail ? ('\nCOORDBRK SELF-TEST FAILED: ' + fail) : '\nCOORDBRK SELF-TEST OK');
process.exitCode = fail ? 1 : 0;
