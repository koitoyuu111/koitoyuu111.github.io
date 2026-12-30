/* ============================================================
   FOC 学习站 — 基础可视化管线 & 第 1~5 章高精交互动图 (main.js)
   ------------------------------------------------------------
   架构说明：
   1. 全面对接 window.Viz (viz-core.js) 2× HiDPI 管线、三态语义
      调色板 (dark/light/sakura + blog-theme.js oklch() 桥接) 与
      按需脏标记循环 (暂停态 0% CPU 空转，严守 perf.js 离屏静音兼容)。
   2. 向下兼容全局符号 (COL / setupCanvas / arrow / label / makePlayer
      / segSwitch / 第 7 章拓扑图元等)，供 viz-hw.js / params.js /
      wugan.js / smo.js 无缝共享 2× HiDPI 与完整语义色板。
   3. 第 1~5 章全部 18 个 Canvas 深度升级：物理纠偏、实时数值 HUD、
      动态工况预设、可调参数滑块与交互探针。
   ============================================================ */
'use strict';

/* ---------- 通用常量与全局语义色板（桥接 window.Viz） ---------- */
const TAU = Math.PI * 2;
const VIZ = window.Viz || null;

// 保留三套基础色板供 blog-theme.js 回退兜底；实际值同步自 Viz.PALETTES
const COL_DARK = VIZ ? Object.assign({}, VIZ.PALETTES.dark) : {
  bg: '#0b0f17', surface: '#111827', card: '#161f30',
  hudBg: 'rgba(13,20,34,0.86)', hudBorder: 'rgba(148,163,184,0.24)',
  text: '#edf2f7', white: '#edf2f7', muted: '#94a3b8', dim: '#94a3b8',
  faint: 'rgba(226,232,240,0.14)', grid: 'rgba(148,163,184,0.18)', gridSub: 'rgba(148,163,184,0.08)',
  accent: '#4dd0a6', a: '#f87171', b: '#34d399', c: '#60a5fa',
  alpha: '#f87171', beta: '#60a5fa', dq: '#34d399', dAxis: '#fbbf24', qAxis: '#34d399',
  warn: '#fbbf24', good: '#34d399', danger: '#fb7185', purple: '#c084fc', cyan: '#22d3ee',
  fb: '#94a3b8', boxFill: '#162033'
};
const COL_LIGHT = VIZ ? Object.assign({}, VIZ.PALETTES.light) : Object.assign({}, COL_DARK);
const COL_SAKURA = VIZ ? Object.assign({}, VIZ.PALETTES.sakura) : Object.assign({}, COL_DARK);
const COL_THEMES = { light: COL_LIGHT, sakura: COL_SAKURA, dark: COL_DARK };
const COL = {};

if (VIZ && typeof VIZ.syncCOL === 'function') {
  VIZ.syncCOL(COL, document.documentElement.getAttribute('data-theme') || 'dark');
} else {
  Object.assign(COL, COL_DARK);
}

function applyCanvasTheme(theme) {
  if (window.Viz && typeof window.Viz.syncCOL === 'function') {
    window.Viz.syncCOL(COL, theme);
  } else {
    Object.assign(COL, COL_THEMES[theme] || COL_DARK);
  }
  document.dispatchEvent(new CustomEvent('canvas-theme-change'));
}

/** 全局 HiDPI 画布初始化（惠及全站 37 画布；严守 perf.js 铁律，绝不代理 ctx 方法） */
function setupCanvas(id) {
  if (window.Viz && typeof window.Viz.setup === 'function') {
    return window.Viz.setup(id);
  }
  const cv = document.getElementById(id);
  if (!cv) return null;
  const ctx = cv.getContext('2d');
  return { cv, ctx, w: cv.width, h: cv.height, cx: cv.width / 2, cy: cv.height / 2, dpr: 1 };
}

/* ---------- 通用兼容绘图原语（供全站与第 7 章硬件拓扑共用） ---------- */
function vAlpha(color, a) {
  return window.Viz ? window.Viz.alpha(color, a) : color;
}
function vContrast(bg) {
  return window.Viz ? window.Viz.contrastText(bg) : '#ffffff';
}
function vPalette() {
  return window.Viz ? window.Viz.palette() : COL;
}
function beginCanvasFrame(ctx, w, h, clearOpts) {
  if (window.Viz && typeof window.Viz.beginFrame === 'function') {
    return window.Viz.beginFrame(ctx, w, h, clearOpts !== false);
  }
  ctx.clearRect(0, 0, w, h);
  return COL;
}

function drawCircleGrid(ctx, cx, cy, R) {
  const P = vPalette();
  ctx.save();
  ctx.strokeStyle = P.grid;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - R - 12, cy); ctx.lineTo(cx + R + 12, cy);
  ctx.moveTo(cx, cy - R - 12); ctx.lineTo(cx, cy + R + 12);
  ctx.stroke();
  ctx.restore();
}

function arrow(ctx, x0, y0, x1, y1, color, width = 2.5, head = 8) {
  const dx = x1 - x0, dy = y1 - y0;
  if (Math.hypot(dx, dy) < 0.5) return;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - head * 0.55 * Math.cos(ang), y1 - head * 0.55 * Math.sin(ang)); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - head * Math.cos(ang - 0.44), y1 - head * Math.sin(ang - 0.44));
  ctx.lineTo(x1 - head * Math.cos(ang + 0.44), y1 - head * Math.sin(ang + 0.44));
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function label(ctx, txt, x, y, color, size = 13, align = 'center') {
  const P = vPalette();
  ctx.save();
  ctx.fillStyle = color || P.muted;
  ctx.font = `${size}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(String(txt), x, y);
  ctx.restore();
}

/* ---------- 动态交互控件 DOM 辅助器 ---------- */
function uiEl(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    Object.keys(attrs).forEach(k => {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.startsWith('on') && typeof attrs[k] === 'function') node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
  }
  if (Array.isArray(children)) {
    children.forEach(ch => { if (ch) node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch); });
  }
  return node;
}

function addPresetBar(controls, title, items, onPick, defaultKey) {
  if (!controls) return null;
  const row = uiEl('div', { class: 'viz-presets' });
  if (title) row.appendChild(uiEl('span', { class: 'viz-presets-label', text: title }));
  const btns = [];
  items.forEach(item => {
    const b = uiEl('button', {
      type: 'button',
      class: 'viz-preset-btn' + (item.key === defaultKey ? ' active' : ''),
      text: item.label,
      'data-preset': item.key
    });
    b.addEventListener('click', () => {
      btns.forEach(x => x.classList.toggle('active', x === b));
      onPick(item.key, b);
    });
    btns.push(b);
    row.appendChild(b);
  });
  const readout = controls.querySelector('.readout');
  if (readout) controls.insertBefore(row, readout);
  else controls.appendChild(row);
  return {
    el: row,
    setActive(key) { btns.forEach(x => x.classList.toggle('active', x.dataset.preset === key)); },
    clearActive() { btns.forEach(x => x.classList.remove('active')); }
  };
}

function addSpeedGroup(controls, loop, speeds = [0.5, 1, 2]) {
  if (!controls || !loop) return null;
  const grp = uiEl('div', { class: 'viz-speed-group', role: 'group', 'aria-label': '播放倍速' });
  const btns = speeds.map(sp => {
    const b = uiEl('button', {
      type: 'button',
      class: 'viz-speed-btn' + (Math.abs(sp - loop.speedMul) < 1e-6 ? ' active' : ''),
      text: sp + '×'
    });
    b.addEventListener('click', () => loop.setSpeed(sp));
    grp.appendChild(b);
    return { sp, b };
  });
  loop.onUpdate(() => {
    btns.forEach(({ sp, b }) => b.classList.toggle('active', Math.abs(sp - loop.speedMul) < 1e-6));
  });
  const readout = controls.querySelector('.readout');
  if (readout) controls.insertBefore(grp, readout);
  else controls.appendChild(grp);
  return grp;
}

function addSliderGrid(controls, defs) {
  if (!controls) return {};
  const grid = uiEl('div', { class: 'viz-sliders' });
  const map = {};
  defs.forEach(d => {
    const valSpan = uiEl('span', { class: 'viz-val', text: d.format ? d.format(d.value) : String(d.value) });
    const input = uiEl('input', {
      type: 'range',
      min: String(d.min),
      max: String(d.max),
      step: String(d.step != null ? d.step : 1),
      value: String(d.value)
    });
    if (d.id) input.id = d.id;
    const sync = () => {
      valSpan.textContent = d.format ? d.format(+input.value) : String(input.value);
    };
    input.addEventListener('input', () => {
      sync();
      if (d.onInput) d.onInput(+input.value, input);
    });
    const wrap = uiEl('label', null, [
      uiEl('span', { class: 'viz-slider-name', text: d.label }),
      input,
      valSpan
    ]);
    grid.appendChild(wrap);
    map[d.key] = {
      input,
      valSpan,
      set(v) { input.value = String(v); sync(); }
    };
  });
  const readout = controls.querySelector('.readout');
  if (readout) controls.insertBefore(grid, readout);
  else controls.appendChild(grid);
  return map;
}

function addToggleButton(controls, labelOn, labelOff, initial, onToggle) {
  let state = !!initial;
  const btn = uiEl('button', {
    type: 'button',
    class: 'btn' + (state ? ' active' : ''),
    text: state ? labelOn : labelOff
  });
  function set(v, silent) {
    state = !!v;
    btn.classList.toggle('active', state);
    btn.textContent = state ? labelOn : labelOff;
    if (!silent && onToggle) onToggle(state);
  }
  btn.addEventListener('click', () => set(!state, false));
  const readout = controls.querySelector('.readout');
  if (readout) controls.insertBefore(btn, readout);
  else controls.appendChild(btn);
  return { btn, get: () => state, set };
}

function addResetButton(controls, onClick, text = '↺ 重置') {
  const btn = uiEl('button', { type: 'button', class: 'btn btn-ghost', text });
  btn.addEventListener('click', onClick);
  const readout = controls.querySelector('.readout');
  if (readout) controls.insertBefore(btn, readout);
  else controls.appendChild(btn);
  return btn;
}

/* ---------- 第 7 章硬件拓扑图元（兼容 viz-hw.js，语义色升级） ---------- */
function pathLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
function pathPoint(pts, s) {
  let rem = s;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
    const L = Math.hypot(dx, dy);
    if (rem <= L) {
      const k = L ? rem / L : 0;
      return { x: pts[i - 1][0] + dx * k, y: pts[i - 1][1] + dy * k, ang: Math.atan2(dy, dx) };
    }
    rem -= L;
  }
  const p = pts[pts.length - 1];
  return { x: p[0], y: p[1], ang: 0 };
}
function currentPath(ctx, pts, t, color, opts = {}) {
  const { dim = false, n = 7, speed = 110, width = 2.5 } = opts;
  ctx.save();
  if (dim) ctx.globalAlpha = 0.32;
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
  if (!dim) {
    const a0 = pathPoint(pts, 4), total = pathLen(pts), a1 = pathPoint(pts, total - 6);
    const ah = (p, d) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p.x + 7 * Math.cos(d), p.y + 7 * Math.sin(d));
      ctx.lineTo(p.x + 5 * Math.cos(d + 2.6), p.y + 5 * Math.sin(d + 2.6));
      ctx.lineTo(p.x + 5 * Math.cos(d - 2.6), p.y + 5 * Math.sin(d - 2.6));
      ctx.closePath(); ctx.fill();
    };
    ah(a0, a0.ang); ah(a1, a1.ang);
  }
  const total = pathLen(pts);
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const s = ((t * speed + total * i / n) % total + total) % total;
    const p = pathPoint(pts, s);
    if (!dim) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function mosfetV(ctx, x, yT, yB, g, on, name, stateTxt = true) {
  const yc = (yT + yB) / 2;
  const ch = 18;
  ctx.save();
  ctx.strokeStyle = on ? COL.good : COL.dim; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, yT); ctx.lineTo(x, yc - ch); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, yc + ch); ctx.lineTo(x, yB); ctx.stroke();
  ctx.lineWidth = 3;
  [[-18, -9], [-4, 4], [9, 18]].forEach(([a, b]) => {
    ctx.beginPath(); ctx.moveTo(x, yc + a); ctx.lineTo(x, yc + b); ctx.stroke();
  });
  ctx.fillStyle = on ? COL.good : COL.dim;
  ctx.beginPath();
  ctx.moveTo(x - 9, yc + 9); ctx.lineTo(x - 9, yc + 17); ctx.lineTo(x - 2, yc + 13);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = COL.dim; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x - 12, yc - 13); ctx.lineTo(x - 12, yc + 13); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 12, yc); ctx.lineTo(x - 36, yc); ctx.stroke();
  label(ctx, 'G', x - 26, yc - 16, COL.dim, 11);
  label(ctx, 'D', x + 11, yT + 6, COL.dim, 10);
  label(ctx, 'S', x + 11, yB - 6, COL.dim, 10);
  if (on) { ctx.fillStyle = COL.good; ctx.fillRect(x - 38, yc - 4, 8, 8); }
  if (stateTxt) label(ctx, on ? 'ON' : 'OFF', x + 44, yc - 16, on ? COL.good : COL.dim, 11);
  if (name) label(ctx, name, x + 44, stateTxt ? yc + 16 : yc, COL.white, 12);
  const dx = x + 22;
  ctx.strokeStyle = g ? COL.warn : COL.dim; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(x, yc - 14); ctx.lineTo(dx, yc - 14); ctx.lineTo(dx, yc - 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(dx, yc + 7); ctx.lineTo(dx, yc + 14); ctx.lineTo(x, yc + 14); ctx.stroke();
  ctx.fillStyle = g ? COL.warn : 'transparent';
  ctx.beginPath();
  ctx.moveTo(dx - 7, yc + 7); ctx.lineTo(dx + 7, yc + 7); ctx.lineTo(dx, yc - 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(dx - 7, yc - 7); ctx.lineTo(dx + 7, yc - 7); ctx.stroke();
  ctx.restore();
}
function flowArrows(ctx, pts, color, n = 3) {
  const total = pathLen(pts);
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const p = pathPoint(pts, total * (i + 0.5) / n);
    ctx.beginPath();
    ctx.moveTo(p.x + 8 * Math.cos(p.ang), p.y + 8 * Math.sin(p.ang));
    ctx.lineTo(p.x + 6 * Math.cos(p.ang + 2.6), p.y + 6 * Math.sin(p.ang + 2.6));
    ctx.lineTo(p.x + 6 * Math.cos(p.ang - 2.6), p.y + 6 * Math.sin(p.ang - 2.6));
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function strokePath(ctx, pts, hops = [], r = 5) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (y0 === y1 && hops.length) {
      const hs = hops
        .filter(h => Math.abs(h[1] - y0) < 0.5 && h[0] > Math.min(x0, x1) + r && h[0] < Math.max(x0, x1) - r)
        .map(h => h[0])
        .sort((a, b) => (x1 > x0 ? a - b : b - a));
      for (const hx of hs) {
        ctx.lineTo(hx - Math.sign(x1 - x0) * r, y0);
        if (x1 > x0) ctx.arc(hx, y0, r, Math.PI, 0, false);
        else ctx.arc(hx, y0, r, 0, Math.PI, true);
      }
    }
    ctx.lineTo(x1, y1);
  }
}
function hLine(ctx, x0, x1, y, hops, w, c) {
  ctx.strokeStyle = c || COL.dim; ctx.lineWidth = w || 2;
  strokePath(ctx, [[x0, y], [x1, y]], hops);
  ctx.stroke();
}
function flowPath(ctx, pts, t, color, opts = {}) {
  const { nDots = 4, speed = 40, nArrows = 3, hops = [] } = opts;
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.globalAlpha = 0.85;
  strokePath(ctx, pts, hops);
  ctx.stroke();
  ctx.globalAlpha = 1;
  flowArrows(ctx, pts, color, nArrows);
  const total = pathLen(pts);
  ctx.fillStyle = color;
  for (let i = 0; i < nDots; i++) {
    const s = ((t * speed + total * i / nDots) % total + total) % total;
    const p = pathPoint(pts, s);
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function badges(ctx, arr, color) {
  ctx.save();
  const fg = vContrast(color);
  for (const [x, y, s] of arr) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.fill();
    ctx.strokeStyle = vAlpha(COL.bg, 0.55); ctx.lineWidth = 1; ctx.stroke();
    label(ctx, s, x, y, fg, 10.5);
  }
  ctx.restore();
}
function gateRes(ctx, x0, y, w, name) {
  ctx.save();
  ctx.fillStyle = COL.boxFill; ctx.strokeStyle = COL.dim; ctx.lineWidth = 1.4;
  ctx.fillRect(x0, y - 5, w, 10); ctx.strokeRect(x0, y - 5, w, 10);
  if (name) label(ctx, name, x0 + w / 2, y - 13, COL.dim, 10);
  ctx.restore();
}
function resistorV(ctx, x, y0, h, name, hot) {
  ctx.save();
  ctx.fillStyle = hot ? vAlpha(COL.warn, 0.22) : COL.boxFill;
  ctx.strokeStyle = hot ? COL.warn : COL.dim; ctx.lineWidth = 1.5;
  ctx.fillRect(x - 6, y0, 12, h); ctx.strokeRect(x - 6, y0, 12, h);
  if (name) label(ctx, name, x + 14, y0 + h / 2, hot ? COL.warn : COL.dim, 11, 'left');
  ctx.restore();
}
function diodeV(ctx, x, yT, yB, name, active) {
  const yc = (yT + yB) / 2;
  ctx.save();
  ctx.strokeStyle = active ? COL.warn : COL.dim; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, yT); ctx.lineTo(x, yB); ctx.stroke();
  ctx.fillStyle = active ? COL.warn : 'transparent';
  ctx.strokeStyle = active ? COL.warn : COL.dim;
  ctx.beginPath();
  ctx.moveTo(x - 8, yc - 7); ctx.lineTo(x + 8, yc - 7); ctx.lineTo(x, yc + 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 8, yc + 7); ctx.lineTo(x + 8, yc + 7); ctx.stroke();
  if (name) label(ctx, name, x - 18, yc, COL.dim, 11);
  ctx.restore();
}
function resistorH(ctx, x0, y, w, name, hot) {
  ctx.save();
  ctx.fillStyle = hot ? vAlpha(COL.warn, 0.22) : COL.boxFill;
  ctx.strokeStyle = hot ? COL.warn : COL.dim; ctx.lineWidth = 1.5;
  ctx.fillRect(x0, y - 6, w, 12); ctx.strokeRect(x0, y - 6, w, 12);
  if (name) label(ctx, name, x0 + w / 2, y + 16, hot ? COL.warn : COL.dim, 11);
  ctx.restore();
}
function capV(ctx, x, yT, yB, name, labelPos = 'bottom') {
  const yc = (yT + yB) / 2;
  ctx.save();
  ctx.strokeStyle = COL.dim; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, yT); ctx.lineTo(x, yc - 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, yc + 4); ctx.lineTo(x, yB); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 12, yc - 4); ctx.lineTo(x + 12, yc - 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 12, yc + 4); ctx.lineTo(x + 12, yc + 4); ctx.stroke();
  if (name) {
    if (labelPos === 'left') label(ctx, name, x - 16, yc, COL.dim, 11, 'right');
    else label(ctx, name, x, yc + 18, COL.dim, 11);
  }
  ctx.restore();
}

/* ---------- 播放/暂停 控制封装（保留供其他文件兼容） ---------- */
function makePlayer(btnId) {
  const btn = document.getElementById(btnId);
  const state = { playing: false };
  if (btn) {
    btn.textContent = '▶ 播放';
    btn.addEventListener('click', () => {
      state.playing = !state.playing;
      btn.textContent = state.playing ? '⏸ 暂停' : '▶ 播放';
      btn.classList.toggle('active', state.playing);
    });
  }
  return state;
}

/* ============================================================
   图 1-1：旋转磁场（高精三相示波器 + PMSM 定转子气隙磁场 + 分矢量叠加）
   ============================================================ */
window.deferLesson(['cv-wave', 'cv-vector'], function rotatingField() {
  const wave = setupCanvas('cv-wave');
  const vec = setupCanvas('cv-vector');
  if (!wave || !vec) return;

  const block = document.getElementById('viz-rotating-field');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const timeSlider = document.getElementById('rf-time');
  const speedSlider = document.getElementById('rf-speed');
  const readout = document.getElementById('rf-angle-readout');

  let tDeg = 0;
  let scenario = 'normal'; // normal | openC | reverse
  let showComp = true;

  function threePhase(deg, sc) {
    const r = deg * Math.PI / 180;
    if (sc === 'openC') {
      return { a: Math.cos(r), b: Math.cos(r - TAU / 3), c: 0 };
    }
    if (sc === 'reverse') {
      return { a: Math.cos(r), b: Math.cos(r + TAU / 3), c: Math.cos(r - TAU / 3) };
    }
    return { a: Math.cos(r), b: Math.cos(r - TAU / 3), c: Math.cos(r + TAU / 3) };
  }

  function spaceVec(cur) {
    // 完整等幅值 Clarke：2/3 * (ia + ib*e^{j120} + ic*e^{-j120})
    const alpha = (2 / 3) * (cur.a - 0.5 * cur.b - 0.5 * cur.c);
    const beta = (cur.b - cur.c) / Math.sqrt(3);
    return { alpha, beta };
  }

  function render() {
    const curDeg = ((tDeg % 360) + 360) % 360;
    const cur = threePhase(curDeg, scenario);
    const sv = spaceVec(cur);
    const mag = Math.hypot(sv.alpha, sv.beta);
    const fieldRad = Math.atan2(sv.beta, sv.alpha);
    const angDeg = ((fieldRad * 180 / Math.PI) + 360) % 360;

    /* ---------- 左：高精三相示波器 ---------- */
    {
      const { ctx, w, h } = wave;
      const P = beginCanvasFrame(ctx, w, h, true);
      const rect = { x: 42, y: 34, w: w - 58, h: h - 102 };
      const scName = scenario === 'normal' ? '理想对称（圆形旋转磁场）'
        : scenario === 'openC' ? '缺 C 相故障（椭圆脉振）'
        : '相序反接（反向旋转）';

      Viz.draw.scope(ctx, rect, {
        palette: P,
        title: '三相定子电流  iₐ, i_b, i_c',
        xMin: 0, xMax: 360, xUnit: '°',
        yMin: -1.25, yMax: 1.25,
        grid: { xSteps: 6, ySteps: 4, subDiv: 2, yDigits: 1 },
        cursor: curDeg / 360,
        channels: [
          { label: 'iₐ', color: P.a, width: 2.2, fn: (tn) => threePhase(tn * 360, scenario).a },
          { label: 'i_b', color: P.b, width: 2.2, fn: (tn) => threePhase(tn * 360, scenario).b },
          { label: 'i_c', color: P.c, width: 2.2, dash: scenario === 'openC' ? [4, 3] : null, fn: (tn) => threePhase(tn * 360, scenario).c }
        ]
      });

      // 底部实时数值 HUD
      Viz.draw.hud(ctx, 14, h - 10, w - 28, [
        { label: 'iₐ', value: Viz.fmt(cur.a, 2, true), color: P.a },
        { label: 'i_b', value: Viz.fmt(cur.b, 2, true), color: P.b },
        { label: 'i_c', value: Viz.fmt(cur.c, 2, true), color: P.c },
        { label: '工况', value: scName, color: scenario === 'openC' ? P.warn : P.accent }
      ], { palette: P, baseline: 'bottom', cols: 2, rowHeight: 17, padY: 6, padX: 10, fontSize: 10.5 });
    }

    /* ---------- 右：PMSM 定转子剖面 + 空间矢量叠加 ---------- */
    {
      const { ctx, w, h } = vec;
      const P = beginCanvasFrame(ctx, w, h, true);
      const cx = w * 0.5, cy = h * 0.53;
      const Rmotor = 112;
      const Rvec = 70;

      // 定子六槽呼吸绕组 + 永磁转子 + 气隙磁力线
      Viz.draw.motorRotor(ctx, cx, cy, Rmotor, {
        palette: P,
        theta: fieldRad,
        ia: cur.a,
        ib: cur.b,
        ic: cur.c,
        showCoils: true,
        showCoilLabels: true,
        showFieldLines: true
      });

      // 合成矢量轨迹（理想为圆，缺相为椭圆）
      ctx.save();
      ctx.strokeStyle = vAlpha(scenario === 'openC' ? P.warn : P.accent, 0.55);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let d = 0; d <= 360; d += 4) {
        const s0 = spaceVec(threePhase(d, scenario));
        const px = cx + s0.alpha * Rvec, py = cy - s0.beta * Rvec;
        d === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 三相轴向分矢量 + 首尾叠加折线（2/3 标度）
      if (showComp) {
        const axDefs = [
          { ang: 0, val: cur.a, col: P.a },
          { ang: TAU / 3, val: cur.b, col: P.b },
          { ang: -TAU / 3, val: cur.c, col: P.c }
        ];
        // 原点起画较淡分矢量 + 首尾叠加虚线
        let px = cx, py = cy;
        for (let i = 0; i < 3; i++) {
          const ax = axDefs[i];
          const dx = (2 / 3) * ax.val * Rvec * Math.cos(ax.ang);
          const dy = -(2 / 3) * ax.val * Rvec * Math.sin(ax.ang);
          if (Math.abs(ax.val) > 0.03) {
            Viz.draw.vector(ctx, cx, cy, cx + dx, cy + dy, {
              palette: P, color: ax.col, width: 1.6, head: 6, alpha: 0.55, glow: false
            });
            Viz.draw.vector(ctx, px, py, px + dx, py + dy, {
              palette: P, color: ax.col, width: 1.8, head: 5.5, dash: [3, 2], glow: false
            });
          }
          px += dx;
          py += dy;
        }
      }

      // 合成磁动势 / 电流空间矢量
      const sx = cx + sv.alpha * Rvec;
      const sy = cy - sv.beta * Rvec;
      Viz.draw.vector(ctx, cx, cy, sx, sy, {
        palette: P,
        color: P.text,
        width: 3.2,
        head: 10,
        originDot: true,
        label: 'i_s',
        labelBg: true,
        labelSize: 11.5,
        labelOffset: 13
      });

      // 顶部紧凑徽章
      Viz.draw.badge(ctx, 10, 16, `|i_s| = ${mag.toFixed(2)}`, P.hudBg, {
        palette: P, align: 'left', textColor: scenario === 'openC' ? P.warn : P.accent,
        border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6
      });
      Viz.draw.badge(ctx, w - 10, 16, `∠${angDeg.toFixed(0)}°`, P.hudBg, {
        palette: P, align: 'right', textColor: P.text,
        border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6
      });
    }

    if (readout) {
      readout.textContent = `ωt=${curDeg.toFixed(0)}°  |i_s|=${mag.toFixed(2)}  ∠${angDeg.toFixed(0)}°  (iₐ=${Viz.fmt(cur.a, 2, true)}, i_b=${Viz.fmt(cur.b, 2, true)}, i_c=${Viz.fmt(cur.c, 2, true)})`;
    }
  }

  const loop = Viz.createLoop(['cv-wave', 'cv-vector'], {
    playing: false,
    playBtn: 'btn-rf-play',
    onFrame(dt) {
      if (dt > 0) {
        const spd = speedSlider ? +speedSlider.value : 60;
        tDeg = (tDeg + spd * 1.6 * dt) % 360;
        if (timeSlider) timeSlider.value = Math.round(tDeg);
      }
      render();
    },
    onReset() {
      tDeg = 0;
      scenario = 'normal';
      showComp = true;
      if (timeSlider) timeSlider.value = '0';
      if (speedSlider) speedSlider.value = '60';
      if (presetCtrl) presetCtrl.setActive('normal');
      if (compToggle) compToggle.set(true, true);
      loop.setSpeed(1);
    }
  });

  if (timeSlider) timeSlider.addEventListener('input', () => { tDeg = +timeSlider.value; loop.markDirty(); });
  if (speedSlider) speedSlider.addEventListener('input', () => loop.markDirty());

  const compToggle = controls ? addToggleButton(controls, '✓ 显示分矢量', '显示分矢量', true, v => { showComp = v; loop.markDirty(); }) : null;
  if (controls) addSpeedGroup(controls, loop, [0.5, 1, 2]);
  if (controls) addResetButton(controls, () => loop.reset());
  const presetCtrl = controls ? addPresetBar(controls, '工况预设', [
    { key: 'normal', label: '理想对称' },
    { key: 'openC', label: '缺 C 相（脉振椭圆）' },
    { key: 'reverse', label: '相序反接' }
  ], (key) => {
    scenario = key;
    loop.markDirty();
  }, 'normal') : null;
});

/* ============================================================
   图 1-2：转矩角与转矩脉动（六步换相 vs FOC / SPM vs IPM MTPA）
   ============================================================ */
window.deferLesson('cv-torque', function torqueRipple() {
  const cv = setupCanvas('cv-torque');
  if (!cv) return;
  const { ctx, w, h } = cv;
  const block = document.getElementById('viz-torque-ripple');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const readout = document.getElementById('tq-readout');
  const modeChk = document.getElementById('tq-mode');
  const stepBtn = document.getElementById('btn-tq-step');

  let tDeg = 18;
  let motorType = 'spm';   // spm | ipm
  let manualMode = false;
  let manualDelta = 90;    // 0..180 deg

  // IPM 磁阻转矩系数：Te(δ) = sin(δ) - kRel * sin(2δ)
  // 当 Ld < Lq，δ ∈ (90°,180°) 时 sin(2δ) < 0，磁阻转矩叠加增矩；最优角 ≈ 115.8°
  const K_REL = 0.35;
  const MTPA_IPM_DEG = 115.8;

  function calcTorque(deltaDeg, type) {
    const r = deltaDeg * Math.PI / 180;
    const tPm = Math.sin(r);
    const tRel = type === 'ipm' ? -K_REL * Math.sin(2 * r) : 0;
    return { pm: tPm, rel: tRel, total: tPm + tRel };
  }

  function sixStepDelta(rotorDeg) {
    const rd = ((rotorDeg % 360) + 360) % 360;
    const sector = Math.floor(rd / 60);
    const statorDeg = sector * 60 + 90;
    let delta = ((statorDeg - rd) % 360 + 360) % 360;
    if (delta > 180) delta = 360 - delta;
    return delta;
  }

  function render() {
    const P = beginCanvasFrame(ctx, w, h, true);
    const compare = modeChk ? modeChk.checked : true;
    const rotorDeg = ((tDeg % 360) + 360) % 360;
    const rotorRad = rotorDeg * Math.PI / 180;
    const optDeg = motorType === 'ipm' ? MTPA_IPM_DEG : 90;

    const delta6 = sixStepDelta(rotorDeg);
    const curDelta = manualMode ? manualDelta : (compare ? delta6 : optDeg);
    const tqCur = calcTorque(curDelta, motorType);
    const tqOpt = calcTorque(optDeg, motorType);

    /* ---------- 左：定转子剖面 + 有向 δ 扇形弧 + 切向转矩箭头 ---------- */
    const cx = 148, cy = 148, Rmotor = 104, Rvec = 94;
    const statorRad = rotorRad + curDelta * Math.PI / 180;
    // 合成三相电流以驱动定子槽呼吸发光
    const ia = Math.cos(statorRad);
    const ib = Math.cos(statorRad - TAU / 3);
    const ic = Math.cos(statorRad + TAU / 3);

    Viz.draw.motorRotor(ctx, cx, cy, Rmotor, {
      palette: P,
      theta: rotorRad,
      ia, ib, ic,
      showCoils: true,
      showCoilLabels: false,
      showFieldLines: true,
      showTorque: true,
      torque: Viz.clamp(tqCur.total / 1.2, -1, 1)
    });

    // d 轴 & q 轴
    Viz.draw.vector(ctx, cx, cy, cx + Math.cos(-rotorRad) * Rvec, cy + Math.sin(-rotorRad) * Rvec, {
      palette: P, color: P.dAxis, width: 2.6, head: 9, label: 'd', labelBg: true, labelOffset: 13
    });
    const qRad = rotorRad + Math.PI / 2;
    Viz.draw.vector(ctx, cx, cy, cx + Math.cos(-qRad) * (Rvec * 0.78), cy + Math.sin(-qRad) * (Rvec * 0.78), {
      palette: P, color: P.qAxis, width: 1.6, head: 7, dash: [4, 3], glow: false, label: 'q', labelOffset: 11
    });

    // IPM 模式标出 MTPA 最优角虚线
    if (motorType === 'ipm') {
      const mtpaRad = rotorRad + MTPA_IPM_DEG * Math.PI / 180;
      ctx.save();
      ctx.strokeStyle = vAlpha(P.purple, 0.75);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(-mtpaRad) * (Rvec * 0.92), cy + Math.sin(-mtpaRad) * (Rvec * 0.92));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      Viz.text(ctx, 'MTPA', cx + Math.cos(-mtpaRad) * (Rvec + 8), cy + Math.sin(-mtpaRad) * (Rvec + 8), {
        palette: P, color: P.purple, size: 10, bold: true, align: 'center'
      });
    }

    // 定子电流矢量 is
    const sCol = manualMode ? P.cyan : (compare ? P.warn : P.good);
    Viz.draw.vector(ctx, cx, cy, cx + Math.cos(-statorRad) * Rvec, cy + Math.sin(-statorRad) * Rvec, {
      palette: P, color: sCol, width: 3.2, head: 10, originDot: true, label: 'i_s', labelBg: true, labelOffset: 14
    });

    // 有向 δ 扇形弧（使用 Viz.draw.arcAngle + wrapPI，彻底修复跨 0° 反转 Bug！）
    Viz.draw.arcAngle(ctx, cx, cy, 46, rotorRad, statorRad, {
      palette: P,
      math: true,
      color: sCol,
      width: 2.2,
      fillAlpha: 0.22,
      label: `δ=${curDelta.toFixed(0)}°`,
      labelRadius: 62,
      mono: true,
      labelSize: 11
    });

    Viz.draw.badge(ctx, cx, 16, motorType === 'ipm' ? 'IPM 内嵌式 (含磁阻转矩)' : 'SPM 表贴式 (Ld=Lq)', P.hudBg, {
      palette: P, textColor: motorType === 'ipm' ? P.purple : P.accent, border: P.hudBorder, fontSize: 10.5, radius: 6
    });
    Viz.draw.badge(ctx, cx, h - 15, `Te = ${tqCur.total.toFixed(2)}  (永磁 ${tqCur.pm.toFixed(2)}${motorType === 'ipm' ? ` + 磁阻 ${Viz.fmt(tqCur.rel, 2, true)}` : ''})`, P.hudBg, {
      palette: P, textColor: P.text, border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6
    });

    /* ---------- 右上：转矩角 δ 波形 ---------- */
    const gx0 = 338, gw = w - gx0 - 18;
    const topRect = { x: gx0, y: 28, w: gw, h: 102 };
    const topChannels = [
      { label: motorType === 'ipm' ? 'FOC MTPA (116°)' : 'FOC (90°)', color: P.good, width: 2.2, fn: () => optDeg }
    ];
    if (compare) {
      topChannels.unshift({ label: '六步换相 δ', color: P.warn, width: 2.1, fn: (tn) => sixStepDelta(tn * 360) });
    }
    if (manualMode) {
      topChannels.push({ label: `手动 δ=${manualDelta.toFixed(0)}°`, color: P.cyan, width: 2.2, dash: [6, 3], fn: () => manualDelta });
    }

    Viz.draw.scope(ctx, topRect, {
      palette: P,
      title: '转矩角 δ 随转子电角度变化',
      xMin: 0, xMax: 360, xUnit: '°',
      yMin: 0, yMax: 180, yUnit: '°',
      grid: { xSteps: 6, ySteps: 3, subDiv: 2, yDigits: 0, showXTicks: false },
      cursor: rotorDeg / 360,
      channels: topChannels
    });

    /* ---------- 右下：归一化电磁转矩 Te 波形 + 13.4% 脉动带 ---------- */
    const botRect = { x: gx0, y: 162, w: gw, h: 104 };
    const yMaxTq = motorType === 'ipm' ? 1.35 : 1.15;
    const botChannels = [
      { label: motorType === 'ipm' ? `FOC MTPA (${tqOpt.total.toFixed(2)})` : 'FOC (1.00)', color: P.good, width: 2.3, fn: () => tqOpt.total }
    ];
    if (compare) {
      botChannels.unshift({
        label: '六步换相 Te',
        color: P.warn,
        width: 2.1,
        fn: (tn) => calcTorque(sixStepDelta(tn * 360), motorType).total
      });
    }
    if (manualMode) {
      botChannels.push({
        label: `手动 Te=${tqCur.total.toFixed(2)}`,
        color: P.cyan,
        width: 2.2,
        dash: [6, 3],
        fn: () => tqCur.total
      });
    }

    const limitBands = [];
    if (compare && motorType === 'spm') {
      limitBands.push({ y0: 0.866, y1: 1.0, color: P.warn, alpha: 0.16, label: '六步脉动 13.4%' });
    } else if (motorType === 'ipm') {
      limitBands.push({ y0: 1.0, y1: tqOpt.total, color: P.purple, alpha: 0.14, label: '+17.4% 磁阻增矩' });
    }

    Viz.draw.scope(ctx, botRect, {
      palette: P,
      title: motorType === 'ipm' ? '归一化转矩  sinδ − 0.35·sin2δ (SPM vs IPM)' : '归一化转矩  Te / Te,max = sinδ',
      xMin: 0, xMax: 360, xUnit: '°',
      yMin: 0, yMax: yMaxTq,
      grid: { xSteps: 6, ySteps: 3, subDiv: 2, yDigits: 1 },
      limitBands,
      cursor: rotorDeg / 360,
      channels: botChannels
    });

    if (readout) {
      readout.textContent = `转子角=${rotorDeg.toFixed(0)}°  δ=${curDelta.toFixed(1)}°  Te=${tqCur.total.toFixed(2)}  ${motorType === 'ipm' ? 'IPM (MTPA=116°)' : 'SPM (最优=90°)'}${manualMode ? ' [手动 δ]' : ''}`;
    }
  }

  const loop = Viz.createLoop('cv-torque', {
    playing: false,
    playBtn: 'btn-tq-play',
    stepDt: 1 / 12,
    onFrame(dt) {
      if (dt > 0) {
        tDeg = (tDeg + 42 * dt) % 360;
      }
      render();
    },
    onReset() {
      tDeg = 18;
      motorType = 'spm';
      manualMode = false;
      manualDelta = 90;
      if (modeChk) modeChk.checked = true;
      if (sliderCtrl.delta) sliderCtrl.delta.set(90);
      if (presetCtrl) presetCtrl.setActive('auto');
      if (motorToggle) motorToggle.set(false, true);
    }
  });

  if (stepBtn) {
    stepBtn.addEventListener('click', () => {
      if (loop.playing) loop.setPlaying(false);
      tDeg = (tDeg + 6) % 360;
      loop.markDirty();
    });
  }
  if (modeChk) modeChk.addEventListener('change', () => { manualMode = false; if (presetCtrl) presetCtrl.setActive('auto'); loop.markDirty(); });

  const motorToggle = controls ? addToggleButton(controls, '✓ IPM 内嵌式 (MTPA)', 'SPM 表贴式 (Ld=Lq)', false, v => {
    motorType = v ? 'ipm' : 'spm';
    if (manualMode && Math.abs(manualDelta - 90) < 2 && v) {
      manualDelta = Math.round(MTPA_IPM_DEG);
      if (sliderCtrl.delta) sliderCtrl.delta.set(manualDelta);
    }
    loop.markDirty();
  }) : null;
  if (controls) addResetButton(controls, () => loop.reset());

  const presetCtrl = controls ? addPresetBar(controls, '观察模式', [
    { key: 'auto', label: '六步 vs FOC 自动' },
    { key: 'manual90', label: '手动 δ=90° (SPM 最优)' },
    { key: 'mtpa', label: 'IPM MTPA δ=116°' },
    { key: 'weak', label: '深度弱磁 δ=140°' }
  ], (key) => {
    if (key === 'auto') {
      manualMode = false;
    } else if (key === 'manual90') {
      manualMode = true; manualDelta = 90;
      if (sliderCtrl.delta) sliderCtrl.delta.set(90);
    } else if (key === 'mtpa') {
      manualMode = true; motorType = 'ipm'; manualDelta = 116;
      if (motorToggle) motorToggle.set(true, true);
      if (sliderCtrl.delta) sliderCtrl.delta.set(116);
    } else if (key === 'weak') {
      manualMode = true; manualDelta = 140;
      if (sliderCtrl.delta) sliderCtrl.delta.set(140);
    }
    loop.markDirty();
  }, 'auto') : null;

  const sliderCtrl = controls ? addSliderGrid(controls, [
    {
      key: 'delta', label: '手动转矩角 δ', min: 0, max: 180, step: 1, value: 90,
      format: v => `${v}°`,
      onInput: (v) => {
        manualMode = true;
        manualDelta = v;
        if (presetCtrl) presetCtrl.clearActive();
        loop.markDirty();
      }
    }
  ]) : {};
});

/* ============================================================
   图 2-1：Clarke 变换可视化（a 轴=0° 严格对齐 α 轴 + 等幅/等功率 + 零偏故障）
   ============================================================ */
window.deferLesson(['cv-clarke-3ph', 'cv-clarke-ab'], function clarkeViz() {
  const three = setupCanvas('cv-clarke-3ph');
  const ab = setupCanvas('cv-clarke-ab');
  if (!three || !ab) return;

  const block = document.getElementById('viz-clarke');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const timeSlider = document.getElementById('cl-time');
  const readout = document.getElementById('cl-readout');

  let tDeg = 35;
  let powerInv = false; // false = 等幅值 (2/3), true = 等功率 (√(2/3))
  let biasA = 0;        // 零点偏置故障 Δia (-0.4..+0.4)

  function clarkeCalc(deg, bias, eqPower) {
    const r = deg * Math.PI / 180;
    const ia = Math.cos(r) + bias;
    const ib = Math.cos(r - TAU / 3);
    const ic = Math.cos(r + TAU / 3);
    const k = eqPower ? Math.sqrt(2 / 3) : (2 / 3);
    const alpha = k * (ia - 0.5 * ib - 0.5 * ic);
    const beta = k * (Math.sqrt(3) / 2) * (ib - ic);
    const i0 = eqPower ? (ia + ib + ic) / Math.sqrt(3) : (ia + ib + ic) / 3;
    return { ia, ib, ic, alpha, beta, i0, k };
  }

  function render() {
    const deg = ((tDeg % 360) + 360) % 360;
    const st = clarkeCalc(deg, biasA, powerInv);
    const mag = Math.hypot(st.alpha, st.beta);
    const Runit = 92; // 单位幅值对应像素半径

    /* ---------- 左：三相静止绕组（a=0°, b=+120°, c=-120°，与 α 轴严格对齐！） ---------- */
    {
      const { ctx, w, h } = three;
      const P = beginCanvasFrame(ctx, w, h, true);
      const cx = w * 0.5, cy = h * 0.49;

      Viz.draw.polarGrid(ctx, cx, cy, Runit, {
        palette: P, rings: [0.5, 1.0], sectors: 6, angleStep: 60,
        showAngleLabels: false, crossAxes: false
      });

      const axes = [
        { ang: 0, color: P.a, name: 'a (0°)', val: st.ia },
        { ang: TAU / 3, color: P.b, name: 'b (+120°)', val: st.ib },
        { ang: -TAU / 3, color: P.c, name: 'c (−120°)', val: st.ic }
      ];

      // 三相坐标轴线
      for (let i = 0; i < 3; i++) {
        const ax = axes[i];
        const ca = -ax.ang;
        ctx.save();
        ctx.strokeStyle = vAlpha(ax.color, 0.35);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(cx - Math.cos(ca) * Runit, cy - Math.sin(ca) * Runit);
        ctx.lineTo(cx + Math.cos(ca) * (Runit + 12), cy + Math.sin(ca) * (Runit + 12));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        Viz.text(ctx, ax.name, cx + Math.cos(ca) * (Runit + 24), cy + Math.sin(ca) * (Runit + 22), {
          palette: P, color: ax.color, size: 10.5, bold: true, align: 'center'
        });
      }

      // 原点起的三相分矢量 + 首尾叠加平行四边形虚线链
      let px = cx, py = cy;
      for (let i = 0; i < 3; i++) {
        const ax = axes[i];
        const ca = -ax.ang;
        const dx = st.k * ax.val * Runit * Math.cos(ca);
        const dy = st.k * ax.val * Runit * Math.sin(ca);
        if (Math.hypot(dx, dy) > 1.5) {
          Viz.draw.vector(ctx, cx, cy, cx + dx, cy + dy, {
            palette: P, color: ax.color, width: 2.0, head: 6.5, alpha: 0.65, glow: false
          });
          Viz.draw.vector(ctx, px, py, px + dx, py + dy, {
            palette: P, color: ax.color, width: 1.9, head: 6, dash: [4, 3], glow: false
          });
        }
        px += dx; py += dy;
      }

      // 首尾叠加的合成矢量
      Viz.draw.vector(ctx, cx, cy, px, py, {
        palette: P, color: P.text, width: 2.8, head: 9.5, originDot: true
      });

      Viz.text(ctx, '三相绕组轴 (a 轴水平向右与 α 对齐)', w * 0.5, 16, {
        palette: P, color: P.text, size: 11.5, bold: true, align: 'center'
      });

      Viz.draw.hud(ctx, 10, h - 8, w - 20, [
        { label: 'iₐ', value: Viz.fmt(st.ia, 2, true), color: P.a },
        { label: 'i_b', value: Viz.fmt(st.ib, 2, true), color: P.b },
        { label: 'i_c', value: Viz.fmt(st.ic, 2, true), color: P.c },
        { label: '零序 i₀', value: Viz.fmt(st.i0, 3, true), color: Math.abs(st.i0) > 0.005 ? P.danger : P.good }
      ], { palette: P, baseline: 'bottom', cols: 2, rowHeight: 16, padY: 5, padX: 10, fontSize: 10.5 });
    }

    /* ---------- 右：αβ 正交平面 + 正交投影虚线 + 轨迹偏心 ---------- */
    {
      const { ctx, w, h } = ab;
      const P = beginCanvasFrame(ctx, w, h, true);
      const cx = w * 0.5, cy = h * 0.49;

      Viz.draw.polarGrid(ctx, cx, cy, Runit, {
        palette: P, rings: [0.5, 1.0], sectors: 6, angleStep: 60,
        showAngleLabels: false, axesLabels: { x: 'α', y: 'β' }
      });

      // 等功率标度参考圆 (r = √(3/2) ≈ 1.225)
      if (powerInv) {
        ctx.save();
        ctx.strokeStyle = vAlpha(P.purple, 0.45);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, Runit * Math.sqrt(1.5), 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 实际轨迹圆（有零点偏置时整体向右/左偏心！）
      const offX = st.k * biasA * Runit;
      const rTraj = (powerInv ? Math.sqrt(1.5) : 1.0) * Runit;
      ctx.save();
      ctx.strokeStyle = vAlpha(Math.abs(biasA) > 0.01 ? P.danger : P.accent, 0.65);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(cx + offX, cy, rTraj, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (Math.abs(biasA) > 0.01) {
        ctx.fillStyle = P.danger;
        ctx.beginPath(); ctx.arc(cx + offX, cy, 3.5, 0, TAU); ctx.fill();
      }
      ctx.restore();

      const vx = cx + st.alpha * Runit;
      const vy = cy - st.beta * Runit;

      // 正交投影虚线 + 轴上粗投影分量
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = vAlpha(P.alpha, 0.72);
      ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo(vx, cy); ctx.stroke();
      ctx.strokeStyle = vAlpha(P.beta, 0.72);
      ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo(cx, vy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      if (Math.abs(st.alpha) > 0.02) {
        Viz.draw.vector(ctx, cx, cy, vx, cy, { palette: P, color: P.alpha, width: 2.5, head: 7.5, glow: false });
      }
      if (Math.abs(st.beta) > 0.02) {
        Viz.draw.vector(ctx, cx, cy, cx, vy, { palette: P, color: P.beta, width: 2.5, head: 7.5, glow: false });
      }

      // 合成矢量
      Viz.draw.vector(ctx, cx, cy, vx, vy, {
        palette: P, color: P.text, width: 3.1, head: 10, originDot: true,
        label: 'i_αβ', labelBg: true, labelOffset: 14
      });

      Viz.text(ctx, powerInv ? 'αβ 平面 · 等功率 (k = √(2/3))' : 'αβ 平面 · 等幅值 (k = 2/3)', w * 0.5, 16, {
        palette: P, color: powerInv ? P.purple : P.accent, size: 11.5, bold: true, align: 'center'
      });

      Viz.draw.hud(ctx, 10, h - 8, w - 20, [
        { label: 'i_α', value: Viz.fmt(st.alpha, 2, true), color: P.alpha },
        { label: 'i_β', value: Viz.fmt(st.beta, 2, true), color: P.beta },
        { label: '|i_αβ|', value: mag.toFixed(3), color: P.text },
        { label: '圆心偏移', value: Math.abs(biasA) > 0.005 ? `${Viz.fmt(st.k * biasA, 2, true)} 偏心` : '0.00 同心', color: Math.abs(biasA) > 0.005 ? P.danger : P.good }
      ], { palette: P, baseline: 'bottom', cols: 2, rowHeight: 16, padY: 5, padX: 10, fontSize: 10.5 });
    }

    if (readout) {
      readout.textContent = `${powerInv ? '等功率 √(2/3)' : '等幅值 2/3'}  iα=${Viz.fmt(st.alpha, 2, true)}  iβ=${Viz.fmt(st.beta, 2, true)}  |i|=${mag.toFixed(3)}  i₀=${Viz.fmt(st.i0, 3, true)}`;
    }
  }

  const loop = Viz.createLoop(['cv-clarke-3ph', 'cv-clarke-ab'], {
    playing: false,
    playBtn: 'btn-cl-play',
    onFrame(dt) {
      if (dt > 0) {
        tDeg = (tDeg + 50 * dt) % 360;
        if (timeSlider) timeSlider.value = Math.round(tDeg);
      }
      render();
    },
    onReset() {
      tDeg = 35;
      powerInv = false;
      biasA = 0;
      if (timeSlider) timeSlider.value = '35';
      if (scaleToggle) scaleToggle.set(false, true);
      if (sliderCtrl.bias) sliderCtrl.bias.set(0);
    }
  });

  if (timeSlider) timeSlider.addEventListener('input', () => { tDeg = +timeSlider.value; loop.markDirty(); });

  const scaleToggle = controls ? addToggleButton(controls, '✓ 等功率 √(2/3)', '等幅值 2/3 (点击切等功率)', false, v => {
    powerInv = v;
    loop.markDirty();
  }) : null;
  if (controls) addResetButton(controls, () => loop.reset());
  const sliderCtrl = controls ? addSliderGrid(controls, [
    {
      key: 'bias', label: 'A 相零点偏置故障 Δiₐ', min: -0.40, max: 0.40, step: 0.02, value: 0,
      format: v => Viz.fmt(v, 2, true),
      onInput: (v) => { biasA = v; loop.markDirty(); }
    }
  ]) : {};
});

/* ============================================================
   图 3-1：Park 变换可视化（修复暂停冲白 + 双分屏示波器 + 编码器零偏/弱磁）
   ============================================================ */
window.deferLesson(['cv-park-plane', 'cv-park-wave'], function parkViz() {
  const plane = setupCanvas('cv-park-plane');
  const wave = setupCanvas('cv-park-wave');
  if (!plane || !wave) return;

  const block = document.getElementById('viz-park');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const speedSlider = document.getElementById('pk-speed');
  const speedVal = document.getElementById('pk-speed-val');
  const readout = document.getElementById('pk-readout');

  const HIST_MAX = 240;
  let tDeg = 0;
  let thetaOffDeg = 0;   // 编码器零偏 (-45..+45 deg)
  let betaIDeg = 90;     // 电流角 (0..180 deg, 90° => id=0, >90° => 弱磁 id<0)
  const hist = [];

  function sampleAt(deg) {
    const wr = deg * Math.PI / 180;
    const dqRatio = speedSlider ? (+speedSlider.value / 100) : 1;
    const phiI = wr + betaIDeg * Math.PI / 180;
    const thTrue = wr * dqRatio;
    const thEst = thTrue + thetaOffDeg * Math.PI / 180;
    const alpha = Math.cos(phiI);
    const beta = Math.sin(phiI);
    const c = Math.cos(thEst), s = Math.sin(thEst);
    const d = alpha * c + beta * s;
    const q = -alpha * s + beta * c;
    return { alpha, beta, d, q, thTrue, thEst, phiI, dqRatio };
  }

  function seedHistory() {
    hist.length = 0;
    const startDeg = tDeg - (HIST_MAX - 1) * 2.2;
    for (let i = 0; i < HIST_MAX; i++) {
      const s = sampleAt(startDeg + i * 2.2);
      hist.push({ alpha: s.alpha, beta: s.beta, d: s.d, q: s.q });
    }
  }

  seedHistory();

  function render() {
    const st = sampleAt(tDeg);
    if (speedVal && speedSlider) speedVal.textContent = speedSlider.value + '%';

    /* ---------- 左：αβ 与旋转 dq 平面 + 转子简图 + 正交投影 ---------- */
    {
      const { ctx, w, h } = plane;
      const P = beginCanvasFrame(ctx, w, h, true);
      const cx = w * 0.5, cy = h * 0.5;
      const R = 98;

      Viz.draw.polarGrid(ctx, cx, cy, R, {
        palette: P, rings: [0.5, 1.0], sectors: 6, angleStep: 60,
        showAngleLabels: false, axesLabels: { x: 'α', y: 'β' }
      });

      // 转子 N/S 简图（按真实转子角 thTrue）
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-st.thTrue);
      const rRot = 26;
      ctx.fillStyle = vAlpha(P.a, 0.65);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rRot, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = vAlpha(P.c, 0.65);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rRot, Math.PI / 2, Math.PI * 1.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = vAlpha(P.text, 0.45); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, rRot, 0, TAU); ctx.stroke();
      ctx.restore();
      Viz.text(ctx, 'N', cx + 14 * Math.cos(-st.thTrue), cy + 14 * Math.sin(-st.thTrue), { color: '#fff', size: 10, bold: true, align: 'center' });
      Viz.text(ctx, 'S', cx - 14 * Math.cos(-st.thTrue), cy - 14 * Math.sin(-st.thTrue), { color: '#fff', size: 10, bold: true, align: 'center' });

      // 若存在编码器零偏，画真实 d 轴虚线和零偏角弧
      if (Math.abs(thetaOffDeg) > 0.5) {
        ctx.save();
        ctx.strokeStyle = vAlpha(P.danger, 0.6);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(-st.thTrue) * (R + 6), cy + Math.sin(-st.thTrue) * (R + 6));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        Viz.draw.arcAngle(ctx, cx, cy, 42, st.thTrue, st.thEst, {
          palette: P, math: true, color: P.danger, width: 1.8, fillAlpha: 0.2,
          label: `Δθ=${Viz.fmt(thetaOffDeg, 0, true)}°`, labelRadius: 56, labelSize: 10, mono: true
        });
      }

      // 旋转 dq 轴（按控制器估计角 thEst）
      const dCos = Math.cos(-st.thEst), dSin = Math.sin(-st.thEst);
      const qAng = st.thEst + Math.PI / 2;
      const qCos = Math.cos(-qAng), qSin = Math.sin(-qAng);

      Viz.draw.vector(ctx, cx, cy, cx + dCos * (R + 10), cy + dSin * (R + 10), {
        palette: P, color: P.dAxis, width: 2.0, head: 7.5, glow: false, label: 'd', labelOffset: 12
      });
      Viz.draw.vector(ctx, cx, cy, cx + qCos * (R + 10), cy + qSin * (R + 10), {
        palette: P, color: P.qAxis, width: 2.0, head: 7.5, glow: false, label: 'q', labelOffset: 12
      });

      // 矢量向旋转 d/q 轴的正交投影
      const vx = cx + st.alpha * R, vy = cy - st.beta * R;
      const pdx = cx + st.d * R * dCos, pdy = cy + st.d * R * dSin;
      const pqx = cx + st.q * R * qCos, pqy = cy + st.q * R * qSin;

      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = vAlpha(P.dAxis, 0.78);
      ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo(pdx, pdy); ctx.stroke();
      ctx.strokeStyle = vAlpha(P.qAxis, 0.78);
      ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo(pqx, pqy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 轴上粗投影点
      ctx.fillStyle = P.dAxis; ctx.beginPath(); ctx.arc(pdx, pdy, 3.6, 0, TAU); ctx.fill();
      ctx.fillStyle = P.qAxis; ctx.beginPath(); ctx.arc(pqx, pqy, 3.6, 0, TAU); ctx.fill();

      // 电流矢量 is
      Viz.draw.vector(ctx, cx, cy, vx, vy, {
        palette: P, color: P.text, width: 3.1, head: 10, originDot: true,
        label: 'i_s', labelBg: true, labelOffset: 14
      });

      Viz.draw.badge(ctx, 10, 16, `同步 ${(st.dqRatio * 100).toFixed(0)}%`, P.hudBg, {
        palette: P, align: 'left', textColor: Math.abs(st.dqRatio - 1) < 1e-3 ? P.good : P.warn,
        border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6
      });
      Viz.draw.badge(ctx, w - 10, 16, `β_i=${betaIDeg}°`, P.hudBg, {
        palette: P, align: 'right', textColor: P.cyan, border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6
      });

      Viz.draw.hud(ctx, 12, h - 8, w - 24, [
        { label: 'i_d (励磁)', value: Viz.fmt(st.d, 3, true), color: P.dAxis },
        { label: 'i_q (转矩)', value: Viz.fmt(st.q, 3, true), color: P.qAxis }
      ], { palette: P, baseline: 'bottom', cols: 2, rowHeight: 18, padY: 5, padX: 10, fontSize: 10.5 });
    }

    /* ---------- 右：上下双分屏示波器（上：iα,iβ 交流；下：id,iq 直流/拍频） ---------- */
    {
      const { ctx, w, h } = wave;
      const P = beginCanvasFrame(ctx, w, h, true);
      const topR = { x: 42, y: 30, w: w - 54, h: 112 };
      const botR = { x: 42, y: 174, w: w - 54, h: 114 };

      const arrA = hist.map(p => p.alpha);
      const arrB = hist.map(p => p.beta);
      const arrD = hist.map(p => p.d);
      const arrQ = hist.map(p => p.q);

      Viz.draw.scope(ctx, topR, {
        palette: P,
        title: '静止 αβ 坐标系（正弦交流）',
        yMin: -1.25, yMax: 1.25,
        grid: { xSteps: 6, ySteps: 4, subDiv: 2, yDigits: 1, showXTicks: false },
        channels: [
          { label: 'i_α', color: P.alpha, width: 2.0, data: arrA, dot: true },
          { label: 'i_β', color: P.beta, width: 2.0, data: arrB, dot: true }
        ]
      });

      const isSync = Math.abs(st.dqRatio - 1) < 1e-3;
      const statusTxt = !isSync ? 'dq 失步 → 拍频交流'
        : Math.abs(thetaOffDeg) > 0.5 ? `零偏 ${Viz.fmt(thetaOffDeg, 0, true)}° → dq 耦合`
        : st.d < -0.05 ? '弱磁区 (i_d < 0)'
        : '同步锁相 → 纯直流量';
      const statusCol = !isSync ? P.warn : (Math.abs(thetaOffDeg) > 0.5 ? P.danger : (st.d < -0.05 ? P.purple : P.good));

      Viz.draw.scope(ctx, botR, {
        palette: P,
        title: '旋转 dq 坐标系（直流解耦）',
        yMin: -1.25, yMax: 1.25,
        grid: { xSteps: 6, ySteps: 4, subDiv: 2, yDigits: 1, showXTicks: false },
        channels: [
          { label: 'i_d', color: P.dAxis, width: 2.4, data: arrD, dot: true },
          { label: 'i_q', color: P.qAxis, width: 2.4, data: arrQ, dot: true }
        ]
      });

      Viz.draw.badge(ctx, w * 0.5, h - 14, statusTxt, P.hudBg, {
        palette: P, textColor: statusCol, border: P.hudBorder, fontSize: 10.5, radius: 6
      });
    }

    if (readout) {
      readout.textContent = `i_d=${Viz.fmt(st.d, 3, true)}  i_q=${Viz.fmt(st.q, 3, true)}  θ_off=${Viz.fmt(thetaOffDeg, 0, true)}°  β_i=${betaIDeg}°`;
    }
  }

  const loop = Viz.createLoop(['cv-park-plane', 'cv-park-wave'], {
    playing: false,
    playBtn: 'btn-pk-play',
    onFrame(dt) {
      // 关键修复：仅在推进时间 (dt > 0) 时向波形历史写入新采样，暂停重绘绝不冲白波形！
      if (dt > 0) {
        tDeg = (tDeg + 66 * dt) % 36000;
        const s = sampleAt(tDeg);
        hist.push({ alpha: s.alpha, beta: s.beta, d: s.d, q: s.q });
        if (hist.length > HIST_MAX) hist.shift();
      }
      render();
    },
    onReset() {
      tDeg = 0;
      thetaOffDeg = 0;
      betaIDeg = 90;
      if (speedSlider) speedSlider.value = '100';
      if (sliderCtrl.off) sliderCtrl.off.set(0);
      if (sliderCtrl.beta) sliderCtrl.beta.set(90);
      if (presetCtrl) presetCtrl.setActive('sync');
      seedHistory();
    }
  });

  if (speedSlider) {
    speedSlider.addEventListener('input', () => {
      if (presetCtrl) presetCtrl.clearActive();
      const s = sampleAt(tDeg);
      hist.push({ alpha: s.alpha, beta: s.beta, d: s.d, q: s.q });
      if (hist.length > HIST_MAX) hist.shift();
      loop.markDirty();
    });
  }

  if (controls) {
    addResetButton(controls, () => {
      const s = sampleAt(tDeg);
      hist.length = 0;
      hist.push({ alpha: s.alpha, beta: s.beta, d: s.d, q: s.q });
      loop.markDirty();
    }, '🧹 清空波形');
    addResetButton(controls, () => loop.reset());
  }

  const presetCtrl = controls ? addPresetBar(controls, '典型工况', [
    { key: 'sync', label: '完美同步 id=0' },
    { key: 'slip', label: 'dq 失步 80%' },
    { key: 'offset', label: '编码器偏 25°' },
    { key: 'fw', label: '弱磁 id<0' }
  ], (key) => {
    if (key === 'sync') {
      if (speedSlider) speedSlider.value = '100';
      thetaOffDeg = 0; betaIDeg = 90;
    } else if (key === 'slip') {
      if (speedSlider) speedSlider.value = '80';
      thetaOffDeg = 0; betaIDeg = 90;
    } else if (key === 'offset') {
      if (speedSlider) speedSlider.value = '100';
      thetaOffDeg = 25; betaIDeg = 90;
    } else if (key === 'fw') {
      if (speedSlider) speedSlider.value = '100';
      thetaOffDeg = 0; betaIDeg = 125;
    }
    if (sliderCtrl.off) sliderCtrl.off.set(thetaOffDeg);
    if (sliderCtrl.beta) sliderCtrl.beta.set(betaIDeg);
    seedHistory();
    loop.markDirty();
  }, 'sync') : null;

  const sliderCtrl = controls ? addSliderGrid(controls, [
    {
      key: 'off', label: '编码器零偏 θ_off', min: -45, max: 45, step: 1, value: 0,
      format: v => `${Viz.fmt(v, 0, true)}°`,
      onInput: (v) => {
        thetaOffDeg = v;
        if (presetCtrl) presetCtrl.clearActive();
        seedHistory();
        loop.markDirty();
      }
    },
    {
      key: 'beta', label: '电流角 β_i', min: 0, max: 180, step: 1, value: 90,
      format: v => `${v}°`,
      onInput: (v) => {
        betaIDeg = v;
        if (presetCtrl) presetCtrl.clearActive();
        seedHistory();
        loop.markDirty();
      }
    }
  ]) : {};
});

/* ============================================================
   第 4 章公用：开关码 <-> 空间矢量 / 相电压 / 伏秒平衡
   ============================================================ */
const SV_SQRT3 = Math.sqrt(3);
const SV_SW = [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]];
const SV_U0 = [0, 0, 0], SV_U7 = [1, 1, 1];

function svVec(sw) {
  const [a, b, c] = sw;
  return [(2 * a - b - c) / 3, (b - c) / SV_SQRT3];
}
function svPhase(sw) {
  const [a, b, c] = sw;
  return [(2 * a - b - c) / 3, (2 * b - a - c) / 3, (2 * c - a - b) / 3];
}
function drawHex(ctx, cx, cy, R) {
  const P = vPalette();
  ctx.save();
  ctx.strokeStyle = P.muted; ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i <= 6; i++) {
    const a = i * Math.PI / 3;
    const x = cx + Math.cos(a) * R, y = cy - Math.sin(a) * R;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** 稳健几何扇区（atan2）+ 原始符号位 code 对照 + 伏秒平衡七段式计算 */
function svCalc(m, deg) {
  const degNorm = ((deg % 360) + 360) % 360;
  const th = degNorm * Math.PI / 180;
  const mag = m / 2;                                   // 相电压幅值标幺 (m=1.1547 -> 1/√3)
  const ua = mag * Math.cos(th), ub = mag * Math.sin(th);
  const X = SV_SQRT3 * ub;
  const Y = 1.5 * ua + SV_SQRT3 / 2 * ub;
  const Z = -1.5 * ua + SV_SQRT3 / 2 * ub;

  // 原始符号位判据 (用于对比 60° 边界浮点残差陷阱)
  const code = (ub > 0 ? 1 : 0) + (SV_SQRT3 * ua - ub > 0 ? 2 : 0) + (-SV_SQRT3 * ua - ub > 0 ? 4 : 0);
  const LUT = [0, 2, 6, 1, 4, 3, 5, 0];
  const sCode = LUT[code & 7] || 1;

  // 严格几何扇区 (atan2 / 角度模 60°，无 60° 边界错位)
  const s = Math.min(6, Math.floor(degNorm / 60) + 1);

  let t1Raw, t2Raw;
  switch (s) {
    case 1: t1Raw = -Z; t2Raw = X; break;
    case 2: t1Raw = Y; t2Raw = Z; break;
    case 3: t1Raw = X; t2Raw = -Y; break;
    case 4: t1Raw = Z; t2Raw = -X; break;
    case 5: t1Raw = -Y; t2Raw = -Z; break;
    default: t1Raw = -X; t2Raw = Y; break;
  }
  t1Raw = Math.max(0, t1Raw);
  t2Raw = Math.max(0, t2Raw);
  let t1 = t1Raw, t2 = t2Raw;
  const over = (t1 + t2) > 1 + 1e-9;
  if (over) {
    const k = 1 / (t1 + t2);
    t1 *= k;
    t2 *= k;
  }
  const t0 = Math.max(0, (1 - t1 - t2) / 2);

  // 限幅后的实际合成矢量
  const v1 = svVec(SV_SW[s - 1]);
  const v2 = svVec(SV_SW[s % 6]);
  const uaOut = t1 * v1[0] + t2 * v2[0];
  const ubOut = t1 * v1[1] + t2 * v2[1];

  let d;
  switch (s) {
    case 1: d = [t1 + t2 + t0, t2 + t0, t0]; break;
    case 2: d = [t1 + t0, t1 + t2 + t0, t0]; break;
    case 3: d = [t0, t1 + t2 + t0, t2 + t0]; break;
    case 4: d = [t0, t1 + t0, t1 + t2 + t0]; break;
    case 5: d = [t2 + t0, t0, t1 + t2 + t0]; break;
    default: d = [t1 + t2 + t0, t0, t1 + t0]; break;
  }
  const segDur = [t0 / 2, t1 / 2, t2 / 2, t0, t2 / 2, t1 / 2, t0 / 2];
  const segSw = [SV_U0, SV_SW[s - 1], SV_SW[s % 6], SV_U7, SV_SW[s % 6], SV_SW[s - 1], SV_U0];
  return { s, sCode, code, t1, t2, t1Raw, t2Raw, t0, d, ua, ub, uaOut, ubOut, over, segDur, segSw };
}

/* ============================================================
   图 4-1：PWM 平均电压与电感电流纹波（新增开关频率/滤波电感等级滑块）
   ============================================================ */
window.deferLesson('cv-pwm-basic', function pwmBasic() {
  const c = setupCanvas('cv-pwm-basic');
  if (!c) return;
  const block = document.getElementById('viz-pwm-basic');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const sDuty = document.getElementById('pwm-duty');
  const sVal = document.getElementById('pwm-duty-val');
  const readout = document.getElementById('pwm-readout');

  let phase = 0;
  let fswKhz = 16;   // 4..40 kHz
  let indMh = 5.0;   // 1..10 mH
  const UDC = 24;    // 24V 母线口径

  function render() {
    const D = sDuty ? +sDuty.value / 100 : 0.3;
    if (sVal && sDuty) sVal.textContent = sDuty.value + '%';
    const { ctx, w, h } = c;
    const P = beginCanvasFrame(ctx, w, h, true);

    const uAvg = D * UDC;
    // 物理纹波公式：Δi_pp = Udc * D * (1 - D) / (f_sw * L)
    const diPP = (UDC * D * (1 - D)) / ((fswKhz * 1000) * (indMh * 1e-3));
    const iAvg = D * 2.0; // 标称等效负载电阻 12Ω → 0..2A

    const xa = 52, xb = w - 134, span = xb - xa;
    const NP = Math.max(2, Math.round(fswKhz / 4)); // 随开关频率变化的可视周期数
    const T = span / NP;
    const shift = (phase % 1) * T;

    /* ---------- 上：PWM 开关方波 ---------- */
    const yHi = 30, yLo = 96;
    Viz.draw.grid(ctx, { x: xa, y: yHi, w: span, h: yLo - yHi }, {
      palette: P, xSteps: NP, ySteps: 2, subDiv: 1, fill: true, showTicks: false
    });
    Viz.text(ctx, '开关电压 u_pwm', xa, 16, { palette: P, color: P.text, size: 11.5, bold: true });
    Viz.text(ctx, '24V', xa - 6, yHi, { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });
    Viz.text(ctx, '0V', xa - 6, yLo, { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });

    // 方波面积填充 + 轮廓
    ctx.save();
    ctx.beginPath(); ctx.rect(xa, yHi - 2, span, yLo - yHi + 4); ctx.clip();
    ctx.fillStyle = vAlpha(P.accent, 0.16);
    for (let p = -1; p <= NP + 1; p++) {
      const s = xa + p * T - shift;
      const x1 = Math.max(xa, s), x2 = Math.min(xb, s + D * T);
      if (x2 > x1) ctx.fillRect(x1, yHi, x2 - x1, yLo - yHi);
    }
    ctx.strokeStyle = P.accent; ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    for (let p = -1; p <= NP + 1; p++) {
      const s = xa + p * T - shift;
      const xOn = s, xOff = s + D * T, xNext = s + T;
      if (!started) { ctx.moveTo(xOn, yLo); started = true; } else { ctx.lineTo(xOn, yLo); }
      if (D > 1e-4) {
        ctx.lineTo(xOn, yHi);
        ctx.lineTo(xOff, yHi);
        ctx.lineTo(xOff, yLo);
      }
      ctx.lineTo(xNext, yLo);
    }
    ctx.stroke();

    // 平均电压虚线
    const yAvg = yLo - D * (yLo - yHi);
    ctx.strokeStyle = P.warn; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(xa, yAvg); ctx.lineTo(xb, yAvg); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    /* ---------- 下：电感电流（真实 Δi 三角纹波） ---------- */
    const ycHi = 132, ycLo = 212;
    Viz.draw.grid(ctx, { x: xa, y: ycHi, w: span, h: ycLo - ycHi }, {
      palette: P, xSteps: NP, ySteps: 2, subDiv: 1, fill: true, showTicks: false
    });
    Viz.text(ctx, '电感电流 i_L（高频 / 大电感 → 纹波被磨平）', xa, 118, { palette: P, color: P.text, size: 11.5, bold: true });
    Viz.text(ctx, '2A', xa - 6, ycHi, { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });
    Viz.text(ctx, '0A', xa - 6, ycLo, { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });

    const ycAvg = ycLo - (iAvg / 2.2) * (ycLo - ycHi);
    // 将 Δi_pp 按比例映射到像素（1.0A → 36px，限制在视觉合理区间）
    const ripPx = Math.min(34, diPP * 38);

    ctx.save();
    ctx.beginPath(); ctx.rect(xa, ycHi, span, ycLo - ycHi); ctx.clip();
    ctx.strokeStyle = vAlpha(P.warn, 0.8); ctx.lineWidth = 1.3; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(xa, ycAvg); ctx.lineTo(xb, ycAvg); ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = P.beta; ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = xa; x <= xb; x++) {
      const u = ((((x - xa + shift) / T) % 1) + 1) % 1;
      let f = 0;
      if (D > 1e-4 && D < 1 - 1e-4) {
        f = u < D ? (-0.5 + u / D) : (0.5 - (u - D) / (1 - D));
      }
      const y = ycAvg - ripPx * f;
      x === xa ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 当纹波明显时标出 Δi 双箭头括号
    if (ripPx > 5) {
      const bx = xb - 10;
      ctx.strokeStyle = P.danger; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx, ycAvg - ripPx * 0.5); ctx.lineTo(bx, ycAvg + ripPx * 0.5);
      ctx.moveTo(bx - 3, ycAvg - ripPx * 0.5); ctx.lineTo(bx + 3, ycAvg - ripPx * 0.5);
      ctx.moveTo(bx - 3, ycAvg + ripPx * 0.5); ctx.lineTo(bx + 3, ycAvg + ripPx * 0.5);
      ctx.stroke();
    }
    ctx.restore();

    /* ---------- 右侧仪表 HUD ---------- */
    const ripPct = iAvg > 0.02 ? (diPP / iAvg * 100) : 0;
    Viz.draw.hud(ctx, w - 124, 24, 114, [
      { label: '占空比', value: (D * 100).toFixed(0) + '%', color: P.accent },
      { label: 'U_avg', value: uAvg.toFixed(1) + 'V', color: P.warn },
      { divider: true },
      { label: 'f_sw', value: fswKhz + 'kHz', color: P.cyan },
      { label: '电感 L', value: indMh.toFixed(1) + 'mH', color: P.beta },
      { divider: true },
      { label: 'Δi_pp', value: (diPP * 1000).toFixed(0) + 'mA', color: diPP > 0.25 ? P.danger : P.good },
      { label: '纹波率', value: iAvg > 0.02 ? ripPct.toFixed(1) + '%' : '--', color: ripPct > 20 ? P.warn : P.good }
    ], { palette: P, title: 'PWM 遥测', rowHeight: 18, padX: 9, padY: 7, fontSize: 10.5 });

    if (readout) {
      readout.textContent = `D=${(D * 100).toFixed(0)}% → U_avg=${uAvg.toFixed(2)}V  f_sw=${fswKhz}kHz  L=${indMh.toFixed(1)}mH  Δi_pp=${(diPP * 1000).toFixed(0)}mA`;
    }
  }

  const loop = Viz.createLoop('cv-pwm-basic', {
    playing: false,
    playBtn: 'btn-pwm-play',
    onFrame(dt) {
      if (dt > 0) phase = (phase + 0.42 * dt) % 1;
      render();
    },
    onReset() {
      phase = 0; fswKhz = 16; indMh = 5.0;
      if (sDuty) sDuty.value = '30';
      if (sliderCtrl.fsw) sliderCtrl.fsw.set(16);
      if (sliderCtrl.ind) sliderCtrl.ind.set(5.0);
    }
  });

  if (sDuty) sDuty.addEventListener('input', () => loop.markDirty());
  if (controls) addResetButton(controls, () => loop.reset());
  const sliderCtrl = controls ? addSliderGrid(controls, [
    {
      key: 'fsw', label: '开关频率 f_sw', min: 4, max: 40, step: 2, value: 16,
      format: v => `${v} kHz`,
      onInput: (v) => { fswKhz = v; loop.markDirty(); }
    },
    {
      key: 'ind', label: '绕组电感 L', min: 1.0, max: 10.0, step: 0.5, value: 5.0,
      format: v => `${v.toFixed(1)} mH`,
      onInput: (v) => { indMh = v; loop.markDirty(); }
    }
  ]) : {};
});

/* ============================================================
   图 4-2：逆变器 8 种开关状态（语义色升级 + 星型绕组导通路径 + 浮动中性点柱）
   ============================================================ */
window.deferLesson('cv-sv-switch', function svSwitchPanel() {
  const c = setupCanvas('cv-sv-switch');
  if (!c) return;
  const btns = ['sw-a', 'sw-b', 'sw-c'].map(id => document.getElementById(id));
  const autoBtn = document.getElementById('btn-sw-auto');
  const readout = document.getElementById('sw-readout');
  const SEQ = [SV_U0].concat(SV_SW, [SV_U7]);
  let sw = [1, 0, 0];
  let idx = 1, acc = 0;

  function render() {
    const { ctx, w, h } = c;
    const P = beginCanvasFrame(ctx, w, h, true);

    btns.forEach((b, i) => {
      if (!b) return;
      b.textContent = 'ABC'[i] + ' = ' + sw[i];
      b.classList.toggle('active', !!sw[i]);
    });

    const svNow = svVec(sw);
    const nowMag = Math.hypot(svNow[0], svNow[1]);
    const nowAng = ((Math.atan2(svNow[1], svNow[0]) * 180 / Math.PI) + 360) % 360;
    const isZero = sw[0] === sw[1] && sw[1] === sw[2];
    const ph = svPhase(sw);
    const vnGnd = (sw[0] + sw[1] + sw[2]) / 3;
    let curName = isZero ? (sw[0] ? 'U₇' : 'U₀') : '';

    /* ---------- 左：空间矢量六边形 ---------- */
    const cx = 96, cy = 124, R = 74, S = R / (2 / 3);
    drawHex(ctx, cx, cy, R);
    for (let i = 0; i < 6; i++) {
      const v = svVec(SV_SW[i]);
      const on = SV_SW[i][0] === sw[0] && SV_SW[i][1] === sw[1] && SV_SW[i][2] === sw[2];
      Viz.draw.vector(ctx, cx, cy, cx + v[0] * S, cy - v[1] * S, {
        palette: P, color: on ? P.accent : P.grid, width: on ? 3.2 : 1.3, head: on ? 9.5 : 5, glow: on
      });
      Viz.text(ctx, 'U' + (i + 1), cx + v[0] * S * 1.18, cy - v[1] * S * 1.18, {
        palette: P, color: on ? P.accent : P.muted, size: 11, bold: on, align: 'center'
      });
      if (on) curName = 'U' + (i + 1);
    }
    ctx.fillStyle = isZero ? P.warn : P.grid;
    ctx.beginPath(); ctx.arc(cx, cy, isZero ? 6.5 : 3.5, 0, TAU); ctx.fill();
    if (isZero) {
      Viz.text(ctx, curName, cx, cy - 15, { palette: P, color: P.warn, size: 11.5, bold: true, align: 'center' });
    }
    Viz.draw.badge(ctx, cx, h - 18, isZero ? `${curName} · 零矢量 (0 Udc)` : `${curName} · ${nowMag.toFixed(3)} Udc @ ${nowAng.toFixed(0)}°`, P.hudBg, {
      palette: P, textColor: isZero ? P.warn : P.accent, border: P.hudBorder, mono: true, fontSize: 10, radius: 6
    });

    /* ---------- 中：三相逆变桥 + 星型绕组导通路径 ---------- */
    const bx = [208, 256, 304], bw = 34;
    const bus1 = 26, bus2 = 148, yTop = 38, yBot = 96, sh = 36;
    ctx.strokeStyle = P.a; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(bx[0] - 10, bus1); ctx.lineTo(bx[2] + bw + 8, bus1); ctx.stroke();
    ctx.strokeStyle = P.muted; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(bx[0] - 10, bus2); ctx.lineTo(bx[2] + bw + 8, bus2); ctx.stroke();
    Viz.text(ctx, '+Udc', bx[0] - 13, bus1, { palette: P, color: P.a, size: 9.5, bold: true, align: 'right' });
    Viz.text(ctx, 'GND', bx[0] - 13, bus2, { palette: P, color: P.muted, size: 9.5, bold: true, align: 'right' });

    const pc = [P.a, P.b, P.c];
    const midY = (yTop + sh + yBot) / 2;

    for (let i = 0; i < 3; i++) {
      const x = bx[i], on = sw[i], xm = x + bw / 2;
      // 桥臂连线（导通路径高亮）
      ctx.strokeStyle = on ? P.a : P.grid; ctx.lineWidth = on ? 2.2 : 1.2;
      ctx.beginPath(); ctx.moveTo(xm, bus1); ctx.lineTo(xm, yTop); ctx.stroke();
      ctx.strokeStyle = !on ? P.c : P.grid; ctx.lineWidth = !on ? 2.2 : 1.2;
      ctx.beginPath(); ctx.moveTo(xm, yBot + sh); ctx.lineTo(xm, bus2); ctx.stroke();
      ctx.strokeStyle = P.muted; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(xm, yTop + sh); ctx.lineTo(xm, yBot); ctx.stroke();

      const drawSw = (y, active, col) => {
        Viz.roundRectPath(ctx, x, y, bw, sh, 5);
        ctx.fillStyle = active ? col : P.boxFill;
        ctx.fill();
        ctx.strokeStyle = active ? col : P.grid; ctx.lineWidth = 1.4; ctx.stroke();
        Viz.text(ctx, active ? 'ON' : 'off', xm, y + sh / 2, {
          palette: P, color: active ? vContrast(col) : P.muted, size: 10.5, bold: active, align: 'center'
        });
      };
      drawSw(yTop, on, P.accent);
      drawSw(yBot, !on, P.accent);
      Viz.text(ctx, 'ABC'[i], xm, midY, { palette: P, color: pc[i], size: 11.5, bold: true, align: 'center' });
    }

    // 下方星型绕组 Y 接法 + 导通电流方向箭头
    const ny = 212, nx = bx[1] + bw / 2;
    const termY = 174;
    for (let i = 0; i < 3; i++) {
      const tx = bx[i] + bw / 2;
      const curDir = ph[i]; // >0 电流从相端流向中性点 N；<0 从 N 流出
      const activeFlow = !isZero && Math.abs(curDir) > 0.05;
      ctx.strokeStyle = activeFlow ? pc[i] : P.grid;
      ctx.lineWidth = activeFlow ? 2.2 : 1.4;
      ctx.beginPath(); ctx.moveTo(tx, termY); ctx.lineTo(nx, ny); ctx.stroke();
      // 端电压标识
      ctx.fillStyle = sw[i] ? P.a : P.muted;
      ctx.beginPath(); ctx.arc(tx, termY, 3.8, 0, TAU); ctx.fill();
      Viz.text(ctx, 'ABC'[i], tx, termY - 11, { palette: P, color: pc[i], size: 10, bold: true, align: 'center' });
      if (activeFlow) {
        const mx = (tx + nx) * 0.5, my = (termY + ny) * 0.5;
        const dirX = curDir > 0 ? (nx - tx) : (tx - nx);
        const dirY = curDir > 0 ? (ny - termY) : (termY - ny);
        const ang = Math.atan2(dirY, dirX);
        arrow(ctx, mx - Math.cos(ang) * 7, my - Math.sin(ang) * 7, mx + Math.cos(ang) * 8, my + Math.sin(ang) * 8, pc[i], 2, 6.5);
      }
    }
    ctx.fillStyle = P.warn;
    ctx.beginPath(); ctx.arc(nx, ny, 5.5, 0, TAU); ctx.fill();
    Viz.text(ctx, `中性点 N = ${vnGnd.toFixed(2)} Udc`, nx, ny + 18, {
      palette: P, color: P.warn, size: 10.5, bold: true, mono: true, align: 'center'
    });

    /* ---------- 右：三相相电压柱 + 浮动中性点电位柱 ---------- */
    const rx0 = 386, rx1 = w - 12, vy = 122, VS = 68;
    Viz.text(ctx, '相电压 & 中性点 / Udc', (rx0 + rx1) * 0.5, 16, {
      palette: P, color: P.text, size: 11, bold: true, align: 'center'
    });
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    [1, 2 / 3, 1 / 3, -1 / 3, -2 / 3].forEach(v => {
      const y = vy - v * VS;
      ctx.beginPath(); ctx.moveTo(rx0, y); ctx.lineTo(rx1, y); ctx.stroke();
      Viz.text(ctx, v === 1 ? '+1.0' : (v > 0 ? '+' : '') + v.toFixed(2), rx0 - 4, y, {
        palette: P, color: P.muted, size: 9, mono: true, align: 'right'
      });
    });
    ctx.setLineDash([]);
    ctx.strokeStyle = vAlpha(P.text, 0.45); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(rx0, vy); ctx.lineTo(rx1, vy); ctx.stroke();

    const colsX = [rx0 + 10, rx0 + 48, rx0 + 86, rx0 + 126];
    const bwBar = 26;
    for (let i = 0; i < 3; i++) {
      const hh = -ph[i] * VS;
      const yTopB = Math.min(vy, vy + hh);
      Viz.roundRectPath(ctx, colsX[i], yTopB, bwBar, Math.abs(hh), 3);
      ctx.fillStyle = vAlpha(pc[i], 0.85); ctx.fill();
      Viz.text(ctx, Viz.fmt(ph[i], 2, true), colsX[i] + bwBar / 2, hh < 0 ? yTopB - 8 : vy + hh + 9, {
        palette: P, color: pc[i], size: 9.5, bold: true, mono: true, align: 'center'
      });
      Viz.text(ctx, 'v' + 'abc'[i], colsX[i] + bwBar / 2, vy + 76, {
        palette: P, color: pc[i], size: 11, bold: true, align: 'center'
      });
    }
    // 第 4 柱：中性点对 GND 浮动电位 vn (0 ~ +1 Udc)
    const vnH = vnGnd * VS;
    Viz.roundRectPath(ctx, colsX[3], vy - vnH, bwBar, vnH, 3);
    ctx.fillStyle = vAlpha(P.warn, 0.85); ctx.fill();
    ctx.strokeStyle = P.warn; ctx.lineWidth = 1.2; ctx.stroke();
    Viz.text(ctx, vnGnd.toFixed(2), colsX[3] + bwBar / 2, vy - vnH - 9, {
      palette: P, color: P.warn, size: 9.5, bold: true, mono: true, align: 'center'
    });
    Viz.text(ctx, 'vₙ', colsX[3] + bwBar / 2, vy + 76, {
      palette: P, color: P.warn, size: 11, bold: true, align: 'center'
    });
    Viz.text(ctx, 'vₐ+v_b+v_c ≡ 0', (rx0 + rx1) * 0.5, h - 18, {
      palette: P, color: P.muted, size: 10.5, align: 'center'
    });

    if (readout) {
      readout.textContent = `(A,B,C)=(${sw.join(',')}) → ${curName}  相电压(${ph.map(v => Viz.fmt(v, 2, true)).join(', ')})  vₙ=${vnGnd.toFixed(2)} Udc  |U|=${nowMag.toFixed(3)} Udc @ ${nowAng.toFixed(0)}°`;
    }
  }

  const loop = Viz.createLoop('cv-sv-switch', {
    playing: false,
    onFrame(dt) {
      if (dt > 0) {
        acc += dt;
        if (acc >= 0.85) {
          acc = 0;
          idx = (idx + 1) % SEQ.length;
          sw = SEQ[idx].slice();
        }
      }
      render();
    }
  });

  btns.forEach((b, i) => {
    if (!b) return;
    b.addEventListener('click', () => {
      sw[i] = sw[i] ? 0 : 1;
      loop.setPlaying(false);
      if (autoBtn) { autoBtn.classList.remove('active'); autoBtn.textContent = '▶ 轮流切换'; }
      loop.markDirty();
    });
  });
  if (autoBtn) {
    autoBtn.addEventListener('click', () => {
      const next = !loop.playing;
      acc = 0;
      loop.setPlaying(next);
      autoBtn.classList.toggle('active', next);
      autoBtn.textContent = next ? '⏸ 停止' : '▶ 轮流切换';
    });
  }
});

/* ============================================================
   图 4-3：伏秒平衡 —— 时间加权平均
   ============================================================ */
window.deferLesson('cv-sv-vsec', function svVsec() {
  const c = setupCanvas('cv-sv-vsec');
  if (!c) return;
  const s1 = document.getElementById('vs-t1');
  const s2 = document.getElementById('vs-t2');
  const v1 = document.getElementById('vs-t1-val');
  const v2 = document.getElementById('vs-t2-val');
  const sweepBtn = document.getElementById('btn-vs-sweep');
  const readout = document.getElementById('vs-readout');

  let kSweep = 0.5, dir = 1;
  const V1 = svVec(SV_SW[0]); // [2/3, 0]
  const V2 = svVec(SV_SW[1]); // [1/3, 1/√3]

  function render() {
    let t1 = s1 ? +s1.value / 100 : 0.35;
    let t2 = s2 ? +s2.value / 100 : 0.40;
    let total = t1 + t2;
    const clipped = total > 1;
    if (clipped) { t1 /= total; t2 /= total; total = 1; }
    const t0 = 1 - total;
    if (v1) v1.textContent = t1.toFixed(2);
    if (v2) v2.textContent = t2.toFixed(2);

    const { ctx, w, h } = c;
    const P = beginCanvasFrame(ctx, w, h, true);

    /* ---------- 左：六边形与伏秒合成 ---------- */
    const cx = 114, cy = 144, R = 86, S = R / (2 / 3);
    // 扇区 1 柔光高亮
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + R, cy);
    ctx.lineTo(cx + R * 0.5, cy - R * SV_SQRT3 / 2);
    ctx.closePath();
    ctx.fillStyle = vAlpha(P.accent, 0.14);
    ctx.fill();
    ctx.restore();

    drawHex(ctx, cx, cy, R);
    // 内切圆虚线
    ctx.save();
    ctx.strokeStyle = vAlpha(P.accent, 0.35); ctx.lineWidth = 1.1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.arc(cx, cy, R * SV_SQRT3 / 2, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    for (let i = 0; i < 6; i++) {
      const v = svVec(SV_SW[i]);
      const hot = (i === 0 || i === 1);
      Viz.draw.vector(ctx, cx, cy, cx + v[0] * S, cy - v[1] * S, {
        palette: P,
        color: i === 0 ? P.good : (i === 1 ? P.beta : P.grid),
        width: hot ? 2.4 : 1.2,
        head: hot ? 8.5 : 5,
        glow: false
      });
      Viz.text(ctx, 'U' + (i + 1), cx + v[0] * S * 1.13, cy - v[1] * S * 1.13, {
        palette: P, color: i === 0 ? P.good : (i === 1 ? P.beta : P.muted), size: 11, bold: hot, align: 'center'
      });
    }

    // 首尾加权合成路径
    const p1x = cx + V1[0] * S * t1, p1y = cy - V1[1] * S * t1;
    const ax = V1[0] * S * t1 + V2[0] * S * t2;
    const ay = -(V1[1] * S * t1 + V2[1] * S * t2);
    const p2x = cx + ax, p2y = cy + ay;

    ctx.save();
    ctx.setLineDash([5, 3]); ctx.lineWidth = 2;
    ctx.strokeStyle = P.good;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p1x, p1y); ctx.stroke();
    ctx.strokeStyle = P.beta;
    ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 不掺零矢量极限点（六边形边）
    if (total > 1e-4) {
      const fx = cx + ax / total, fy = cy + ay / total;
      ctx.save();
      ctx.strokeStyle = P.warn; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(p2x, p2y); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = P.warn;
      ctx.beginPath(); ctx.arc(fx, fy, 4, 0, TAU); ctx.fill();
      ctx.restore();
    }

    Viz.draw.vector(ctx, cx, cy, p2x, p2y, {
      palette: P, color: P.text, width: 3.3, head: 11, originDot: true
    });
    Viz.text(ctx, '粗箭头 = 伏秒平均矢量', cx, h - 18, { palette: P, color: P.text, size: 11, bold: true, align: 'center' });

    /* ---------- 右：时间分配条 + 实时推导 HUD ---------- */
    const x0 = 224, x1 = w - 16, by = 48, bh = 34;
    Viz.text(ctx, '一个 PWM 周期 Ts 的时间权重分配', (x0 + x1) * 0.5, 24, {
      palette: P, color: P.text, size: 12, bold: true, align: 'center'
    });
    const segs = [[t1, P.good, 'T₁ (U₁)'], [t2, P.beta, 'T₂ (U₂)'], [t0, P.muted, 'T₀ (零)']];
    let cxr = x0;
    segs.forEach(([val, col, nm]) => {
      const wd = val * (x1 - x0);
      if (wd > 0.5) {
        ctx.fillStyle = col;
        ctx.fillRect(cxr, by, wd, bh);
        ctx.strokeStyle = P.bg; ctx.lineWidth = 1.2;
        ctx.strokeRect(cxr, by, wd, bh);
        if (wd > 44) {
          Viz.text(ctx, nm, cxr + wd / 2, by + bh / 2, { color: vContrast(col), size: 11, bold: true, align: 'center' });
        }
        if (wd > 34) {
          Viz.text(ctx, (val * 100).toFixed(0) + '%', cxr + wd / 2, by + bh + 13, { palette: P, color: col, size: 10.5, mono: true, align: 'center' });
        }
      }
      cxr += wd;
    });

    const mx = ax / S, my = -ay / S;
    const mag = Math.hypot(mx, my);
    const ang = ((Math.atan2(my, mx) * 180 / Math.PI) + 360) % 360;

    Viz.draw.hud(ctx, x0, 112, x1 - x0, [
      { label: '合成式', value: `${t1.toFixed(2)}·U₁ + ${t2.toFixed(2)}·U₂ + ${t0.toFixed(2)}·0`, color: P.text },
      { label: '输出矢量', value: `${mag.toFixed(3)} Udc ∠ ${ang.toFixed(1)}°`, color: P.accent },
      { divider: true },
      { label: '方向决定', value: 'T₁ : T₂ 比例 (扇区内偏角)', color: P.good },
      { label: '幅值决定', value: '零矢量 T₀ 越多 → 越短', color: P.warn }
    ], { palette: P, rowHeight: 22, padX: 11, padY: 8, fontSize: 11 });

    Viz.text(ctx, clipped ? '⚠ T₁+T₂ 已自动归一化到 1.00 (六边形边界)' : '橙点 = T₀=0 时该方向能到达的最远边界点', x0 + 4, h - 18, {
      palette: P, color: P.warn, size: 11, align: 'left'
    });

    if (readout) {
      readout.textContent = `T₁=${t1.toFixed(2)}  T₂=${t2.toFixed(2)}  T₀=${t0.toFixed(2)}  |U|=${mag.toFixed(3)} Udc ∠${ang.toFixed(0)}°`;
    }
  }

  const loop = Viz.createLoop('cv-sv-vsec', {
    playing: false,
    onFrame(dt) {
      if (dt > 0) {
        const total = Math.min(1, ((s1 ? +s1.value : 35) + (s2 ? +s2.value : 40)) / 100) || 0.75;
        kSweep += 0.42 * dt * dir;
        if (kSweep >= 1) { kSweep = 1; dir = -1; }
        if (kSweep <= 0) { kSweep = 0; dir = 1; }
        if (s1) s1.value = Math.round(total * (1 - kSweep) * 100);
        if (s2) s2.value = Math.round(total * kSweep * 100);
      }
      render();
    }
  });

  if (sweepBtn) {
    sweepBtn.addEventListener('click', () => {
      const next = !loop.playing;
      loop.setPlaying(next);
      sweepBtn.textContent = next ? '⏸ 停止演示' : '▶ 演示：扫过扇区';
      sweepBtn.classList.toggle('active', next);
    });
  }
  [s1, s2].forEach(el => { if (el) el.addEventListener('input', () => loop.markDirty()); });
});

/* ============================================================
   公用：七段式单臂切换检测 & 三角载波绘制（供图 4-3c 与 4-4 共用）
   ============================================================ */
function drawCarrierAndEdges(ctx, x0, x1, yTop, yBot, r, P) {
  const W = x1 - x0;
  const mid = (x0 + x1) * 0.5;
  // 中心对齐三角载波底线 (0 → 1 → 0)
  ctx.save();
  ctx.strokeStyle = vAlpha(P.cyan, 0.42);
  ctx.lineWidth = 1.3;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(x0, yBot);
  ctx.lineTo(mid, yTop);
  ctx.lineTo(x1, yBot);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 检测 6 个相邻段边界上的单臂翻转相
  const flips = [];
  let acc = 0;
  for (let i = 0; i < 6; i++) {
    acc += r.segDur[i];
    const sw0 = r.segSw[i], sw1 = r.segSw[i + 1];
    for (let ph = 0; ph < 3; ph++) {
      if (sw0[ph] !== sw1[ph]) {
        flips.push({ t: acc, ph, rising: sw1[ph] === 1 });
      }
    }
  }
  return flips;
}

/* ============================================================
   图 4-3b：扇区法全景（修复符号位扇区 t1/t2 脱节 Bug + 60° 边界陷阱预设）
   ============================================================ */
window.deferLesson('cv-sector', function sectorPanel() {
  const c = setupCanvas('cv-sector');
  if (!c) return;
  const { ctx, w, h } = c;
  const block = document.getElementById('viz-sector');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const sTh = document.getElementById('sec-th');
  const sMod = document.getElementById('sec-mod');
  const vTh = document.getElementById('sec-th-val');
  const vMod = document.getElementById('sec-mod-val');
  const readout = document.getElementById('sec-readout');
  const segBox = document.getElementById('seg-sector-mode');

  // 扩展调制度上限以演示过调制
  if (sMod) sMod.max = '125';

  let mode = 'geo'; // geo | code
  let theta = 37;
  let trapCycleIdx = 0;
  const TRAP_ANGLES = [0, 60, 120, 240];
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
  // 几何扇区 1..6 对应的符号位 code 值
  const GEO_TO_CODE = [0, 3, 1, 5, 4, 6, 2];

  function render() {
    const m = sMod ? +sMod.value / 100 : 0.80;
    const deg = ((theta % 360) + 360) % 360;
    if (vTh) vTh.textContent = deg.toFixed(0) + '°';
    if (vMod) vMod.textContent = m.toFixed(2);

    const r = svCalc(m, deg);
    // 关键修复：物理合成矢量永远使用真实相邻基本矢量 U_s 与 U_{s+1}，保证 t1/t2 路径严丝合缝落在 Uref 上！
    const vk = r.s, vk1 = (r.s % 6) + 1;
    const isBoundaryTrap = (Math.abs(deg % 60) < 0.05 || Math.abs((deg % 60) - 60) < 0.05) && (r.sCode !== r.s);

    const P = beginCanvasFrame(ctx, w, h, true);

    /* ---------- 左：六边形 + 双编号对照 + 精确伏秒路径 ---------- */
    const cx = 192, cy = 168, R = 114, S = R / (2 / 3);
    for (let i = 1; i <= 6; i++) {
      const a0 = (i - 1) * Math.PI / 3, a1 = i * Math.PI / 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * R, cy - Math.sin(a0) * R);
      ctx.lineTo(cx + Math.cos(a1) * R, cy - Math.sin(a1) * R);
      ctx.closePath();
      const active = (i === r.s);
      ctx.fillStyle = active ? vAlpha(P.accent, 0.16) : vAlpha(P.muted, 0.04);
      ctx.fill();

      // 扇区编号标注（区分几何扇区 vs 符号位扇区编号）
      const midA = (a0 + a1) * 0.5;
      const lr = R * 0.62;
      const lbl = mode === 'geo' ? `S${i}` : `code=${GEO_TO_CODE[i]} (${ROMAN[GEO_TO_CODE[i]]})`;
      Viz.text(ctx, lbl, cx + Math.cos(midA) * lr, cy - Math.sin(midA) * lr, {
        palette: P, color: active ? P.accent : P.muted, size: mode === 'geo' ? 11.5 : 9.5, bold: active, align: 'center'
      });
    }

    drawHex(ctx, cx, cy, R);

    // 内切圆 + 外接圆
    const Rlin = R * Math.cos(Math.PI / 6);
    ctx.save();
    ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2;
    ctx.strokeStyle = vAlpha(P.accent, 0.55);
    ctx.beginPath(); ctx.arc(cx, cy, Rlin, 0, TAU); ctx.stroke();
    ctx.strokeStyle = vAlpha(P.danger, 0.52);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // αβ 十字轴
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - R - 18, cy); ctx.lineTo(cx + R + 22, cy);
    ctx.moveTo(cx, cy - R - 18); ctx.lineTo(cx, cy + R + 22);
    ctx.stroke();
    Viz.text(ctx, 'α', cx + R + 30, cy, { palette: P, color: P.alpha, size: 11.5, bold: true, align: 'center' });
    Viz.text(ctx, 'β', cx, cy - R - 26, { palette: P, color: P.beta, size: 11.5, bold: true, align: 'center' });

    // 6 个基本矢量
    for (let i = 0; i < 6; i++) {
      const v = svVec(SV_SW[i]);
      const hot = (i + 1 === vk || i + 1 === vk1);
      Viz.draw.vector(ctx, cx, cy, cx + v[0] * S, cy - v[1] * S, {
        palette: P,
        color: i + 1 === vk ? P.good : (i + 1 === vk1 ? P.beta : P.grid),
        width: hot ? 2.6 : 1.2,
        head: hot ? 8.5 : 5,
        glow: false
      });
      Viz.text(ctx, 'U' + (i + 1), cx + v[0] * S * 1.13, cy - v[1] * S * 1.13, {
        palette: P, color: hot ? P.text : P.muted, size: 11, bold: hot, align: 'center'
      });
    }

    // 精确加权合成虚线（严格与 Uref / 限幅输出重合）
    const V1 = svVec(SV_SW[vk - 1]), V2 = svVec(SV_SW[vk1 - 1]);
    const p1x = cx + V1[0] * S * r.t1, p1y = cy - V1[1] * S * r.t1;
    const p2x = p1x + V2[0] * S * r.t2, p2y = p1y - V2[1] * S * r.t2;
    ctx.save();
    ctx.setLineDash([5, 3]); ctx.lineWidth = 1.9;
    ctx.strokeStyle = P.good;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p1x, p1y); ctx.stroke();
    ctx.strokeStyle = P.beta;
    ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 目标指令矢量（过调制时画虚线指令 + 实线限幅输出）
    if (r.over) {
      Viz.draw.vector(ctx, cx, cy, cx + r.ua * S, cy - r.ub * S, {
        palette: P, color: P.danger, width: 2.2, head: 8.5, dash: [4, 3], glow: false
      });
      Viz.draw.vector(ctx, cx, cy, p2x, p2y, {
        palette: P, color: P.warn, width: 3.2, head: 10.5, originDot: true, label: 'U_clip', labelBg: true, labelOffset: 14
      });
    } else {
      Viz.draw.vector(ctx, cx, cy, cx + r.ua * S, cy - r.ub * S, {
        palette: P, color: P.text, width: 3.2, head: 10.5, originDot: true, label: 'U_ref', labelBg: true, labelOffset: 14
      });
    }

    // 角度弧
    if (deg > 2) {
      Viz.draw.arcAngle(ctx, cx, cy, 30, 0, deg * Math.PI / 180, {
        palette: P, math: true, raw: true, color: P.warn, width: 1.5, fillAlpha: 0.12,
        label: deg.toFixed(0) + '°', labelRadius: 43, labelSize: 10, mono: true
      });
    }

    Viz.text(ctx, '内切圆 Udc/√3', 14, h - 26, { palette: P, color: P.accent, size: 10 });
    Viz.text(ctx, '外接圆 2Udc/3', 14, h - 12, { palette: P, color: P.danger, size: 10 });

    /* ---------- 右：七段式时间轴 + 三相开关条带 ---------- */
    const x0 = 420, x1 = w - 20, by = 68, bh = 42;
    Viz.text(ctx, '一个 PWM 周期 Ts 的七段式时间分配', (x0 + x1) * 0.5, 22, {
      palette: P, color: P.text, size: 12.5, bold: true, align: 'center'
    });
    const cols = [P.muted, P.good, P.beta, P.warn, P.beta, P.good, P.muted];
    const names = ['U₀', 'U' + vk, 'U' + vk1, 'U₇', 'U' + vk1, 'U' + vk, 'U₀'];
    let cur = x0;
    const segCum = []; let acc = 0;
    for (let i = 0; i < 7; i++) {
      segCum.push(acc);
      acc += r.segDur[i];
      const wd = r.segDur[i] * (x1 - x0);
      if (wd > 0.5) {
        ctx.fillStyle = cols[i];
        ctx.fillRect(cur, by, wd, bh);
        ctx.strokeStyle = P.bg; ctx.lineWidth = 1.1; ctx.strokeRect(cur, by, wd, bh);
        if (wd > 28) {
          Viz.text(ctx, names[i], cur + wd / 2, by + bh / 2, { color: vContrast(cols[i]), size: 11.5, bold: true, align: 'center' });
        }
      }
      cur += wd;
    }

    Viz.text(ctx, `t₁ = ${r.t1.toFixed(3)}`, x0, by - 16, { palette: P, color: P.good, size: 11.5, bold: true, mono: true });
    Viz.text(ctx, `t₂ = ${r.t2.toFixed(3)}`, x0 + 145, by - 16, { palette: P, color: P.beta, size: 11.5, bold: true, mono: true });
    Viz.text(ctx, `t₀ = ${r.t0.toFixed(3)}`, x0 + 290, by - 16, { palette: P, color: P.warn, size: 11.5, bold: true, mono: true });
    Viz.text(ctx, `code=${r.code} (${ROMAN[r.code] || '—'})`, x1, by - 16, {
      palette: P, color: mode === 'code' ? P.purple : P.muted, size: 11.5, bold: true, mono: true, align: 'right'
    });

    // 60° 边界陷阱提示徽章
    if (isBoundaryTrap) {
      Viz.draw.badge(ctx, (x0 + x1) * 0.5, by + bh + 18,
        `⚠ 60° 边界陷阱：atan2 → 扇区 ${r.s}，但裸符号位 >0 判出 code=${r.code} → 误判为扇区 ${r.sCode}！`,
        P.danger, { palette: P, fontSize: 10.5, radius: 6 });
    } else {
      Viz.text(ctx, 'T₁/2', x0 + (x1 - x0) * (segCum[1] + r.segDur[1] / 2), by + bh + 15, { palette: P, color: P.good, size: 10.5, align: 'center' });
      Viz.text(ctx, 'T₂/2', x0 + (x1 - x0) * (segCum[2] + r.segDur[2] / 2), by + bh + 15, { palette: P, color: P.beta, size: 10.5, align: 'center' });
      Viz.text(ctx, 'T₀/2', x0 + (x1 - x0) * (segCum[3] + r.segDur[3] / 2), by + bh + 15, { palette: P, color: P.warn, size: 10.5, align: 'center' });
    }

    /* 三相开关条带 + 中心对齐三角载波 */
    const py = 186, PH = 20, gap = 10;
    Viz.text(ctx, '三相上管通断（虚线 = 中心对齐三角载波）', x0, py - 18, { palette: P, color: P.muted, size: 11.5 });
    const pc = [P.a, P.b, P.c];
    for (let p = 0; p < 3; p++) {
      const yRow = py + p * (PH + gap);
      Viz.text(ctx, 'ABC'[p], x0 - 16, yRow + PH / 2, { palette: P, color: pc[p], size: 12, bold: true, align: 'center' });
      for (let i = 0; i < 7; i++) {
        const on = r.segSw[i][p];
        const wd = r.segDur[i] * (x1 - x0), x = x0 + segCum[i] * (x1 - x0);
        ctx.fillStyle = on ? vAlpha(pc[p], 0.88) : P.boxFill;
        ctx.fillRect(x, yRow, wd, PH);
        ctx.strokeStyle = P.grid; ctx.lineWidth = 0.8; ctx.strokeRect(x, yRow, wd, PH);
      }
      Viz.text(ctx, `D=${r.d[p].toFixed(2)}`, x1 - 4, yRow + PH / 2, {
        palette: P, color: P.text, size: 10, mono: true, align: 'right'
      });
    }
    drawCarrierAndEdges(ctx, x0, x1, py, py + 3 * PH + 2 * gap, r, P);

    if (readout) {
      readout.textContent = `θ=${deg.toFixed(0)}°  几何扇区 ${r.s} / 符号位 code=${r.code}(${ROMAN[r.code] || '?'})  合成 U${vk}&U${vk1}  t₁=${r.t1.toFixed(3)} t₂=${r.t2.toFixed(3)} t₀=${r.t0.toFixed(3)}`
        + (isBoundaryTrap ? `  ⚠ 60° 边界裸 >0 误判为 S${r.sCode}` : '')
        + (r.over ? '  ⚠ 过调制限幅' : '');
    }
  }

  const loop = Viz.createLoop('cv-sector', {
    playing: false,
    playBtn: 'btn-sec-play',
    onFrame(dt) {
      if (dt > 0) {
        theta = (theta + 28 * dt) % 360;
        if (sTh) sTh.value = Math.round(theta);
      }
      render();
    },
    onReset() {
      theta = 37; mode = 'geo';
      if (sTh) sTh.value = '37';
      if (sMod) sMod.value = '80';
      if (segBox) segBox.querySelectorAll('button').forEach(x => x.classList.toggle('active', x.dataset.val === 'geo'));
      if (presetCtrl) presetCtrl.setActive('std');
    }
  });

  if (segBox) {
    segBox.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      mode = b.dataset.val;
      segBox.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
      loop.markDirty();
    });
  }
  if (sTh) sTh.addEventListener('input', () => { theta = +sTh.value; if (presetCtrl) presetCtrl.clearActive(); loop.markDirty(); });
  if (sMod) sMod.addEventListener('input', () => { if (presetCtrl) presetCtrl.clearActive(); loop.markDirty(); });

  if (controls) addResetButton(controls, () => loop.reset());
  const presetCtrl = controls ? addPresetBar(controls, '快速跳转', [
    { key: 'std', label: '37° 扇区 1 常规' },
    { key: 'trap', label: '⚠ 60° 边界陷阱 (切换 0°/60°/120°/240°)' },
    { key: 'over', label: '过调制 m=1.22' }
  ], (key) => {
    if (key === 'std') {
      theta = 37; if (sTh) sTh.value = '37'; if (sMod) sMod.value = '80';
    } else if (key === 'trap') {
      theta = TRAP_ANGLES[trapCycleIdx % TRAP_ANGLES.length];
      trapCycleIdx++;
      mode = 'code';
      if (segBox) segBox.querySelectorAll('button').forEach(x => x.classList.toggle('active', x.dataset.val === 'code'));
      if (sTh) sTh.value = String(theta);
      if (sMod) sMod.value = '80';
    } else if (key === 'over') {
      theta = 30; if (sTh) sTh.value = '30'; if (sMod) sMod.value = '122';
    }
    loop.markDirty();
  }, 'std') : null;
});

/* ============================================================
   图 4-3c：七段式时间轴 + 三相桥臂状态（叠加中心对齐三角载波 + 单臂切换高亮）
   ============================================================ */
window.deferLesson('cv-seg-detail', function segDetailPanel() {
  const c = setupCanvas('cv-seg-detail');
  if (!c) return;
  const { ctx, w, h } = c;
  const block = document.getElementById('viz-seg-detail');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const sPos = document.getElementById('seg2-pos');
  const sTh = document.getElementById('seg2-th');
  const sMod = document.getElementById('seg2-mod');
  const vPos = document.getElementById('seg2-pos-val');
  const vTh = document.getElementById('seg2-th-val');
  const vMod = document.getElementById('seg2-mod-val');
  const readout = document.getElementById('seg2-readout');
  let pos = 0.30;

  function render() {
    const m = sMod ? +sMod.value / 100 : 0.80;
    const deg = sTh ? +sTh.value : 25;
    if (vPos) vPos.textContent = pos.toFixed(2);
    if (vTh) vTh.textContent = deg + '°';
    if (vMod) vMod.textContent = m.toFixed(2);
    const r = svCalc(m, deg);
    const P = beginCanvasFrame(ctx, w, h, true);

    /* 左：小六边形 */
    const cx = 114, cy = 128, R = 74, S = R / (2 / 3);
    for (let i = 1; i <= 6; i++) {
      const a0 = (i - 1) * Math.PI / 3, a1 = i * Math.PI / 3;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * R, cy - Math.sin(a0) * R);
      ctx.lineTo(cx + Math.cos(a1) * R, cy - Math.sin(a1) * R);
      ctx.closePath();
      ctx.fillStyle = i === r.s ? vAlpha(P.accent, 0.16) : vAlpha(P.muted, 0.04);
      ctx.fill();
    }
    drawHex(ctx, cx, cy, R);

    for (let i = 0; i < 6; i++) {
      const v = svVec(SV_SW[i]);
      const hot = (i === r.s - 1 || i === r.s % 6);
      Viz.draw.vector(ctx, cx, cy, cx + v[0] * S, cy - v[1] * S, {
        palette: P, color: hot ? P.good : P.grid, width: hot ? 2.1 : 1.1, head: hot ? 7 : 4.5, glow: false
      });
      Viz.text(ctx, 'U' + (i + 1), cx + v[0] * S * 1.17, cy - v[1] * S * 1.17, {
        palette: P, color: hot ? P.good : P.muted, size: 10.5, bold: hot, align: 'center'
      });
    }

    let acc = 0, curSeg = 6;
    for (let i = 0; i < 7; i++) { if (pos < acc + r.segDur[i] || i === 6) { curSeg = i; break; } acc += r.segDur[i]; }
    const scol = [P.muted, P.good, P.beta, P.warn, P.beta, P.good, P.muted];
    const cvv = svVec(r.segSw[curSeg]);
    const isZero = (curSeg === 0 || curSeg === 3 || curSeg === 6);
    if (isZero) {
      ctx.fillStyle = scol[curSeg];
      ctx.beginPath(); ctx.arc(cx, cy, 6.5, 0, TAU); ctx.fill();
      Viz.text(ctx, curSeg === 3 ? 'U₇' : 'U₀', cx + 16, cy - 12, { palette: P, color: scol[curSeg], size: 11.5, bold: true });
    } else {
      Viz.draw.vector(ctx, cx, cy, cx + cvv[0] * S, cy - cvv[1] * S, {
        palette: P, color: scol[curSeg], width: 3.4, head: 10
      });
    }
    Viz.draw.vector(ctx, cx, cy, cx + r.uaOut * S, cy - r.ubOut * S, {
      palette: P, color: P.text, width: 2.6, head: 9, originDot: true
    });

    Viz.draw.badge(ctx, cx, cy + R + 32, `扇区 ${r.s} · t₁=${r.t1.toFixed(2)} t₂=${r.t2.toFixed(2)}`, P.hudBg, {
      palette: P, textColor: P.accent, border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6
    });
    Viz.text(ctx, `零矢量 t₀=${r.t0.toFixed(3)}`, cx, cy + R + 54, { palette: P, color: P.muted, size: 10.5, mono: true, align: 'center' });

    /* 右：七段时间条 */
    const x0 = 250, x1 = w - 20, by = 52, bh = 44;
    Viz.text(ctx, '七段式时间轴（每次边界仅单桥臂切换）', (x0 + x1) * 0.5, 24, {
      palette: P, color: P.text, size: 12, bold: true, align: 'center'
    });
    const cum = []; let a2 = 0;
    for (let i = 0; i < 7; i++) { cum.push(a2); a2 += r.segDur[i]; }
    const sn = ['U₀', 'U' + r.s, 'U' + (r.s % 6 + 1), 'U₇', 'U' + (r.s % 6 + 1), 'U' + r.s, 'U₀'];
    let cur = x0;
    for (let i = 0; i < 7; i++) {
      const wd = r.segDur[i] * (x1 - x0);
      if (wd > 0.5) {
        ctx.fillStyle = vAlpha(scol[i], curSeg === i ? 1.0 : 0.62);
        ctx.fillRect(cur, by, wd, bh);
        ctx.strokeStyle = P.bg; ctx.lineWidth = 1.2; ctx.strokeRect(cur, by, wd, bh);
        if (wd > 34) {
          const fg = vContrast(scol[i]);
          Viz.text(ctx, sn[i], cur + wd / 2, by + bh / 2 - 7, { color: fg, size: 11.5, bold: true, align: 'center' });
          Viz.text(ctx, r.segSw[i].join(''), cur + wd / 2, by + bh / 2 + 9, { color: fg, size: 10, mono: true, align: 'center' });
        }
      }
      cur += wd;
    }

    /* 三相 PWM + 中心对齐三角载波 + 单臂切换边缘高亮 */
    const py = 152, PH = 22, gap = 12;
    const pc = [P.a, P.b, P.c];
    Viz.text(ctx, '三相上管通断 + 中心对齐三角载波（圆点 = 单臂切换瞬间）', x0, py - 18, { palette: P, color: P.muted, size: 11.5 });
    for (let p = 0; p < 3; p++) {
      const yRow = py + p * (PH + gap);
      Viz.text(ctx, 'ABC'[p], x0 - 16, yRow + PH / 2, { palette: P, color: pc[p], size: 12, bold: true, align: 'center' });
      for (let i = 0; i < 7; i++) {
        const on = r.segSw[i][p];
        const wd = r.segDur[i] * (x1 - x0), x = x0 + cum[i] * (x1 - x0);
        ctx.fillStyle = on ? vAlpha(pc[p], 0.88) : P.boxFill;
        ctx.fillRect(x, yRow, wd, PH);
        ctx.strokeStyle = P.grid; ctx.lineWidth = 0.8; ctx.strokeRect(x, yRow, wd, PH);
      }
    }

    const flips = drawCarrierAndEdges(ctx, x0, x1, py, py + 3 * PH + 2 * gap, r, P);
    flips.forEach(fl => {
      const fx = x0 + fl.t * (x1 - x0);
      const fy = py + fl.ph * (PH + gap) + PH / 2;
      const col = pc[fl.ph];
      ctx.fillStyle = vAlpha(col, 0.3);
      ctx.beginPath(); ctx.arc(fx, fy, 7, 0, TAU); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(fx, fy, 3.3, 0, TAU); ctx.fill();
      ctx.strokeStyle = P.bg; ctx.lineWidth = 1.2; ctx.stroke();
      Viz.text(ctx, 'ABC'[fl.ph] + (fl.rising ? '↑' : '↓'), fx, by + bh + 16, {
        palette: P, color: col, size: 10, bold: true, mono: true, align: 'center'
      });
    });

    // 扫描游标
    const sx = x0 + pos * (x1 - x0);
    ctx.strokeStyle = P.warn; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(sx, by - 10); ctx.lineTo(sx, py + 3 * PH + 2 * gap + 10); ctx.stroke();
    ctx.fillStyle = P.warn;
    ctx.beginPath(); ctx.arc(sx, by - 11, 3.6, 0, TAU); ctx.fill();

    if (readout) {
      readout.textContent = `段 ${curSeg + 1}/7 → ${sn[curSeg]}(${r.segSw[curSeg].join('')})  T₁=${r.t1.toFixed(3)}Ts  T₂=${r.t2.toFixed(3)}Ts  T₀=${(2 * r.t0).toFixed(3)}Ts`;
    }
  }

  const loop = Viz.createLoop('cv-seg-detail', {
    playing: false,
    playBtn: 'btn-seg2-play',
    onFrame(dt) {
      if (dt > 0) {
        pos = (pos + 0.14 * dt) % 1;
        if (sPos) sPos.value = Math.round(pos * 1000);
      }
      render();
    },
    onReset() {
      pos = 0.30;
      if (sPos) sPos.value = '300';
      if (sTh) sTh.value = '25';
      if (sMod) sMod.value = '80';
      loop.setSpeed(1);
    }
  });

  if (sPos) sPos.addEventListener('input', () => { pos = +sPos.value / 1000; loop.markDirty(); });
  [sTh, sMod].forEach(el => { if (el) el.addEventListener('input', () => loop.markDirty()); });
  if (controls) {
    addSpeedGroup(controls, loop, [0.5, 1, 2]);
    addResetButton(controls, () => loop.reset());
  }
});

/* ============================================================
   图 4-4：七段式时序全貌（六边形 + 时间条 + 中心对齐三角载波 + 单臂切换高亮）
   ============================================================ */
window.deferLesson('cv-sv-7seg', function sv7seg() {
  const c = setupCanvas('cv-sv-7seg');
  if (!c) return;
  const block = document.getElementById('viz-sv-7seg');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const sPos = document.getElementById('seg-pos');
  const sTh = document.getElementById('seg-th');
  const sMod = document.getElementById('seg-mod');
  const vPos = document.getElementById('seg-pos-val');
  const vTh = document.getElementById('seg-th-val');
  const vMod = document.getElementById('seg-mod-val');
  const readout = document.getElementById('seg-readout');
  let pos = 0.30;

  function render() {
    const m = sMod ? +sMod.value / 100 : 0.80;
    const deg = sTh ? +sTh.value : 25;
    if (vMod) vMod.textContent = m.toFixed(2);
    if (vTh) vTh.textContent = deg + '°';
    if (vPos) vPos.textContent = pos.toFixed(2);
    const r = svCalc(m, deg);
    const { ctx, w, h } = c;
    const P = beginCanvasFrame(ctx, w, h, true);

    /* ---------- 上左：六边形 ---------- */
    const cx = 96, cy = 98, R = 58, S = R / (2 / 3);
    drawHex(ctx, cx, cy, R);
    for (let i = 0; i < 6; i++) {
      const v = svVec(SV_SW[i]);
      const hot = (i === r.s - 1 || i === r.s % 6);
      Viz.draw.vector(ctx, cx, cy, cx + v[0] * S, cy - v[1] * S, {
        palette: P, color: hot ? P.accent : P.grid, width: hot ? 1.8 : 1.1, head: hot ? 6 : 4.5, glow: false
      });
      Viz.text(ctx, 'U' + (i + 1), cx + v[0] * S * 1.2, cy - v[1] * S * 1.2, {
        palette: P, color: hot ? P.accent : P.muted, size: 10.5, bold: hot, align: 'center'
      });
    }
    let acc = 0, cur = 0;
    for (let i = 0; i < 7; i++) {
      if (pos < acc + r.segDur[i] || i === 6) { cur = i; break; }
      acc += r.segDur[i];
    }
    const segCol = [P.muted, P.good, P.beta, P.warn, P.beta, P.good, P.muted];
    const sn = ['U₀', 'U' + r.s, 'U' + (r.s % 6 + 1), 'U₇', 'U' + (r.s % 6 + 1), 'U' + r.s, 'U₀'];
    const cvv = svVec(r.segSw[cur]);
    if (cur === 0 || cur === 3 || cur === 6) {
      ctx.fillStyle = segCol[cur];
      ctx.beginPath(); ctx.arc(cx, cy, 6, 0, TAU); ctx.fill();
      Viz.text(ctx, sn[cur], cx + 14, cy - 11, { palette: P, color: segCol[cur], size: 11, bold: true });
    } else {
      Viz.draw.vector(ctx, cx, cy, cx + cvv[0] * S, cy - cvv[1] * S, {
        palette: P, color: segCol[cur], width: 3.1, head: 9.5
      });
    }
    Viz.draw.vector(ctx, cx, cy, cx + r.uaOut * S, cy - r.ubOut * S, {
      palette: P, color: P.text, width: 2.6, head: 9, originDot: true
    });
    Viz.draw.badge(ctx, cx, 18, `扇区 ${r.s}`, P.hudBg, {
      palette: P, textColor: P.accent, border: P.hudBorder, fontSize: 10.5, radius: 6
    });

    /* ---------- 上右：七段时间条 ---------- */
    const x0 = 188, x1 = w - 16, by = 44, bh = 36;
    Viz.text(ctx, '一个 PWM 周期 7 段回文时序', (x0 + x1) * 0.5, 22, {
      palette: P, color: P.text, size: 11.5, bold: true, align: 'center'
    });
    let cxr = x0;
    for (let i = 0; i < 7; i++) {
      const wd = r.segDur[i] * (x1 - x0);
      if (wd > 0.5) {
        ctx.fillStyle = vAlpha(segCol[i], cur === i ? 1.0 : 0.55);
        ctx.fillRect(cxr, by, wd, bh);
        ctx.strokeStyle = P.bg; ctx.lineWidth = 1.1; ctx.strokeRect(cxr, by, wd, bh);
        if (wd > 28) {
          Viz.text(ctx, r.segSw[i].join(''), cxr + wd / 2, by + bh / 2, {
            color: vContrast(segCol[i]), size: 10.5, bold: true, mono: true, align: 'center'
          });
        }
      }
      cxr += wd;
    }
    const sx = x0 + pos * (x1 - x0);
    ctx.strokeStyle = P.warn; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, by - 6); ctx.lineTo(sx, by + bh + 6); ctx.stroke();

    Viz.draw.hud(ctx, x0, 96, x1 - x0, [
      { label: '当前段', value: `${sn[cur]} (${r.segSw[cur].join('')})`, color: segCol[cur] },
      { label: '权重', value: `T₁=${r.t1.toFixed(2)} T₂=${r.t2.toFixed(2)} T₀=${(2 * r.t0).toFixed(2)}`, color: P.text },
      { label: '占空比', value: `(${r.d.map(v => v.toFixed(2)).join(', ')})`, color: P.accent }
    ], { palette: P, rowHeight: 18, padX: 9, padY: 5, fontSize: 10.5 });

    /* ---------- 下：三相 PWM + 三角载波 + 单臂切换标注 ---------- */
    const xL = 56, xR = w - 16, mid = (xL + xR) * 0.5, W = xR - xL;
    Viz.text(ctx, '三相中心对齐 PWM + 三角载波（单周期每相仅开关 2 次）', xL, 182, {
      palette: P, color: P.text, size: 11.5, bold: true
    });
    const yT = [204, 254, 304], yB = [236, 286, 336];
    const pc = [P.a, P.b, P.c];

    // 底层三角载波
    const flips = drawCarrierAndEdges(ctx, xL, xR, yT[0], yB[2], r, P);

    for (let ph = 0; ph < 3; ph++) {
      const d = r.d[ph], hw = d * W * 0.5;
      ctx.strokeStyle = P.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xL, yB[ph]); ctx.lineTo(xR, yB[ph]); ctx.stroke();
      ctx.fillStyle = vAlpha(pc[ph], 0.16);
      ctx.fillRect(mid - hw, yT[ph], 2 * hw, yB[ph] - yT[ph]);
      ctx.strokeStyle = pc[ph]; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(xL, yB[ph]);
      ctx.lineTo(mid - hw, yB[ph]);
      ctx.lineTo(mid - hw, yT[ph]);
      ctx.lineTo(mid + hw, yT[ph]);
      ctx.lineTo(mid + hw, yB[ph]);
      ctx.lineTo(xR, yB[ph]);
      ctx.stroke();
      Viz.text(ctx, 'ABC'[ph], 26, (yT[ph] + yB[ph]) * 0.5, { palette: P, color: pc[ph], size: 13, bold: true, align: 'center' });
      Viz.text(ctx, 'D=' + d.toFixed(3), xR - 2, yT[ph] - 7, { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });
    }

    // 单臂切换高亮圆点
    flips.forEach(fl => {
      const fx = xL + fl.t * W;
      const fy = (yT[fl.ph] + yB[fl.ph]) * 0.5;
      ctx.fillStyle = pc[fl.ph];
      ctx.beginPath(); ctx.arc(fx, fy, 3.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = P.bg; ctx.lineWidth = 1.1; ctx.stroke();
    });

    const wx = xL + pos * W;
    ctx.strokeStyle = P.warn; ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(wx, 194); ctx.lineTo(wx, 344); ctx.stroke();
    Viz.text(ctx, '← 一个 PWM 周期 Ts →', mid, h - 12, { palette: P, color: P.muted, size: 10.5, align: 'center' });

    if (readout) {
      readout.textContent = `θ=${deg}°  扇区 ${r.s}${r.over ? '（过调制限幅）' : ''}  当前 ${sn[cur]}(${r.segSw[cur].join('')})  T₁=${r.t1.toFixed(2)} T₂=${r.t2.toFixed(2)} T₀=${(2 * r.t0).toFixed(2)}`;
    }
  }

  const loop = Viz.createLoop('cv-sv-7seg', {
    playing: false,
    playBtn: 'btn-7seg-play',
    onFrame(dt) {
      if (dt > 0) {
        pos = (pos + 0.16 * dt) % 1;
        if (sPos) sPos.value = Math.round(pos * 1000);
      }
      render();
    },
    onReset() {
      pos = 0.30;
      if (sPos) sPos.value = '300';
      if (sTh) sTh.value = '25';
      if (sMod) sMod.value = '80';
      loop.setSpeed(1);
    }
  });

  if (sPos) sPos.addEventListener('input', () => { pos = +sPos.value / 1000; loop.markDirty(); });
  [sTh, sMod].forEach(el => { if (el) el.addEventListener('input', () => loop.markDirty()); });
  if (controls) {
    addSpeedGroup(controls, loop, [0.5, 1, 2]);
    addResetButton(controls, () => loop.reset());
  }
});

/* ============================================================
   图 4-5：SVPWM 六边形 + 马鞍波（外接圆 + 真实削顶双箭头 + 零序三次谐波）
   ============================================================ */
window.deferLesson(['cv-sv-hex', 'cv-sv-duty'], function svpwmViz() {
  const hex = setupCanvas('cv-sv-hex');
  const duty = setupCanvas('cv-sv-duty');
  if (!hex || !duty) return;

  const block = document.getElementById('viz-svpwm');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const modSlider = document.getElementById('sv-mod');
  const modVal = document.getElementById('sv-mod-val');
  const spwmBtn = document.getElementById('btn-sv-spwm');
  const readout = document.getElementById('sv-readout');

  // 扩展调制度滑块到 130%，以支持过调制削顶演示
  if (modSlider) { modSlider.max = '130'; modSlider.step = '0.5'; }

  let tDeg = 22;
  let showSpwm = false;

  function render() {
    const m = modSlider ? +modSlider.value / 100 : 0.80;
    if (modVal) modVal.textContent = m.toFixed(3);
    const deg = ((tDeg % 360) + 360) % 360;
    const th = deg * Math.PI / 180;
    const r = svCalc(m, deg);
    const sector = r.s - 1;
    const overLinear = m > 1.1547 + 1e-4;

    /* ---------- 左：六边形 + 外接圆 + 扇区柔光 + 真实削顶双箭头 ---------- */
    {
      const { ctx, w, h } = hex;
      const P = beginCanvasFrame(ctx, w, h, true);
      const cx = w * 0.5, cy = h * 0.52, R = 108, S = R / (2 / 3);

      // 当前扇区柔光高亮
      const a0 = sector * Math.PI / 3, a1 = (sector + 1) * Math.PI / 3;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * R, cy - Math.sin(a0) * R);
      ctx.lineTo(cx + Math.cos(a1) * R, cy - Math.sin(a1) * R);
      ctx.closePath();
      ctx.fillStyle = vAlpha(r.over ? P.warn : P.accent, 0.16);
      ctx.fill();
      ctx.restore();

      drawHex(ctx, cx, cy, R);

      // 三个极限圆：SPWM (0.5 Udc)、SVPWM 内切圆 (Udc/√3)、六阶梯外接圆 (2/3 Udc)
      ctx.save();
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1.25;
      // 外接圆（方波极限）
      ctx.strokeStyle = vAlpha(P.danger, 0.55);
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
      // 内切圆（SVPWM 线性上限）
      ctx.strokeStyle = vAlpha(P.accent, 0.62);
      ctx.beginPath(); ctx.arc(cx, cy, R * SV_SQRT3 / 2, 0, TAU); ctx.stroke();
      // SPWM 内圆（当对比开启时高亮）
      if (showSpwm) {
        ctx.strokeStyle = vAlpha(P.warn, 0.65);
        ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.arc(cx, cy, 0.5 * S, 0, TAU); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // 6 个基本矢量
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const x = cx + Math.cos(a) * R, y = cy - Math.sin(a) * R;
        const inSec = (i === sector || i === (sector + 1) % 6);
        Viz.draw.vector(ctx, cx, cy, x, y, {
          palette: P,
          color: i === sector ? P.good : (i === (sector + 1) % 6 ? P.beta : P.grid),
          width: inSec ? 2.4 : 1.1,
          head: inSec ? 8 : 4.5,
          glow: false
        });
        Viz.text(ctx, 'U' + (i + 1), cx + Math.cos(a) * (R + 15), cy - Math.sin(a) * (R + 15), {
          palette: P, color: inSec ? P.text : P.muted, size: 11, bold: inSec, align: 'center'
        });
      }

      // 相邻矢量分解虚线（基于实际输出的 t1, t2）
      const V1 = svVec(SV_SW[sector]), V2 = svVec(SV_SW[(sector + 1) % 6]);
      const p1x = cx + V1[0] * S * r.t1, p1y = cy - V1[1] * S * r.t1;
      const p2x = cx + r.uaOut * S, p2y = cy - r.ubOut * S;
      ctx.save();
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1.6;
      ctx.strokeStyle = P.good;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p1x, p1y); ctx.stroke();
      ctx.strokeStyle = P.beta;
      ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 指令矢量 vs 真实削顶输出矢量（过调制双箭头对比！）
      const cmdX = cx + r.ua * S, cmdY = cy - r.ub * S;
      if (r.over) {
        // 红色虚线：越界指令 U_ref*
        Viz.draw.vector(ctx, cx, cy, cmdX, cmdY, {
          palette: P, color: P.danger, width: 2.2, head: 8.5, dash: [4, 3], glow: false,
          label: 'U_cmd', labelOffset: 13, labelSize: 10.5
        });
        // 实心亮箭头：投影削顶回六边形边的实际输出 U_out
        Viz.draw.vector(ctx, cx, cy, p2x, p2y, {
          palette: P, color: P.warn, width: 3.3, head: 10, originDot: true,
          label: 'U_out', labelBg: true, labelOffset: 13, labelSize: 10.5
        });
        // 削顶投影点
        ctx.fillStyle = P.warn;
        ctx.beginPath(); ctx.arc(p2x, p2y, 4.2, 0, TAU); ctx.fill();
      } else {
        Viz.draw.vector(ctx, cx, cy, cmdX, cmdY, {
          palette: P, color: P.text, width: 3.2, head: 10, originDot: true,
          label: 'U_ref', labelBg: true, labelOffset: 14, labelSize: 11
        });
      }

      Viz.draw.badge(ctx, 10, 16, `扇区 ${r.s}`, P.hudBg, {
        palette: P, align: 'left', textColor: P.accent, border: P.hudBorder, fontSize: 10.5, radius: 6
      });
      Viz.draw.badge(ctx, w - 10, 16, r.over ? '⚠ 过调制削顶' : (overLinear ? '边角进入过调制' : '线性区'), P.hudBg, {
        palette: P, align: 'right', textColor: r.over ? P.danger : (overLinear ? P.warn : P.good),
        border: P.hudBorder, fontSize: 10.5, radius: 6
      });
      Viz.text(ctx, '绿圆=Udc/√3(SVPWM) · 红圆=2Udc/3(方波)', cx, h - 13, {
        palette: P, color: P.muted, size: 10, align: 'center'
      });
    }

    /* ---------- 右：马鞍波 + 零序三次谐波 v_mid + 角度刻度 ---------- */
    {
      const { ctx, w, h } = duty;
      const P = beginCanvasFrame(ctx, w, h, true);
      const rect = { x: 40, y: 32, w: w - 54, h: h - 72 };
      const colors = [P.a, P.b, P.c];

      const clamp01 = v => Math.max(0, Math.min(1, v));
      const svDuty = (ang, ph) => {
        const a0 = m * Math.cos(ang), b0 = m * Math.cos(ang - TAU / 3), c0 = m * Math.cos(ang + TAU / 3);
        const arr = [a0, b0, c0];
        const vmid = (Math.max(a0, b0, c0) + Math.min(a0, b0, c0)) * 0.5;
        return clamp01((arr[ph] - vmid + 1) * 0.5);
      };
      const vcmWave = (ang) => {
        const a0 = m * Math.cos(ang), b0 = m * Math.cos(ang - TAU / 3), c0 = m * Math.cos(ang + TAU / 3);
        const vmid = (Math.max(a0, b0, c0) + Math.min(a0, b0, c0)) * 0.5;
        return 0.5 - vmid * 0.5;
      };

      const channels = [
        { label: 'Ta', color: colors[0], width: 2.2, fn: (tn) => svDuty(tn * TAU, 0) },
        { label: 'Tb', color: colors[1], width: 2.2, fn: (tn) => svDuty(tn * TAU, 1) },
        { label: 'Tc', color: colors[2], width: 2.2, fn: (tn) => svDuty(tn * TAU, 2) },
        { label: 'v_cm(3次)', color: P.warn, width: 1.6, dash: [5, 3], fn: (tn) => vcmWave(tn * TAU) }
      ];

      if (showSpwm) {
        for (let ph = 0; ph < 3; ph++) {
          channels.push({
            color: colors[ph], width: 1.3, dash: [3, 3], alpha: 0.65,
            fn: (tn) => (m * 0.5) * Math.cos(tn * TAU - ph * TAU / 3) + 0.5
          });
        }
      }

      Viz.draw.scope(ctx, rect, {
        palette: P,
        title: showSpwm ? 'SVPWM 马鞍波 (实线) vs SPWM 正弦 (虚线)' : '三相占空比马鞍波 & 零序共模',
        xMin: 0, xMax: 360, xUnit: '°',
        yMin: -0.08, yMax: 1.08,
        grid: { xSteps: 4, ySteps: 4, subDiv: 2, yDigits: 1 },
        refLines: [
          { y: 1.0, color: P.danger, dash: [3, 3], label: '1.0 轨' },
          { y: 0.0, color: P.danger, dash: [3, 3] }
        ],
        cursor: deg / 360,
        channels
      });

      const dNow = [svDuty(th, 0), svDuty(th, 1), svDuty(th, 2)];
      Viz.draw.badge(ctx, w * 0.5, h - 13,
        `D=(${dNow.map(v => v.toFixed(2)).join(', ')})  v_cm=${vcmWave(th).toFixed(2)}  ${m > 1.0 && showSpwm ? 'SPWM 已越界削顶!' : ''}`,
        P.hudBg, { palette: P, textColor: r.over ? P.danger : P.text, border: P.hudBorder, mono: true, fontSize: 10.5, radius: 6 });
    }

    const pct = (m / 1.1547 * 100).toFixed(0);
    if (readout) {
      readout.textContent = `m=${m.toFixed(3)} → |U_cmd|=${(m / 2).toFixed(3)} Udc (${pct}% SVPWM 上限)  θ=${deg.toFixed(0)}°  扇区 ${r.s}${r.over ? '  ⚠ 实际输出已沿六边形削顶' : ''}`;
    }
  }

  const loop = Viz.createLoop(['cv-sv-hex', 'cv-sv-duty'], {
    playing: false,
    playBtn: 'btn-sv-play',
    onFrame(dt) {
      if (dt > 0) tDeg = (tDeg + 46 * dt) % 360;
      render();
    },
    onReset() {
      tDeg = 22; showSpwm = false;
      if (modSlider) modSlider.value = '80';
      if (spwmBtn) { spwmBtn.classList.remove('active'); spwmBtn.textContent = '对比：叠加 SPWM 正弦波'; }
      if (presetCtrl) presetCtrl.clearActive();
    }
  });

  if (spwmBtn) {
    spwmBtn.addEventListener('click', () => {
      showSpwm = !showSpwm;
      spwmBtn.classList.toggle('active', showSpwm);
      spwmBtn.textContent = showSpwm ? '✓ 已叠加 SPWM 正弦波' : '对比：叠加 SPWM 正弦波';
      loop.markDirty();
    });
  }
  if (modSlider) modSlider.addEventListener('input', () => { if (presetCtrl) presetCtrl.clearActive(); loop.markDirty(); });

  if (controls) addResetButton(controls, () => loop.reset());
  const presetCtrl = controls ? addPresetBar(controls, '调制工况', [
    { key: 'spwm', label: 'SPWM 上限 m=1.00' },
    { key: 'svmax', label: 'SVPWM 满调制 m=1.155' },
    { key: 'over', label: '过调制削顶 m=1.22' }
  ], (key) => {
    if (key === 'spwm') {
      if (modSlider) modSlider.value = '100';
      showSpwm = true;
      if (spwmBtn) { spwmBtn.classList.add('active'); spwmBtn.textContent = '✓ 已叠加 SPWM 正弦波'; }
    } else if (key === 'svmax') {
      if (modSlider) modSlider.value = '115.5';
    } else if (key === 'over') {
      if (modSlider) modSlider.value = '122';
      tDeg = 30;
    }
    loop.markDirty();
  }) : null;
});

/* ============================================================
   图 4-6：母线全景动画（修复 PCOL 颜色快照 Bug + 12V/24V/48V 切换 + m≤1.18 过调制）
   ============================================================ */
window.deferLesson('cv-24v', function bus24VViz() {
  const cv = setupCanvas('cv-24v');
  if (!cv) return;
  const { ctx, w, h } = cv;
  const block = document.getElementById('viz-24v');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const modSlider = document.getElementById('mv-mod');
  const modVal = document.getElementById('mv-mod-val');
  const spdSlider = document.getElementById('mv-spd');
  const spdVal = document.getElementById('mv-spd-val');
  const origBtn = document.getElementById('btn-24v-orig');
  const readout = document.getElementById('mv-readout');

  // 扩展调制度滑块上限至 118%，用于演示过调制母线轨削顶
  if (modSlider) modSlider.max = '118';

  let tDeg = 20;
  let showOrig = true;
  let udc = 24; // 12 | 24 | 48

  const px0 = 60, px1 = w - 18;
  const xOf = f => px0 + f * (px1 - px0);

  function render() {
    // 关键修复：每帧实时获取最新语义色板，彻底消除主题切换后三相曲线不更新的 Bug！
    const P = beginCanvasFrame(ctx, w, h, true);
    const PCOL = [P.a, P.b, P.c];

    const m = modSlider ? +modSlider.value / 100 : 0.80;
    const spd = spdSlider ? +spdSlider.value : 4;
    if (modVal) modVal.textContent = m.toFixed(2);
    if (spdVal) spdVal.textContent = String(spd);

    const HALF = udc * 0.5;
    const PHMAX = udc / SV_SQRT3;
    const th = tDeg * Math.PI / 180;
    const A = m * PHMAX;
    const isOver = m > 1.0 + 1e-4;

    const panels = {
      term: { top: 26, bot: 312, vmin: -udc * 0.14, vmax: udc * 1.14 },
      ph:   { top: 354, bot: 498, vmin: -PHMAX * 1.22, vmax: PHMAX * 1.22 },
      duty: { top: 534, bot: 628, vmin: -0.08, vmax: 1.08 }
    };
    const yOf = (pan, v) => pan.bot - (v - pan.vmin) / (pan.vmax - pan.vmin) * (pan.bot - pan.top);

    function hline(pan, v, color, width = 1, dash = null) {
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = width;
      if (dash) ctx.setLineDash(dash);
      const y = Math.round(yOf(pan, v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(px0, y); ctx.lineTo(px1, y); ctx.stroke();
      ctx.restore();
    }
    function drawArr(arr, pan, color, width = 2, dash = null, al = 1) {
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = al;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i < arr.length; i++) {
        const x = xOf(i / (arr.length - 1)), y = yOf(pan, arr[i]);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    const N = 300;
    const orig = [[], [], []], shift = [[], [], []], phV = [[], [], []], phIdeal = [[], [], []], dut = [[], [], []];
    const kArr = [], nArr = [];
    for (let i = 0; i <= N; i++) {
      const ang = th + (i / N) * TAU;
      const v = [0, 1, 2].map(ph => A * Math.cos(ang - ph * TAU / 3));
      const vmax = Math.max(v[0], v[1], v[2]), vmin = Math.min(v[0], v[1], v[2]);
      const k = -(vmax + vmin) * 0.5;
      // 物理母线削顶 [0, Udc]
      const tRaw = [0, 1, 2].map(ph => HALF + v[ph] + k);
      const tClamped = tRaw.map(val => Viz.clamp(val, 0, udc));
      const nActual = (tClamped[0] + tClamped[1] + tClamped[2]) / 3;
      for (let ph = 0; ph < 3; ph++) {
        orig[ph].push(HALF + v[ph]);
        shift[ph].push(tClamped[ph]);
        phIdeal[ph].push(v[ph]);
        phV[ph].push(tClamped[ph] - nActual); // 削顶后的真实相电压（出现平顶畸变）
        dut[ph].push(tClamped[ph] / udc);
      }
      kArr.push(nActual - HALF);
      nArr.push(nActual);
    }
    const kNow = kArr[0];

    /* ---- ① 端电压面板 ---- */
    const pT = panels.term;
    Viz.draw.grid(ctx, { x: px0, y: pT.top, w: px1 - px0, h: pT.bot - pT.top }, {
      palette: P, xSteps: 4, ySteps: 4, subDiv: 2, fill: true, showTicks: false
    });
    // 超出母线轨的禁止阴影区
    ctx.fillStyle = vAlpha(P.danger, isOver ? 0.14 : 0.06);
    ctx.fillRect(px0, pT.top, px1 - px0, yOf(pT, udc) - pT.top);
    ctx.fillRect(px0, yOf(pT, 0), px1 - px0, pT.bot - yOf(pT, 0));

    hline(pT, udc, P.danger, 1.3);
    Viz.text(ctx, `${udc}V (V+)`, px0 - 6, yOf(pT, udc), { palette: P, color: P.danger, size: 10.5, mono: true, align: 'right' });
    hline(pT, 0, P.muted, 1.3);
    Viz.text(ctx, '0V (V−)', px0 - 6, yOf(pT, 0), { palette: P, color: P.muted, size: 10.5, mono: true, align: 'right' });
    hline(pT, HALF, P.grid, 1.1, [4, 4]);
    Viz.text(ctx, `${HALF}V`, px0 - 6, yOf(pT, HALF), { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });

    if (showOrig) for (let ph = 0; ph < 3; ph++) drawArr(orig[ph], pT, PCOL[ph], 1.3, [5, 4], 0.55);
    for (let ph = 0; ph < 3; ph++) drawArr(shift[ph], pT, PCOL[ph], 2.2);
    drawArr(nArr, pT, P.warn, 2.6);

    Viz.text(ctx, `① ${udc}V 端电压视角（实线 = 平移 k 塞入 0~${udc}V${isOver ? ' · ⚠ 已触轨削顶' : ''}）`, px0 + 6, pT.top - 11, {
      palette: P, color: isOver ? P.danger : P.text, size: 12, bold: true
    });
    Viz.text(ctx, `浮动中点 n = ${HALF}V + k`, px1 - 6, yOf(pT, nArr[N]) - 12, {
      palette: P, color: P.warn, size: 11, bold: true, align: 'right'
    });
    const yA = yOf(pT, HALF), yB = yOf(pT, HALF + kNow);
    ctx.strokeStyle = P.warn; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px0 + 4, yA); ctx.lineTo(px0 + 4, yB); ctx.stroke();
    Viz.draw.badge(ctx, px0 + 12, (yA + yB) * 0.5, `k=${Viz.fmt(kNow, 2, true)}V`, P.hudBg, {
      palette: P, align: 'left', textColor: P.warn, border: P.hudBorder, mono: true, fontSize: 10.5, radius: 5
    });

    /* ---- ② 相电压面板 ---- */
    const pP = panels.ph;
    Viz.draw.grid(ctx, { x: px0, y: pP.top, w: px1 - px0, h: pP.bot - pP.top }, {
      palette: P, xSteps: 4, ySteps: 4, subDiv: 2, fill: true, showTicks: false
    });
    hline(pP, 0, vAlpha(P.text, 0.35), 1.1);
    hline(pP, PHMAX, P.accent, 1.1, [4, 4]);
    hline(pP, -PHMAX, P.accent, 1.1, [4, 4]);
    Viz.text(ctx, `+${PHMAX.toFixed(1)}V`, px0 - 6, yOf(pP, PHMAX), { palette: P, color: P.accent, size: 9.5, mono: true, align: 'right' });
    Viz.text(ctx, `-${PHMAX.toFixed(1)}V`, px0 - 6, yOf(pP, -PHMAX), { palette: P, color: P.accent, size: 9.5, mono: true, align: 'right' });

    if (isOver) {
      for (let ph = 0; ph < 3; ph++) drawArr(phIdeal[ph], pP, PCOL[ph], 1.1, [3, 3], 0.4);
    }
    for (let ph = 0; ph < 3; ph++) drawArr(phV[ph], pP, PCOL[ph], 2.1);
    Viz.text(ctx, isOver
      ? `② 相电压 = 端电压 − 中点 · ⚠ 过调制削顶畸变（虚线 = 理想正弦）`
      : `② 相电压 = 端电压 − 浮动中点 → k 被完全抵消，纯正弦（上限 ±${PHMAX.toFixed(2)}V）`,
      px0 + 6, pP.top - 11, { palette: P, color: isOver ? P.warn : P.text, size: 12, bold: true });

    /* ---- ③ 占空比面板 ---- */
    const pD = panels.duty;
    Viz.draw.grid(ctx, { x: px0, y: pD.top, w: px1 - px0, h: pD.bot - pD.top }, {
      palette: P, xSteps: 4, ySteps: 2, subDiv: 2, fill: true, showTicks: false
    });
    hline(pD, 1, P.danger, 1); hline(pD, 0, P.muted, 1); hline(pD, 0.5, P.grid, 1, [4, 4]);
    Viz.text(ctx, '1.0', px0 - 6, yOf(pD, 1), { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });
    Viz.text(ctx, '0.5', px0 - 6, yOf(pD, 0.5), { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });
    Viz.text(ctx, '0.0', px0 - 6, yOf(pD, 0), { palette: P, color: P.muted, size: 10, mono: true, align: 'right' });

    const cmArr = nArr.map(nv => nv / udc);
    drawArr(cmArr, pD, P.text, 1.5, [5, 4], 0.78);
    for (let ph = 0; ph < 3; ph++) drawArr(dut[ph], pD, PCOL[ph], 2.1);
    Viz.text(ctx, `③ 占空比 = 端电压 / ${udc}V（马鞍波 · 虚线 = 共模 0.5 + k/${udc}）`, px0 + 6, pD.top - 11, {
      palette: P, color: P.text, size: 12, bold: true
    });

    /* ---- “现在”竖线 + 角度刻度 ---- */
    ctx.strokeStyle = vAlpha(P.text, 0.5); ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(px0, pT.top); ctx.lineTo(px0, pD.bot); ctx.stroke();
    ctx.setLineDash([]);
    Viz.text(ctx, '现在', px0, pD.bot + 14, { palette: P, color: P.accent, size: 10.5, bold: true, align: 'center' });
    [90, 180, 270, 360].forEach(d => {
      Viz.text(ctx, `+${d}°`, xOf(d / 360), pD.bot + 14, { palette: P, color: P.muted, size: 10, mono: true, align: 'center' });
    });

    const dNow = [dut[0][0], dut[1][0], dut[2][0]];
    if (readout) {
      readout.textContent = `Udc=${udc}V  θ=${Math.round(tDeg) % 360}°  m=${m.toFixed(2)} → A=${A.toFixed(2)}V  k=${Viz.fmt(kNow, 2, true)}V  n=${(HALF + kNow).toFixed(2)}V  D=(${dNow.map(d => d.toFixed(2)).join('/')})${isOver ? '  ⚠ 过调制削顶' : ''}`;
    }
  }

  const loop = Viz.createLoop('cv-24v', {
    playing: false,
    playBtn: 'btn-24v-play',
    onFrame(dt) {
      if (dt > 0) {
        const spd = spdSlider ? +spdSlider.value : 4;
        tDeg = (tDeg + spd * 24 * dt) % 360;
      }
      render();
    },
    onReset() {
      tDeg = 20; showOrig = true; udc = 24;
      if (modSlider) modSlider.value = '80';
      if (spdSlider) spdSlider.value = '4';
      if (origBtn) { origBtn.classList.add('active'); origBtn.textContent = '✓ 原始目标电压（虚线）'; }
      if (busBar) busBar.setActive('24');
      if (modBar) modBar.setActive('m80');
    }
  });

  if (origBtn) {
    origBtn.classList.add('active');
    origBtn.addEventListener('click', () => {
      showOrig = !showOrig;
      origBtn.classList.toggle('active', showOrig);
      origBtn.textContent = showOrig ? '✓ 原始目标电压（虚线）' : '显示原始目标电压';
      loop.markDirty();
    });
  }
  if (modSlider) modSlider.addEventListener('input', () => { if (modBar) modBar.clearActive(); loop.markDirty(); });
  if (spdSlider) spdSlider.addEventListener('input', () => loop.markDirty());

  if (controls) addResetButton(controls, () => loop.reset());
  const busBar = controls ? addPresetBar(controls, '母线电压 Udc', [
    { key: '12', label: '12 V' },
    { key: '24', label: '24 V (4310)' },
    { key: '48', label: '48 V' }
  ], (key) => {
    udc = +key;
    loop.markDirty();
  }, '24') : null;

  const modBar = controls ? addPresetBar(controls, '调制度预设', [
    { key: 'm80', label: '常规 m=0.80' },
    { key: 'm100', label: '满调制 m=1.00' },
    { key: 'm115', label: '过调制削顶 m=1.15' }
  ], (key) => {
    if (modSlider) modSlider.value = key === 'm80' ? '80' : (key === 'm100' ? '100' : '115');
    loop.markDirty();
  }, 'm80') : null;
});

/* ============================================================
   图 5-1：FOC 控制框图 → 升级为「一个控制周期 8 步信号流交互动画」
   ============================================================ */
window.deferLesson('cv-block-diagram', function blockDiagram() {
  const cv = setupCanvas('cv-block-diagram');
  if (!cv) return;
  const { ctx, w, h } = cv;
  const block = cv.cv.closest('.viz-block');

  // 8 步控制周期元数据（20 kHz / 50 µs 预算）
  const STEPS = [
    {
      idx: 1, short: '① ADC', title: '步骤 1/8 · ADC 注入同步采样',
      us: 2.2, formula: 'i_c = −(i_a + i_b)   [TIM1 CH4 硬件触发双 ADC 注入采样]',
      boxes: ['pmsm'], wires: ['iaib']
    },
    {
      idx: 2, short: '② Clarke', title: '步骤 2/8 · Clarke 变换 (abc → αβ)',
      us: 0.8, formula: 'i_α = i_a,   i_β = (i_a + 2·i_b) / √3',
      boxes: ['clarke'], wires: ['cl_pk']
    },
    {
      idx: 3, short: '③ Park', title: '步骤 3/8 · Park 变换 (αβ → dq)',
      us: 1.5, formula: 'i_d = i_α cosθ_e + i_β sinθ_e,   i_q = −i_α sinθ_e + i_β cosθ_e',
      boxes: ['park'], wires: ['pk_s2', 'th_pk']
    },
    {
      idx: 4, short: '④ 双环 PI', title: '步骤 4/8 · 速度环 + 电流环 PI & 前馈解耦',
      us: 3.6, formula: 'i_q* = PI_ω(ω*−ω);   u_d = PI_d − ω_e L_q i_q,   u_q = PI_q + ω_e(L_d i_d + ψ_f)',
      boxes: ['s1', 'spdpi', 's2', 'curpi'], wires: ['ref_s1', 's1_sp', 'sp_s2', 's2_cp', 'cp_ipk']
    },
    {
      idx: 5, short: '⑤ 反Park', title: '步骤 5/8 · 反 Park 变换 (dq → αβ)',
      us: 1.4, formula: 'u_α = u_d cosθ_e − u_q sinθ_e,   u_β = u_d sinθ_e + u_q cosθ_e',
      boxes: ['ipark'], wires: ['ipk_sv', 'th_ipk']
    },
    {
      idx: 6, short: '⑥ SVPWM', title: '步骤 6/8 · SVPWM 零序注入调制',
      us: 2.4, formula: 'D_x = (v_x − v_mid)/U_dc + 0.5   → 写入 TIM1 CCR1/2/3',
      boxes: ['svpwm'], wires: ['sv_pm']
    },
    {
      idx: 7, short: '⑦ 逆变+电机', title: '步骤 7/8 · 三相逆变桥 + PMSM 产生转矩',
      us: 36.0, formula: 'T_e = 1.5·p·ψ_f·i_q,   J·dω/dt = T_e − T_L − B·ω   [50 µs PWM 作用]',
      boxes: ['pmsm'], wires: ['pm_out', 'pm_enc']
    },
    {
      idx: 8, short: '⑧ 编码器反馈', title: '步骤 8/8 · 编码器/观测器更新 θ_e 与 ω',
      us: 2.1, formula: 'θ_e = p·(θ_m − θ_off),   ω = dθ_m/dt (或 SMO+PLL 观测)',
      boxes: ['enc'], wires: ['th_top', 'w_fb']
    }
  ];

  // 动态创建 .viz-controls 工具条
  let controls = block ? block.querySelector('.viz-controls') : null;
  if (block && !controls) {
    controls = uiEl('div', { class: 'viz-controls' });
    const caption = block.querySelector('.viz-caption');
    if (caption) block.insertBefore(controls, caption);
    else block.appendChild(controls);
  }
  const playBtn = controls ? uiEl('button', { type: 'button', class: 'btn', id: 'btn-bd-play', text: '▶ 播放周期' }) : null;
  const stepBtn = controls ? uiEl('button', { type: 'button', class: 'btn btn-ghost', text: '⏭ 下一步' }) : null;
  const readout = controls ? uiEl('span', { class: 'readout', id: 'bd-readout' }) : null;
  if (controls) {
    controls.appendChild(playBtn);
    controls.appendChild(stepBtn);
    controls.appendChild(readout);
  }

  let stepIdx = 0;   // 0..7
  let phase = 0.55;  // 0..1 粒子在当前步连线上的位置

  function drawAnimatedWire(pts, col, active, dashed, P) {
    ctx.save();
    ctx.strokeStyle = active ? col : vAlpha(col, 0.45);
    ctx.lineWidth = active ? 2.6 : 1.6;
    if (dashed) ctx.setLineDash([5, 4]);
    if (active && Viz.isDark()) {
      ctx.shadowColor = vAlpha(col, 0.55);
      ctx.shadowBlur = 8;
    }
    ctx.beginPath();
    pts.forEach((p, i) => i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    // 末端箭头
    const n = pts.length;
    if (n >= 2) {
      const a = pts[n - 2], b = pts[n - 1];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const hd = active ? 8 : 6.5;
      ctx.fillStyle = active ? col : vAlpha(col, 0.55);
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] - hd * Math.cos(ang - 0.45), b[1] - hd * Math.sin(ang - 0.45));
      ctx.lineTo(b[0] - hd * Math.cos(ang + 0.45), b[1] - hd * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill();
    }

    // 激活态发光流动粒子
    if (active) {
      const total = pathLen(pts);
      for (let k = 0; k < 2; k++) {
        const u = (phase + k * 0.5) % 1;
        const pt = pathPoint(pts, u * total);
        ctx.fillStyle = vAlpha(col, 0.32);
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 7.5, 0, TAU); ctx.fill();
        ctx.fillStyle = P.text;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 3.2, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  function render() {
    const P = beginCanvasFrame(ctx, w, h, true);
    const st = STEPS[stepIdx];
    const hasBox = k => st.boxes.indexOf(k) >= 0;
    const hasWire = k => st.wires.indexOf(k) >= 0;

    const my = 86, bh = 44, by = my - bh / 2;
    const fy = 218, fh = 42, ftop = fy - fh / 2;
    const spdCol = P.warn, curCol = P.accent, plantCol = P.a, fbCol = P.fb;

    Viz.text(ctx, '外环：速度环', 142, 22, { palette: P, color: spdCol, size: 12, bold: true, align: 'center' });
    Viz.text(ctx, '内环：电流环 (dq 解耦 · 20 kHz ISR)', 430, 22, { palette: P, color: curCol, size: 12, bold: true, align: 'center' });

    function drawBox(id, x, y, bw, h0, txt, col, sub) {
      const active = hasBox(id);
      ctx.save();
      if (active) {
        ctx.shadowColor = vAlpha(col, Viz.isDark() ? 0.55 : 0.28);
        ctx.shadowBlur = 14;
      }
      Viz.roundRectPath(ctx, x, y, bw, h0, 8);
      ctx.fillStyle = active ? vAlpha(col, Viz.isDark() ? 0.24 : 0.16) : P.boxFill;
      ctx.fill();
      ctx.lineWidth = active ? 2.6 : 1.6;
      ctx.strokeStyle = active ? col : vAlpha(col, 0.65);
      ctx.stroke();
      ctx.shadowBlur = 0;
      Viz.text(ctx, txt, x + bw / 2, y + h0 / 2 - (sub ? 7 : 0), { palette: P, color: active ? P.text : col, size: 13, bold: true, align: 'center' });
      if (sub) Viz.text(ctx, sub, x + bw / 2, y + h0 / 2 + 11, { palette: P, color: P.muted, size: 10, align: 'center' });
      ctx.restore();
    }

    function drawSum(id, x, y, col) {
      const active = hasBox(id);
      ctx.save();
      ctx.fillStyle = active ? vAlpha(col, 0.25) : P.boxFill;
      ctx.strokeStyle = col; ctx.lineWidth = active ? 2.4 : 1.7;
      ctx.beginPath(); ctx.arc(x, y, 12, 0, TAU); ctx.fill(); ctx.stroke();
      Viz.text(ctx, 'Σ', x, y + 0.5, { palette: P, color: active ? P.text : col, size: 13, bold: true, align: 'center' });
      ctx.restore();
    }

    // 1. 连线（先画线，再盖模块框）
    drawAnimatedWire([[26, my], [62, my]], spdCol, hasWire('ref_s1'), false, P);
    drawAnimatedWire([[86, my], [98, my]], spdCol, hasWire('s1_sp'), false, P);
    drawAnimatedWire([[190, my], [224, my]], spdCol, hasWire('sp_s2'), false, P);
    drawAnimatedWire([[248, my], [260, my]], curCol, hasWire('s2_cp'), false, P);
    drawAnimatedWire([[352, my], [396, my]], curCol, hasWire('cp_ipk'), false, P);
    drawAnimatedWire([[488, my], [532, my]], curCol, hasWire('ipk_sv'), false, P);
    drawAnimatedWire([[624, my], [668, my]], curCol, hasWire('sv_pm'), false, P);
    drawAnimatedWire([[760, my], [826, my]], plantCol, hasWire('pm_out'), false, P);

    // 反馈连线
    drawAnimatedWire([[686, by + bh], [686, 266], [442, 266], [442, ftop + fh]], fbCol, hasWire('iaib'), false, P);
    drawAnimatedWire([[738, by + bh], [738, ftop]], fbCol, hasWire('pm_enc'), false, P);
    drawAnimatedWire([[488, fy], [532, fy]], curCol, hasWire('cl_pk'), false, P);
    drawAnimatedWire([[578, ftop], [578, 148], [236, 148], [236, my + 12]], curCol, hasWire('pk_s2'), false, P);
    drawAnimatedWire([[836, fy], [872, fy], [872, 36], [442, 36], [442, by]], P.cyan, hasWire('th_top') || hasWire('th_ipk'), true, P);
    drawAnimatedWire([[654, 36], [654, fy], [624, fy]], P.cyan, hasWire('th_top') || hasWire('th_pk'), true, P);
    drawAnimatedWire([[763, ftop + fh], [763, 278], [74, 278], [74, my + 12]], spdCol, hasWire('w_fb'), false, P);

    // 节点圆点
    ctx.fillStyle = P.cyan; ctx.beginPath(); ctx.arc(654, 36, 3.2, 0, TAU); ctx.fill();

    // 2. 前向模块与反馈模块
    drawSum('s1', 74, my, spdCol);
    drawBox('spdpi', 98, by, 92, bh, '速度 PI', spdCol, '外环');
    drawSum('s2', 236, my, curCol);
    drawBox('curpi', 260, by, 92, bh, '电流 PI', curCol, 'id / iq 双环');
    drawBox('ipark', 396, by, 92, bh, '反 Park', curCol, 'dq → αβ');
    drawBox('svpwm', 532, by, 92, bh, 'SVPWM', curCol, '逆变器驱动');
    drawBox('pmsm', 668, by, 92, bh, 'PMSM', plantCol, '逆变桥 + 电机');

    drawBox('clarke', 396, ftop, 92, fh, 'Clarke', curCol, 'abc → αβ');
    drawBox('park', 532, ftop, 92, fh, 'Park', curCol, 'αβ → dq');
    drawBox('enc', 690, ftop, 146, fh, '编码器 / 观测器', spdCol, 'θ_e, ω');

    // 信号标签
    Viz.text(ctx, 'ω*', 42, my - 15, { palette: P, color: spdCol, size: 11, bold: true, align: 'center' });
    Viz.text(ctx, 'i_q*', 207, my - 15, { palette: P, color: spdCol, size: 11, bold: true, align: 'center' });
    Viz.text(ctx, 'u_d,u_q', 374, my - 15, { palette: P, color: curCol, size: 10.5, align: 'center' });
    Viz.text(ctx, 'u_α,u_β', 510, my - 15, { palette: P, color: curCol, size: 10.5, align: 'center' });
    Viz.text(ctx, 'PWM', 646, my - 15, { palette: P, color: curCol, size: 10.5, align: 'center' });
    Viz.text(ctx, '转速 ω', 810, my + 16, { palette: P, color: P.muted, size: 10.5, align: 'center' });
    Viz.text(ctx, 'i_a, i_b (ADC)', 564, 258, { palette: P, color: P.muted, size: 10.5, align: 'center' });
    Viz.text(ctx, 'θ_m', 754, 152, { palette: P, color: P.muted, size: 10.5, align: 'left' });
    Viz.text(ctx, 'i_d, i_q 反馈', 404, 140, { palette: P, color: curCol, size: 10.5, align: 'center' });
    Viz.text(ctx, 'θ_e (电角度)', 768, 28, { palette: P, color: P.cyan, size: 10.5, bold: true, align: 'center' });
    Viz.text(ctx, 'ω 速度反馈', 210, 270, { palette: P, color: spdCol, size: 10.5, align: 'center' });

    // 求和点 +/-
    Viz.text(ctx, '+', 57, my - 12, { palette: P, color: spdCol, size: 11.5, bold: true, align: 'center' });
    Viz.text(ctx, '−', 86, my + 14, { palette: P, color: spdCol, size: 12, bold: true, align: 'center' });
    Viz.text(ctx, '+', 219, my - 12, { palette: P, color: curCol, size: 11.5, bold: true, align: 'center' });
    Viz.text(ctx, '−', 248, my + 14, { palette: P, color: curCol, size: 12, bold: true, align: 'center' });

    /* ---------- 底部 20 kHz 控制周期 HUD 遥测条 ---------- */
    const hudY = 294, hudH = 58;
    Viz.roundRectPath(ctx, 14, hudY, w - 28, hudH, 10);
    ctx.fillStyle = P.hudBg; ctx.fill();
    ctx.strokeStyle = P.hudBorder; ctx.lineWidth = 1; ctx.stroke();

    Viz.draw.badge(ctx, 26, hudY + 18, st.title, P.accent, { palette: P, align: 'left', fontSize: 11, radius: 6 });
    Viz.text(ctx, st.formula, 26, hudY + 42, { palette: P, color: P.text, size: 11.5, mono: true });

    // 右侧 50 µs 周期耗时进度条
    const barX = w - 236, barY = hudY + 34, barW = 208, barH = 12;
    const isrUs = 14.0;
    Viz.text(ctx, `20kHz (50µs) 耗时: 本步 ${st.idx === 7 ? 'PWM作用' : st.us.toFixed(1) + 'µs'} · ISR合计 ${isrUs}µs`, barX + barW, hudY + 18, {
      palette: P, color: P.muted, size: 10, mono: true, align: 'right'
    });
    Viz.roundRectPath(ctx, barX, barY, barW, barH, 4);
    ctx.fillStyle = P.boxFill; ctx.fill();
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1; ctx.stroke();

    let accUs = 0;
    for (let i = 0; i < STEPS.length; i++) {
      const du = STEPS[i].us;
      const sx = barX + (accUs / 50) * barW;
      const sw = (du / 50) * barW;
      const active = i === stepIdx;
      ctx.fillStyle = active ? P.warn : (i === 6 ? vAlpha(P.muted, 0.25) : vAlpha(P.accent, 0.55));
      ctx.fillRect(sx + 0.5, barY + 1, Math.max(1, sw - 1), barH - 2);
      accUs += du;
    }

    if (readout) {
      readout.textContent = `${st.title} | 典型耗时 ${st.idx === 7 ? 'PWM 50 µs 周期' : st.us.toFixed(1) + ' µs'}`;
    }
  }

  const loop = Viz.createLoop('cv-block-diagram', {
    playing: false,
    onFrame(dt) {
      if (dt > 0) {
        phase += dt * 0.95;
        if (phase >= 1) {
          phase -= 1;
          stepIdx = (stepIdx + 1) % STEPS.length;
          if (stepBar) stepBar.setActive(String(stepIdx));
        }
      }
      render();
    },
    onReset() {
      stepIdx = 0; phase = 0.55;
      loop.setPlaying(false);
      if (stepBar) stepBar.setActive('0');
    }
  });

  if (playBtn) {
    const syncBtn = () => {
      playBtn.textContent = loop.playing ? '⏸ 暂停周期' : '▶ 播放周期';
      playBtn.classList.toggle('active', loop.playing);
    };
    playBtn.addEventListener('click', () => loop.togglePlay());
    loop.onUpdate(syncBtn);
  }
  if (stepBtn) {
    stepBtn.addEventListener('click', () => {
      loop.setPlaying(false);
      stepIdx = (stepIdx + 1) % STEPS.length;
      phase = 0.55;
      if (stepBar) stepBar.setActive(String(stepIdx));
      loop.markDirty();
    });
  }
  if (controls) addResetButton(controls, () => loop.reset());
  const stepBar = controls ? addPresetBar(controls, '周期步进', STEPS.map((s, i) => ({
    key: String(i), label: s.short
  })), (key) => {
    loop.setPlaying(false);
    stepIdx = +key;
    phase = 0.55;
    loop.markDirty();
  }, '0') : null;
});

/* ============================================================
   图 5-2：双闭环阶跃响应仿真（三通道高精示波器 + 真实 4310 dq 物理模型）
   - 修复原版从未绘制 i_d 的 Bug
   - 上：ω_ref vs ω；中：i_q & i_d；下：u_q & |u_dq| vs Udc/√3 限幅线
   - 支持：负载突加扰动 / 前馈解耦 / 抗积分饱和 / 四大工况预设 + 悬停探针
   ============================================================ */
window.deferLesson('cv-loop', function closedLoop() {
  const cv = setupCanvas('cv-loop');
  if (!cv) return;
  const { ctx, w, h } = cv;
  const block = document.getElementById('viz-closed-loop');
  const controls = block ? block.querySelector('.viz-controls') : null;
  const runBtn = document.getElementById('btn-loop-run');
  const kpSlider = document.getElementById('lp-kp');
  const kiSlider = document.getElementById('lp-ki');
  const readout = document.getElementById('lp-readout');

  // 允许 Ki=0 演示「纯 P 有静差」
  if (kiSlider) kiSlider.min = '0';

  // 4310 24V 电机真实物理参数（与第 6 章口径一致）
  const MOT = {
    Udc: 24.0,
    Umax: 24.0 / SV_SQRT3, // 13.856 V
    p: 14,
    Rs: 5.35,
    Ld: 0.00532,
    Lq: 0.00532,
    psi: 0.01033,          // Kt = 1.5 * 14 * 0.01033 = 0.217 N·m/A
    J: 0.00045,
    B: 0.0004,
    Imax: 2.4
  };
  MOT.Kt = 1.5 * MOT.p * MOT.psi;

  let loadStepOn = false;
  let loadTorque = 0.16;   // N·m (t >= 0.42s)
  let decouplingOn = true;
  let antiWindupOn = true;
  let targetRpm = 350;
  let hoverX = null;
  let sim = null;

  function simulate() {
    const kpRaw = kpSlider ? +kpSlider.value : 10;
    const kiRaw = kiSlider ? +kiSlider.value : 30;
    const KpW = (kpRaw / 10) * 0.05;
    const KiW = (kiRaw / 10) * 0.22;

    // 内环电流 PI（极点配置 180 Hz 带宽）
    const wcI = TAU * 180;
    const KpI = wcI * MOT.Ld;
    const KiI = wcI * MOT.Rs;

    const dt = 0.0001; // 10 kHz 物理仿真步长
    const T = 0.80;
    const N = Math.round(T / dt);
    const tLoad = 0.42;
    const wRef = targetRpm * Math.PI / 30; // rad/s

    let wm = 0, id = 0, iq = 0;
    let intW = 0, intD = 0, intQ = 0;

    const out = { t: [], rpm: [], iq: [], id: [], uq: [], umag: [], wRefRpm: targetRpm, tLoad, satCount: 0 };
    const stride = 20; // 输出 400 个采样点

    for (let i = 0; i <= N; i++) {
      const t = i * dt;
      const we = MOT.p * wm;
      const errW = wRef - wm;

      // 速度环 PI
      const iqUnsat = KpW * errW + intW;
      const iqRef = Viz.clamp(iqUnsat, -MOT.Imax, MOT.Imax);
      if (antiWindupOn) {
        if ((iqUnsat === iqRef) || (errW * (iqRef - iqUnsat) > 0)) {
          intW += KiW * errW * dt;
          intW = Viz.clamp(intW, -MOT.Imax, MOT.Imax);
        }
      } else {
        intW += KiW * errW * dt;
        intW = Viz.clamp(intW, -MOT.Imax * 3.5, MOT.Imax * 3.5);
      }

      // 电流环 dq PI + 可选前馈解耦
      const errD = 0 - id;
      const errQ = iqRef - iq;
      const ffD = decouplingOn ? (-we * MOT.Lq * iq) : 0;
      const ffQ = decouplingOn ? (we * (MOT.Ld * id + MOT.psi)) : 0;

      let udCmd = KpI * errD + intD + ffD;
      let uqCmd = KpI * errQ + intQ + ffQ;

      // 电压圆限幅 |u_dq| <= Udc/√3
      const uMagCmd = Math.hypot(udCmd, uqCmd);
      let ud = udCmd, uq = uqCmd;
      const vSat = uMagCmd > MOT.Umax;
      if (vSat) {
        const sc = MOT.Umax / uMagCmd;
        ud *= sc; uq *= sc;
        out.satCount++;
      }

      if (antiWindupOn) {
        if (!vSat) {
          intD = Viz.clamp(intD + KiI * errD * dt, -MOT.Umax, MOT.Umax);
          intQ = Viz.clamp(intQ + KiI * errQ * dt, -MOT.Umax, MOT.Umax);
        } else {
          // 反计算抗饱和：防止电压饱和时积分器继续飙升
          intD = Viz.clamp(intD + (KiI * errD + 120 * (ud - udCmd)) * dt, -MOT.Umax, MOT.Umax);
          intQ = Viz.clamp(intQ + (KiI * errQ + 120 * (uq - uqCmd)) * dt, -MOT.Umax, MOT.Umax);
        }
      } else {
        intD = Viz.clamp(intD + KiI * errD * dt, -MOT.Umax * 3, MOT.Umax * 3);
        intQ = Viz.clamp(intQ + KiI * errQ * dt, -MOT.Umax * 3, MOT.Umax * 3);
      }

      if (i % stride === 0) {
        out.t.push(t);
        out.rpm.push(wm * 30 / Math.PI);
        out.iq.push(iq);
        out.id.push(id);
        out.uq.push(uq);
        out.umag.push(Math.hypot(ud, uq));
      }

      // 真实 PMSM dq 微分方程积分
      const did = (ud - MOT.Rs * id + we * MOT.Lq * iq) / MOT.Ld;
      const diq = (uq - MOT.Rs * iq - we * (MOT.Ld * id + MOT.psi)) / MOT.Lq;
      id += did * dt;
      iq += diq * dt;

      const TL = (loadStepOn && t >= tLoad) ? loadTorque : 0;
      const Te = MOT.Kt * iq;
      wm += ((Te - TL - MOT.B * wm) / MOT.J) * dt;
    }

    // 计算控制品质指标（基于负载扰动前 0..0.40s 段）
    const endIdx = out.t.findIndex(v => v >= (loadStepOn ? tLoad - 0.01 : T));
    const lim = endIdx > 0 ? endIdx : out.t.length - 1;
    let t10 = null, t90 = null, peak = 0;
    for (let i = 0; i <= lim; i++) {
      const r = out.rpm[i];
      if (r > peak) peak = r;
      if (t10 === null && r >= targetRpm * 0.1) t10 = out.t[i];
      if (t90 === null && r >= targetRpm * 0.9) t90 = out.t[i];
    }
    const trMs = (t10 !== null && t90 !== null) ? ((t90 - t10) * 1000) : null;
    const overshoot = Math.max(0, (peak - targetRpm) / targetRpm * 100);
    let tsMs = null;
    for (let i = lim; i >= 0; i--) {
      if (Math.abs(out.rpm[i] - targetRpm) > targetRpm * 0.02) {
        tsMs = i < lim ? out.t[i + 1] * 1000 : null;
        break;
      }
    }
    const essRpm = targetRpm - out.rpm[out.rpm.length - 1];
    out.metrics = { trMs, overshoot, tsMs, essRpm, peak, vSat: out.satCount > 25, kpRaw, kiRaw };
    sim = out;
  }

  function render() {
    if (!sim) simulate();
    const P = beginCanvasFrame(ctx, w, h, true);
    const M = sim.metrics;

    /* ---------- 顶部紧凑性能指标 HUD ---------- */
    const hudY = 5, hudH = 24;
    Viz.roundRectPath(ctx, 12, hudY, w - 24, hudH, 7);
    ctx.fillStyle = P.hudBg; ctx.fill();
    ctx.strokeStyle = P.hudBorder; ctx.lineWidth = 1; ctx.stroke();

    const chips = [
      { k: '上升时间 t_r', v: M.trMs != null ? `${M.trMs.toFixed(0)}ms` : '>400ms', col: P.accent },
      { k: '超调 σ%', v: `${M.overshoot.toFixed(1)}%`, col: M.overshoot > 15 ? P.danger : (M.overshoot > 5 ? P.warn : P.good) },
      { k: '调节时间 t_s', v: M.tsMs != null ? `${M.tsMs.toFixed(0)}ms` : '未稳定', col: P.cyan },
      { k: '稳态误差', v: `${Viz.fmt(M.essRpm, 1, true)}rpm`, col: Math.abs(M.essRpm) > 8 ? P.danger : P.good },
      { k: '电压限幅', v: M.vSat ? '⚠ 已触 13.86V 饱和' : '线性裕度充足', col: M.vSat ? P.danger : P.muted }
    ];
    let cxHud = 22;
    const stepW = (w - 44) / chips.length;
    chips.forEach((ch) => {
      Viz.text(ctx, ch.k + ': ', cxHud, hudY + hudH / 2, { palette: P, color: P.muted, size: 10.5 });
      const kw = ctx.measureText(ch.k + ': ').width;
      Viz.text(ctx, ch.v, cxHud + kw + 4, hudY + hudH / 2, { palette: P, color: ch.col, size: 10.5, bold: true, mono: true });
      cxHud += stepW;
    });

    const xL = 52, gw = w - xL - 18;
    const maxRpm = Math.max(480, Math.ceil(Math.max(sim.wRefRpm * 1.32, M.peak * 1.08) / 100) * 100);

    /* ---------- 通道 1：目标速度 vs 实际速度 ---------- */
    const r1 = { x: xL, y: 50, w: gw, h: 60 };
    Viz.draw.scope(ctx, r1, {
      palette: P,
      title: '① 机械转速 ω (rpm)',
      xMin: 0, xMax: 0.8,
      yMin: 0, yMax: maxRpm,
      grid: { xSteps: 8, ySteps: 2, subDiv: 1, yDigits: 0, showXTicks: false },
      refLines: [{ y: sim.wRefRpm, color: P.text, dash: [5, 4], label: `ω*=${sim.wRefRpm}rpm` }],
      channels: [
        { label: 'ω 实际', color: P.good, width: 2.3, data: sim.rpm }
      ]
    });

    /* ---------- 通道 2：i_q 转矩电流 & i_d 励磁电流 ---------- */
    const r2 = { x: xL, y: 128, w: gw, h: 62 };
    Viz.draw.scope(ctx, r2, {
      palette: P,
      title: '② dq 轴电流 i_q / i_d (A)',
      xMin: 0, xMax: 0.8,
      yMin: -1.0, yMax: 2.7,
      grid: { xSteps: 8, ySteps: 3, subDiv: 1, yDigits: 1, showXTicks: false },
      refLines: [{ y: MOT.Imax, color: P.warn, dash: [3, 3], label: 'I_max 2.4A' }],
      channels: [
        { label: 'i_q (转矩)', color: P.warn, width: 2.1, data: sim.iq },
        { label: 'i_d (目标 0)', color: P.beta, width: 2.1, data: sim.id }
      ]
    });

    /* ---------- 通道 3：u_q & |u_dq| 电压与 Udc/√3 限幅 ---------- */
    const r3 = { x: xL, y: 206, w: gw, h: 54 };
    Viz.draw.scope(ctx, r3, {
      palette: P,
      title: '③ q 轴电压 u_q & |u_dq| vs Udc/√3 (V)',
      xMin: 0, xMax: 0.8, xUnit: 's',
      yMin: 0, yMax: 16.5,
      grid: { xSteps: 8, ySteps: 2, subDiv: 1, xDigits: 1, yDigits: 0 },
      limitBands: [{ y0: MOT.Umax, y1: 16.5, color: P.danger, alpha: 0.14 }],
      refLines: [{ y: MOT.Umax, color: P.danger, dash: [4, 3], label: 'Udc/√3 = 13.86V' }],
      channels: [
        { label: '|u_dq|', color: P.purple, width: 1.7, dash: [4, 3], data: sim.umag },
        { label: 'u_q', color: P.cyan, width: 2.1, data: sim.uq }
      ]
    });

    // 负载突加竖线标注
    if (loadStepOn) {
      const lx = xL + (sim.tLoad / 0.8) * gw;
      ctx.save();
      ctx.strokeStyle = P.danger; ctx.lineWidth = 1.3; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(lx, r1.y); ctx.lineTo(lx, r3.y + r3.h); ctx.stroke();
      ctx.setLineDash([]);
      Viz.draw.badge(ctx, lx, r1.y + 11, `突加负载 ${loadTorque.toFixed(2)}N·m`, P.danger, { palette: P, fontSize: 9.5, radius: 4 });
      ctx.restore();
    }

    // 悬停十字准星探针
    if (hoverX !== null && hoverX >= xL && hoverX <= xL + gw) {
      const frac = Viz.clamp((hoverX - xL) / gw, 0, 1);
      const idx = Math.min(sim.t.length - 1, Math.round(frac * (sim.t.length - 1)));
      const sx = xL + frac * gw;
      ctx.save();
      ctx.strokeStyle = vAlpha(P.accent, 0.7); ctx.lineWidth = 1.1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(sx, r1.y); ctx.lineTo(sx, r3.y + r3.h); ctx.stroke();
      ctx.setLineDash([]);
      const tip = `t=${sim.t[idx].toFixed(2)}s  ω=${sim.rpm[idx].toFixed(0)}rpm  iq=${sim.iq[idx].toFixed(2)}A  id=${Viz.fmt(sim.id[idx], 2, true)}A  uq=${sim.uq[idx].toFixed(1)}V`;
      Viz.draw.badge(ctx, sx > w * 0.52 ? sx - 8 : sx + 8, r2.y + 12, tip, P.hudBg, {
        palette: P, align: sx > w * 0.52 ? 'right' : 'left', textColor: P.text, border: P.hudBorder, mono: true, fontSize: 10, radius: 5
      });
      ctx.restore();
    }

    if (readout) {
      readout.textContent = `Kp=${(M.kpRaw / 10).toFixed(1)} Ki=${(M.kiRaw / 10).toFixed(1)}  ω*=${targetRpm}rpm  σ=${M.overshoot.toFixed(1)}%  e_ss=${Viz.fmt(M.essRpm, 1, true)}rpm  ${decouplingOn ? '解耦ON' : '解耦OFF(看id波动)'}  ${antiWindupOn ? '抗饱和ON' : '抗饱和OFF'}`;
    }
  }

  const loop = Viz.createLoop('cv-loop', {
    playing: false,
    onFrame() { render(); }
  });

  function recompute() {
    simulate();
    loop.markDirty();
  }

  if (runBtn) runBtn.addEventListener('click', recompute);
  if (kpSlider) kpSlider.addEventListener('input', () => { if (presetCtrl) presetCtrl.clearActive(); recompute(); });
  if (kiSlider) kiSlider.addEventListener('input', () => { if (presetCtrl) presetCtrl.clearActive(); recompute(); });

  const loadBtn = controls ? addToggleButton(controls, '✓ 负载突加扰动', '负载突加扰动', false, v => {
    loadStepOn = v; loadTorque = 0.16;
    if (presetCtrl) presetCtrl.clearActive();
    recompute();
  }) : null;
  const decBtn = controls ? addToggleButton(controls, '✓ 前馈解耦', '前馈解耦 (关闭看 id 耦合)', true, v => {
    decouplingOn = v;
    if (presetCtrl) presetCtrl.clearActive();
    recompute();
  }) : null;
  const awBtn = controls ? addToggleButton(controls, '✓ 抗积分饱和', '抗积分饱和', true, v => {
    antiWindupOn = v;
    if (presetCtrl) presetCtrl.clearActive();
    recompute();
  }) : null;

  const presetCtrl = controls ? addPresetBar(controls, '典型整定预设', [
    { key: 'crit', label: '临界阻尼' },
    { key: 'osc', label: '过调振荡' },
    { key: 'purep', label: '纯 P 有静差' },
    { key: 'sat4310', label: '4310 满载电压饱和' }
  ], (key) => {
    if (key === 'crit') {
      if (kpSlider) kpSlider.value = '12';
      if (kiSlider) kiSlider.value = '26';
      targetRpm = 350; loadStepOn = false; loadTorque = 0.16; decouplingOn = true; antiWindupOn = true;
    } else if (key === 'osc') {
      if (kpSlider) kpSlider.value = '18';
      if (kiSlider) kiSlider.value = '95';
      targetRpm = 350; loadStepOn = false; loadTorque = 0.16; decouplingOn = true; antiWindupOn = false;
    } else if (key === 'purep') {
      if (kpSlider) kpSlider.value = '10';
      if (kiSlider) kiSlider.value = '0';
      targetRpm = 350; loadStepOn = true; loadTorque = 0.16; decouplingOn = true; antiWindupOn = true;
    } else if (key === 'sat4310') {
      if (kpSlider) kpSlider.value = '14';
      if (kiSlider) kiSlider.value = '40';
      targetRpm = 560; loadStepOn = true; loadTorque = 0.22; decouplingOn = false; antiWindupOn = true;
    }
    if (loadBtn) loadBtn.set(loadStepOn, true);
    if (decBtn) decBtn.set(decouplingOn, true);
    if (awBtn) awBtn.set(antiWindupOn, true);
    recompute();
  }, 'crit') : null;

  Viz.hoverProbe('cv-loop', (lx) => { hoverX = lx; loop.markDirty(); }, () => { hoverX = null; loop.markDirty(); });
  simulate();
});

/* ============================================================
   导航高亮 + 移动端折叠
   ============================================================ */
(function nav() {
  const tocItems = document.querySelectorAll('#toc li');
  const chapters = document.querySelectorAll('.chapter');
  const obs = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        tocItems.forEach(li => li.classList.toggle('active', 'ch' + li.dataset.ch === e.target.id));
      }
    });
  }, { rootMargin: '-30% 0px -60% 0px' });
  chapters.forEach(ch => obs.observe(ch));

  const tog = document.getElementById('btn-toc-toggle');
  if (tog) {
    tog.addEventListener('click', () => {
      const mobile = window.matchMedia('(max-width: 900px)').matches;
      if (mobile) {
        const open = document.body.classList.toggle('nav-open');
        tog.textContent = open ? '»' : '«';
        tog.title = open ? '收起目录' : '展开目录';
      } else {
        const collapsed = document.body.classList.toggle('nav-collapsed');
        tog.textContent = collapsed ? '»' : '«';
        tog.title = collapsed ? '展开目录' : '收起目录';
      }
    });
  }
})();

/* ============================================================
   设置面板：主题 / 字体大小 / 字体种类（localStorage 持久化）
   ============================================================ */
(function settings() {
  const btn = document.getElementById('btn-settings');
  const panel = document.getElementById('settings-panel');
  if (!btn || !panel) return;
  const root = document.documentElement;
  const KEY = 'foc-settings';
  const FONTS = {
    sans: '"Segoe UI","Microsoft YaHei","PingFang SC",sans-serif',
    serif: 'Georgia,"SimSun","Songti SC",serif',
    mono: '"Cascadia Code",Consolas,"Courier New",monospace'
  };
  const defaults = { theme: 'dark', fontSize: 16, font: 'sans' };

  function load() {
    try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY)) || {}); }
    catch (e) { return Object.assign({}, defaults); }
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  const fontSlider = document.getElementById('set-fontsize');
  const fsVal = document.getElementById('fs-val');

  function apply(s) {
    root.setAttribute('data-theme', s.theme);
    root.style.setProperty('--font-size', s.fontSize + 'px');
    root.style.setProperty('--font-body', FONTS[s.font] || FONTS.sans);
    if (typeof applyCanvasTheme === 'function') applyCanvasTheme(s.theme);
    document.querySelectorAll('#seg-theme button').forEach(b =>
      b.classList.toggle('active', b.dataset.val === s.theme));
    document.querySelectorAll('#seg-font button').forEach(b =>
      b.classList.toggle('active', b.dataset.val === s.font));
    if (fontSlider) fontSlider.value = s.fontSize;
    if (fsVal) fsVal.textContent = s.fontSize + 'px';
  }

  let state = load();

  const segTheme = document.getElementById('seg-theme');
  if (segTheme) segTheme.addEventListener('click', e => {
    const v = e.target.closest('button') && e.target.closest('button').dataset.val;
    if (!v) return;
    state.theme = v; apply(state); save(state);
  });
  const segFont = document.getElementById('seg-font');
  if (segFont) segFont.addEventListener('click', e => {
    const v = e.target.closest('button') && e.target.closest('button').dataset.val;
    if (!v) return;
    state.font = v; apply(state); save(state);
  });
  if (fontSlider) fontSlider.addEventListener('input', () => {
    state.fontSize = +fontSlider.value; apply(state); save(state);
  });
  const resetBtn = document.getElementById('btn-set-reset');
  if (resetBtn) resetBtn.addEventListener('click', () => {
    state = Object.assign({}, defaults); apply(state); save(state);
  });

  btn.addEventListener('click', e => { e.stopPropagation(); panel.classList.toggle('open'); });
  document.addEventListener('click', e => {
    if (!panel.contains(e.target) && e.target !== btn) panel.classList.remove('open');
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') panel.classList.remove('open'); });

  apply(state);
})();

/* ---------- 分段选择按钮（第 7 章状态切换，供 viz-hw.js 使用） ---------- */
function segSwitch(ids, cb) {
  const btns = ids.map(id => document.getElementById(id)).filter(Boolean);
  btns.forEach((b, i) => b.addEventListener('click', () => {
    btns.forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    cb(i);
  }));
}

/* ============================================================
   图形放大灯箱：对接 Viz.resizeForLightbox 高精升采样 & 自动注入放大入口
   ============================================================ */
(function lightbox() {
  const lb = document.getElementById('lightbox');
  const closeBtn = document.getElementById('lightbox-close');
  if (!lb || !closeBtn) return;
  let origin = null;

  function openLightbox(cv) {
    if (origin || !cv) return;
    origin = { parent: cv.parentNode, next: cv.nextSibling };
    lb.appendChild(cv);

    const lw = parseFloat(cv.dataset.lw) || parseFloat(cv.getAttribute('width')) || cv.width;
    const lh = parseFloat(cv.dataset.lh) || parseFloat(cv.getAttribute('height')) || cv.height;
    const scale = Math.min(
      (window.innerWidth * 0.92) / lw,
      (window.innerHeight * 0.82) / lh,
      2.4
    );

    if (window.Viz && typeof window.Viz.resizeForLightbox === 'function') {
      window.Viz.resizeForLightbox(cv, scale);
    } else {
      cv.style.width = Math.round(lw * scale) + 'px';
      cv.style.height = Math.round(lh * scale) + 'px';
    }
    lb.classList.add('open');
    lb.setAttribute('aria-hidden', 'false');
  }

  function close() {
    if (!origin) return;
    const cv = lb.querySelector('canvas');
    if (cv) {
      origin.parent.insertBefore(cv, origin.next);
      if (window.Viz && typeof window.Viz.resizeForLightbox === 'function') {
        window.Viz.resizeForLightbox(cv, 0);
      } else {
        cv.style.width = '';
        cv.style.height = '';
      }
    }
    lb.classList.remove('open');
    lb.setAttribute('aria-hidden', 'true');
    origin = null;
  }

  document.querySelectorAll('.viz-block canvas').forEach(cv => {
    cv.title = '点击放大查看';
    cv.addEventListener('click', () => openLightbox(cv));
  });

  // 为全站所有 .viz-block 自动补齐右上角「全屏放大」按钮
  document.querySelectorAll('.viz-block').forEach(block => {
    const firstCv = block.querySelector('canvas');
    if (!firstCv || block.querySelector('.viz-zoom-btn')) return;
    const zBtn = uiEl('button', {
      type: 'button',
      class: 'viz-zoom-btn',
      title: '全屏高清放大查看',
      text: '⤢ 放大'
    });
    zBtn.dataset.vizZoomBound = '1';
    zBtn.addEventListener('click', e => {
      e.stopPropagation();
      openLightbox(firstCv);
    });
    block.insertBefore(zBtn, block.firstChild);
  });

  lb.addEventListener('click', e => { if (e.target !== lb.querySelector('canvas')) close(); });
  closeBtn.addEventListener('click', e => { e.stopPropagation(); close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();
