// main.js — M1 接线：数据模型 -> LDM 表格 + 3D 双向同步
import * as THREE from '../vendor/three/three.module.js?v=0.8.4';
import { OrbitControls } from '../vendor/three/OrbitControls.js?v=0.8.4';
import { System, demoSingleElement, DEMO_LENSES, ELEMENTS } from './model.js?v=0.8.4';
import { buildSystemGroup, buildSurfaceMarker, renderLayoutSVG, layoutBadge, setTheme3D } from './geom.js?v=1.1.10';
import { LDM } from './ldm.js?v=0.8.6';
import { importFile, importFriendJson, exportZmx } from './import.js?v=1.5.31';
import { traceFields, firstOrder, autoVignette, traceSpot, traceIllumination, traceWavefront, traceRayFan, fieldAberrations, longitudinalAberration, bestFocus, toleranceAnalysis, summarize, focusComps, lateralColor } from './trace.js?v=1.5.46';
import { geometricOTFComplex, diffractionLimit, sampleOtfComplex, otfFromPupil, otfFromOpd, throughFocusFromPupil, throughFocusMultiColor, throughFocusMTF, defocusWaves } from './mtf.js?v=1.5.19';

const STATUS = document.querySelector('.status');
const renderFo = document.getElementById('fo');
const resetBtn = document.getElementById('resetView');
const demoSel = document.getElementById('demoSelect');
const fileInput = document.getElementById('fileInput');
const importBtn = document.getElementById('importFile');
const fmodeEl = document.getElementById('fmode');
const fvalsEl = document.getElementById('fvals');
const npupilEl = document.getElementById('npupil');
const wfnEl = document.getElementById('wfn');
const autoVigBtn = document.getElementById('autoVig');
const tabLayout = document.getElementById('tabLayout');
const tabSpot = document.getElementById('tabSpot');
const tabIllum = document.getElementById('tabIllum');
const spotView = document.getElementById('spotView');
const spotMain = document.getElementById('spotMain');
const spotGrid = document.getElementById('spotGrid');
const spotField = document.getElementById('spotField');
const spotZoom = document.getElementById('spotZoom');
const spotZoomVal = document.getElementById('spotZoomVal');
const spotWavelength = document.getElementById('spotWavelength');
const spotAiry = document.getElementById('spotAiry');
const illumView = document.getElementById('illumView');
const illumMain = document.getElementById('illumMain');
const illumGrid = document.getElementById('illumGrid');
const illumN = document.getElementById('illumN');
const illumWavelength = document.getElementById('illumWavelength');
const tabMtf = document.getElementById('tabMtf');
const mtfView = document.getElementById('mtfView');
const mtfMain = document.getElementById('mtfMain');
const mtfAlgo = document.getElementById('mtfAlgo');
const mtfField = document.getElementById('mtfField');
const mtfGrid = document.getElementById('mtfGrid');
const mtfNu = document.getElementById('mtfNu');
const mtfWavelength = document.getElementById('mtfWavelength');
const mtfMode = document.getElementById('mtfMode');
const mtfNuLabel = document.getElementById('mtfNuLabel');
const mtfFocusRange = document.getElementById('mtfFocusRange');
const mtfFocusUnit = document.getElementById('mtfFocusUnit');
const mtfFocusUnitLabel = document.getElementById('mtfFocusUnitLabel');
const mtfFocusCores = document.getElementById('mtfFocusCores');
const tabAber = document.getElementById('tabAber');
const tabTol = document.getElementById('tabTol');
const tolView = document.getElementById('tolView');
const tolMain = document.getElementById('tolMain');
const tolField = document.getElementById('tolField');
const tolWavelength = document.getElementById('tolWavelength');
const tolThiSigma = document.getElementById('tolThiSigma');
const tolRdySigma = document.getElementById('tolRdySigma');
const tolTrials = document.getElementById('tolTrials');
const tolThr = document.getElementById('tolThr');
const tolRunBtn = document.getElementById('tolRunBtn');
const tolStatus = document.getElementById('tolStatus');
const tolNdSigma = document.getElementById('tolNdSigma');
let COMP = [];
const compCount = document.getElementById('compCount');
const compRows = document.getElementById('compRows');
const compAdd = document.getElementById('compAdd');
const compFocus = document.getElementById('compFocus');
const tolComp = document.getElementById('tolComp');
const tolCompA = document.getElementById('tolCompA');
const tolCompB = document.getElementById('tolCompB');
const tolCompRange = document.getElementById('tolCompRange');
const aberView = document.getElementById('aberView');
const aberMain = document.getElementById('aberMain');
const aberType = document.getElementById('aberType');
const aberGrid = document.getElementById('aberGrid');
const aberRange = document.getElementById('aberRange');
const aberField = document.getElementById('aberField');
const aberWavelength = document.getElementById('aberWavelength');
const bestFocusBtn = document.getElementById('bestFocusBtn');
const bestFocusVal = document.getElementById('bestFocusVal');
const bestFocusApply = document.getElementById('bestFocusApply');
let bfShift = null;      // 最近一次「最佳对焦」的像面平移量 mm（+z = 远离镜头）
const vigEl = document.getElementById('fieldVig');

function setStatus(msg, ok) {
  if (STATUS) STATUS.textContent = msg;
  if (ok) STATUS.classList.add('ok'); else STATUS.classList.remove('ok');
}
function fail(err) {
  console.error(err);
  setStatus('报错：' + (err && err.message ? err.message : err));
}

// 按 BOM 正确解码 .zmx/.seq（UTF-16 文件无需 .text() 的 UTF-8 破坏）
function lensTextFromBuffer(buf) {
  const u = new Uint8Array(buf);
  if (u.length > 1 && u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u.length > 1 && u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  return new TextDecoder('utf-8').decode(u);
}
// 载入系统后，把视场/模式/波长/工作F数同步到左侧面板
let pendingAutoVig = false;   // 文件未给 F# → 置 1 并自动渐晕(得到按净口径的 F#)
function applyPanelFromSys() {
  // 视场取自文件读取(sys.fields)；无则仅轴上(0)。不编造 0.707/满场。
  syncFields(sys); renderFieldEditor(); writeFvals();
  if (fmodeEl) fmodeEl.value = (sys.fmode === 'height') ? 'height' : 'angle';
  // 工作F数：文件有 F# 用之；否则置 1 并标记自动渐晕
  const fno = sys.fno;
  if (isFinite(fno) && fno > 0) { if (wfnEl) wfnEl.value = +(+fno).toFixed(2); pendingAutoVig = false; }
  else { if (wfnEl) wfnEl.value = 1; pendingAutoVig = true; }
  renderWaveEditor();
}

// ---------- Three.js scene ----------
const scene = new THREE.Scene();
// 主题：3D 背景/网格随主题切换（面板配色由 css 变量控制）
const THEMES = {
  blue:     { bg:'#0e131a', grid1:'#26313d', grid2:'#1d2631', ray:0xffffff, accent:0x4cc2ff, accentSoft:0x66d9ff, accentEdge:0x8fe6ff, glass:0x86b9e4, glassEdge:0x9fd8ff, glassOpacity:0.20 },
  graphite: { bg:'#141414', grid1:'#333333', grid2:'#242424', ray:0xffffff, accent:0xcfd8e3, accentSoft:0xbfc9d4, accentEdge:0xaab6c2, glass:0xc9d2dc, glassEdge:0xbfc9d4, glassOpacity:0.20 },
  violet:   { bg:'#120e1b', grid1:'#3a2d52', grid2:'#271f37', ray:0xffffff, accent:0xb388ff, accentSoft:0x9d6ff0, accentEdge:0xc9aaff, glass:0xb9a3e8, glassEdge:0xc9aaff, glassOpacity:0.20 },
  forest:   { bg:'#0d1512', grid1:'#28483c', grid2:'#1d3128', ray:0xffffff, accent:0x5fd0a0, accentSoft:0x49b98a, accentEdge:0x8fe6c4, glass:0x92d9bf, glassEdge:0x8fe6c4, glassOpacity:0.20 },
  light:    { bg:'#eef1f5', grid1:'#c7d0d9', grid2:'#dde3e9', ray:0x2b3a48, accent:0x0b7fc4, accentSoft:0x2a9fd6, accentEdge:0x3aa7dd, glass:0x8fb2cf, glassEdge:0x4f7f9e, glassOpacity:0.38 },
};
let rayBaseColor = 0xffffff;
let currentTheme = 'blue';
scene.background = new THREE.Color(THEMES.blue.bg);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);            // 3D 透视
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

// 环境反射（参考 Optiland 的玻璃质感）：竖直渐变 + 两块柔光箱 -> PMREM 环境贴图
function buildStudioEnv() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.00, '#ffffff');
  g.addColorStop(0.40, '#c6d6e6');
  g.addColorStop(0.52, '#5a6572');
  g.addColorStop(1.00, '#0c1016');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  const blob = (cx, cy, r, a) => {
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    rg.addColorStop(0, 'rgba(255,255,255,' + a + ')');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  };
  blob(64, 34, 54, 0.95); blob(196, 44, 40, 0.55);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromEquirectangular(tex);
  tex.dispose(); pm.dispose();
  return rt.texture;
}
try { scene.environment = buildStudioEnv(); } catch (e) { console.warn('environment map failed', e); }
const layout2dEl = document.getElementById('layout2d');   // 2D 剖面 SVG（参考站形式）
const layoutBadgeEl = document.getElementById('layoutBadge');
const vertEl = document.getElementById('vertReadout');    // 3D 顶点坐标小窗

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight('#dcefff', '#10141c', 0.45));
const dir = new THREE.DirectionalLight('#ffffff', 1.25);
dir.position.set(20, 30, 20);
scene.add(dir);
const fill = new THREE.DirectionalLight('#a9c8ff', 0.55);
fill.position.set(-26, -12, 16);
scene.add(fill);
const rim = new THREE.DirectionalLight('#ffffff', 0.8);
rim.position.set(-12, 10, -34);
scene.add(rim);
let grid = new THREE.GridHelper(200, 50, THEMES.blue.grid1, THEMES.blue.grid2);
scene.add(grid);

function applyTheme(name, rerender) {
  if (!THEMES[name]) name = 'blue';
  document.documentElement.dataset.theme = name;
  try { localStorage.setItem('lens3d-theme', name); } catch (e) {}
  const t = THEMES[name];
  rayBaseColor = t.ray;
  currentTheme = name;
  if (scene.background && scene.background.isColor) scene.background.set(t.bg);
  else scene.background = new THREE.Color(t.bg);
  if (grid) {
    scene.remove(grid);
    grid.geometry.dispose();
    if (grid.material) grid.material.dispose();
    grid = new THREE.GridHelper(200, 50, t.grid1, t.grid2);
    scene.add(grid);
  }
  if (typeof setTheme3D === 'function') setTheme3D({
    accent: t.accent, accentSoft: t.accentSoft, accentEdge: t.accentEdge,
    glass: t.glass, glassEdge: t.glassEdge, glassOpacity: t.glassOpacity,
  });
  const sw = document.getElementById('themeSwitch');
  if (sw) sw.querySelectorAll('.theme-dot').forEach(b => b.classList.toggle('active', b.dataset.theme === name));
  if (rerender) { try { rebuildScene(false); renderLayout2D(); refreshActivePanel(); renderCompPanel(); } catch (e) {} }
}
(function initTheme() {
  let saved = 'blue';
  try { saved = localStorage.getItem('lens3d-theme') || 'blue'; } catch (e) {}
  applyTheme(saved, false);
  const sw = document.getElementById('themeSwitch');
  if (sw) sw.addEventListener('click', e => {
    const b = e.target.closest('.theme-dot');
    if (b) applyTheme(b.dataset.theme, true);
  });
})();
const origin = new THREE.AxesHelper(30); origin.material.opacity = 0.25; origin.material.transparent = true;
scene.add(origin);

const rayGroup = new THREE.Group();
scene.add(rayGroup);

// ---------- 数据与 3D 同步 ----------
let sys = demoSingleElement();
let lensGroup = null;
let surfaceList = [];
let lensMeshes = [];
let highlightObj = null;
let frontZ = null;      // 第一个镜片前表面顶点 z（显示裁切起点，物方不显示）

// ---- 视图预设（参考 Zemax 三维布局的方向）：等轴测 / X-Y / Y-Z / X-Z ----
// 坐标约定：光轴=+Z，像面中心=原点(0,0,0)，镜头实体位于 -Z（物方）侧。
const VIEW_PRESETS = {
  iso: { dir: new THREE.Vector3(0.8, -0.45, -0.8).normalize(), up: new THREE.Vector3(0, 1, 0) },
  xy:  { dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0) },   // 从物方看入瞳（X-Y 平面）
  yz:  { dir: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0) },  // 剖面：沿 X 看（Y-Z 平面）
  xz:  { dir: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, -1) }, // 侧面：沿 Y 看（X-Z 平面）
};

let viewMode = '2d';
function setActiveView(mode) {
  viewMode = mode;
  document.querySelectorAll('#viewSeg .vbtn').forEach(b =>
    b.classList.toggle('active', b.dataset.view === mode));
}

// 镜片包围盒 + 像面中心 + 视场光束(仅首面→像面, 不含物方)，作为取景基准
function sceneBox() {
  const box = new THREE.Box3();
  if (lensMeshes.length) for (const m of lensMeshes) box.expandByObject(m);
  else box.set(new THREE.Vector3(-12, -12, -50), new THREE.Vector3(12, 12, 2));
  box.expandByPoint(new THREE.Vector3(0, 0, 0));     // 把像面中心纳入
  // 纳入视场光束(从首面起)，物方不参与
  const clipMin = (frontZ == null) ? -1e9 : frontZ;
  if (lastTrace.fields) for (const fd of lastTrace.fields) {
    const list = (fd.lams && fd.lams.length) ? fd.lams : [{ chief: fd.chief, rays: fd.rays }];
    for (const lam of list) for (const r of (lam.chief ? [lam.chief] : []).concat(lam.rays || [])) {
      if (!r.pts) continue;
      for (const p of r.pts) { if (p.length < 3 || p[2] < clipMin) continue; box.expandByPoint(new THREE.Vector3(p[0], p[1], p[2])); }
    }
  }
  return box;
}

function showLayout2D(on) {
  const cv = document.getElementById('view');
  if (cv) cv.style.display = on ? 'none' : 'block';
  if (layout2dEl) layout2dEl.classList.toggle('show', on);
}
function fitCamera(mode) {
  if (mode === '2d') {                 // 2D 光路作为 3D 视图区的一种视图
    setActiveView('2d');
    showLayout2D(true);
    renderLayout2D();
    return;
  }
  showLayout2D(false);
  const box = sceneBox();
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxdim = Math.max(size.x, size.y, size.z, 40);
  const p = VIEW_PRESETS[mode] || VIEW_PRESETS.iso;
  controls.enableRotate = true;                    // 3D 可用旋转
  controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
  camera.up.copy(p.up);
  camera.position.copy(center).addScaledVector(p.dir, maxdim * 1.7);
  controls.target.copy(center);
  setActiveView(mode);
  controls.update();
}

// ---- 2D 剖面（常驻面板，位于 3D 上方）----
const layout = { scale: 1, tx: 0, ty: 0 };
function layoutApply() {
  const r = layout2dEl.querySelector('#lgRoot');
  if (r) r.setAttribute('transform', `translate(${layout.tx} ${layout.ty}) scale(${layout.scale})`);
}
let selectedSurface = null;   // 当前选中的面（供 2D 高亮）
let _layoutRAF = 0;
function renderLayout2D() {
  if (_layoutRAF) return;
  const raf = (typeof requestAnimationFrame === 'function') ? requestAnimationFrame : (cb => setTimeout(cb, 0));
  _layoutRAF = raf(() => { _layoutRAF = 0; renderLayout2DNow(); });
}
function renderLayout2DNow() {
  if (!surfaceList || !surfaceList.length) return;   // 系统尚未构建
  layout.scale = 1; layout.tx = 0; layout.ty = 0;   // 每次重建回到自适应
  renderLayoutSVG(layout2dEl, sys, surfaceList, {
    rays: collateFieldRays(lastTrace.fields),
    imageMarks: lastTrace.fields.map(fd => ({ y: fd.chief?.imageY, field: fd.field, mode: fd.mode })),
    highlightIdx: selectedSurface,
  });
  layoutApply();
  if (layoutBadgeEl) layoutBadgeEl.textContent = layoutBadge(sys);
}

// ---- M2a：视场光线（瞄准到光阑）+ 一阶量 + 入瞳 ----
const FIELDCOLS = [0x4cc2ff, 0xffb021, 0x3ddc97, 0xb388ff, 0xff7a9c, 0x9ad0ff, 0xe6d36b];
let lastTrace = { fields: [], fo: null, EP: null, vig: null, primaryNm: null };
let primaryNm = null;
let waveState = [];
const WLP = { F: 486.13, d: 587.56, C: 656.27, e: 546.07, g: 435.83 };
const wlTableEl = document.getElementById('wltable');

// 按波长自动配色(可见光谱近似, 十六进制): 400紫→486蓝→546绿→588黄→656红
function wlColor(nm) {
  nm = +nm || 587.56;
  const A = [[400, '#7a3bff'], [435, '#5a5aff'], [486, '#0eb6ff'], [546, '#00d24a'], [588, '#ffb300'], [656, '#ff2d00'], [720, '#ff2d00']];
  const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  if (nm <= A[0][0]) return A[0][1];
  for (let i = 1; i < A.length; i++) {
    if (nm <= A[i][0]) {
      const [n1, c1] = A[i - 1], [n2, c2] = A[i];
      const t = (nm - n1) / (n2 - n1), r = rgb(c1), g = rgb(c2);
      return '#' + r.map((v, j) => Math.round(v + (g[j] - v) * t).toString(16).padStart(2, '0')).join('');
    }
  }
  return A[A.length - 1][1];
}
function effColor(w) { return (w && w.color && String(w.color).trim() !== '') ? w.color : wlColor(+w.nm || 587.56); }

function activeLambdas() {
  const list = waveState.length ? waveState : [{ nm: 587.56, weight: 1, color: '#ffb300', primary: true }];
  let primary = list.findIndex(w => w.primary); if (primary < 0) primary = 0;
  return { lambdas: list.map(w => ({ nm: +w.nm || 587.56, weight: Math.max(0, +w.weight || 0), color: effColor(w) })), primary };
}
function renderWaveEditor() {
  if (!wlTableEl) return;
  wlTableEl.innerHTML = waveState.map((w, i) => `
    <div class="wl-row">
      <input type="radio" name="wlpri" data-i="${i}" ${w.primary ? 'checked' : ''} title="主波长">
      <input class="wlnm" data-i="${i}" data-k="nm" value="${w.nm}" spellcheck="false" title="波长 nm">
      <input data-i="${i}" data-k="weight" type="number" step="0.1" min="0" value="${w.weight}" title="权重">
      <span class="sw" style="background:${effColor(w)}"></span>
      <input data-i="${i}" data-k="color" value="${w.color}" placeholder="空=自动" spellcheck="false" title="颜色(留空自动配色)">
      <button class="del" data-i="${i}" data-act="del" title="删除">✕</button>
    </div>`).join('');
}
function bindWaveEditor() {
  if (!wlTableEl) return;
  wlTableEl.addEventListener('input', e => {
    const t = e.target; if (!t.dataset.i || !t.dataset.k) return;
    const i = +t.dataset.i, k = t.dataset.k;
    waveState[i][k] = (k === 'weight') ? parseFloat(t.value || 0) : t.value;
    refreshField();
  });
  wlTableEl.addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'wlpri' && t.dataset.i != null) {
      const i = +t.dataset.i; waveState.forEach((w, j) => w.primary = (j === i));
      renderWaveEditor(); refreshField();
    }
  });
  wlTableEl.addEventListener('click', e => {
    const b = e.target.closest('.del'); if (!b) return;
    const i = +b.dataset.i; waveState.splice(i, 1);
    if (!waveState.length) waveState = [{ nm: 587.56, weight: 1, color: '#ffb300', primary: true }];
    renderWaveEditor(); refreshField();
  });
  document.getElementById('wlAdd').addEventListener('click', () => {
    waveState.push({ nm: 587.56, weight: 1, color: '', primary: false });   // 颜色留空=自动
    renderWaveEditor(); refreshField();
  });
  document.getElementById('wlPreset').addEventListener('click', () => {
    waveState = [
      { nm: 486.13, weight: 1, color: '#0eb6ff', primary: false },
      { nm: 587.56, weight: 1, color: '#ffb300', primary: true },
      { nm: 656.27, weight: 1, color: '#ff2d00', primary: false },
    ];
    renderWaveEditor(); refreshField();
  });
  document.getElementById('wlOnly').addEventListener('click', () => {
    const w = waveState.find(x => x.primary) || waveState[0] || { nm: 587.56, weight: 1, color: '#ffb300' };
    waveState = [{ ...w, weight: w.weight ?? 1, primary: true }];
    renderWaveEditor(); refreshField();
  });
}
function syncWave(newSys) {
  const wl = (newSys.wavelengths && newSys.wavelengths.length)
    ? newSys.wavelengths
    : [{ nm: 587.56, weight: 1, color: '#ffb300' }];
  waveState = wl.map((w, i) => ({ nm: w.nm, weight: w.weight ?? 1, color: w.color || '', primary: i === newSys.primary }));
}
// ---- 视场编辑（与波长同款表格）与按视场配色 ----
let fieldState = [];
const fldTableEl = document.getElementById('fldtable');
function fieldColorFor(i) {
  const f = fieldState[i];
  if (f && f.color && String(f.color).trim() !== '') return f.color;
  const n = FIELDCOLS[((i % FIELDCOLS.length) + FIELDCOLS.length) % FIELDCOLS.length];
  return '#' + (n >>> 0).toString(16).padStart(6, '0');
}
function syncFields(newSys) {
  const fs = (newSys && newSys.fields && newSys.fields.length) ? newSys.fields : [0];
  fieldState = fs.map((v, i) => ({ value: +v, weight: 1, color: '', primary: i === 0 }));
}
function writeFvals() { if (fvalsEl) fvalsEl.value = fieldState.map(f => f.value).join(' '); }
function renderFieldEditor() {
  if (!fldTableEl) return;
  fldTableEl.innerHTML = fieldState.map((f, i) => `
    <div class="wl-row">
      <input type="radio" name="fldpri" data-i="${i}" ${f.primary ? 'checked' : ''} title="主视场">
      <input data-i="${i}" data-k="value" value="${f.value}" spellcheck="false" title="视场值">
      <input data-i="${i}" data-k="weight" type="number" step="0.1" min="0" value="${f.weight}" title="权重">
      <span class="sw" style="background:${fieldColorFor(i)}"></span>
      <input data-i="${i}" data-k="color" value="${f.color}" placeholder="空=自动" spellcheck="false" title="光线颜色(留空自动配色)">
      <button class="del" data-i="${i}" data-act="del" title="删除">✕</button>
    </div>`).join('');
}
function bindFieldEditor() {
  if (!fldTableEl) return;
  fldTableEl.addEventListener('input', e => {
    const t = e.target; if (t.dataset.i == null || !t.dataset.k) return;
    const i = +t.dataset.i, k = t.dataset.k;
    if (k === 'weight') fieldState[i].weight = parseFloat(t.value || 0);
    else if (k === 'value') fieldState[i].value = t.value;
    else { fieldState[i][k] = t.value; const sw = t.parentElement && t.parentElement.querySelector('.sw'); if (sw) sw.style.background = fieldColorFor(i); }
    writeFvals(); refreshField();
  });
  fldTableEl.addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'fldpri' && t.dataset.i != null) {
      const i = +t.dataset.i; fieldState.forEach((f, j) => f.primary = (j === i));
      renderFieldEditor(); refreshField();
    }
  });
  fldTableEl.addEventListener('click', e => {
    const b = e.target.closest('.del'); if (!b) return;
    fieldState.splice(+b.dataset.i, 1);
    if (!fieldState.length) fieldState = [{ value: 0, weight: 1, color: '', primary: true }];
    writeFvals(); renderFieldEditor(); refreshField();
  });
  const add = document.getElementById('fldAdd');
  if (add) add.addEventListener('click', () => { fieldState.push({ value: 0, weight: 1, color: '', primary: false }); writeFvals(); renderFieldEditor(); refreshField(); });
  const only = document.getElementById('fldOnly');
  if (only) only.addEventListener('click', () => {
    const f = fieldState.find(x => x.primary) || fieldState[0] || { value: 0, weight: 1, color: '' };
    fieldState = [{ ...f, primary: true }]; writeFvals(); renderFieldEditor(); refreshField();
  });
}
function parseFields(v) {
  return String(v || '').split(/[,;\s]+/).map(s => parseFloat(s)).filter(n => isFinite(n));
}
// 把选定视场映射到 sys.vigCoefs（按视场值就近匹配），供点列/照度/MTF 裁剪光瞳
function vigForFields(fields) {
  const all = sys.vigCoefs;
  if (!Array.isArray(all) || !all.length) return null;
  const fl = sys.fields || [];
  return fields.map(fv => {
    let bi = -1, bd = 1e9;
    for (let i = 0; i < fl.length; i++) { const d = Math.abs((fl[i] ?? 0) - fv); if (d < bd) { bd = d; bi = i; } }
    return bi >= 0 ? (all[bi] || null) : null;
  });
}
function updateRays() {
  rayGroup.clear();
  let fields = [], fo = null, EP = null, vig = null;
  try {
    const wfn = parseFloat(wfnEl?.value);
    if (isFinite(wfn) && wfn > 0) { sys.fno = wfn; sys.apmode = 'fno'; }
    const mode = fmodeEl?.value || 'angle';
    const list = parseFields(fvalsEl?.value); if (!list.length) list.push(0);
    const nPupil = Math.max(1, Math.min(33, parseInt(npupilEl?.value, 10) || 15)) | 0;
    const wl = activeLambdas();
    const res = traceFields(sys, surfaceList, { mode, fields: list, nPupil, lambdas: wl.lambdas, primary: wl.primary, vigCoefs: (sys.vigCoefs || null) });
    fields = res.fields; EP = res.EP; primaryNm = res.primaryNm;
    fo = firstOrder(sys, surfaceList);
    let nRay = 0, nVig = 0, nSample = 0, nTrace = 0;
    const addLine = (tr, col, edge, alpha) => {
      if (!tr || !tr.pts) return;
      const pts = clipPts(tr.pts);
      if (!pts || pts.length < 2) return;
      const geo = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])));
      const vigDim = tr.vignetted ? Math.max(0.1, 0.25) : alpha;
      rayGroup.add(new THREE.Line(geo, new THREE.LineBasicMaterial({
        color: col, transparent: true,
        opacity: edge ? Math.min(1, vigDim + 0.15) : vigDim * 0.6,
      })));
    };
    const imgH = traceImageHeight(fields);
    fields.forEach((fd, fi) => {
      const col = adaptHexNum(cssToHex(fieldColorFor(fi)));
      for (const lam of fd.lams) {
        for (const r of lam.rays) { if (imgH > 0 && r.imageY != null && Math.abs(r.imageY) > imgH + 1e-6) continue; nRay++; addLine(r, col, false, 0.5); }
        nSample += lam.nSample || 0;
        nVig += lam.nVig || 0;
        nTrace += lam.nTrace || 0;
        addLine(lam.chief, col, true, lam.primary ? 1.0 : 0.72);
      }
    });
    vig = { nRay, nVig, nSample, nTrace, nField: fields.length };
    // 像面盘直径跟随视场(像高)：刚好包住各视场光线落点
    if (lensGroup) {
      const imgMesh = lensGroup.getObjectByName('imagePlane');
      if (imgMesh) {
        let rImg = 4;
        for (const fd of fields) for (const lam of (fd.lams || [])) {
          for (const r of (lam.chief ? [lam.chief] : []).concat(lam.rays || [])) if (r && r.imageY != null) rImg = Math.max(rImg, Math.abs(r.imageY));
        }
        const R = rImg * 1.12 + 1;
        if (imgMesh.userData.R !== R) {
          imgMesh.userData.R = R;
          imgMesh.geometry.dispose();
          imgMesh.geometry = new THREE.CircleGeometry(R, 96);
          const edge = lensGroup.getObjectByName('imagePlaneEdge');
          if (edge) { edge.geometry.dispose(); edge.geometry = new THREE.EdgesGeometry(new THREE.CircleGeometry(R, 96), 0); }
        }
      }
    }
  } catch (e) { console.error('追迹报错', e); }
  lastTrace = { fields, fo, EP, vig, primaryNm };
  if (renderFo) {
    const f = fo && isFinite(fo.efl);
    const ep = EP ? `入瞳⊙${(EP.epd || 0).toFixed(2)}mm` : '';
    const vt = (vig && vig.nSample) ? `渐晕截断 ${vig.nVig}/${vig.nTrace}/${vig.nSample}` : '';
    const wn = primaryNm ? `@${primaryNm}nm` : '';
    renderFo.textContent = (f ? `EFL=${fo.efl.toFixed(2)}mm · BFL=${fo.bfl.toFixed(2)}mm · F#${fo.fno.toFixed(2)}` : '追迹—') +
      (ep ? ` · ${ep}` : '') + (vt ? ` · ${vt}` : '') + (wn ? ` · ${wn}` : '');
    renderFo.classList.add('show');
  }
  if (vigEl) {
    const ih = fields.map(fd => fd.chief ? (fd.chief.imageY != null ? fd.chief.imageY.toFixed(2) : '—') : '—').join('/');
    const vigOn = Array.isArray(sys.vigCoefs);
    vigEl.textContent = (vig && vig.nSample)
      ? `视场 ${vig.nField} 束 · 被截断/实际追迹/总 ${vig.nVig}/${vig.nTrace}/${vig.nSample} · 显示 ${vig.nRay} · 像高 ${ih}mm` + (vigOn ? ' · 自动渐晕' : '')
      : '未追迹';
    vigEl.classList.toggle('bad', !!(vig && vig.nVig > 0));
  }
  if (autoVigBtn) {
    const on = Array.isArray(sys.vigCoefs);
    autoVigBtn.textContent = on ? '清除渐晕' : '自动渐晕';
    autoVigBtn.classList.toggle('active', on);
  }
}
// 当前像高 = 各视场主光线像高 |imageY| 最大值；超出者视为像圈外光线（不显示）
function traceImageHeight(fields) {
  let h = 0;
  for (const fd of (fields || [])) {
    const y = fd && fd.chief && fd.chief.imageY;
    if (y != null && isFinite(y)) h = Math.max(h, Math.abs(y));
  }
  return h;
}
// 把多视场光线收集成 2D 渲染用数组（按视场分色；从首面起，物方不显示）
function collateFieldRays(fields) {
  const out = [];
  const imgH = traceImageHeight(fields);
  fields.forEach((fd, fi) => {
    const c = adaptHexStr(fieldColorFor(fi));
    for (const lam of fd.lams) {
      if (lam.chief) { const pts = clipPts(lam.chief.pts); if (pts && pts.length >= 2) out.push({ pts, color: c, edge: true, alpha: lam.chief.vignetted ? 0.4 : 1.0 }); }
      for (const r of lam.rays) { if (imgH > 0 && r.imageY != null && Math.abs(r.imageY) > imgH + 1e-6) continue; const pts = clipPts(r.pts); if (pts && pts.length >= 2) out.push({ pts, color: c, alpha: r.vignetted ? 0.25 : 0.7, dash: r.vignetted ? '4 3' : null }); }
    }
  });
  return out;
}
// 裁剪光线到首镜片前表面起（物方不显示）；无 frontZ 时不裁
function clipPts(pts) {
  if (!pts || !pts.length) return pts;
  const c = (frontZ == null) ? -Infinity : (frontZ - 0.5);
  return pts.filter(p => p.length < 3 || p[2] >= c);
}
function cssToHex(c) {
  let s = String(c || '#ffb300');
  if (s[0] === '#') {
    if (s.length === 7) return parseInt(s.slice(1), 16);
    if (s.length === 4) return parseInt('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3].slice(1), 16);
  }
  return 0xffb300;
}
// 浅色主题下把过亮/过浅的颜色压暗，保证白底可读（深色主题原样返回）
function adaptHexNum(n) {
  if (currentTheme !== 'light') return n >>> 0;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const f = lum > 0.55 ? Math.max(0.45, 0.55 / lum) : 1;
  return ((Math.round(r * f) << 16) | (Math.round(g * f) << 8) | Math.round(b * f)) >>> 0;
}
function adaptHexStr(hex) { return '#' + adaptHexNum(cssToHex(hex)).toString(16).padStart(6, '0'); }
// ---- 点列图（M2b 第一步，参照 Zemax 样式）：每视场一子图、按波长分色、含比例尺/RMS·GEO ----
// 艾里斑半径(第一暗环) = 1.22·λ·F#  (λ 转成 mm)
function airyRadius(fno, lambdaUm) {
  if (!isFinite(lambdaUm) || lambdaUm <= 0) return 0;
  return 1.22 * (lambdaUm / 1000) * fno;
}

function setPanelTab(which) {
  const isSpot = which === 'spot';
  const isIllum = which === 'illum';
  const isMtf = which === 'mtf';
  const isAber = which === 'aber';
  const isTol = which === 'tol';
  if (spotView) spotView.classList.toggle('on', isSpot);
  if (illumView) illumView.classList.toggle('on', isIllum);
  if (mtfView) mtfView.classList.toggle('on', isMtf);
  if (aberView) aberView.classList.toggle('on', isAber);
  if (tolView) tolView.classList.toggle('on', isTol);
  if (tabSpot) tabSpot.classList.toggle('active', isSpot);
  if (tabIllum) tabIllum.classList.toggle('active', isIllum);
  if (tabMtf) tabMtf.classList.toggle('active', isMtf);
  if (tabAber) tabAber.classList.toggle('active', isAber);
  if (tabTol) tabTol.classList.toggle('active', isTol);
  if (isSpot) updateSpot();
  else if (isIllum) updateIllum();
  else if (isMtf) updateMtf();
  else if (isAber) updateAber();
  else if (isTol) updateTol();
}
// ======================= 公差（P4 UI）=======================
let _tolPool = null, _tolPoolReq = 0, _tolGen = 0, _tolLast = null, _tolInit = false;
function _tolPoolOK() { return typeof Worker !== 'undefined'; }
function _ensureTolPool(n) {
  try {
    if (!_tolPool) _tolPool = [];
    const url = new URL('./tol-worker.js?v=1.5.45', import.meta.url);
    while (_tolPool.length < n) _tolPool.push({ w: new Worker(url, { type: 'module' }), busy: false });
  } catch (e) { if (!_tolPool) _tolPool = []; }
  return _tolPool;
}
function _runTolPool(n, common, jobs) {
  const pool = _ensureTolPool(n);
  if (!pool || !pool.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const results = new Array(jobs.length);
    let next = 0, done = 0;
    const timer = setTimeout(() => { try { for (const p of pool) p.busy = false; } catch (e) {} resolve(null); }, 60000);
    const pump = () => {
      for (let pi = 0; pi < n && pi < pool.length; pi++) {
        const p = pool[pi]; if (p.busy) continue;
        if (next >= jobs.length) break;
        const idx = next++, job = jobs[idx], id = ++_tolPoolReq; p.busy = true;
        const onMsg = (ev) => {
          if (!ev.data || ev.data.id !== id) return;
          p.w.removeEventListener('message', onMsg); p.busy = false;
          results[idx] = ev.data; done++;
          if (done === jobs.length) { clearTimeout(timer); resolve(results); } else pump();
        };
        p.w.addEventListener('message', onMsg);
        p.w.postMessage({ id, ...common, ...job });
      }
    };
    pump();
  });
}
function _renderTolLoading() {
  if (!tolMain) return;
  try {
    const cs = getComputedStyle(document.documentElement);
    const ac = (cs.getPropertyValue('--accent') || '#4cc2ff').trim();
    const i2 = (cs.getPropertyValue('--ink2') || '#9CAAB4').trim();
    tolMain.setAttribute('viewBox', '0 0 1000 520');
    tolMain.innerHTML = '<g><circle class="calc-spin" cx="500" cy="240" r="16" fill="none" stroke="' + ac + '" stroke-width="3" stroke-dasharray="70 50" stroke-linecap="round"/><text x="500" y="284" text-anchor="middle" font-size="13" font-family="ui-monospace,monospace" fill="' + i2 + '">公差计算中…</text></g>';
  } catch (e) {}
}
function populateTolSelects() {
  if (tolField) {
    const list = parseFields(fvalsEl?.value); if (!list.length) list.push(0);
    const cur = tolField.value;
    const def = list.some(f => Math.abs(+f) < 1e-9) ? '0' : String(list[0]);   // 默认只分析 0 视场
    tolField.innerHTML = '<option value="all">全部</option>' + list.map(f => `<option value="${f}">${f}</option>`).join('');
    tolField.value = (!_tolInit) ? def : ((cur && tolField.querySelector(`option[value="${cur}"]`)) ? cur : def);
  }
  if (tolWavelength) {
    const wl = activeLambdas().lambdas; const cur = tolWavelength.value;
    tolWavelength.innerHTML = '<option value="all">全部(复色)</option><option value="primary">主波长</option>' + wl.map(w => `<option value="${w.nm}">${Math.round(w.nm)}nm</option>`).join('');
    tolWavelength.value = (!_tolInit) ? 'all' : ((cur && tolWavelength.querySelector(`option[value="${cur}"]`)) ? cur : 'all');   // 默认复色
  }
  _tolInit = true;
}
function _tolSync(cfg, fields, trials) {
  try { return toleranceAnalysis(sys, fields, Object.assign({}, cfg, { trials })); } catch (e) { return null; }
}
function updateTol() {
  if (!tolMain) return;
  const gen = ++_tolGen;
  const mode = fmodeEl?.value || 'angle';
  const baseList = parseFields(fvalsEl?.value); if (!baseList.length) baseList.push(0);
  const fsel = tolField?.value || '0';
  const fields = fsel === 'all' ? baseList : [+fsel];
  const wlAll = activeLambdas().lambdas; const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = tolWavelength?.value || 'all';
  let lambdas;
  if (wsel === 'all') lambdas = wlAll.map(w => ({ nm: w.nm, weight: w.weight ?? 1 }));
  else if (wsel === 'primary') lambdas = [{ nm: pri.nm || 587.56, weight: 1 }];
  else { const w = wlAll.find(x => String(x.nm) === wsel) || pri; lambdas = [{ nm: w.nm, weight: 1 }]; }
  const thiSigma = (parseFloat(tolThiSigma?.value) || 0) / 1000;
  const rdySigma = (parseFloat(tolRdySigma?.value) || 0) / 1000;
  const ndSigma = (parseFloat(tolNdSigma?.value) || 0) / 100;
  const totalTrials = Math.max(20, Math.min(20000, parseInt(tolTrials?.value, 10) || 500));
  const thrIn = parseFloat(tolThr?.value);
  const cfg = { mode, nGrid: 11, lambdas, thiSigma, rdySigma, ndSigma, includeNd: ndSigma > 0, vigCoefs: vigForFields(fields) };
  if (isFinite(thrIn) && thrIn > 0) cfg.thresholdUm = thrIn;
  cfg.compensators = COMP.slice();
  _renderTolLoading();
  if (tolStatus) tolStatus.textContent = '计算中…';
  const finish = (res) => {
    if (gen !== _tolGen) return;
    if (tolStatus) tolStatus.textContent = res ? '' : '计算失败';
    if (res) _tolLast = res;
    renderTolSVG(tolMain, res);
  };
  if (!_tolPoolOK()) { finish(_tolSync(cfg, fields, totalTrials)); return; }
  (async () => {
    try {
      const resA = await _runTolPool(1, { sysJSON: sys.toJSON() }, [{ kind: 'analyze', fields, cfg }]);
      if (gen !== _tolGen) return;
      const A = resA && resA[0];
      if (!A || !A.ok) { finish(_tolSync(cfg, fields, totalTrials)); return; }
      const thr = (cfg.thresholdUm != null) ? cfg.thresholdUm : A.thresholdUm;
      const nCpu = (navigator.hardwareConcurrency || 4);
      const chunks = Math.max(1, Math.min(Math.max(1, nCpu - 1), 8, totalTrials));
      const per = Math.ceil(totalTrials / chunks);
      const jobs = [];
      for (let ci = 0, left = totalTrials; ci < chunks && left > 0; ci++) {
        const tt = Math.min(per, left); left -= tt;
        jobs.push({ kind: 'chunk', fields, params: A.params, cfg: Object.assign({}, cfg, { thresholdUm: thr, trials: tt, seed: (12345 + ci * 7919) >>> 0 }) });
      }
      const resC = await _runTolPool(Math.min(chunks, 8), { sysJSON: sys.toJSON() }, jobs);
      if (gen !== _tolGen) return;
      if (!resC) { finish(_tolSync(cfg, fields, totalTrials)); return; }
      let values = [], compDesc = null, compRaw = [];
      for (const r of resC) {
        if (!r || !r.ok) continue;
        if (r.values) values = values.concat(r.values);
        if (r.compDesc) compDesc = r.compDesc;
        if (r.compRaw) { if (!compRaw.length) compRaw = r.compRaw.map(() => []); for (let j = 0; j < r.compRaw.length; j++) compRaw[j] = compRaw[j].concat(r.compRaw[j]); }
      }
      const mcs = summarize(values, thr, 20);
      const mcObj = Object.assign({ trials: totalTrials, seed: 12345, values }, mcs, { compDesc, compRaw });
      if (compDesc) mcObj.compStats = compRaw.map(statOf);
      finish({ fields, params: A.params, nominalUm: A.nominalUm, thresholdUm: thr, sensitivity: A.sensitivity, monteCarlo: mcObj });
    } catch (e) { if (gen === _tolGen) finish(_tolSync(cfg, fields, totalTrials)); }
  })();
}// ======================= 补偿器面板（编辑器）+ 变物距对焦 =======================
function renderCompPanel() {
  if (!compRows) return;
  if (compCount) compCount.textContent = String(COMP.length);
  if (!COMP.length) { compRows.innerHTML = '<div class="comp-empty">无补偿器：点“+ 添加”（默认移动镜组）</div>'; return; }
  compRows.innerHTML = COMP.map((c, i) => {
    const type = c.type === 'image' ? 'image' : 'group';
    const en = c.enabled !== false;
    const dis = type === 'image' ? 'disabled' : '';
    const st = (c.start != null) ? c.start : 2, ed = (c.end != null) ? c.end : 3, lim = (c.limit != null ? c.limit : 0.5);
    return '<div class="comp-row">' +
      '<label><input type="checkbox" data-ci="' + i + '" data-f="enabled" ' + (en ? 'checked' : '') + '> 启用</label>' +
      '<select data-ci="' + i + '" data-f="type"><option value="group"' + (type === 'group' ? ' selected' : '') + '>移动镜组</option><option value="image"' + (type === 'image' ? ' selected' : '') + '>移动像面</option></select>' +
      '<span class="ci">S<input type="number" data-ci="' + i + '" data-f="start" value="' + st + '" ' + dis + '>~S<input type="number" data-ci="' + i + '" data-f="end" value="' + ed + '" ' + dis + '></span>' +
      '<span class="ci">±<input type="number" data-ci="' + i + '" data-f="limit" value="' + lim + '" step="0.1">mm</span>' +
      '<button class="del" data-del="' + i + '" type="button" title="删除">✕</button>' +
      '</div>';
  }).join('');
  compRows.querySelectorAll('[data-ci]').forEach((el) => {
    el.addEventListener('change', () => {
      const i = +el.getAttribute('data-ci'), f = el.getAttribute('data-f'), c = COMP[i]; if (!c) return;
      if (f === 'enabled') c.enabled = el.checked;
      else if (f === 'type') c.type = el.value;
      else if (f === 'start') c.start = parseInt(el.value, 10) || 0;
      else if (f === 'end') c.end = parseInt(el.value, 10) || 0;
      else if (f === 'limit') c.limit = parseFloat(el.value) || 0.5;
      if (f === 'type') renderCompPanel();
      markTolStale();
    });
  });
  compRows.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { COMP.splice(+b.getAttribute('data-del'), 1); renderCompPanel(); markTolStale(); }));
}
function addComp() { COMP.push({ type: 'group', start: 2, end: 3, limit: 0.5, enabled: true }); renderCompPanel(); markTolStale(); }
// 对焦：按当前物距，用所选补偿器(移动镜组/像面)把中心视场光斑调到最小，并重算渐晕
let _focusBusy = false;
async function runFocus() {
  if (_focusBusy || !sys || !surfaceList || !surfaceList.length) return;
  _focusBusy = true;
  if (compFocus) compFocus.disabled = true;
  try {
    const fields = parseFields(fvalsEl ? fvalsEl.value : ''); if (!fields.length) fields.push(0);
    const wl = activeLambdas();
    const cfg = { mode: fmodeEl ? fmodeEl.value : 'angle', nGrid: 9, lambdas: wl.lambdas, primary: wl.primary, compensators: COMP.slice(), vigCoefs: null, imageRange: 20 };
    let bestMerit = Infinity, bestThi = null, prev = Infinity, iters = 0;
    const MAX = 40;
    for (; iters < MAX; iters++) {
      await new Promise(r => setTimeout(r, 0));   // 让 UI 刷新，逐步对焦
      let r = null;
      try { r = focusComps(sys, fields, cfg); } catch (e) { console.error(e); break; }
      if (!r || r.meritUm == null) break;
      const thi = sys.surfaces.map(s => s.thi);
      if (r.meritUm < bestMerit - 1e-6) { bestMerit = r.meritUm; bestThi = thi; }
      setStatus('对焦中… 中心视场 RMS ' + r.meritUm.toFixed(2) + ' µm (步 ' + (iters + 1) + ')', true);
      const moved = r.deltas.some(d => Math.abs(d) > 0.002);
      const gain = prev - r.meritUm;
      prev = r.meritUm;
      if (!moved || gain < 0.002) break;   // 已收敛/不再改善
    }
    if (bestThi) { for (let i = 0; i < sys.surfaces.length; i++) sys.surfaces[i].thi = bestThi[i]; }
    if (!isFinite(bestMerit)) { setStatus('对焦失败：有效光线不足，检查补偿器组面号/限位', false); return; }
    rebuildScene(true);        // 用最终位置重建几何/光线
    refreshTable(0);           // 同步 LDM 厚度
    runAutoVignette(true);     // 强制重算渐晕并重绘
    setStatus('对焦完成：中心视场 RMS ' + bestMerit.toFixed(2) + 'µm · 步进 ' + (iters + 1), true);
  } finally {
    _focusBusy = false;
    if (compFocus) compFocus.disabled = false;
  }
}
function markTolStale() { if (tolStatus && tolView && tolView.classList.contains('on')) tolStatus.textContent = '参数已改，点“运行公差”'; }
function statOf(arr) {
  const c = (arr || []).filter(v => isFinite(v));
  if (!c.length) return { meanUm: null, stdUm: null, maxAbsUm: null };
  const mean = c.reduce((a, b) => a + b, 0) / c.length;
  const std = Math.sqrt(c.reduce((a, b) => a + (b - mean) * (b - mean), 0) / c.length);
  return { meanUm: mean, stdUm: std, maxAbsUm: Math.max.apply(null, c.map(v => Math.abs(v))) };
}
function renderTolSVG(el, res) {
  if (!el) return;
  const W = 1000, H = 520; el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const g = [];
  const mono = 'ui-monospace,monospace';
  g.push(`<text x="20" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="${mono}">公差分析 · 蒙特卡洛(RMS) + 灵敏度 · 面：像面</text>`);
  if (!res || !res.monteCarlo) { g.push(`<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#9caab4" font-size="12" font-family="${mono}">点“运行公差”计算</text>`); el.innerHTML = g.join(''); return; }
  const mc = res.monteCarlo, hist = mc.hist;
  const hx0 = 70, hx1 = 560, hy0 = 70, hy1 = 360;
  g.push(`<rect x="${hx0}" y="${hy0}" width="${(hx1 - hx0)}" height="${(hy1 - hy0)}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<text x="${(hx0 + hx1) / 2}" y="${hy0 - 8}" text-anchor="middle" fill="#E6EDF1" font-size="11.5" font-family="${mono}">RMS 分布（${mc.trials} 次）</text>`);
  if (hist && hist.counts.some(c => c > 0)) {
    const lo = hist.lo, hi = hist.hi, nb = hist.bins;
    const cmax = Math.max(...hist.counts, 1);
    const X = v => hx0 + (v - lo) / (hi - lo || 1) * (hx1 - hx0);
    const bw = (hx1 - hx0) / nb;
    for (let b = 0; b < nb; b++) {
      const c = hist.counts[b]; if (!c) continue;
      const bh = c / cmax * (hy1 - hy0);
      g.push(`<rect x="${(hx0 + b * bw + 1).toFixed(1)}" y="${(hy1 - bh).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${bh.toFixed(1)}" fill="#4cc2ff" opacity=".85"/>`);
    }
    for (let k = 0; k <= 5; k++) { const v = lo + (hi - lo) * k / 5, x = X(v); g.push(`<line x1="${x.toFixed(1)}" y1="${hy1}" x2="${x.toFixed(1)}" y2="${hy1 + 4}" stroke="#9caab4"/>`); g.push(`<text x="${x.toFixed(1)}" y="${hy1 + 16}" text-anchor="middle" fill="#9caab4" font-size="10.5" font-family="${mono}">${v.toFixed(1)}</text>`); }
    if (res.thresholdUm != null && res.thresholdUm > lo && res.thresholdUm < hi) {
      const x = X(res.thresholdUm);
      g.push(`<line x1="${x.toFixed(1)}" y1="${hy0}" x2="${x.toFixed(1)}" y2="${hy1}" stroke="#3ddc97" stroke-width="1.4" stroke-dasharray="5 3"/>`);
      g.push(`<text x="${(x + 4).toFixed(1)}" y="${hy0 + 12}" fill="#3ddc97" font-size="11" font-family="${mono}">阈值 ${res.thresholdUm.toFixed(1)}μm</text>`);
    }
  }
  g.push(`<text x="${(hx0 + hx1) / 2}" y="${hy1 + 34}" text-anchor="middle" fill="#9caab4" font-size="11.5" font-family="${mono}">RMS (μm)</text>`);
  const sx0 = 640, sx1 = 970, sy0 = 70, sy1 = 360, N = Math.min(10, res.sensitivity.length);
  g.push(`<text x="${(sx0 + sx1) / 2}" y="${sy0 - 8}" text-anchor="middle" fill="#E6EDF1" font-size="11.5" font-family="${mono}">灵敏度 Top${N}（±1σ 的 RMS 变化 μm）</text>`);
  const sMax = Math.max(1e-9, ...res.sensitivity.slice(0, N).map(s => s.dRmsUm || 0));
  for (let i = 0; i < N; i++) {
    const s = res.sensitivity[i]; const yy = sy0 + i * ((sy1 - sy0) / Math.max(1, N));
    const w = (s.dRmsUm || 0) / sMax * (sx1 - sx0 - 170);
    g.push(`<text x="${sx0}" y="${(yy + 9).toFixed(1)}" fill="#C8D6E1" font-size="12" font-family="${mono}">${s.label}</text>`);
    g.push(`<rect x="${sx0 + 100}" y="${(yy + 1).toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="11" fill="#ffb021" opacity=".85"/>`);
    g.push(`<text x="${sx0 + 104 + w}" y="${(yy + 9).toFixed(1)}" fill="#E6EDF1" font-size="11" font-family="${mono}">${s.dRmsUm == null ? '—' : s.dRmsUm.toFixed(3)}</text>`);
  }
  const fmt = v => (v == null || !isFinite(v)) ? '—' : v.toFixed(2);
  const y = 400;
  g.push(`<text x="20" y="${y}" fill="#C8D6E1" font-size="12" font-family="${mono}">名义 RMS=${fmt(res.nominalUm)}μm   阈值=${fmt(res.thresholdUm)}μm   良率=${mc.yieldPct == null ? '—' : mc.yieldPct.toFixed(1) + '%'}   均值=${fmt(mc.meanUm)}μm  σ=${fmt(mc.stdUm)}μm</text>`);
  g.push(`<text x="20" y="${y + 22}" fill="#AEBECB" font-size="11.5" font-family="${mono}">分位 P5/P50/P95 = ${fmt(mc.p5Um)} / ${fmt(mc.p50Um)} / ${fmt(mc.p95Um)} μm   最好=${fmt(mc.bestUm)}  最差=${fmt(mc.worstUm)}  失败追迹=${mc.nFailTrace}   参数数=${res.params.length}</text>`);
  g.push(`<text x="20" y="${y + 44}" fill="#AEBECB" font-size="11" font-family="${mono}">注：旋转对称·厚度/半径/nd 扰动·多波长加权；补偿器可选（移动镜组/像面；含则每次扰动后重对焦）；偏心/倾斜待扩展。</text>`);
  if (mc.compDesc && mc.compDesc.length) {
    let ly = y + 66;
    mc.compDesc.forEach((c, j) => {
      const st = (mc.compStats && mc.compStats[j]) || {};
      const lab = c.type === 'image' ? '移动像面' : ('移动镜组 S' + c.a + '~S' + c.b);
      const mv = (st.meanUm == null) ? '—' : (st.meanUm.toFixed(1) + '±' + ((st.stdUm || 0)).toFixed(1) + 'µm');
      g.push(`<text x="20" y="${ly}" fill="#AEBECB" font-size="11" font-family="${mono}">补偿${j + 1} ${lab} · 行程 ${mv}${st.maxAbsUm != null ? '（最大 ' + st.maxAbsUm.toFixed(1) + 'µm）' : ''}</text>`);
      ly += 18;
    });
    g.push(`<text x="20" y="${ly}" fill="#AEBECB" font-size="10.5" font-family="${mono}">（RMS 已在补偿后最佳对焦评估）</text>`);
  }  el.innerHTML = g.join('');
}function populateSpotSelects() {
  if (spotField) {
    const list = parseFields(fvalsEl?.value); if (!list.length) list.push(0);
    const cur = spotField.value;
    spotField.innerHTML = '<option value="all">全部</option>' + list.map(f => `<option value="${f}">${f}</option>`).join('');
    spotField.value = (cur && spotField.querySelector(`option[value="${cur}"]`)) ? cur : 'all';
  }
  if (spotWavelength) {
    const wl = activeLambdas().lambdas;
    const cur = spotWavelength.value;
    spotWavelength.innerHTML = '<option value="all">全部</option>' + wl.map(w => `<option value="${w.nm}">${Math.round(w.nm)}nm</option>`).join('') + '<option value="primary">主波长</option>';
    if (!spotWavelength.querySelector(`option[value="${cur}"]`)) spotWavelength.value = 'all';
  }
}
let _spotLast = null;
function applySpotZoom() {
  if (!_spotLast || !spotMain) return;
  const zr = Math.max(0.2, Math.min(5, (parseFloat(spotZoom?.value) || 100) / 100));   // 相对自动窗口
  if (spotZoomVal) spotZoomVal.textContent = Math.round(zr * 100) + '%';
  renderSpotSVG(spotMain, _spotLast.spots, _spotLast.wlList, _spotLast.gwin / zr, _spotLast.primaryNm, _spotLast.airyR);
}function updateSpot() {
  if (!spotMain) return;
  const nGrid = Math.max(5, Math.min(41, parseInt(spotGrid?.value, 10) || 15)) | 0;
  const wlAll = activeLambdas().lambdas;
  const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = spotWavelength?.value || 'all';
  const wlList = wsel === 'all' ? wlAll : (wsel === 'primary' ? [pri] : wlAll.filter(w => String(w.nm) === wsel));
  const fsel = spotField?.value || 'all';
  const fields = fsel === 'all' ? (parseFields(fvalsEl?.value).length ? parseFields(fvalsEl.value) : [0]) : [+fsel];
  const spots = [];
  let gwin = 1e-3;
  const vigs = vigForFields(fields);
  fields.forEach((fv, fi) => {
    const groups = wlList.map(w => {
      const s = traceSpot(sys, surfaceList, { mode: fmodeEl?.value || 'angle', field: fv, lambdaUm: w.nm / 1000, nGrid, vigCoef: vigs ? vigs[fi] : null });
      return { nm: w.nm, weight: w.weight, color: w.color || '#ffb300', points: s.points };
    });
    // 质心 / RMS / GEO：按波长权重加权（权重全为 0 时退化为等权）
    const rawW = gr => { const v = +gr.weight; return (isFinite(v) && v >= 0) ? v : 1; };
    let wsum = 0;
    for (const gr of groups) wsum += rawW(gr) * gr.points.length;
    const wgtOf = gr => (wsum > 0 ? rawW(gr) : 1);
    if (!(wsum > 0)) { wsum = 0; for (const gr of groups) wsum += gr.points.length; }
    let cx = 0, cy = 0;
    for (const gr of groups) { const wgt = wgtOf(gr); for (const p of gr.points) { cx += wgt * p[0]; cy += wgt * p[1]; } }
    cx /= (wsum || 1); cy /= (wsum || 1);
    let rms = 0, geo = 0;
    for (const gr of groups) { const wgt = wgtOf(gr); for (const p of gr.points) { const dx = p[0] - cx, dy = p[1] - cy, d2 = dx * dx + dy * dy; rms += wgt * d2; if (d2 > geo) geo = d2; } }
    rms = Math.sqrt(rms / (wsum || 1)); geo = Math.sqrt(geo);
    gwin = Math.max(gwin, geo * 1.6);
    spots.push({ field: fv, groups, cx, cy, rms, geo, imageY: cy });
  });
  const fno = (lastTrace.fo && isFinite(lastTrace.fo.fno)) ? lastTrace.fo.fno : (sys.fno || 0);
  const airyR = (spotAiry?.checked && fno > 0) ? airyRadius(fno, pri.nm / 1000) : 0;
  _spotLast = { spots, wlList, gwin, primaryNm: pri.nm, airyR };
  applySpotZoom();
}
// 小字号说明文字按「显示宽度/viewBox 宽度」放大，保证在缩放后的 SVG 里仍然清晰可读
function legible(html, el, vbW) {
  const cw = el && el.clientWidth ? el.clientWidth : 0;
  const inv = (cw > 40 && vbW > 0) ? Math.max(1, vbW / cw) : 1;
  if (inv <= 1.05) return html;
  return html.replace(/font-size="([0-9.]+)"/g, (m, b) => (+b <= 13.5 ? `font-size="${(+b * inv).toFixed(1)}"` : m));
}

function renderSpotSVG(el, spots, wlList, win, primaryNm, airyR) {
  const pad = 10, headerH = 30, cellW = 250, plotSize = 168, titleH = 22, imgH = 20, gap = 14, tableH = 78;
  const cols = Math.max(1, spots.length);   // 一字排开：每视场一列
  const rows = Math.ceil(spots.length / cols);
  const W = pad * 2 + cols * cellW + (cols - 1) * gap;
  const _cw = el.clientWidth || 0;
  const S = (_cw > 40) ? Math.max(1, W / _cw) : 1;
  const H = headerH + rows * (plotSize + titleH + imgH + 10) + (rows - 1) * gap + tableH * S + pad;
  const mode = fmodeEl?.value || 'angle';
  const g = [];
  g.push(`<text x="${pad}" y="18" fill="#E6EDF1" font-size="13" font-weight="600" font-family="ui-monospace,monospace">点列图 · 面： 像面</text>`);
  // 右上波长图例
  const _lgStep = 56 * S;
  let lx = W - pad - _lgStep * wlList.length;
  for (const w of wlList) {
    g.push(`<circle cx="${lx + 5}" cy="12" r="4.5" fill="${adaptHexStr(w.color)}"/>`);
    g.push(`<text x="${lx + 14}" y="16" fill="#9caab4" font-size="11" text-anchor="start" font-family="ui-monospace,monospace">${w.nm.toFixed(2)}</text>`);
    lx += _lgStep;
  }
  const sc = (plotSize / 2) / win;
  spots.forEach((s, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const x = pad + col * (cellW + gap), y = headerH + row * (plotSize + titleH + imgH + 10 + gap);
    const fieldLabel = mode === 'height' ? `像高: ${s.field.toFixed(2)} (mm)` : `物面: ${s.field.toFixed(2)} (度)`;
    g.push(`<text x="${x}" y="${y + 12}" fill="#E6EDF1" font-size="11.5" font-family="ui-monospace,monospace">${fieldLabel}</text>`);
    const px = x, py = y + 16;
    // 网格背景
    for (let k = 0; k <= 10; k++) {
      const off = k / 10 * plotSize;
      g.push(`<line x1="${(px + off).toFixed(1)}" y1="${py}" x2="${(px + off).toFixed(1)}" y2="${py + plotSize}" stroke="#1b232d" stroke-width="1"/>`);
      g.push(`<line x1="${px}" y1="${(py + off).toFixed(1)}" x2="${px + plotSize}" y2="${(py + off).toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    }
    g.push(`<rect x="${px}" y="${py}" width="${plotSize}" height="${plotSize}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
    g.push(`<clipPath id="spotC${i}"><rect x="${px}" y="${py}" width="${plotSize}" height="${plotSize}"/></clipPath>`);
    g.push(`<g clip-path="url(#spotC${i})">`);
    // 点(按波长分色)；质心为原点
    const cX = px + plotSize / 2, cY = py + plotSize / 2;
    const priIdx = Math.max(0, s.groups.findIndex(gr => Math.abs(gr.nm - primaryNm) < 1e-6));
    const order = s.groups.map((gr, gi) => ({ gr, gi }))
      .sort((a, b) => (a.gi === priIdx ? 1 : 0) - (b.gi === priIdx ? 1 : 0));
    for (const { gr, gi } of order) {
      if (!gr.points || !gr.points.length) continue;
      let d = '';
      for (const p of gr.points) d += `M${(cX + (p[0] - s.cx) * sc).toFixed(2)} ${(cY - (p[1] - s.cy) * sc).toFixed(2)}h0`;
      g.push(`<path d="${d}" fill="none" stroke="${adaptHexStr(gr.color)}" stroke-width="2" stroke-linecap="round" opacity="${gi === priIdx ? 1 : 0.75}"/>`);
    }
    g.push(`<circle cx="${cX}" cy="${cY}" r="0" fill="none"/>`);
    if (airyR > 0) g.push(`<circle cx="${cX}" cy="${cY}" r="${(airyR * sc).toFixed(2)}" fill="none" stroke="#3ddc97" stroke-width="1" stroke-dasharray="3 2" opacity=".8"/>`);
    g.push('</g>');
    // 左侧比例尺(窗口半宽 wn=win, 标注盒宽 2*win, μm)
    const sbX = px - 4;
    g.push(`<line x1="${sbX}" y1="${py}" x2="${sbX}" y2="${py + plotSize}" stroke="#9caab4" stroke-width="1"/>`);
    g.push(`<line x1="${sbX - 4}" y1="${py}" x2="${sbX}" y2="${py}" stroke="#9caab4"/>`);
    g.push(`<text x="${sbX - 5}" y="${py + 4}" fill="#9caab4" font-size="9" text-anchor="end" font-family="ui-monospace,monospace">${(win * 2000).toFixed(0)}</text>`);
    // 像面
    g.push(`<text x="${x}" y="${py + plotSize + 18}" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">像面: ${Math.abs(s.imageY || 0).toFixed(3)} mm</text>`);
  });
  // 底部 RMS / GEO 表
  const ty = headerH + rows * (plotSize + titleH + imgH + 10) + (rows - 1) * gap + 6;
  g.push(`<text x="${pad}" y="${ty + 14 * S}" fill="#C8D6E1" font-size="11.5" font-family="ui-monospace,monospace">视场      : ${spots.map((s, i) => ('' + (i + 1))).join('          ')}</text>`);
  g.push(`<text x="${pad}" y="${ty + 30 * S}" fill="#C8D6E1" font-size="11.5" font-family="ui-monospace,monospace">RMS 半径  : ${spots.map(s => (s.rms * 1000).toFixed(1)).join('       ')}</text>`);
  g.push(`<text x="${pad}" y="${ty + 46 * S}" fill="#C8D6E1" font-size="11.5" font-family="ui-monospace,monospace">GEO 半径  : ${spots.map(s => (s.geo * 1000).toFixed(1)).join('       ')}</text>`);
  g.push(`<text x="${pad}" y="${ty + 64 * S}" fill="#AEBECB" font-size="11" font-family="ui-monospace,monospace">单位 μm · 中心: 加权质心 · RMS 按波长权重 · 窗口 ±${(win * 1000).toFixed(0)}μm @${Math.round(primaryNm)}nm</text>`);
  el.setAttribute('viewBox', `0 0 ${Math.ceil(W)} ${Math.ceil(H)}`);
  el.innerHTML = legible(g.join(''), el, W);
}

// ---- 像差图（M2b 第二步）：光扇图 / 场曲·像散 / 畸变 ----
function populateAberSelects() {
  if (aberField) {
    const list = parseFields(fvalsEl?.value); if (!list.length) list.push(0);
    const cur = aberField.value;
    aberField.innerHTML = '<option value="all">全部</option>' + list.map(f => `<option value="${f}">${f}</option>`).join('');
    aberField.value = (cur && aberField.querySelector(`option[value="${cur}"]`)) ? cur : 'all';
  }
  if (aberWavelength) {
    const wl = activeLambdas().lambdas; const cur = aberWavelength.value;
    aberWavelength.innerHTML = '<option value="all">全部</option><option value="primary">主波长</option>' + wl.map(w => `<option value="${w.nm}">${Math.round(w.nm)}nm</option>`).join('');
    aberWavelength.value = (cur && aberWavelength.querySelector(`option[value="${cur}"]`)) ? cur : 'all';
  }
}
function updateAber() {
  if (!aberMain) return;
  const type = aberType?.value || 'fan';
  const nGrid = Math.max(5, Math.min(81, parseInt(aberGrid?.value, 10) || 21)) | 0;
  const mode = fmodeEl?.value || 'angle';
  const wlAll = activeLambdas().lambdas; const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = aberWavelength?.value || 'all';
  const wlList = wsel === 'all' ? wlAll : (wsel === 'primary' ? [pri] : wlAll.filter(w => String(w.nm) === wsel));
  const baseList = parseFields(fvalsEl?.value); if (!baseList.length) baseList.push(0);
  const fsel = aberField?.value || 'all';
  const lamPri = pri.nm / 1000;
  if (type === 'fan') {
    const fields = fsel === 'all' ? baseList : [+fsel];
    const fans = fields.map(fv => ({
      field: fv,
      groups: wlList.map(w => ({ nm: w.nm, color: w.color || '#ffb300', fan: traceRayFan(sys, surfaceList, { mode, field: fv, lambdaUm: w.nm / 1000, refLambdaUm: lamPri, nGrid }) })),
    }));
    renderAberFanSVG(aberMain, fans, wlList, mode, pri.nm);
  } else if (type === 'lsa') {
    const res = longitudinalAberration(sys, surfaceList, { lambdas: wlList, nGrid: Math.max(41, nGrid) });
    renderAberLsaSVG(aberMain, res, pri.nm);
  } else {
    // 场曲/畸变/垂轴色差：0→最大视场均匀采样（否则只有设计视场几个点，曲线是折线）
    let fields;
    if (fsel === 'all') {
      let fmax = Math.max(...baseList.map(Math.abs), 0);
      if (!(fmax > 0)) fmax = (isFinite(sys.maxField) && sys.maxField > 0) ? sys.maxField : (mode === 'height' ? 10 : 20);
      const nf = Math.max(9, Math.min(41, nGrid)) | 0;
      const set = new Set();
      for (let k = 0; k < nf; k++) set.add(fmax * k / (nf - 1));
      for (const t of [0.02, 0.05, 0.1, 0.2, 0.4, 0.7]) set.add(fmax * t);   // 近轴区加密，畸变曲线更顺
      for (const f of baseList) set.add(Math.abs(f));
      fields = [...set].sort((a, b) => a - b);
    } else fields = [+fsel];
    if (type === 'lca') {
      const res = lateralColor(sys, surfaceList, { mode, fields, lambdas: wlAll, primaryNm: pri.nm });
      renderAberLcaSVG(aberMain, res, mode, pri.nm);
    } else {
      const res = fieldAberrations(sys, surfaceList, { mode, fields, lambdas: wlList });
      renderAberFdSVG(aberMain, res, mode, pri.nm);
    }
  }
}
function renderAberFanSVG(el, fans, wlList, mode, primaryNm) {
  clearHover(el);
  const pad = 10, headerH = 30, cellW = 250, plotSize = 168, titleH = 22, gap = 14;
  const cols = Math.max(1, fans.length);
  const W = pad * 2 + cols * cellW + (cols - 1) * gap;
  const _cw = el.clientWidth || 0;
  const S = (_cw > 40) ? Math.max(1, W / _cw) : 1;
  const H = headerH + titleH + plotSize + 30 * S + pad;
  let emax = 0;
  for (const f of fans) for (const grp of f.groups) {
    const fan = grp.fan; if (!fan || !fan.ok) continue;
    for (const a of fan.mer) if (a.e != null) emax = Math.max(emax, Math.abs(a.e));
    for (const a of fan.sag) if (a.e != null) emax = Math.max(emax, Math.abs(a.e));
  }
  if (!(emax > 0)) emax = 1e-3;
  emax *= 1.15;
  const g = [];
  g.push(`<text x="${pad}" y="18" fill="#E6EDF1" font-size="13" font-weight="600" font-family="ui-monospace,monospace">光扇图 (Ray Fan) · 面： 像面</text>`);
  const _lgStep = 56 * S;
  let lx = W - pad - _lgStep * wlList.length;
  for (const w of wlList) {
    g.push(`<circle cx="${lx + 5}" cy="12" r="4.5" fill="${adaptHexStr(w.color)}"/>`);
    g.push(`<text x="${lx + 14}" y="16" fill="#9caab4" font-size="11" text-anchor="start" font-family="ui-monospace,monospace">${w.nm.toFixed(2)}</text>`);
    lx += _lgStep;
  }
  const scY = (plotSize / 2) / emax;
  fans.forEach((f, i) => {
    const x = pad + i * (cellW + gap), y = headerH;
    const fieldLabel = mode === 'height' ? `像高: ${f.field.toFixed(2)} (mm)` : `物面: ${f.field.toFixed(2)} (度)`;
    g.push(`<text x="${x}" y="${y + 12}" fill="#E6EDF1" font-size="11.5" font-family="ui-monospace,monospace">${fieldLabel}</text>`);
    const px = x + 26, py = y + 18;
    for (let k = 0; k <= 4; k++) {
      const off = k / 4 * plotSize;
      g.push(`<line x1="${(px + off).toFixed(1)}" y1="${py}" x2="${(px + off).toFixed(1)}" y2="${py + plotSize}" stroke="#1b232d" stroke-width="1"/>`);
      g.push(`<line x1="${px}" y1="${(py + off).toFixed(1)}" x2="${px + plotSize}" y2="${(py + off).toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    }
    const cX = px + plotSize / 2, cY = py + plotSize / 2;
    g.push(`<line x1="${px}" y1="${cY}" x2="${px + plotSize}" y2="${cY}" stroke="#39424d" stroke-width="1"/>`);
    g.push(`<line x1="${cX}" y1="${py}" x2="${cX}" y2="${py + plotSize}" stroke="#39424d" stroke-width="1"/>`);
    g.push(`<rect x="${px}" y="${py}" width="${plotSize}" height="${plotSize}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
    for (const grp of f.groups) {
      const fan = grp.fan; if (!fan || !fan.ok) continue;
      const pts = (arr) => arr.filter(a => a.e != null).map(a => `${(cX + a.p * (plotSize / 2)).toFixed(1)},${(cY - a.e * scY).toFixed(1)}`).join(' ');
      const mp = pts(fan.mer), sp = pts(fan.sag);
      if (mp) g.push(`<polyline points="${mp}" fill="none" stroke="${adaptHexStr(grp.color)}" stroke-width="1.4"/>`);
      if (sp) g.push(`<polyline points="${sp}" fill="none" stroke="${adaptHexStr(grp.color)}" stroke-width="1.4" stroke-dasharray="4 2"/>`);
    }
    g.push(`<text x="${px - 4}" y="${py + 8}" text-anchor="end" fill="#9caab4" font-size="9" font-family="ui-monospace,monospace">+${(emax * 1000).toFixed(0)}</text>`);
    g.push(`<text x="${px - 4}" y="${py + plotSize}" text-anchor="end" fill="#9caab4" font-size="9" font-family="ui-monospace,monospace">-${(emax * 1000).toFixed(0)}</text>`);
    g.push(`<text x="${cX}" y="${py + plotSize + 14}" text-anchor="middle" fill="#6D7B86" font-size="9" font-family="ui-monospace,monospace">Px/Py → ±1</text>`);
  });
  g.push(`<text x="${pad}" y="${H - 8 * S}" fill="#AEBECB" font-size="11" font-family="ui-monospace,monospace">实线=子午(εy~Py) · 虚线=弧矢(εx~Px) · 纵轴 μm @${Math.round(primaryNm)}nm · 相对主光线像点</text>`);
  el.setAttribute('viewBox', `0 0 ${Math.ceil(W)} ${Math.ceil(H)}`);
  el.innerHTML = legible(g.join(''), el, W);
}
function renderAberFdSVG(el, res, mode, primaryNm) {
  clearHover(el);
  const W = 1000, H = 500;
  const mt = 56, ph = 280;
  const lx0 = 76, lw = 380, rx0 = 566, rw = 380;
  const items = (res.items || []).filter(o => o.ok && o.perWl && o.perWl.some(p => p.ok));
  const wl = res.wl || [];
  const g = [];
  g.push(`<text x="20" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="ui-monospace,monospace">场曲 / 畸变 · 面：像面</text>`);
  if (!items.length) { el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = g.join('') + `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#9caab4" font-size="12">无数据</text>`; return; }
  const vmax = Math.max(...items.map(o => Math.abs(o.field)), 1e-9);
  let fmax = 0, dmax = 0;
  for (const o of items) for (const p of o.perWl) {
    if (!p.ok) continue;
    if (p.tFocus != null) fmax = Math.max(fmax, Math.abs(p.tFocus));
    if (p.sFocus != null) fmax = Math.max(fmax, Math.abs(p.sFocus));
    if (isFinite(p.dist)) dmax = Math.max(dmax, Math.abs(p.dist));
  }
  if (!(fmax > 0)) fmax = 1e-3;
  if (!(dmax > 0)) dmax = 0.5;
  const fm = fmax * 1.15, dm = dmax * 1.2;
  const ys = f => mt + ph - (f / vmax) * ph;
  const xT = v => lx0 + lw / 2 + (v / fm) * (lw / 2);
  const xD = v => rx0 + rw / 2 + (v / dm) * (rw / 2);
  const mono = 'ui-monospace,monospace';
  for (let k = -2; k <= 2; k++) {
    const v = (k / 2) * fm, x = xT(v);
    g.push(`<line x1="${x.toFixed(1)}" y1="${mt}" x2="${x.toFixed(1)}" y2="${mt + ph}" stroke="${k === 0 ? '#6D7B86' : '#1b232d'}" stroke-width="${k === 0 ? 1.2 : 1}"/>`);
    g.push(`<text x="${x.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">${v.toFixed(2)}</text>`);
    const u = (k / 2) * dm, xx = xD(u);
    g.push(`<line x1="${xx.toFixed(1)}" y1="${mt}" x2="${xx.toFixed(1)}" y2="${mt + ph}" stroke="${k === 0 ? '#6D7B86' : '#1b232d'}" stroke-width="${k === 0 ? 1.2 : 1}"/>`);
    g.push(`<text x="${xx.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">${u.toFixed(2)}</text>`);
  }
  for (let k = 0; k <= 4; k++) {
    const f = vmax * k / 4, y = ys(f);
    g.push(`<line x1="${lx0}" y1="${y.toFixed(1)}" x2="${lx0 + lw}" y2="${y.toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<line x1="${rx0}" y1="${y.toFixed(1)}" x2="${rx0 + rw}" y2="${y.toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${lx0 - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9caab4" font-size="11" font-family="${mono}">${f.toFixed(vmax < 5 ? 2 : 1)}</text>`);
  }
  const fldLab = mode === 'height' ? '视场 (mm)' : '视场 (°)';
  g.push(`<text transform="translate(${lx0 - 52} ${mt + ph / 2}) rotate(-90)" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">${fldLab}</text>`);
  g.push(`<rect x="${lx0}" y="${mt}" width="${lw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<rect x="${rx0}" y="${mt}" width="${rw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<text x="${lx0 + lw / 2}" y="${mt - 8}" text-anchor="middle" fill="#E6EDF1" font-size="11.5" font-family="${mono}">场曲 (T 实线 / S 虚线)</text>`);
  g.push(`<text x="${rx0 + rw / 2}" y="${mt - 8}" text-anchor="middle" fill="#E6EDF1" font-size="11.5" font-family="${mono}">F-Tan(Theta) 畸变</text>`);
  g.push(`<text x="${lx0 + lw / 2}" y="${mt + ph + 34}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">毫米</text>`);
  g.push(`<text x="${rx0 + rw / 2}" y="${mt + ph + 34}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">百分比</text>`);
  for (const w of wl) {
    const T = [], S = [], C = [];
    for (const o of items) {
      const p = o.perWl.find(q => q.nm === w.nm && q.ok);
      if (!p) continue;
      const fy = ys(Math.abs(o.field)).toFixed(1);
      if (p.tFocus != null) T.push(`${xT(p.tFocus).toFixed(1)},${fy}`);
      if (p.sFocus != null) S.push(`${xT(p.sFocus).toFixed(1)},${fy}`);
      if (isFinite(p.dist)) C.push(`${xD(p.dist).toFixed(1)},${fy}`);
    }
    const col = adaptHexStr(w.color);
    if (T.length >= 2) g.push(`<polyline points="${T.join(' ')}" fill="none" stroke="${col}" stroke-width="1.6"/>`);
    if (S.length >= 2) g.push(`<polyline points="${S.join(' ')}" fill="none" stroke="${col}" stroke-width="1.6" stroke-dasharray="4 2"/>`);
    if (C.length >= 2) g.push(`<polyline points="${C.join(' ')}" fill="none" stroke="${col}" stroke-width="1.6"/>`);
  }
  let lgx = lx0;
  for (const w of wl) {
    g.push(`<line x1="${lgx}" y1="${mt + ph + 52}" x2="${lgx + 14}" y2="${mt + ph + 52}" stroke="${adaptHexStr(w.color)}" stroke-width="1.8"/>`);
    g.push(`<text x="${lgx + 18}" y="${mt + ph + 56}" fill="#9caab4" font-size="11" font-family="${mono}">${w.nm.toFixed(1)}</text>`);
    lgx += 74;
  }
  const last = items[items.length - 1];
  const pp = last.perWl.find(p => p.ok && Math.abs(p.nm - primaryNm) < 1e-6) || last.perWl.find(p => p.ok) || { nm: primaryNm };
  let dMax = 0;
  for (const o of items) { const p = o.perWl.find(q => q.nm === pp.nm && q.ok); if (p && isFinite(p.dist)) dMax = Math.max(dMax, Math.abs(p.dist)); }
  const by = 392, bh = 104;
  g.push(`<rect x="${lx0 - 6}" y="${by}" width="${lw + 12}" height="${bh}" fill="none" stroke="#39424d" stroke-width="1"/>`);
  g.push(`<rect x="${rx0 - 6}" y="${by}" width="${rw + 12}" height="${bh}" fill="none" stroke="#39424d" stroke-width="1"/>`);
  const fldStr = mode === 'height' ? vmax.toFixed(3) + ' 毫米' : vmax.toFixed(2) + ' 度';
  const txt = (x, y, s, c) => g.push(`<text x="${x}" y="${y}" fill="${c || '#dce7f0'}" font-size="15" font-family="${mono}">${s}</text>`);
  txt(lx0, by + 20, '场曲', '#E6EDF1');
  txt(rx0, by + 20, `F-Tan(Theta) 畸变`, '#E6EDF1');
  txt(lx0, by + 46, `最大视场 = ${fldStr}`);
  txt(lx0, by + 70, `弧矢场曲 = ${(pp.sFocus || 0).toFixed(4)} 毫米`);
  txt(lx0, by + 94, `子午场曲 = ${(pp.tFocus || 0).toFixed(4)} 毫米`);
  txt(rx0, by + 46, `最大视场 = ${fldStr}`);
  txt(rx0, by + 70, `最大畸变 = ${dMax.toFixed(4)}%`);
  txt(rx0, by + 94, `波长 = ${pp.nm.toFixed(1)} nm`);
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = legible(g.join(''), el, W);
}
function renderAberLsaSVG(el, res, primaryNm) {
  const W = 1000, H = 500;
  const mt = 64, ph = 300, lx0 = 92, lw = 600;
  const rbx = 712, rby = 64, rbw = 274, rbh = 300;
  const mono = 'ui-monospace,monospace';
  const perWl = (res.perWl || []).filter(w => w.ok && w.pts && w.pts.length);
  const g = [];
  g.push(`<text x="20" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="${mono}">纵向球差 (Longitudinal Aberration) · 轴上 · 面：像面</text>`);
  if (!perWl.length) {
    el.setAttribute('viewBox', `0 0 ${W} ${H}`);
    el.innerHTML = g.join('') + `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#9caab4" font-size="12">无数据</text>`;
    return;
  }
  let lmax = 0;
  for (const w of perWl) for (const q of w.pts) if (q.lsa != null) lmax = Math.max(lmax, Math.abs(q.lsa));
  const zParax = res.zParax || 0;
  const zImg = res.zImage || 0;
  const zP = zParax - zImg;   // 近轴焦点相对像面(0=像面)；友站以像面为零点
  const imgRel = 0 - zParax;                    // 像面相对近轴焦面
  lmax = Math.max(lmax, Math.abs(zP), 1e-4);
  const lm = lmax * 1.15;
  const xs = v => lx0 + lw / 2 + (v / lm) * (lw / 2);
  const yp = p => mt + ph / 2 - p * ph / 2;
  for (let k = -2; k <= 2; k++) {
    const v = (k / 2) * lm, x = xs(v);
    g.push(`<line x1="${x.toFixed(1)}" y1="${mt}" x2="${x.toFixed(1)}" y2="${mt + ph}" stroke="${k === 0 ? '#6D7B86' : '#1b232d'}" stroke-width="${k === 0 ? 1.2 : 1}"/>`);
    g.push(`<text x="${x.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">${v.toFixed(3)}</text>`);
  }
  for (let k = -2; k <= 2; k++) {
    const p = k / 2, y = yp(p);
    g.push(`<line x1="${lx0}" y1="${y.toFixed(1)}" x2="${lx0 + lw}" y2="${y.toFixed(1)}" stroke="${k === 0 ? '#6D7B86' : '#1b232d'}" stroke-width="${k === 0 ? 1.2 : 1}"/>`);
    g.push(`<text x="${lx0 - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9caab4" font-size="11" font-family="${mono}">${(p).toFixed(1)}</text>`);
  }
  g.push(`<text transform="translate(${lx0 - 52} ${mt + ph / 2}) rotate(-90)" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">归一化瞳高</text>`);
  g.push(`<rect x="${lx0}" y="${mt}" width="${lw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<text x="${lx0 + lw / 2}" y="${mt - 8}" text-anchor="middle" fill="#E6EDF1" font-size="11.5" font-family="${mono}">焦移 (mm)</text>`);
  g.push(`<text x="${lx0 + lw / 2}" y="${mt + ph + 34}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">毫米（0 = 像面，负 = 靠向镜头）</text>`);
  // 近轴焦点位置（相对像面；像面本身在 x=0）
  if (Math.abs(zP) > 1e-6) {
    const xi = xs(zP);
    g.push(`<line x1="${xi.toFixed(1)}" y1="${mt}" x2="${xi.toFixed(1)}" y2="${mt + ph}" stroke="#ffb300" stroke-width="1.2" stroke-dasharray="5 3" opacity=".9"/>`);
    g.push(`<text x="${(xi + 4).toFixed(1)}" y="${mt + 12}" fill="#ffb300" font-size="11" font-family="${mono}">近轴焦点</text>`);
  }
  // 最佳像面（点击「最佳对焦」后出现）
  if (typeof bfShift === 'number' && isFinite(bfShift)) {
    const xb = xs(bfShift);
    g.push(`<line x1="${xb.toFixed(1)}" y1="${mt}" x2="${xb.toFixed(1)}" y2="${mt + ph}" stroke="#3ddc97" stroke-width="1.2" stroke-dasharray="3 3" opacity=".9"/>`);
    g.push(`<text x="${(xb + 4).toFixed(1)}" y="${mt + 26}" fill="#3ddc97" font-size="11" font-family="${mono}">最佳</text>`);
  }
  for (const w of perWl) {
    const pts = w.pts.filter(q => q.lsa != null).map(q => `${xs(q.lsa).toFixed(1)},${yp(q.p).toFixed(1)}`);
    if (pts.length >= 2) g.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${adaptHexStr(w.color)}" stroke-width="1.6"/>`);
    else if (pts.length === 1) g.push(`<circle cx="${pts[0].split(',')[0]}" cy="${pts[0].split(',')[1]}" r="1.8" fill="${adaptHexStr(w.color)}"/>`);
  }
  const lastW = perWl.find(w => Math.abs(w.nm - primaryNm) < 1e-6) || perWl[0];
  const edgeP = (sign) => {
    let best = null, bd = 1e9;
    for (const q of lastW.pts) { if (q.lsa == null) continue; const d = Math.abs(q.p - sign); if (d < bd) { bd = d; best = q.lsa; } }
    return best;
  };
  let amax = 0;
  for (const w of perWl) for (const q of w.pts) if (q.lsa != null && Math.abs(q.lsa) > amax) amax = Math.abs(q.lsa);
  const eP = edgeP(1);
  // 右侧信息栏：读数 + 图例
  g.push(`<rect x="${rbx}" y="${rby}" width="${rbw}" height="${rbh}" fill="none" stroke="#39424d" stroke-width="1"/>`);
  const txt = (x, y, s, c, sz) => g.push(`<text x="${x}" y="${y}" fill="${c || '#dce7f0'}" font-size="${sz || 15}" font-family="${mono}">${s}</text>`);
  const sg = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(4);
  txt(rbx + 14, rby + 28, '纵向球差', '#E6EDF1');
  txt(rbx + 14, rby + 58, `边缘球差 = ${eP == null ? '—' : sg(eP)} 毫米`);
  txt(rbx + 14, rby + 82, `最大球差 = ±${amax.toFixed(4)} 毫米`);
  txt(rbx + 14, rby + 106, `近轴焦点至像面 = ${sg(zP)} 毫米`);
  txt(rbx + 14, rby + 130, `波长 = ${lastW.nm.toFixed(1)} nm`);
  if (typeof bfShift === 'number' && isFinite(bfShift)) {
    txt(rbx + 14, rby + 154, `最佳像面 = ${bfShift >= 0 ? '+' : '−'}${Math.abs(bfShift * 1000).toFixed(2)} µm`, '#3ddc97');
  }
  txt(rbx + 14, rby + 188, '波长图例', '#9caab4', 11.5);
  const nW = perWl.length, cols = nW > 4 ? 2 : 1;
  for (let i = 0; i < nW; i++) {
    const cx = rbx + 16 + (i % cols) * 132;
    const cy = rby + 214 + Math.floor(i / cols) * 18;
    g.push(`<line x1="${cx}" y1="${cy - 4}" x2="${cx + 22}" y2="${cy - 4}" stroke="${adaptHexStr(perWl[i].color)}" stroke-width="1.8"/>`);
    txt(cx + 28, cy, `${perWl[i].nm.toFixed(1)} nm`, '#9caab4', 10.5);
  }
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = legible(g.join(''), el, W);
  try { if (lastW && lastW.pts) attachNearestHover(el, lastW.pts.filter(q => q.lsa != null).map(q => ({ x: xs(q.lsa), y: yp(q.p), label: 'ρ ' + q.p.toFixed(2) + ': ' + q.lsa.toFixed(4) + ' mm' })), lastW.color || accentColor()); } catch (e) {}
}


// ---- 相对照度（一维）: 逐视场采样 -> 曲线 ----
function renderAberLcaSVG(el, res, mode, primaryNm) {
  const mono = 'ui-monospace,monospace';
  const W = 1000, H = 500, lx0 = 92, mt = 74, lw = 760, ph = 300;
  const fields = res.fields || [], series = res.series || [];
  const g = [];
  g.push(`<text x="20" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="${mono}">垂轴色差 (Lateral Color) · 相对主波长 ${Math.round(primaryNm)}nm · 面：像面</text>`);
  const ok = fields.length > 0 && series.some(s => s.dy && s.dy.some(v => v != null && isFinite(v)));
  if (!ok) {
    el.setAttribute('viewBox', `0 0 ${W} ${H}`);
    el.innerHTML = g.join('') + `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#9caab4" font-size="12">无数据</text>`;
    return;
  }
  const fmin = Math.min(...fields), fmax = Math.max(...fields), fspan = Math.max(fmax - fmin, 1e-9);
  const X = v => lx0 + (v - fmin) / fspan * lw;
  let ymax = 0;
  for (const s of series) for (const v of (s.dy || [])) if (v != null && isFinite(v)) ymax = Math.max(ymax, Math.abs(v));
  ymax = Math.max(ymax, 1e-6) * 1.18;
  const Y = v => mt + ph * (0.5 - (v / ymax) * 0.5);
  for (let k = 0; k <= 4; k++) {
    const x = lx0 + lw * k / 4, fv = fmin + fspan * k / 4;
    g.push(`<line x1="${x.toFixed(1)}" y1="${mt}" x2="${x.toFixed(1)}" y2="${mt + ph}" stroke="${k === 0 ? '#6D7B86' : '#1b232d'}" stroke-width="1"/>`);
    g.push(`<text x="${x.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">${fv.toFixed(2)}</text>`);
  }
  for (let k = -2; k <= 2; k++) {
    const v = ymax * k / 2, y = Y(v);
    g.push(`<line x1="${lx0}" y1="${y.toFixed(1)}" x2="${lx0 + lw}" y2="${y.toFixed(1)}" stroke="${k === 0 ? '#4F7D89' : '#1b232d'}" stroke-width="${k === 0 ? 1.2 : 1}"/>`);
    g.push(`<text x="${lx0 - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9caab4" font-size="11" font-family="${mono}">${v === 0 ? '0' : v.toFixed(2)}</text>`);
  }
  g.push(`<rect x="${lx0}" y="${mt}" width="${lw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<text x="${lx0 + lw / 2}" y="${mt - 10}" text-anchor="middle" fill="#E6EDF1" font-size="11.5" font-family="${mono}">Δ像高 (µm，相对主波长)</text>`);
  g.push(`<text x="${lx0 + lw / 2}" y="${mt + ph + 34}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="${mono}">${mode === 'height' ? '像高 (mm)' : '半视场角 (°)'}</text>`);
  for (const s of series) {
    const c = adaptHexStr(s.color || '#ffb300');
    let seg = [];
    const flush = () => { if (seg.length >= 2) g.push(`<polyline points="${seg.join(' ')}" fill="none" stroke="${c}" stroke-width="1.7"/>`); seg = []; };
    for (let i = 0; i < fields.length; i++) {
      const v = s.dy[i];
      if (v == null || !isFinite(v)) { flush(); continue; }
      seg.push(`${X(fields[i]).toFixed(1)},${Y(v).toFixed(1)}`);
      g.push(`<circle cx="${X(fields[i]).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="1.5" fill="${c}"/>`);
    }
    flush();
  }
  const rx = lx0 + lw + 24, ry = mt;
  g.push(`<text x="${rx}" y="${ry}" fill="#E6EDF1" font-size="12" font-family="${mono}">波长</text>`);
  series.forEach((s, i) => {
    const y = ry + 22 + i * 18;
    g.push(`<rect x="${rx}" y="${y - 10}" width="14" height="4" fill="${adaptHexStr(s.color || '#ffb300')}"/>`);
    g.push(`<text x="${rx + 20}" y="${y - 4}" fill="#dce7f0" font-size="11" font-family="${mono}">${Math.round(s.nm)}nm${Math.abs(s.nm - primaryNm) < 1e-6 ? ' (主)' : ''}</text>`);
  });
  const imax = fields.length - 1;
  let worst = null;
  for (const s of series) { const v = s.dy[imax]; if (v == null || !isFinite(v)) continue; if (!worst || Math.abs(v) > Math.abs(worst.v)) worst = { v, nm: s.nm }; }
  const ty = ry + 22 + series.length * 18 + 20;
  g.push(`<text x="${rx}" y="${ty}" fill="#AEBECB" font-size="11" font-family="${mono}">最大视场 Δ=${worst ? worst.v.toFixed(2) : '—'}µm</text>`);
  if (worst) g.push(`<text x="${rx}" y="${ty + 18}" fill="#AEBECB" font-size="11" font-family="${mono}">(${Math.round(worst.nm)}nm)</text>`);
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = g.join('');
}
function populateIllumSelects() {
  if (!illumWavelength) return;
  const wl = activeLambdas().lambdas;
  const cur = illumWavelength.value;
  illumWavelength.innerHTML = '<option value="primary">主波长</option>' +
    wl.map(w => `<option value="${w.nm}">${Math.round(w.nm)}nm</option>`).join('');
  if (cur && illumWavelength.querySelector(`option[value="${cur}"]`)) illumWavelength.value = cur;
}
function updateIllum() {
  if (!illumMain) return;
  const nGrid = Math.max(5, Math.min(41, parseInt(illumGrid?.value, 10) || 15)) | 0;
  const nf = Math.max(3, Math.min(41, parseInt(illumN?.value, 10) || 13)) | 0;
  const mode = fmodeEl?.value || 'angle';
  const baseList = parseFields(fvalsEl?.value); if (!baseList.length) baseList.push(0);
  let fmax = Math.max(...baseList.map(Math.abs), 0);
  if (!(fmax > 0)) fmax = (isFinite(sys.maxField) && sys.maxField > 0) ? sys.maxField : (mode === 'height' ? 10 : 20);
  const set = new Set();
  for (let k = 0; k < nf; k++) set.add(fmax * k / (nf - 1));
  for (const f of baseList) set.add(Math.abs(f));            // 设计视场点也精确取样
  const fields = [...set].sort((a, b) => a - b);
  const wlAll = activeLambdas().lambdas; const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = illumWavelength?.value || 'primary';
  const w = (wsel === 'primary') ? pri : (wlAll.find(x => String(x.nm) === wsel) || pri);
  const res = traceIllumination(sys, surfaceList, { mode, fields, nGrid, lambdaUm: (w.nm || 587.56) / 1000, vigCoefs: vigForFields(fields) });
  renderIllumSVG(illumMain, res, baseList, mode, w.nm || 587.56);
}
// ---- 图表悬停读数（tooltip）：最近点 ----
function accentColor() { try { return (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#4cc2ff').trim(); } catch (e) { return '#4cc2ff'; } }
function clearHover(el) { if (!el) return; el.onmousemove = null; el.onmouseleave = null; try { const h = el.querySelector && el.querySelector(".hover-layer"); if (h) h.remove(); } catch (e) {} }
function attachNearestHover(el, pts, color) {
  if (!el) return;
  try {
    const NS = 'http://www.w3.org/2000/svg';
    const old = el.querySelector('.hover-layer'); if (old) old.remove();
    const layer = document.createElementNS(NS, 'g'); layer.setAttribute('class', 'hover-layer'); layer.style.display = 'none'; layer.style.pointerEvents = 'none';
    const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('r', '3.6'); dot.setAttribute('fill', color || '#fff'); dot.setAttribute('stroke', '#000'); dot.setAttribute('stroke-width', '0.8');
    const box = document.createElementNS(NS, 'rect'); box.setAttribute('rx', '4'); box.setAttribute('fill', 'rgba(10,15,20,.92)'); box.setAttribute('stroke', color || '#fff'); box.setAttribute('stroke-width', '0.8');
    const tx = document.createElementNS(NS, 'text'); tx.setAttribute('fill', '#fff'); tx.setAttribute('font-size', '10.5'); tx.setAttribute('font-family', 'ui-monospace,monospace');
    layer.appendChild(box); layer.appendChild(dot); layer.appendChild(tx); el.appendChild(layer);
    if (!pts || !pts.length) return;
    el.onmousemove = (ev) => {
      try {
        const m = el.getScreenCTM(); if (!m) return;
        const p = el.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
        const u = p.matrixTransform(m.inverse());
        let best = null, bd = 1e9;
        for (const q of pts) { const d = Math.abs(q.x - u.x); if (d < bd) { bd = d; best = q; } }
        if (!best) return;
        layer.style.display = '';
        dot.setAttribute('cx', best.x); dot.setAttribute('cy', best.y);
        tx.textContent = best.label;
        const w = best.label.length * 6.05 + 12;
        box.setAttribute('x', best.x + 9); box.setAttribute('y', best.y - 23); box.setAttribute('width', w); box.setAttribute('height', 16);
        tx.setAttribute('x', best.x + 15); tx.setAttribute('y', best.y - 11.5);
      } catch (e) {}
    };
    el.onmouseleave = () => { layer.style.display = 'none'; };
  } catch (e) {}
}
// ---- 计算中骨架（离焦 MTF 异步）----
let _mtfLoadTimer = null;
function _mtfLoadingDone() { if (_mtfLoadTimer) { clearTimeout(_mtfLoadTimer); _mtfLoadTimer = null; } }
function _mtfLoadingSoon() {
  _mtfLoadingDone();
  _mtfLoadTimer = setTimeout(() => {
    try {
      if (!mtfMain) return;
      const cs = getComputedStyle(document.documentElement);
      const ac = (cs.getPropertyValue('--accent') || '#4cc2ff').trim();
      const i2 = (cs.getPropertyValue('--ink2') || '#9CAAB4').trim();
      mtfMain.setAttribute('viewBox', '0 0 660 380');
      mtfMain.innerHTML = '<g><circle class="calc-spin" cx="330" cy="172" r="14" fill="none" stroke="' + ac + '" stroke-width="2.5" stroke-dasharray="60 42" stroke-linecap="round"/><text x="330" y="210" text-anchor="middle" font-size="12" font-family="ui-monospace,monospace" fill="' + i2 + '">计算中…</text></g>';
    } catch (e) {}
    _mtfLoadTimer = null;
  }, 140);
}
function renderIllumSVG(el, res, designFields, mode, nm) {
  const W = 620, H = 350, ml = 56, mr = 22, mt = 38, mb = 74;
  const pw = W - ml - mr, ph = H - mt - mb;
  const items = (res.items || []).filter(o => o.ok);
  const fmax = items.length ? Math.max(...items.map(o => o.field), 1e-9) : 1;
  const xs = (f) => ml + (fmax > 0 ? f / fmax : 0) * pw;
  const ys = (ri) => mt + (1 - Math.max(0, Math.min(1, ri))) * ph;
  const g = [];
  const unit = mode === 'height' ? '像高 mm' : '半视场角 °';
  g.push(`<text x="${ml - 44}" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="ui-monospace,monospace">相对照度图 · 面： 像面</text>`);
  g.push(`<text x="${W - mr}" y="20" text-anchor="end" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">@${Math.round(nm)}nm · ${unit}</text>`);
  for (let k = 0; k <= 5; k++) {
    const ri = k / 5, y = ys(ri);
    g.push(`<line x1="${ml}" y1="${y.toFixed(1)}" x2="${ml + pw}" y2="${y.toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${ml - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${(ri * 100).toFixed(0)}%</text>`);
  }
  const nxt = 6;
  for (let k = 0; k <= nxt; k++) {
    const f = fmax * k / nxt, x = xs(f);
    g.push(`<line x1="${x.toFixed(1)}" y1="${mt}" x2="${x.toFixed(1)}" y2="${mt + ph}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${x.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${f.toFixed(fmax < 5 ? 2 : 1)}</text>`);
  }
  g.push(`<rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  if (items.length >= 2) {
    g.push(`<polyline points="${items.map(o => `${xs(o.field).toFixed(1)},${ys(o.cos4).toFixed(1)}`).join(' ')}" fill="none" stroke="#6D7B86" stroke-width="1.2" stroke-dasharray="4 3" opacity=".9"/>`);
    g.push(`<polyline points="${items.map(o => `${xs(o.field).toFixed(1)},${ys(o.RI).toFixed(1)}`).join(' ')}" fill="none" stroke="#4cc2ff" stroke-width="2"/>`);
  }
  for (const o of items) g.push(`<circle cx="${xs(o.field).toFixed(1)}" cy="${ys(o.RI).toFixed(1)}" r="0" fill="none"/>`);
  for (const f of designFields) {
    const o = nearest(items, Math.abs(+f));
    if (o) g.push(`<circle cx="${xs(o.field).toFixed(1)}" cy="${ys(o.RI).toFixed(1)}" r="3.4" fill="none" stroke="#3ddc97" stroke-width="1.3"/>`);
  }
  // 图例
  const ly = H - 34;
  g.push(`<line x1="${ml}" y1="${ly}" x2="${ml + 22}" y2="${ly}" stroke="#4cc2ff" stroke-width="2"/><text x="${ml + 28}" y="${ly + 4}" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">相对照度 RI</text>`);
  g.push(`<line x1="${ml + 122}" y1="${ly}" x2="${ml + 144}" y2="${ly}" stroke="#6D7B86" stroke-width="1.2" stroke-dasharray="4 3"/><text x="${ml + 150}" y="${ly + 4}" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">cos⁴θ 自然渐晕</text>`);
  g.push(`<circle cx="${ml + 288}" cy="${ly}" r="3.4" fill="none" stroke="#3ddc97" stroke-width="1.3"/><text x="${ml + 296}" y="${ly + 4}" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">设计视场</text>`);
  // 设计视场读数表
  const dv = designFields.map(f => {
    const o = nearest(items, Math.abs(+f));
    return o ? `${(+f).toFixed(2)}→${(o.RI * 100).toFixed(1)}%` : '—';
  }).join('   ');
  g.push(`<text x="${ml}" y="${H - 10}" fill="#C8D6E1" font-size="11.5" font-family="ui-monospace,monospace">设计视场 RI： ${dv}</text>`);
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = legible(g.join(''), el, W);
  attachNearestHover(el, items.map(o => ({ x: xs(o.field), y: ys(o.RI), label: (+o.field).toFixed(2) + (mode === 'height' ? 'mm' : '°') + ': ' + (o.RI * 100).toFixed(1) + '%' })), accentColor());
}
function nearest(items, f) {
  let best = null, bd = Infinity;
  for (const o of items) { const d = Math.abs(o.field - f); if (d < bd) { bd = d; best = o; } }
  return best;
}

// ---- MTF（几何）：点列 -> 相位和 -> MTF-频率曲线 + 衍射极限参考 ----
function populateMtfSelects() {
  if (mtfField) {
    const list = parseFields(fvalsEl?.value); if (!list.length) list.push(0);
    const cur = mtfField.value;
    mtfField.innerHTML = '<option value="all">全部</option>' + list.map(f => `<option value="${f}">${f}</option>`).join('');
    mtfField.value = (cur && mtfField.querySelector(`option[value="${cur}"]`)) ? cur : 'all';
  }
  if (mtfWavelength) {
    const wl = activeLambdas().lambdas; const cur = mtfWavelength.value;
    mtfWavelength.innerHTML = '<option value="all">全部</option><option value="primary">主波长</option>' + wl.map(w => `<option value="${w.nm}">${Math.round(w.nm)}nm</option>`).join('');
    mtfWavelength.value = (cur && mtfWavelength.querySelector(`option[value="${cur}"]`)) ? cur : 'all';
  }
}
function mtfHex(n) { return '#' + adaptHexNum(n).toString(16).padStart(6, '0'); }
function updateMtf() {
  if (!mtfMain) return;
  if ((mtfMode?.value || 'freq') === 'focus') return updateMtfFocus();
  if (mtfNuLabel) mtfNuLabel.textContent = '最高频率';
  const nGrid = Math.max(7, Math.min(41, parseInt(mtfGrid?.value, 10) || 21)) | 0;
  const nuMax = Math.max(10, Math.min(1000, parseFloat(mtfNu?.value) || 45));
  const mode = fmodeEl?.value || 'angle';
  const baseList = parseFields(fvalsEl?.value); if (!baseList.length) baseList.push(0);
  const fsel = mtfField?.value || 'all';
  const fields = fsel === 'all' ? baseList : [+fsel];
  const algo = mtfAlgo?.value || 'geo';
  const wlAll = activeLambdas().lambdas; const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = mtfWavelength?.value || 'all';
  const wlList = wsel === 'all' ? wlAll
    : (wsel === 'primary' ? [pri] : wlAll.filter(w => String(w.nm) === wsel));
  const nmPri = pri.nm || 587.56;
  const fno = (lastTrace.fo && isFinite(lastTrace.fo.fno)) ? lastTrace.fo.fno : (sys.fno || 0);
  const nuC = fno > 0 ? 1 / ((nmPri / 1e6) * fno) : 0;          // 衍射截止(主波长) lp/mm
  const NF = 61; const nus = []; for (let i = 0; i < NF; i++) nus.push(nuMax * i / (NF - 1));
  const nSets = wlList.length;
  const vigs = vigForFields(fields);
  const sets = fields.map((fv, fi) => {
    const items = [];
    const geoPts = [];                                // 几何：所有波长落点(带权重)汇总
    let refX, refY;                                   // 复色：各波长共用同一 OPD 参考球心(否则相对相位乱)
    for (const w of wlList) {
      const lam = (w.nm || 587.56) / 1000;
      if (algo === 'diff') {
        const wv = traceWavefront(sys, surfaceList, { mode, field: +fv, lambdaUm: lam, nGrid: 64, refX, refY, vigCoef: vigs ? vigs[fi] : null });
        if (!wv.ok) continue;
        if (refX == null) { refX = wv.cx; refY = wv.cy; }
        items.push({ kind: 'diff', otf: otfFromPupil(wv.re, wv.im, wv.N), N: wv.N, R: wv.R, nuC: wv.nuC, weight: w.weight ?? 1 });
      } else {
        const pts = (traceSpot(sys, surfaceList, { mode, field: +fv, lambdaUm: lam, nGrid, vigCoef: vigs ? vigs[fi] : null }).points) || [];
        const wv = w.weight ?? 1;
        for (const p of pts) geoPts.push([p[0], p[1], wv]);   // 每个落点带该波长权重
      }
    }
    if (algo !== 'diff') items.push({ kind: 'geoAll', pts: geoPts });
    const sw = items.reduce((a, b) => a + (b.weight || 1), 0) || 1;
    const T = new Array(nus.length).fill(0), S = new Array(nus.length).fill(0);
    for (let q = 0; q < nus.length; q++) {
      let rT = 0, iT = 0, rS = 0, iS = 0;
      for (const it of items) {
        if (it.kind === 'diff') {
          const w = (it.weight || 1) / sw;
          const s = it.nuC > 0 ? nus[q] / it.nuC : (nus[q] > 0 ? 1 : 0);
          const cT = sampleOtfComplex(it.otf, it.N, it.R, s, 'T');
          const cS = sampleOtfComplex(it.otf, it.N, it.R, s, 'S');
          rT += w * cT.re; iT += w * cT.im; rS += w * cS.re; iS += w * cS.im;
        } else {   // geoAll：所有波长落点按权重做一次加权复 OTF（与友站一致）
          let srT = 0, siT = 0, srS = 0, siS = 0, sw2 = 0;
          for (const p of it.pts) {
            const wv = p[2]; sw2 += wv;
            const pT = 2 * Math.PI * nus[q] * p[1], pS = 2 * Math.PI * nus[q] * p[0];
            srT += wv * Math.cos(pT); siT -= wv * Math.sin(pT);
            srS += wv * Math.cos(pS); siS -= wv * Math.sin(pS);
          }
          if (sw2 > 0) { rT += srT / sw2; iT += siT / sw2; rS += srS / sw2; iS += siS / sw2; }
        }
      }
      T[q] = Math.min(1, Math.hypot(rT, iT)); S[q] = Math.min(1, Math.hypot(rS, iS));
    }
    return { field: +fv, n: items.length, T, S };
  });
  const wlLabel = wsel === 'all' ? `复色 · ${nSets} 波长` : `@${Math.round(nmPri)}nm`;
  if (wsel !== 'all' && nSets === 1 && String(wlList[0].nm) !== String(nmPri)) { /* 单波长(非主) */ }
  renderMtfSVG(mtfMain, { nus, sets, nuMax, nuC, nm: nmPri, fno, mode, algo, wlLabel });
}
function renderMtfSVG(el, d) {
  _mtfLoadingDone();
  const W = 660, H = 380, ml = 56, mr = 24, mt = 40, mb = 92;
  const pw = W - ml - mr, ph = H - mt - mb;
  const xs = nu => ml + (d.nuMax > 0 ? nu / d.nuMax : 0) * pw;
  const ys = m => mt + (1 - Math.max(0, Math.min(1, m))) * ph;
  const g = [];
  const unit = d.mode === 'height' ? '像高 mm' : '半视场角 °';
  g.push(`<text x="${ml - 44}" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="ui-monospace,monospace">MTF 图（${d.algo === 'diff' ? '波前 · 衍射 FFT' : '几何 · 由点列算'}） · 面： 像面</text>`);
  g.push(`<text x="${W - mr}" y="20" text-anchor="end" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${d.wlLabel || ('@' + Math.round(d.nm) + 'nm')} · F#${d.fno > 0 ? d.fno.toFixed(2) : '—'} · 截止 ${d.nuC > 0 ? Math.round(d.nuC) : '—'} lp/mm</text>`);
  for (let k = 0; k <= 5; k++) {
    const m = k / 5, y = ys(m);
    g.push(`<line x1="${ml}" y1="${y.toFixed(1)}" x2="${ml + pw}" y2="${y.toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${ml - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${(m * 100).toFixed(0)}%</text>`);
  }
  const nx = 6;
  for (let k = 0; k <= nx; k++) {
    const nu = d.nuMax * k / nx, x = xs(nu);
    g.push(`<line x1="${x.toFixed(1)}" y1="${mt}" x2="${x.toFixed(1)}" y2="${mt + ph}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${x.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${nu.toFixed(0)}</text>`);
  }
  g.push(`<rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<text x="${ml + pw / 2}" y="${mt + ph + 32}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">空间频率 (lp/mm)</text>`);
  // 衍射极限参考
  if (d.nuC > 0) {
    const pts = [];
    for (let k = 0; k <= 80; k++) { const nu = d.nuMax * k / 80; pts.push(`${xs(nu).toFixed(1)},${ys(diffractionLimit(nu / d.nuC)).toFixed(1)}`); }
    g.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#6D7B86" stroke-width="1.2" stroke-dasharray="5 3"/>`);
  }
  // 逐视场 T(实线)/S(虚线)
  d.sets.forEach((s, i) => {
    const c = mtfHex(FIELDCOLS[i % FIELDCOLS.length]);
    const pT = s.T.map((m, k) => `${xs(d.nus[k]).toFixed(1)},${ys(m).toFixed(1)}`).join(' ');
    const pS = s.S.map((m, k) => `${xs(d.nus[k]).toFixed(1)},${ys(m).toFixed(1)}`).join(' ');
    g.push(`<polyline points="${pS}" fill="none" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3" opacity=".85"/>`);
    g.push(`<polyline points="${pT}" fill="none" stroke="${c}" stroke-width="1.8"/>`);
  });
  // 图例：视场色 + T/S + 衍射极限
  const fRef = Math.min(30, d.nuMax);
  const kRef = Math.round(fRef / d.nuMax * (d.nus.length - 1));
  let lx = ml, ly = H - 40;
  for (let i = 0; i < d.sets.length; i++) {
    const s = d.sets[i], c = mtfHex(FIELDCOLS[i % FIELDCOLS.length]);
    const label = `${(+s.field).toFixed(2)}${d.mode === 'height' ? 'mm' : '°'}`;
    const txt = `场 ${label}  T${fRef.toFixed(0)}=${s.T[kRef].toFixed(2)} S${fRef.toFixed(0)}=${s.S[kRef].toFixed(2)}`;
    g.push(`<line x1="${lx}" y1="${ly}" x2="${lx + 16}" y2="${ly}" stroke="${c}" stroke-width="2"/><text x="${lx + 20}" y="${ly + 4}" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${txt}</text>`);
    lx += 20 + txt.length * 6.4 + 14;
    if (lx > W - mr - 140 && i < d.sets.length - 1) { lx = ml; ly += 16; }
  }
  g.push(`<text x="${ml}" y="${H - 8}" fill="#AEBECB" font-size="11" font-family="ui-monospace,monospace">${d.algo === 'diff' ? '实线=T(子午) · 虚线=S(弧矢) · 灰虚线=衍射极限(圆孔) · 波前 OPD 以主光线像点为参考球心(离焦未含)' : '实线=T(子午) · 虚线=S(弧矢) · 灰虚线=衍射极限(圆孔) · 几何 MTF 近衍射极限时偏高，仅供参考'}</text>`);
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = legible(g.join(''), el, W);
}

// ---- P0b：MTF 离焦曲线（真实波前瞳函数 + 离焦相位扫描）----
// ---------- 离焦 MTF 加速：B(缓存) + C(Worker 并行) ----------
const _USE_WORKERS = true;
const _FOCUS_VER = '1.5.29';
let _mtfGen = 0;
let _focusPool = null;
let _focusCores = 0;
let _reqId = 0;
let _mtfRefKeys = { key: '', arr: null };
const _pupilCache = new Map();

function _hashStr(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function _focusPoolOK() { return _USE_WORKERS && typeof Worker !== 'undefined'; }
function _vkey(v) { return v ? `${(+v.xLo).toFixed(4)},${(+v.yHi).toFixed(4)},${(+v.xHi).toFixed(4)},${(+v.yLo).toFixed(4)}` : 'nil'; }
function _zeroArr(n) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = 0; return a; }

function _ensurePool(n) {
  try {
    const url = new URL('./mtf-worker.js?v=' + _FOCUS_VER, import.meta.url);
    if (!_focusPool) _focusPool = [];
    while (_focusPool.length < n) _focusPool.push({ w: new Worker(url, { type: 'module' }), busy: false });
  } catch (e) { if (!_focusPool) _focusPool = []; }
  return _focusPool;
}

// 同步回退：per-field 追迹 OPD(带缓存) + 离焦 OTF
function _computeSetsSync(opt) {
  const { mode, fields, wlList, vigs, nu, dz, fno, nGrid, sig } = opt;
  const out = [];
  for (let fi = 0; fi < fields.length; fi++) {
    const fv = +fields[fi];
    const vc = vigs ? vigs[fi] : null;
    const wlKey = wlList.map(w => (w.nm) + ':' + (w.weight ?? 1)).join(',');
    const key = sig + '|' + mode + '|' + fv + '|' + nGrid + '|' + wlKey + '|' + _vkey(vc);
    let pupils = _pupilCache.get(key);
    if (!pupils) {
      pupils = []; let refX, refY;
      for (const w of wlList) {
        const lamUm = (w.nm || 587.56) / 1000;
        const wv = traceWavefront(sys, surfaceList, { mode, field: fv, lambdaUm: lamUm, nGrid, refX, refY, vigCoef: vc });
        if (!wv.ok) continue;
        if (refX == null) { refX = wv.cx; refY = wv.cy; }
        pupils.push({ re: wv.re, im: wv.im, N: wv.N, R: wv.R, nuC: wv.nuC, weight: w.weight ?? 1, lambdaUm: lamUm });
      }
      if (_pupilCache.size > 200) _pupilCache.clear();
      _pupilCache.set(key, pupils);
    }
    if (!pupils.length) { out.push({ field: fv, T: _zeroArr(dz.length), S: _zeroArr(dz.length), ok: false }); continue; }
    const r = throughFocusMultiColor(pupils, nu, dz, fno);
    out.push({ field: fv, T: r.T, S: r.S, ok: true });
  }
  return out;
}

// Worker 池执行：按视场派发；15s 超时或异常 -> 返回 null 触发同步回退
function _runPool(common, jobs) {
  const nCpu = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const base = _focusCores > 0 ? _focusCores : nCpu;   // 界面选择的核心数(0=自动)
  const n = Math.max(1, Math.min(base, jobs.length, 16));      // 加大：按核数（不超过作业数）
  const pool = _ensurePool(n);
  if (!pool || !pool.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const results = new Array(jobs.length);
    let nextIdx = 0, finished = 0;
    const timer = setTimeout(() => { try { for (const p of pool) p.busy = false; } catch (e) {} resolve(null); }, 20000);
    const pump = () => {
      for (let pi = 0; pi < n && pi < pool.length; pi++) { const p = pool[pi];
        if (p.busy) continue;
        if (nextIdx >= jobs.length) break;
        const idx = nextIdx++, job = jobs[idx], id = ++_reqId;
        p.busy = true;
        const onMsg = (ev) => {
          if (!ev.data || ev.data.id !== id) return;
          p.w.removeEventListener('message', onMsg); p.busy = false;
          results[idx] = ev.data;
          finished++;
          if (finished === jobs.length) { clearTimeout(timer); resolve(results); } else pump();
        };
        p.w.addEventListener('message', onMsg);
        p.w.postMessage({ id, ...common, ...job });
      }
    };
    pump();
  });
}
function _getRef(s0, fno, lamPri, dz) {
  const key = (s0 || 0).toFixed(6) + '|' + (fno || 0).toFixed(5) + '|' + (lamPri || 0).toFixed(6) + '|' + dz[0].toFixed(4) + '|' + dz[dz.length - 1].toFixed(4) + '|' + dz.length;
  if (_mtfRefKeys.key === key) return _mtfRefKeys.arr;
  const w20pri = dz.map(z => defocusWaves(z / 1000, fno, lamPri));
  const arr = s0 > 0 ? throughFocusMTF(128, 31, s0, w20pri) : null;
  _mtfRefKeys = { key, arr };
  return arr;
}

// debounce（input+change 重复触发） + 串行化（共用 Worker 池不能被并发饿死）
let _focusChain = Promise.resolve();
let _focusDebounce = 0;
function _serializeFocus(run) { const p = _focusChain.then(run, run); _focusChain = p.then(() => {}, () => {}); return p; }
function updateMtfFocus() {
  clearTimeout(_focusDebounce);
  _focusDebounce = setTimeout(() => { _updateMtfFocusNow().catch(() => {}); }, 60);
}
async function _updateMtfFocusNow() {
  const gen = ++_mtfGen;
  _mtfLoadingSoon();
  { const cc = parseInt(mtfFocusCores ? mtfFocusCores.value : '0', 10); _focusCores = (isFinite(cc) && cc > 0) ? cc : 0; }
  if (mtfNuLabel) mtfNuLabel.textContent = '评估频率';
  const mode = fmodeEl?.value || 'angle';
  const baseList = parseFields(fvalsEl?.value); if (!baseList.length) baseList.push(0);
  const fsel = mtfField?.value || 'all';
  const fields = fsel === 'all' ? baseList : [+fsel];
  const wlAll = activeLambdas().lambdas; const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = mtfWavelength?.value || 'all';
  const wlList = wsel === 'all' ? wlAll : (wsel === 'primary' ? [pri] : wlAll.filter(w => String(w.nm) === wsel));
  const lamPri = (pri.nm || 587.56) / 1000;
  const fno = (lastTrace.fo && isFinite(lastTrace.fo.fno)) ? lastTrace.fo.fno : (sys.fno || 0);
  const unit = mtfFocusUnit?.value === 'mm' ? 'mm' : 'um';
  const toUm = unit === 'mm' ? 1000 : 1;
  const wlLabel = wsel === 'all' ? `复色 · ${wlList.length} 波长` : `@${Math.round((wlList[0] && wlList[0].nm) || pri.nm || 587.56)}nm`;
  if (!(fno > 0)) { renderMtfFocusSVG(mtfMain, { dz: [], sets: [], ref: null, nuEval: 0, nm: pri.nm || 587.56, fno: 0, nuC: 0, mode, unit, toUm, wlLabel }); return; }
  const nuC = 1 / (lamPri * fno);
  const nuEval = Math.max(1, Math.min(1000, parseFloat(mtfNu?.value) || 45));
  const rangeIn = parseFloat(mtfFocusRange?.value);
  const rangeUm = (isFinite(rangeIn) && rangeIn > 0) ? rangeIn * toUm : (4 * lamPri * fno * fno);
  const NSTEP = 41;
  const dz = []; for (let k = 0; k < NSTEP; k++) dz.push(-rangeUm + 2 * rangeUm * k / (NSTEP - 1));
  const vigs = vigForFields(fields);
  const sig = (() => { try { return JSON.stringify(sys.toJSON()); } catch (e) { return 'nosig'; } })();
  const wls = wlList.map(w => ({ nm: w.nm, weight: w.weight ?? 1 }));
  const s0 = nuC > 0 ? Math.min(0.999, nuEval / nuC) : 0;
  const N_COARSE = 13, N_FINE = 17;
  const dzC = []; for (let k = 0; k < N_COARSE; k++) dzC.push(-rangeUm + 2 * rangeUm * k / (N_COARSE - 1));
  const common = { sysJSON: sys.toJSON(), surfaceList, sysHash: _hashStr(sig), mode, nGrid: 64 };

  let sets = null, dzAll = null, ref = null;
  if (_focusPoolOK()) {
    try {
      const out = await _serializeFocus(async () => {
        if (gen !== _mtfGen) return null;
        // 1) 首波长（每视场）——同时得到该视场的参考球心 cx,cy
        const jobsA = fields.map((fv, fi) => ({ kind: 'wv', field: +fv, nm: wls[0].nm, weight: wls[0].weight, refX: null, refY: null, vigCoef: vigs ? vigs[fi] : null }));
        const wvA = await _runPool(common, jobsA);
        if (!wvA) return null;
        if (gen !== _mtfGen) return null;
        // 2) 其余波长：每个 视场×波长 一个作业，用首波长球心，充分并行（核数不够时这里才能真正吃满）
        const meta = [], jobsB = [];
        for (let fi = 0; fi < fields.length; fi++) {
          if (!(wvA[fi] && wvA[fi].ok)) continue;
          for (let li = 1; li < wls.length; li++) {
            meta.push({ fi, li });
            jobsB.push({ kind: 'wv', field: +fields[fi], nm: wls[li].nm, weight: wls[li].weight, refX: wvA[fi].cx, refY: wvA[fi].cy, vigCoef: vigs ? vigs[fi] : null });
          }
        }
        let resB = [];
        if (jobsB.length) { resB = await _runPool(common, jobsB); if (!resB) return null; }
        if (gen !== _mtfGen) return null;
        // 3) 组装每视场复瞳（按波长原顺序）
        const pupilsByField = fields.map((fv, fi) => {
          const arr = new Array(wls.length).fill(null);
          if (wvA[fi] && wvA[fi].ok) arr[0] = wvA[fi].pupil;
          for (let k = 0; k < meta.length; k++) { const mm = meta[k], r = resB[k]; if (mm.fi === fi && r && r.ok) arr[mm.li] = r.pupil; }
          return arr.filter(Boolean);
        });
        // 4) 离焦 OTF（已很便宜，主线程）：粗扫 -> 峰值 -> 细化
        const otf = (fi, dzArr) => { const P = pupilsByField[fi]; if (!P || !P.length) return { ok: false, T: _zeroArr(dzArr.length), S: _zeroArr(dzArr.length) }; const r = throughFocusMultiColor(P, nuEval, dzArr, fno); return { ok: true, T: r.T, S: r.S }; };
        const resC = fields.map((fv, fi) => otf(fi, dzC));
        let bestI = 0, bestV = -1;
        for (let k = 0; k < dzC.length; k++) { let sum = 0; for (let fi = 0; fi < fields.length; fi++) { if (resC[fi].ok) sum += resC[fi].T[k]; } if (sum > bestV) { bestV = sum; bestI = k; } }
        const step = 2 * rangeUm / (N_COARSE - 1);
        let lo = Math.max(-rangeUm, dzC[bestI] - step), hi = Math.min(rangeUm, dzC[bestI] + step);
        if (!(hi > lo)) { lo = dzC[bestI] - step; hi = dzC[bestI] + step; }
        const dzF = []; for (let k = 0; k < N_FINE; k++) dzF.push(lo + (hi - lo) * k / (N_FINE - 1));
        const resF = fields.map((fv, fi) => otf(fi, dzF));
        // 5) 合并粗点 ∪ 细点
        const tag = [];
        dzC.forEach((z, i) => tag.push({ z, ph: 0, i }));
        dzF.forEach((z, i) => tag.push({ z, ph: 1, i }));
        tag.sort((a, b) => a.z - b.z);
        const dzA = tag.map(t => t.z);
        const setsA = fields.map((fv, fi) => {
          const c = resC[fi], f2 = resF[fi];
          const gT = (t) => t.ph === 0 ? (c.ok ? c.T[t.i] : 0) : (f2.ok ? f2.T[t.i] : 0);
          const gS = (t) => t.ph === 0 ? (c.ok ? c.S[t.i] : 0) : (f2.ok ? f2.S[t.i] : 0);
          return { field: +fv, ok: !!(c.ok && f2.ok), T: tag.map(gT), S: tag.map(gS) };
        });
        // 6) 衍射极限参考（Worker）
        const w20 = dzA.map(z => defocusWaves(z / 1000, fno, lamPri));
        const rr = await _runPool(common, [{ kind: 'ref', s0, N: 128, R: 31, w20 }]);
        const refA = (rr && rr[0] && rr[0].ok) ? rr[0].arr : null;
        return { sets: setsA, dz: dzA, ref: refA };
      });
      if (gen !== _mtfGen) return;
      if (out) { sets = out.sets; dzAll = out.dz; ref = out.ref; }
    } catch (e) { sets = null; }
  }
  if (!sets) {
    dzAll = dz;                                                    // 回退：均匀 41 点（同步）
    sets = _computeSetsSync({ mode, fields, wlList, vigs, nu: nuEval, dz: dzAll, fno, nGrid: 64, sig });
    ref = _getRef(s0, fno, lamPri, dzAll);
  }
  if (gen !== _mtfGen) return;
  if (ref == null) ref = _getRef(s0, fno, lamPri, dzAll);
  renderMtfFocusSVG(mtfMain, { dz: dzAll, sets, ref, nuEval, nm: pri.nm || 587.56, fno, nuC, mode, unit, toUm, wlLabel });
}
function renderMtfFocusSVG(el, d) {
  _mtfLoadingDone();
  const W = 660, H = 380, ml = 56, mr = 24, mt = 40, mb = 92;
  const pw = W - ml - mr, ph = H - mt - mb;
  const dmax = Math.max(1e-9, ...d.dz.map(Math.abs));
  const xs = z => ml + (z + dmax) / (2 * dmax) * pw;
  const ys = m => mt + (1 - Math.max(0, Math.min(1, m))) * ph;
  const toUm = d.toUm || 1, unitTxt = d.unit === 'mm' ? 'mm' : 'µm';
  const fmt = v => { const a = Math.abs(v); return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3); };
  const g = [];
  g.push(`<text x="${ml - 44}" y="20" fill="#E6EDF1" font-size="13" font-weight="600" font-family="ui-monospace,monospace">MTF 离焦曲线（波前 · 衍射 FFT） · 面： 像面</text>`);
  g.push(`<text x="${W - mr}" y="20" text-anchor="end" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${d.wlLabel || ('@' + Math.round(d.nm) + 'nm')} · F#${d.fno > 0 ? d.fno.toFixed(2) : '—'} · 评估 ${Math.round(d.nuEval)} lp/mm</text>`);
  for (let k = 0; k <= 5; k++) {
    const m = k / 5, y = ys(m);
    g.push(`<line x1="${ml}" y1="${y.toFixed(1)}" x2="${ml + pw}" y2="${y.toFixed(1)}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${ml - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${(m * 100).toFixed(0)}%</text>`);
  }
  const nx = 6;
  for (let k = 0; k <= nx; k++) {
    const z = -dmax + 2 * dmax * k / nx, x = xs(z);
    g.push(`<line x1="${x.toFixed(1)}" y1="${mt}" x2="${x.toFixed(1)}" y2="${mt + ph}" stroke="#1b232d" stroke-width="1"/>`);
    g.push(`<text x="${x.toFixed(1)}" y="${mt + ph + 16}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${fmt(z / toUm)}</text>`);
  }
  g.push(`<rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" fill="none" stroke="#4F7D89" stroke-width="1"/>`);
  g.push(`<text x="${ml + pw / 2}" y="${mt + ph + 32}" text-anchor="middle" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">离焦 (${unitTxt})</text>`);
  if (d.ref) {
    const pts = d.ref.map((m, k) => `${xs(d.dz[k]).toFixed(1)},${ys(m).toFixed(1)}`).join(' ');
    g.push(`<polyline points="${pts}" fill="none" stroke="#6D7B86" stroke-width="1.2" stroke-dasharray="5 3"/>`);
  }
  let bestI = 0, bestV = -1;
  for (let k = 0; k < d.dz.length; k++) { let v = 0; for (const s of d.sets) v += s.T[k]; if (v > bestV) { bestV = v; bestI = k; } }
  if (d.dz.length) {
    const xb = xs(d.dz[bestI]);
    g.push(`<line x1="${xb.toFixed(1)}" y1="${mt}" x2="${xb.toFixed(1)}" y2="${mt + ph}" stroke="#3ddc97" stroke-width="1" stroke-dasharray="3 3" opacity=".9"/>`);
    g.push(`<text x="${(xb + 4).toFixed(1)}" y="${mt + 12}" fill="#3ddc97" font-size="11" font-family="ui-monospace,monospace">最佳焦面 ${fmt(d.dz[bestI] / toUm)} ${unitTxt}</text>`);
  }
  d.sets.forEach((s, i) => {
    const c = mtfHex(FIELDCOLS[i % FIELDCOLS.length]);
    const pT = s.T.map((m, k) => `${xs(d.dz[k]).toFixed(1)},${ys(m).toFixed(1)}`).join(' ');
    const pS = s.S.map((m, k) => `${xs(d.dz[k]).toFixed(1)},${ys(m).toFixed(1)}`).join(' ');
    g.push(`<polyline points="${pS}" fill="none" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3" opacity=".85"/>`);
    g.push(`<polyline points="${pT}" fill="none" stroke="${c}" stroke-width="1.8"/>`);
  });
  let lx = ml, ly = H - 40;
  for (let i = 0; i < d.sets.length; i++) {
    const s = d.sets[i], c = mtfHex(FIELDCOLS[i % FIELDCOLS.length]);
    const label = `${(+s.field).toFixed(2)}${d.mode === 'height' ? 'mm' : '°'}`;
    const pk = s.T.length ? Math.max(...s.T) : 0;
    const txt = `场 ${label}  T峰值=${pk.toFixed(2)}`;
    g.push(`<line x1="${lx}" y1="${ly}" x2="${lx + 16}" y2="${ly}" stroke="${c}" stroke-width="2"/><text x="${lx + 20}" y="${ly + 4}" fill="#9caab4" font-size="11" font-family="ui-monospace,monospace">${txt}</text>`);
    lx += 20 + txt.length * 6.4 + 14;
    if (lx > W - mr - 140 && i < d.sets.length - 1) { lx = ml; ly += 16; }
  }
  g.push(`<text x="${ml}" y="${H - 8}" fill="#AEBECB" font-size="11" font-family="ui-monospace,monospace">实线=T(子午) · 虚线=S(弧矢) · 灰虚线=衍射极限(理想圆孔·同离焦) · 绿虚线=最佳焦面(各视场T之和最大) · ${d.wlLabel && d.wlLabel.indexOf('复色') >= 0 ? '复色(按波长权重复数加权)' : '单色(主波长)'}</text>`);
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = legible(g.join(''), el, W);
}

function svgPoint(e) {
  const pt = layout2dEl.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const ctm = layout2dEl.getScreenCTM();
  return ctm ? pt.matrixTransform(ctm.inverse()) : null;  // viewBox 用户坐标
}
function bindLayoutInteractions() {
  let drag = null;
  layout2dEl.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drag = svgPoint(e); if (!drag) return;
    layout2dEl.setPointerCapture(e.pointerId);
    layout2dEl.classList.add('dragging');
    e.preventDefault();
  });
  layout2dEl.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = svgPoint(e); if (!p) return;
    layout.tx += p.x - drag.x;
    layout.ty += p.y - drag.y;
    drag = p;
    layoutApply();
  });
  const end = () => { drag = null; layout2dEl.classList.remove('dragging'); };
  layout2dEl.addEventListener('pointerup', end);
  layout2dEl.addEventListener('pointercancel', end);
  layout2dEl.addEventListener('wheel', e => {
    e.preventDefault();
    const p = svgPoint(e); if (!p) return;
    const ns = Math.min(8, Math.max(0.2, layout.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const wx = (p.x - layout.tx) / layout.scale;
    const wy = (p.y - layout.ty) / layout.scale;
    layout.scale = ns;
    layout.tx = p.x - wx * ns;
    layout.ty = p.y - wy * ns;
    layoutApply();
  }, { passive: false });
}
bindLayoutInteractions();

// 3D 顶点坐标小窗（实时）
function updateVertReadout(i) {
  if (!vertEl) return;
  if (i == null || !surfaceList.length || !sys.surfaces[i]) { vertEl.innerHTML = '<div class="vr-title">顶点 3D 坐标</div>(未选择面)'; return; }
  const s = sys.surfaces[i], info = surfaceList[i];
  const x = (s.decX || 0), y = (s.decY || 0), z = info.z;
  vertEl.innerHTML =
    `<div class="vr-title">顶点 3D 坐标 · S${i} ${s.type}</div>` +
    `<span class="vr-xyz">(x, y, z) = (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)})</span>`;
}

function highlightByIndex(i) {
  if (highlightObj) { scene.remove(highlightObj); highlightObj = null; }
  selectedSurface = (i == null) ? null : i;
  if (i != null && surfaceList.length) {
    highlightObj = buildSurfaceMarker(sys, surfaceList, i);
    scene.add(highlightObj);
    updateVertReadout(i);
  }
  if (viewMode === '2d') renderLayout2D();   // 2D 图同步高亮
}
function clearHighlight() {
  if (highlightObj) { scene.remove(highlightObj); highlightObj = null; }
}

function freshSys(value) {
  sys = typeof value === 'string' ? System.deserialize(value) : value;
  if (!(sys instanceof System)) sys = System.deserialize(sys);
  syncWave(sys); renderWaveEditor();
  syncFields(sys); renderFieldEditor(); writeFvals();
}

async function rebuildScene(keepCamera = false) {
  bfShift = null; updateBestFocusUI();     // 几何变了，旧的最佳对焦结果失效
  if (lensGroup) { scene.remove(lensGroup); lensGroup = null; }
  clearHighlight();
  lensMeshes = [];
  try {
    const res = buildSystemGroup(sys);
    lensGroup = res.group;
    lensMeshes = res.lensMeshes;
    surfaceList = res.surfaceList;
    // 首镜片前表面顶点 z（物方显示裁切起点=第一个光学面）
    const opts = surfaceList.slice(1, -1).map(s => s && s.z).filter(z => isFinite(z));
    frontZ = opts.length ? Math.min(...opts) : (surfaceList[1] ? surfaceList[1].z : -50);
  } catch (e) {
    console.error(e);
    lensGroup = new THREE.Group();
    setStatus('几何构建报错：' + (e && e.message ? e.message : e), false);
  }
  scene.add(lensGroup);

  updateRays();   // M2a：追迹并显示子午光路 + 一阶量

  // 相机自动框住镜头（镜片包围盒，忽略光轴长线）；原点=像面中心留一点余量
  if (!keepCamera) {
    fitCamera('iso');   // 默认 3/4 等轴测：可同时看到各子午视场(0/14/20°)的扇形与深度
    setStatus(`已载入 «${sys.name}» · 面 ${sys.surfaces.length} · 镜片 ${lensMeshes.length} 片\n原点=像面中心 · 上方 2D 剖面 · 下方切 3D 视角`, true);
  } else {
    setStatus(`已载入 «${sys.name}» · 面数 ${sys.surfaces.length} · 镜片 ${lensMeshes.length} 片`, true);
  }
  renderLayout2D();   // 2D 面板常驻于 3D 上方
  refreshActivePanel(); renderCompPanel();   // 点列图/相对照度/MTF 页激活时同步刷新(含 LDM 改动、导入、刷新按钮)
}

// 若当前叠加面板(点列图/相对照度/MTF)处于激活态，重算并重绘。
// 点列图轻量立即刷新；相对照度/MTF(波前)较重，延后 30ms 并去抖，避免导入/编辑时卡住首屏。
let _panelTimer = null;
function refreshActivePanel() {
  if (spotView && spotView.classList.contains('on')) { populateSpotSelects(); updateSpot(); return; }
  const run = () => {
    if (illumView && illumView.classList.contains('on')) { populateIllumSelects(); updateIllum(); }
    else if (mtfView && mtfView.classList.contains('on')) { populateMtfSelects(); updateMtf(); }
    else if (aberView && aberView.classList.contains('on')) { populateAberSelects(); updateAber(); }
    else if (tolView && tolView.classList.contains('on')) { populateTolSelects(); if (tolStatus) tolStatus.textContent = '系统已变更，请点“运行公差”'; }
  };
  if (_panelTimer) clearTimeout(_panelTimer);
  _panelTimer = setTimeout(run, 30);
}

function refreshTable(select) { ldm.render(sys, select); }

function syncAll(select, frame) {
  rebuildScene(frame);
  refreshTable(select);
  if (select != null) highlightByIndex(select);   // 同步高亮 + 顶点坐标小窗
}

// ---- 三个窗口(LDM/2D/3D)大小可拖拽调整 ----
const sideEl = document.getElementById('side');
const sideGrip = document.getElementById('sideGrip');
const panel2dEl = document.getElementById('panel2d');
const vGrip = document.getElementById('vGrip');
const appEl = document.getElementById('app');
function makeResize(grip, onMove) {
  if (!grip) return;
  grip.addEventListener('pointerdown', e => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('drag');
    const move = ev => onMove(ev);
    const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.classList.remove('drag'); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });
}
makeResize(sideGrip, ev => {   // 调 LDM(左栏)宽度
  const w = Math.max(320, Math.min(900, ev.clientX));
  if (sideEl) { sideEl.style.width = w + 'px'; sideEl.style.flex = '0 0 auto'; }
  resize();
});
makeResize(vGrip, ev => {      // 调 2D/点列 面板高度(3D 随之)
  const top = (appEl ? appEl.getBoundingClientRect().top : 0);
  const h = Math.max(120, Math.min(800, ev.clientY - top - 6));
  if (panel2dEl) { panel2dEl.style.height = h + 'px'; panel2dEl.style.flex = '0 0 auto'; }
  resize();
});

const ldm = new LDM(document.getElementById('ldm'), {
  onChange: () => { sys = ldm.sys; ldm.render(sys, ldm.selected); rebuildScene(true); highlightByIndex(ldm.selected); },   // 撤销/结构操作：表格+图表都重渲染
  onSelect: (i) => highlightByIndex(i),
});
ldm.init(() => { ldm.render(ldm.sys, ldm.selected); }, () => { sys = ldm.sys; rebuildScene(true); highlightByIndex(ldm.selected); });   // 单元格编辑：只重建图表，避免打字丢焦点

// 一键刷新：LDM 表格 + 2D + 3D + 点列图 全部重新渲染
const refreshBtn = document.getElementById('refreshBtn');
if (refreshBtn) refreshBtn.addEventListener('click', () => { sys = ldm.sys; rebuildScene(true); refreshTable(ldm.selected); });

// ---------- 控件 ----------
// 顶部动作
// 示例镜头目录（本地 .zmx + 友站迁移的定焦镜头，按品牌分组）
const LENS_CATALOG = [
  { group: '本地示例', items: [
    ['zmx:Advanced_SC_doubleGauss_final.zmx', '双高斯 Advanced_SC'],
    ['zmx:Cooke 40 degree field.zmx', 'Cooke 40° 三片'],
  ]},
  { group: '索尼 Sony', items: [
    ['json:sony-fe-14mm-f1-8-gm', 'FE 14mm F1.8 GM'],
    ['json:sony-fe-20mm-f1-8-g', 'FE 20mm F1.8 G'],
    ['json:sony-fe-24mm-f1-4-gm', 'FE 24mm F1.4 GM'],
    ['json:sony-fe-50mm-f1-2-gm', 'FE 50mm F1.2 GM'],
    ['json:sony-fe-50mm-f1-4-gm-e2', 'FE 50mm F1.4 GM'],
    ['json:sony-fe-50mm-f1-4-za', 'FE 50mm F1.4 ZA'],
    ['json:sony-fe-55mm-f1-8-za', 'FE 55mm F1.8 ZA'],
    ['json:sony-fe-85mm-f1-4-gm', 'FE 85mm F1.4 GM'],
    ['json:sony-fe-85mm-f1-4-gm-ii', 'FE 85mm F1.4 GM II'],
    ['json:sony-fe-135mm-f1-8-gm', 'FE 135mm F1.8 GM'],
  ]},
  { group: '适马 SIGMA', items: [
    ['json:sigma-20mm-f1-4-dg-hsm-art', '20mm F1.4 DG HSM Art'],
    ['json:sigma-35mm-f1-4-dg-hsm-art', '35mm F1.4 DG HSM Art'],
    ['json:sigma-35mm-f1-4-dg-art-ii-e2', '35mm F1.4 DG Art II'],
    ['json:sigma-40mm-f1-4-dg-hsm-art', '40mm F1.4 DG HSM Art'],
    ['json:sigma-50mm-f1-4-dg-hsm-art', '50mm F1.4 DG HSM Art'],
    ['json:sigma-70mm-f2-8-dg-macro-art', '70mm F2.8 DG Macro Art'],
    ['json:sigma-85mm-f1-4-dg-hsm-art', '85mm F1.4 DG HSM Art'],
    ['json:sigma-85mm-f1-2-dn-art-prototype', '85mm F1.2 DG DN Art'],
    ['json:sigma-105mm-f1-4-dg-hsm-art', '105mm F1.4 DG HSM Art'],
    ['json:sigma-135mm-f1-8-dg-hsm-art', '135mm F1.8 DG HSM Art'],
  ]},
  { group: 'SONGRAW', items: [
    ['json:songraw-af-85mm-f1-2', 'AF 85mm F1.2'],
  ]},
];
function buildLensMenu() {
  if (!demoSel) return;
  demoSel.innerHTML = LENS_CATALOG.map(g =>
    `<optgroup label="${g.group}">` +
    g.items.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') +
    `</optgroup>`).join('');
}
buildLensMenu();
function loadCurrent() {
  const v = demoSel.value;
  if (!v) return;
  const ci = v.indexOf(':');
  const kind = ci < 0 ? 'zmx' : v.slice(0, ci);
  const id = ci < 0 ? v : v.slice(ci + 1);
  const p = kind === 'json' ? loadFriendLens(id) : loadZmxFile(id);
  p.then(s => setStatus(`载入 «${s.name}» · 面 ${s.surfaces.length} · 镜片 ${lensMeshes.length} 片`, true))
   .catch(e => fail(e));
}
document.getElementById('newDemo').addEventListener('click', loadCurrent);
demoSel.addEventListener('change', loadCurrent);
// 重置视角 = 回到 Y-Z 剖面，且之后仍可用左键拖动视角（OrbitControls 始终可用）
resetBtn.addEventListener('click', () => fitCamera('yz'));
document.getElementById('viewSeg').addEventListener('click', e => {
  const b = e.target.closest('.vbtn');
  if (b) fitCamera(b.dataset.view);
});
// 左上信息窗 / 右上坐标窗 显示切换
const hudEl = document.getElementById('hud');
const hudToggle = document.getElementById('hudToggle');
if (hudToggle && hudEl) hudToggle.addEventListener('click', () => {
  const hidden = hudEl.classList.toggle('hidden');
  hudToggle.classList.toggle('active', !hidden);
});
const readoutToggle = document.getElementById('readoutToggle');
if (readoutToggle && vertEl) readoutToggle.addEventListener('click', () => {
  const hidden = vertEl.classList.toggle('hidden');
  readoutToggle.classList.toggle('active', !hidden);
});

// M2a-2：视场/光线数控件 -> 重新追迹（rebuildScene 内部会顺带刷新当前激活的叠加面板）
const refreshField = () => { rebuildScene(true); };
for (const el of [fmodeEl, fvalsEl, npupilEl, wfnEl]) {
  if (el) { el.addEventListener('input', refreshField); el.addEventListener('change', refreshField); }
}
for (const b of document.querySelectorAll('.stepbtn')) {
  b.addEventListener('click', () => {
    const el = document.getElementById(b.getAttribute('data-target')); if (!el) return;
    const dir = +b.getAttribute('data-dir') || 0;
    const step = parseFloat(el.getAttribute('step')) || 1;
    const min = el.hasAttribute('min') ? parseFloat(el.getAttribute('min')) : -Infinity;
    const max = el.hasAttribute('max') ? parseFloat(el.getAttribute('max')) : Infinity;
    let v = parseFloat(el.value); if (!isFinite(v)) v = (el.id === 'wfn') ? 1 : 0;
    v = Math.max(min, Math.min(max, v + dir * step));
    const dec = (String(step).split('.')[1] || '').length;
    el.value = +v.toFixed(dec);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
// 点列图/相对照度/MTF 标签页：与 2D 光路共享 panel2d（可切换）
if (tabLayout) tabLayout.addEventListener('click', () => setPanelTab('layout'));
if (tabSpot) tabSpot.addEventListener('click', () => { populateSpotSelects(); setPanelTab('spot'); });
if (tabIllum) tabIllum.addEventListener('click', () => { populateIllumSelects(); setPanelTab('illum'); });
if (tabMtf) tabMtf.addEventListener('click', () => { populateMtfSelects(); setPanelTab('mtf'); });
if (tabAber) tabAber.addEventListener('click', () => { populateAberSelects(); setPanelTab('aber'); });
if (tabTol) tabTol.addEventListener('click', () => { populateTolSelects(); setPanelTab('tol'); });
if (tolRunBtn) tolRunBtn.addEventListener('click', () => updateTol());
if (compAdd) compAdd.addEventListener('click', addComp);
if (compFocus) compFocus.addEventListener('click', runFocus);
renderCompPanel();
for (const b of document.querySelectorAll('.modchip')) {
  b.addEventListener('click', () => {
    const pop = document.getElementById(b.getAttribute('data-target'));
    if (!pop) return;
    const on = !pop.classList.contains('open');
    for (const p of document.querySelectorAll('.mod-pop')) p.classList.remove('open');
    for (const x of document.querySelectorAll('.modchip')) x.classList.remove('active');
    if (on) { pop.classList.add('open'); b.classList.add('active'); }
  });
}
for (const c of document.querySelectorAll('.mod-close')) {
  c.addEventListener('click', () => {
    const pop = c.closest('.mod-pop');
    if (pop) pop.classList.remove('open');
    for (const x of document.querySelectorAll('.modchip')) if (x.getAttribute('data-target') === (pop && pop.id)) x.classList.remove('active');
  });
}
for (const el of [tolThiSigma, tolRdySigma, tolTrials, tolThr, tolField, tolWavelength, tolComp, tolCompA, tolCompB, tolCompRange]) { if (el) el.addEventListener('change', () => { if (tolStatus) tolStatus.textContent = '参数已改，点“运行公差”'; }); }
if (spotZoom) spotZoom.addEventListener('input', applySpotZoom);
for (const el of [spotGrid, spotField, spotWavelength, spotAiry]) {
  if (el) el.addEventListener('input', () => updateSpot());
}
const _bindLive = (els, fn) => { for (const el of els) { if (!el) continue; el.addEventListener((el.tagName || '').toLowerCase() === 'select' ? 'change' : 'input', () => fn()); } };
_bindLive([illumGrid, illumN, illumWavelength], updateIllum);
_bindLive([mtfAlgo, mtfField, mtfGrid, mtfNu, mtfWavelength, mtfMode, mtfFocusRange, mtfFocusCores], updateMtf);
(function initFocusCores() {
  if (!mtfFocusCores) return;
  const maxc = Math.min(32, Math.max(1, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 8));
  const cur = mtfFocusCores.value || '0';
  let html = '<option value="0">自动</option>';
  for (let c = 1; c <= maxc; c++) html += '<option value="' + c + '">' + c + '</option>';
  mtfFocusCores.innerHTML = html;
  mtfFocusCores.value = (cur && mtfFocusCores.querySelector('option[value="' + cur + '"]')) ? cur : '0';
})();
for (const el of [aberType, aberField, aberGrid, aberRange, aberWavelength]) {
  if (el) el.addEventListener('input', () => updateAber());
  if (el) el.addEventListener('change', () => updateAber());
}
// ---- 最佳对焦：RMS 点列最小像面（闭式解，见 trace.js bestFocus）----
function aberSelection() {
  const mode = fmodeEl?.value || 'angle';
  const wlAll = activeLambdas().lambdas; const pri = wlAll[activeLambdas().primary] || wlAll[0];
  const wsel = aberWavelength?.value || 'all';
  const wlList = wsel === 'all' ? wlAll : (wsel === 'primary' ? [pri] : wlAll.filter(w => String(w.nm) === wsel));
  const baseList = parseFields(fvalsEl?.value); if (!baseList.length) baseList.push(0);
  const fsel = aberField?.value || 'all';
  const fields = fsel === 'all' ? baseList : [+fsel];
  const nGrid = Math.max(5, Math.min(41, parseInt(aberGrid?.value, 10) || 21)) | 0;
  return { mode, wlList, fields, nGrid };
}
function fmtMicron(mm) {
  const v = Math.abs(mm) * 1000;
  const s = v >= 100 ? v.toFixed(0) : (v >= 10 ? v.toFixed(1) : v.toFixed(2));
  return (mm < 0 ? '−' : '+') + s + ' µm';
}
function updateBestFocusUI() {
  if (bestFocusVal) bestFocusVal.textContent = (bfShift == null) ? '—' : fmtMicron(bfShift);
  if (bestFocusApply) bestFocusApply.disabled = (bfShift == null);
}
if (bestFocusBtn) bestFocusBtn.addEventListener('click', () => {
  const sel = aberSelection();
  const t0 = performance.now();
  let r = null;
  try {
    r = bestFocus(sys, surfaceList, { mode: sel.mode, fields: sel.fields, lambdas: sel.wlList, nGrid: Math.max(5, Math.min(31, sel.nGrid)), vigCoefs: vigForFields(sel.fields) });
  } catch (e) { console.error(e); }
  if (!r) { bfShift = null; updateBestFocusUI(); setStatus('最佳对焦：有效光线不足，无法计算', false); return; }
  bfShift = r.shift;
  updateBestFocusUI();
  const ms = (performance.now() - t0).toFixed(0);
  setStatus(`最佳对焦：像面沿 +Z 平移 ${fmtMicron(bfShift)}（RMS ${fmtMicron(r.rms0)} → ${fmtMicron(r.rmsBest)}，${r.nRays} 条光线，${ms} ms）`, true);
  if (aberView && aberView.classList.contains('on')) updateAber();
});
if (bestFocusApply) bestFocusApply.addEventListener('click', () => {
  if (bfShift == null) return;
  const i = sys.surfaces.length - 2;
  const s = sys.surfaces[i];
  if (i < 1 || !s || !isFinite(s.thi)) return;
  const d = bfShift;
  ldm.push();
  s.thi = +(s.thi + d).toFixed(9);
  bfShift = null; updateBestFocusUI();
  ldm.render(sys, ldm.selected);
  rebuildScene(true);
  setStatus(`已把最佳对焦偏移 ${fmtMicron(d)} 写入面 ${i} 的厚度（Ctrl+Z 可撤销）`, true);
});
// 离焦单位切换：换算「范围」数值并刷新
if (mtfFocusUnit) mtfFocusUnit.addEventListener('change', () => {
  const toUm = mtfFocusUnit.value === 'mm' ? 1000 : 1;
  const prev = parseFloat(mtfFocusUnit.dataset.toUm || '1');
  const rv = parseFloat(mtfFocusRange?.value);
  if (mtfFocusRange && isFinite(rv)) mtfFocusRange.value = +(rv * prev / toUm).toPrecision(6);
  mtfFocusUnit.dataset.toUm = String(toUm);
  if (mtfFocusUnitLabel) mtfFocusUnitLabel.textContent = mtfFocusUnit.value === 'mm' ? 'mm' : 'µm';
  updateMtf();
});
function runAutoVignette(force) {
  const on = Array.isArray(sys.vigCoefs);
  try {
    if (on && !force) { sys.vigCoefs = null; }
    else {
      const list = parseFields(fvalsEl?.value); if (!list.length) list.push(0);
      const prim = activeLambdas().lambdas[activeLambdas().primary]?.nm ?? 587.56;
      const lamUm = prim / 1000;
      const fno0 = isFinite(sys.fno) && sys.fno > 0 ? sys.fno : null;
      let coefs = autoVignette(sys, surfaceList, { mode: fmodeEl?.value || 'angle', fields: list, lambdaUm: lamUm }) || [];
      // 光带超出净口径（轴视场窗口<1）：重算工作F数，使光带占满净口径，再重算渐晕
      if (coefs.length && coefs[0] && fno0 != null) {
        const c = coefs[0];
        const win = Math.min(c.yHi, -c.yLo, c.xHi, -c.xLo);
        if (win < 0.9995) {
          const fnoNew = fno0 / win;               // F#=EFL/EPD，EPD∝1/F#
          sys.fno = fnoNew; sys.apmode = 'fno';
          if (wfnEl) wfnEl.value = +fnoNew.toFixed(2);
          coefs = autoVignette(sys, surfaceList, { mode: fmodeEl?.value || 'angle', fields: list, lambdaUm: lamUm }) || [];
        }
      }
      sys.vigCoefs = coefs.length ? coefs : null;
      if (!sys.vigCoefs) console.error('自动渐晕：未算出有效系数');
    }
    rebuildScene(true); renderLayout2D();
  } catch (e) { console.error('自动渐晕报错', e); setStatus('自动渐晕报错：' + (e && e.message || e), false); }
}
if (autoVigBtn) autoVigBtn.addEventListener('click', runAutoVignette);
bindWaveEditor();
bindFieldEditor();

importBtn.addEventListener('click', () => fileInput.click());
// 导出当前 LDM 为 Zemax .zmx（视场=真实像高/角度、半口径固定=LDM值、孔径=当前工作F#）
const exportBtn = document.getElementById('exportZmx');
if (exportBtn) exportBtn.addEventListener('click', () => {
  try {
    const fno = parseFloat(wfnEl?.value);
    const fields = parseFields(fvalsEl?.value);
    const fmode = fmodeEl?.value === 'angle' ? 'angle' : 'height';
    const text = exportZmx(sys, { fno: isFinite(fno) ? fno : sys.fno, fields: fields.length ? fields : sys.fields, fmode });
    const name = String(sys.name || 'lens').replace(/[\\/:*?"<>|]/g, '_') + '.zmx';
    const buf = new Uint8Array(2 + text.length * 2);          // UTF-16LE + BOM（Zemax 格式）
    buf[0] = 0xFF; buf[1] = 0xFE;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); buf[2 + i * 2] = c & 0xFF; buf[2 + i * 2 + 1] = (c >> 8) & 0xFF; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/octet-stream' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setStatus('已导出 ' + name, true);
  } catch (e) { fail(e); }
});
fileInput.addEventListener('change', async () => {
  const f = fileInput.files && fileInput.files[0];
  if (!f) return;
  try {
    const ns = importFile(f.name, lensTextFromBuffer(await f.arrayBuffer()));
    if (!ns) throw new Error('无法识别的文件格式，仅支持 .zmx / .seq');
    freshSys(ns);
    // 先同步左侧面板(视场/模式/波长 -> DOM 与 waveState)，再追迹。
    // 否则 updateRays 读到的是上一系统的 fvals/waveState，导致首屏追迹用错视场/波长(需再刷新才对)。
    applyPanelFromSys();
    syncAll(0);
    if (pendingAutoVig) runAutoVignette();
    const warn = (ns.warnings && ns.warnings.length) ? ' · 提示 ' + ns.warnings.join('；') : '';
    setStatus(`导入 ${f.name} · 面数 ${sys.surfaces.length}${warn}`, true);
  } catch (e) { fail(e); }
});

window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); ldm.undo(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); ldm.redo(); }
});

function resize() {
  // 3D 画布只占 #stage3d 区域
  const r = document.getElementById('stage3d').getBoundingClientRect();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (viewMode === '2d') renderLayout2D();   // 2D 视图激活时按新尺寸重新取景
}
window.addEventListener('resize', resize);

renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

window.addEventListener('error', ev => fail(ev.error || ev.message));
window.addEventListener('unhandledrejection', ev => fail(ev.reason));

// ---------- 启动 ----------
// 从 测试zemax文件/ 载入 .zmx（相对路径，兼容本地服务与 Pages 子路径）
const ZMX_DIR = '测试zemax文件';
const DEFAULT_ZMX_FILE = 'Advanced_SC_doubleGauss_final.zmx';
async function loadZmxFile(file, resetView = true) {
  // 本地: /lens-3d/ -> ../测试zemax文件/... = /测试zemax文件/... ; Pages: /repo/lens-3d/ -> /repo/测试zemax文件/...
  const url = '../' + encodeURIComponent(ZMX_DIR) + '/' + encodeURIComponent(file);
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const ns = importFile(file, lensTextFromBuffer(await r.arrayBuffer()));
  if (!ns) throw new Error('解析失败');
  freshSys(ns);
  applyPanelFromSys();
  syncAll(0);
  if (pendingAutoVig) runAutoVignette();
  resize();
  if (resetView) fitCamera('2d');   // 默认显示 2D 光路
  return sys;
}
// 载入友站迁移的镜头 JSON（lenses/<id>.json）
async function loadFriendLens(id, resetView = true) {
  const r = await fetch('../lenses/' + encodeURIComponent(id) + '.json');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const ns = importFriendJson(await r.json());
  if (!ns) throw new Error('解析失败');
  freshSys(ns);
  applyPanelFromSys();
  syncAll(0);
  if (pendingAutoVig) runAutoVignette();
  resize();
  if (resetView) fitCamera('2d');
  return sys;
}
const DEFAULT_LENS = 'zmx:Advanced_SC_doubleGauss_final.zmx';
async function loadDefault() {
  try {
    const ci = DEFAULT_LENS.indexOf(':');
    const kind = DEFAULT_LENS.slice(0, ci), id = DEFAULT_LENS.slice(ci + 1);
    const s = kind === 'json' ? await loadFriendLens(id, true) : await loadZmxFile(id, true);
    if (demoSel) demoSel.value = DEFAULT_LENS;
    setStatus(`默认载入 «${s.name}» · 面 ${s.surfaces.length} · 镜片 ${lensMeshes.length} 片`, true);
  } catch (e) {
    console.error('默认文件载入失败，回退 demo', e);
    freshSys(demoSingleElement());
    applyPanelFromSys();
    syncAll(0);
    resize();
    fitCamera('2d');
  }
}
loadDefault();
