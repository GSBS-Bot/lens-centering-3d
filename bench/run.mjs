// bench/run.mjs — 统一回归/对拍入口
// 用法:
//   node bench/run.mjs            # prep + snapshot(JS基线) + optiland(可选) + compare + regress指纹
//   node bench/run.mjs --no-optiland   # 不跑 Python/Optiland
//   npm run bench
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const flags = new Set(process.argv.slice(2));
const noOpt = flags.has('--no-optiland');

function run(label, cmd, cmdArgs) {
  console.log('\n\u25B6 ' + label);
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', shell: false });
  const ok = r.status === 0;
  console.log((ok ? '\u2714 ' : '\u2718 ') + label);
  return ok;
}
const node = process.execPath;
const py = process.platform === 'win32' ? 'python' : 'python3';

let ok = true;
ok = run('prep（拷贝 js 到 .tmp 并去 ?v=）', node, [path.join(__dirname, 'prep.mjs')]) && ok;
ok = run('snapshot（JS 基线 -> bench/golden）', node, [path.join(__dirname, 'snapshot.mjs')]) && ok;

if (!noOpt) {
  const okOpt = run('optiland_ref（Optiland 参考 -> bench/golden_optiland）', py, [path.join(__dirname, 'optiland_ref.py')]);
  if (!okOpt) console.log('（Optiland 步骤失败或未安装：保留已有 golden_optiland，不视为致命错误）');
}
ok = run('compare（JS vs Optiland 逐项对比）', node, [path.join(__dirname, 'compare.mjs')]) && ok;
run('regress（自研指纹快照，仅本地 .tmp）', node, [path.join(__dirname, 'regress.mjs'), path.join(__dirname, '.tmp', 'regress.json')]);

console.log('\n' + (ok ? 'BENCH OK' : 'BENCH 有失败步骤（见上）'));
process.exit(ok ? 0 : 1);
