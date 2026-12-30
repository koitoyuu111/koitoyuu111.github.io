/* ============================================================
   FOC 学习站 · 硬件与外设科学可视化引擎（第 7 / 8 / 9 章）
   ------------------------------------------------------------
   重构版（Track B）：
   - 全部 10 个画布走 setupCanvas + Viz.setup (2x HiDPI) + Viz.beginFrame
   - 全部迁移至 Viz.createLoop（暂停态 0% CPU 空转，自动响应主题与离屏补绘）
   - 全部实时读取 Viz.palette() / Viz.alpha() / Viz.contrastText()，彻底杜绝
     初始化颜色快照与浅色/樱花主题低对比度问题
   - 100% 兼容原有 HTML 控件 ID，并动态注入丰富交互控件与工程预设
   ============================================================ */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const PI = Math.PI;
  const SQRT3 = Math.sqrt(3);

  /* ============================================================
     通用辅助：HiDPI 接入、DOM 控件构造、主题感知电路图元
     ============================================================ */
  function hwSetup(id) {
    const base = typeof setupCanvas === 'function' ? setupCanvas(id) : null;
    if (typeof Viz !== 'undefined' && Viz.setup) {
      return Viz.setup(id) || base;
    }
    return base;
  }

  function ensureControls(cv) {
    const block = cv && cv.closest ? cv.closest('.viz-block') : null;
    if (!block) return null;
    let ctrl = block.querySelector('.viz-controls');
    if (!ctrl) {
      ctrl = document.createElement('div');
      ctrl.className = 'viz-controls';
      const cap = block.querySelector('.viz-caption');
      if (cap) block.insertBefore(ctrl, cap);
      else block.appendChild(ctrl);
    }
    return ctrl;
  }

  function insertBeforeReadout(ctrl, el) {
    if (!ctrl || !el) return;
    const ro = ctrl.querySelector('.readout');
    if (ro && ro.parentNode === ctrl) ctrl.insertBefore(el, ro);
    else ctrl.appendChild(el);
  }

  function makeBtn(text, onClick, opts) {
    const o = opts || {};
    const b = document.createElement('button');
    b.type = 'button';
    b.className = o.className || 'btn';
    b.textContent = text;
    if (o.active) b.classList.add('active');
    if (o.title) b.title = o.title;
    if (typeof onClick === 'function') b.addEventListener('click', onClick);
    return b;
  }

  function makeSegGroup(labelText, items, initialVal, onSelect) {
    const wrap = document.createElement('span');
    wrap.style.display = 'inline-flex';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '6px';
    if (labelText) {
      const lb = document.createElement('span');
      lb.className = 'viz-presets-label';
      lb.textContent = labelText;
      wrap.appendChild(lb);
    }
    const grp = document.createElement('span');
    grp.className = 'viz-speed-group';
    const btns = [];
    let current = initialVal;

    function sync() {
      btns.forEach(({ btn, val }) => {
        const act = val === current;
        btn.classList.toggle('active', act);
        btn.setAttribute('aria-pressed', act ? 'true' : 'false');
      });
    }

    items.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'viz-speed-btn';
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        current = item.value;
        sync();
        if (typeof onSelect === 'function') onSelect(item.value, item);
      });
      grp.appendChild(btn);
      btns.push({ btn, val: item.value });
    });
    sync();
    wrap.appendChild(grp);
    return {
      el: wrap,
      setValue(v) {
        current = v;
        sync();
      }
    };
  }

  function makePresetRow(labelText, items, onSelect) {
    const row = document.createElement('div');
    row.className = 'viz-presets';
    if (labelText) {
      const lb = document.createElement('span');
      lb.className = 'viz-presets-label';
      lb.textContent = labelText;
      row.appendChild(lb);
    }
    const btns = [];
    function setActive(key) {
      btns.forEach(({ btn, k }) => {
        const act = k === key;
        btn.classList.toggle('active', act);
        btn.setAttribute('aria-pressed', act ? 'true' : 'false');
      });
    }
    items.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'viz-preset-btn';
      btn.textContent = item.label;
      if (item.active) btn.classList.add('active');
      btn.addEventListener('click', () => {
        setActive(item.key);
        if (typeof onSelect === 'function') onSelect(item.key, item);
      });
      row.appendChild(btn);
      btns.push({ btn, k: item.key });
    });
    return { el: row, setActive };
  }

  function makeSlider(labelText, cfg, onInput) {
    const lb = document.createElement('label');
    const name = document.createElement('span');
    name.className = 'viz-slider-name';
    name.textContent = labelText;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(cfg.min);
    inp.max = String(cfg.max);
    if (cfg.step != null) inp.step = String(cfg.step);
    inp.value = String(cfg.value);
    const valEl = document.createElement('span');
    valEl.className = 'viz-val';
    const format = cfg.fmt || (v => String(v));
    valEl.textContent = format(+inp.value);

    inp.addEventListener('input', () => {
      const v = +inp.value;
      valEl.textContent = format(v);
      if (typeof onInput === 'function') onInput(v);
    });

    lb.appendChild(name);
    lb.appendChild(inp);
    lb.appendChild(valEl);
    return {
      el: lb,
      input: inp,
      valEl,
      set(v) {
        inp.value = String(v);
        valEl.textContent = format(+inp.value);
      }
    };
  }

  function makeSliderGrid(sliders) {
    const grid = document.createElement('div');
    grid.className = 'viz-sliders';
    sliders.forEach(s => grid.appendChild(s.el));
    return grid;
  }

  function bindExistingSeg(ids, initialIdx, onSelect) {
    const btns = ids.map(id => document.getElementById(id));
    let cur = initialIdx;
    function setActive(idx) {
      cur = idx;
      btns.forEach((b, i) => {
        if (!b) return;
        b.classList.toggle('active', i === cur);
        b.setAttribute('aria-pressed', i === cur ? 'true' : 'false');
      });
    }
    btns.forEach((b, i) => {
      if (!b) return;
      b.addEventListener('click', () => {
        setActive(i);
        if (typeof onSelect === 'function') onSelect(i);
      });
    });
    setActive(initialIdx);
    return { setActive, getActive: () => cur };
  }

  /* ============================================================
     主题自适应 HiDPI 硬件图元库 (S.*)
     ============================================================ */
  const S = {
    txt(ctx, str, x, y, color, size, align, opts) {
      const o = opts || {};
      Viz.text(ctx, str, x, y, {
        color,
        size: size || 12,
        align: align || 'center',
        baseline: o.baseline || 'middle',
        bold: !!o.bold,
        mono: !!o.mono,
        alpha: o.alpha
      });
    },

    line(ctx, x0, y0, x1, y1, color, width, dash) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width || 2;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
    },

    dot(ctx, x, y, color, r) {
      ctx.save();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r || 2.8, 0, TAU);
      ctx.fill();
      ctx.restore();
    },

    pathLen(pts) {
      let L = 0;
      for (let i = 1; i < pts.length; i++) {
        L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      }
      return L;
    },

    pathPoint(pts, s) {
      let rem = s;
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0];
        const dy = pts[i][1] - pts[i - 1][1];
        const L = Math.hypot(dx, dy);
        if (rem <= L) {
          const k = L ? rem / L : 0;
          return { x: pts[i - 1][0] + dx * k, y: pts[i - 1][1] + dy * k, ang: Math.atan2(dy, dx) };
        }
        rem -= L;
      }
      const p = pts[pts.length - 1];
      return { x: p[0], y: p[1], ang: 0 };
    },

    strokePath(ctx, pts, hops, r) {
      const hsAll = hops || [];
      const rad = r || 5;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const x0 = pts[i - 1][0], y0 = pts[i - 1][1];
        const x1 = pts[i][0], y1 = pts[i][1];
        if (Math.abs(y0 - y1) < 0.5 && hsAll.length) {
          const hs = hsAll
            .filter(h => Math.abs(h[1] - y0) < 0.8 && h[0] > Math.min(x0, x1) + rad && h[0] < Math.max(x0, x1) - rad)
            .map(h => h[0])
            .sort((a, b) => (x1 > x0 ? a - b : b - a));
          for (let j = 0; j < hs.length; j++) {
            const hx = hs[j];
            ctx.lineTo(hx - Math.sign(x1 - x0) * rad, y0);
            if (x1 > x0) ctx.arc(hx, y0, rad, PI, 0, false);
            else ctx.arc(hx, y0, rad, 0, PI, true);
          }
        }
        ctx.lineTo(x1, y1);
      }
    },

    hLine(ctx, x0, x1, y, hops, w, color) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = w || 1.8;
      S.strokePath(ctx, [[x0, y], [x1, y]], hops);
      ctx.stroke();
      ctx.restore();
    },

    flowPath(ctx, pts, t, color, opts) {
      const o = opts || {};
      const nDots = o.nDots != null ? o.nDots : 5;
      const nArrows = o.nArrows != null ? o.nArrows : 4;
      const speed = o.speed != null ? o.speed : 54;
      const hops = o.hops || [];
      const width = o.width || 2.4;
      const dark = Viz.isDark();

      ctx.save();
      // 柔和路径辉光
      if (dark) {
        ctx.shadowColor = Viz.alpha(color, 0.55);
        ctx.shadowBlur = 8;
      }
      ctx.strokeStyle = Viz.alpha(color, 0.9);
      ctx.lineWidth = width;
      S.strokePath(ctx, pts, hops);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // 方向箭头
      const total = S.pathLen(pts);
      ctx.fillStyle = color;
      for (let i = 0; i < nArrows; i++) {
        const pt = S.pathPoint(pts, total * (i + 0.5) / nArrows);
        ctx.beginPath();
        ctx.moveTo(pt.x + 8.5 * Math.cos(pt.ang), pt.y + 8.5 * Math.sin(pt.ang));
        ctx.lineTo(pt.x + 6 * Math.cos(pt.ang + 2.55), pt.y + 6 * Math.sin(pt.ang + 2.55));
        ctx.lineTo(pt.x + 6 * Math.cos(pt.ang - 2.55), pt.y + 6 * Math.sin(pt.ang - 2.55));
        ctx.closePath();
        ctx.fill();
      }

      // 流动电荷光点
      for (let i = 0; i < nDots; i++) {
        const s = ((t * speed + (total * i) / nDots) % total + total) % total;
        const pt = S.pathPoint(pts, s);
        ctx.fillStyle = Viz.alpha(color, 0.28);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.6, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    },

    stepBadges(ctx, arr, color) {
      const fg = Viz.contrastText(color);
      ctx.save();
      for (let i = 0; i < arr.length; i++) {
        const [x, y, s] = arr[i];
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 9.5, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = Viz.alpha(fg, 0.25);
        ctx.lineWidth = 1;
        ctx.stroke();
        S.txt(ctx, s, x, y + 0.5, fg, 10.5, 'center', { bold: true });
      }
      ctx.restore();
    },

    icBox(ctx, x, y, w, h, title, sub, p) {
      ctx.save();
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(p.text, Viz.isDark() ? 0.28 : 0.26);
      ctx.lineWidth = 1.6;
      Viz.roundRectPath(ctx, x, y, w, h, 7);
      ctx.fill();
      ctx.stroke();
      // 芯片 Pin-1 凹点
      ctx.fillStyle = Viz.alpha(p.muted, 0.4);
      ctx.beginPath();
      ctx.arc(x + 12, y + 12, 3, 0, TAU);
      ctx.fill();
      if (title) S.txt(ctx, title, x + w / 2, y + 22, p.text, 12.5, 'center', { bold: true, mono: true });
      if (sub) S.txt(ctx, sub, x + w / 2, y + 38, p.muted, 10, 'center');
      ctx.restore();
    },

    mosfetV(ctx, x, yT, yB, opts, p) {
      const o = opts || {};
      const on = !!o.on;
      const bodyDiode = !!o.bodyDiode;
      const name = o.name || '';
      const pulse = o.pulse != null ? o.pulse : 0.5;
      const yc = (yT + yB) / 2;
      const ch = 17;
      const chCol = on ? p.good : p.muted;
      const dark = Viz.isDark();

      ctx.save();
      // 沟道导通辉光背景
      if (on) {
        ctx.fillStyle = Viz.alpha(p.good, dark ? 0.22 : 0.16);
        Viz.roundRectPath(ctx, x - 16, yc - 22, 30, 44, 7);
        ctx.fill();
        if (dark) {
          ctx.shadowColor = Viz.alpha(p.good, 0.65);
          ctx.shadowBlur = 10;
        }
      }

      // D/S 引线
      ctx.strokeStyle = chCol;
      ctx.lineWidth = on ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(x, yT); ctx.lineTo(x, yc - ch);
      ctx.moveTo(x, yc + ch); ctx.lineTo(x, yB);
      ctx.stroke();

      // 增强型 NMOS 沟道（导通时连成发光实心沟道）
      ctx.lineWidth = on ? 3.8 : 2.6;
      if (on) {
        ctx.beginPath();
        ctx.moveTo(x, yc - ch);
        ctx.lineTo(x, yc + ch);
        ctx.stroke();
      } else {
        [[-17, -9], [-4, 4], [9, 17]].forEach(([a, b]) => {
          ctx.beginPath();
          ctx.moveTo(x, yc + a);
          ctx.lineTo(x, yc + b);
          ctx.stroke();
        });
      }
      ctx.shadowBlur = 0;

      // 源极箭头
      ctx.fillStyle = chCol;
      ctx.beginPath();
      ctx.moveTo(x - 9, yc + 8); ctx.lineTo(x - 9, yc + 16); ctx.lineTo(x - 2, yc + 12);
      ctx.closePath();
      ctx.fill();

      // 栅极板 + 引出线
      ctx.strokeStyle = on ? p.good : p.muted;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 12, yc - 13); ctx.lineTo(x - 12, yc + 13);
      ctx.moveTo(x - 12, yc); ctx.lineTo(x - 34, yc);
      ctx.stroke();
      if (on) {
        ctx.fillStyle = p.good;
        Viz.roundRectPath(ctx, x - 38, yc - 4.5, 9, 9, 2);
        ctx.fill();
      }

      S.txt(ctx, 'G', x - 24, yc - 14, p.muted, 9.5, 'center', { mono: true });
      S.txt(ctx, 'D', x + 10, yT + 7, p.muted, 9, 'center', { mono: true });
      S.txt(ctx, 'S', x + 10, yB - 7, p.muted, 9, 'center', { mono: true });

      // 体二极管（阳极接 S，阴极接 D，续流时橙色脉冲辉光）
      const dx = x + 22;
      if (bodyDiode) {
        const haloR = 11 + 4 * Math.sin(pulse * TAU);
        ctx.fillStyle = Viz.alpha(p.warn, dark ? 0.30 : 0.22);
        ctx.beginPath();
        ctx.arc(dx, yc, haloR, 0, TAU);
        ctx.fill();
      }
      const dCol = bodyDiode ? p.warn : Viz.alpha(p.muted, 0.72);
      ctx.strokeStyle = dCol;
      ctx.lineWidth = bodyDiode ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(x, yc - 14); ctx.lineTo(dx, yc - 14); ctx.lineTo(dx, yc - 7);
      ctx.moveTo(dx, yc + 7); ctx.lineTo(dx, yc + 14); ctx.lineTo(x, yc + 14);
      ctx.stroke();

      ctx.fillStyle = bodyDiode ? p.warn : 'transparent';
      ctx.beginPath();
      ctx.moveTo(dx - 6.5, yc + 7); ctx.lineTo(dx + 6.5, yc + 7); ctx.lineTo(dx, yc - 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(dx - 6.5, yc - 7); ctx.lineTo(dx + 6.5, yc - 7);
      ctx.stroke();

      // 型号与状态标
      if (name) {
        S.txt(ctx, name, x + 42, o.stateTxt ? yc - 8 : yc, on ? p.good : (bodyDiode ? p.warn : p.text), 11.5, 'center', { bold: true, mono: true });
      }
      if (o.stateTxt) {
        const stStr = on ? 'ON' : (bodyDiode ? '续流' : 'OFF');
        const stCol = on ? p.good : (bodyDiode ? p.warn : p.muted);
        S.txt(ctx, stStr, x + 42, yc + 8, stCol, 9.5, 'center', { bold: true, mono: true });
      }
      ctx.restore();
    },

    diodeV(ctx, x, yT, yB, opts, p) {
      const o = opts || {};
      const yc = (yT + yB) / 2;
      const up = o.dir === 'up';
      const active = !!o.active;
      const blocked = !!o.blocked;
      const col = active ? (o.color || p.warn) : (blocked ? p.danger : p.muted);

      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = active ? 2.3 : 1.8;
      ctx.beginPath();
      ctx.moveTo(x, yT); ctx.lineTo(x, yB);
      ctx.stroke();

      ctx.fillStyle = active ? col : p.card;
      ctx.beginPath();
      if (up) {
        ctx.moveTo(x - 7.5, yc + 7); ctx.lineTo(x + 7.5, yc + 7); ctx.lineTo(x, yc - 7);
      } else {
        ctx.moveTo(x - 7.5, yc - 7); ctx.lineTo(x + 7.5, yc - 7); ctx.lineTo(x, yc + 7);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      const barY = up ? yc - 7 : yc + 7;
      ctx.moveTo(x - 7.5, barY); ctx.lineTo(x + 7.5, barY);
      ctx.stroke();

      // 反偏阻断 ✕ 标记
      if (blocked) {
        ctx.strokeStyle = p.danger;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(x - 8, yc - 8); ctx.lineTo(x + 8, yc + 8);
        ctx.moveTo(x + 8, yc - 8); ctx.lineTo(x - 8, yc + 8);
        ctx.stroke();
      }

      if (o.name) {
        S.txt(ctx, o.name, x + (o.labelX != null ? o.labelX : 14), yc, col, 10, o.labelAlign || 'left', { bold: active || blocked, mono: true });
      }
      ctx.restore();
    },

    capV(ctx, x, yT, yB, p, col) {
      const yc = (yT + yB) / 2;
      const c = col || p.muted;
      ctx.save();
      ctx.strokeStyle = c;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, yT); ctx.lineTo(x, yc - 4);
      ctx.moveTo(x, yc + 4); ctx.lineTo(x, yB);
      ctx.moveTo(x - 11, yc - 4); ctx.lineTo(x + 11, yc - 4);
      ctx.moveTo(x - 11, yc + 4); ctx.lineTo(x + 11, yc + 4);
      ctx.stroke();
      ctx.restore();
    },

    resistorV(ctx, x, y0, h, name, hot, p) {
      ctx.save();
      ctx.fillStyle = hot ? Viz.alpha(p.warn, 0.24) : p.card;
      ctx.strokeStyle = hot ? p.warn : p.muted;
      ctx.lineWidth = hot ? 1.8 : 1.4;
      Viz.roundRectPath(ctx, x - 5.5, y0, 11, h, 2);
      ctx.fill();
      ctx.stroke();
      if (name) {
        S.txt(ctx, name, x + 12, y0 + h / 2, hot ? p.warn : p.muted, 9.8, 'left', { bold: hot, mono: true });
      }
      ctx.restore();
    },

    resistorH(ctx, x0, y, w, name, hot, p) {
      ctx.save();
      ctx.fillStyle = hot ? Viz.alpha(p.warn, 0.24) : p.card;
      ctx.strokeStyle = hot ? p.warn : p.muted;
      ctx.lineWidth = hot ? 1.8 : 1.4;
      Viz.roundRectPath(ctx, x0, y - 5.5, w, 11, 2);
      ctx.fill();
      ctx.stroke();
      if (name) {
        S.txt(ctx, name, x0 + w / 2, y + 14, hot ? p.warn : p.muted, 9.8, 'center', { bold: hot, mono: true });
      }
      ctx.restore();
    },

    gateRes(ctx, x0, y, w, name, p) {
      ctx.save();
      ctx.fillStyle = p.card;
      ctx.strokeStyle = p.muted;
      ctx.lineWidth = 1.3;
      Viz.roundRectPath(ctx, x0, y - 4.5, w, 9, 2);
      ctx.fill();
      ctx.stroke();
      if (name) S.txt(ctx, name, x0 + w / 2, y - 11, p.muted, 9, 'center', { mono: true });
      ctx.restore();
    },

    inductorH(ctx, x0, y, w, col, active) {
      const n = 4;
      const r = w / (n * 2);
      ctx.save();
      if (active && Viz.isDark()) {
        ctx.shadowColor = Viz.alpha(col, 0.55);
        ctx.shadowBlur = 8;
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const cx = x0 + (i * 2 + 1) * r;
        ctx.arc(cx, y, r, PI, 0, false);
      }
      ctx.stroke();
      ctx.restore();
    }
  };

  /* ============================================================
     1. 图 9-1：开环强吸对齐 + 编码器方向标定 (cv-align, 860×330)
     ============================================================ */
  window.deferLesson('cv-align', function alignViz() {
    const cvObj = hwSetup('cv-align');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ctrl = ensureControls(cv);

    const TRUE_OFFSET = 350; // 机械对齐点读数（与正文例题 350° 呼应）
    let initDeg = 115;       // 初始转子电角度 (-165°..+165°)
    let polePairs = 7;       // 极对数 4 / 7 / 14
    let encDir = 1;          // 编码器方向 +1 / -1
    let simT = 0;            // 动画时间 0..5.2s（0=初始就绪，0..2.2强吸，2.2..4.6慢转+90°，>4.6完成）

    const T_LOCK = 2.0;      // 吸稳并锁存 offset 的时刻
    const T_ROT0 = 2.35;     // 开始慢转 +90° 测方向
    const T_ROT1 = 4.65;     // 慢转结束
    const T_END = 5.0;

    function wrap360(deg) {
      return ((deg % 360) + 360) % 360;
    }
    function wrap180(deg) {
      let d = ((deg + 180) % 360 + 360) % 360 - 180;
      return d <= -180 ? d + 360 : d;
    }

    function evalState(t) {
      let stage = 0; // 0=强吸对齐, 1=慢转+90°测方向, 2=标定完成
      let vDeg = 0;  // 施加定子电压矢量电角度
      let eDeg = initDeg; // 转子实际电角度

      if (t <= 0.001) {
        stage = 0;
        vDeg = 0;
        eDeg = initDeg;
      } else if (t < T_ROT0) {
        stage = 0;
        vDeg = 0;
        // 欠阻尼二阶磁吸收敛：ωn=7.8, ζ=0.28
        const wn = 7.8, zeta = 0.28;
        const wd = wn * Math.sqrt(1 - zeta * zeta);
        const env = Math.exp(-zeta * wn * t);
        const resp = env * (Math.cos(wd * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * t));
        eDeg = initDeg * resp;
        if (t >= T_LOCK) eDeg = initDeg * resp * Math.max(0, 1 - (t - T_LOCK) / 0.35);
      } else if (t < T_ROT1) {
        stage = 1;
        const u = Viz.clamp((t - T_ROT0) / (T_ROT1 - T_ROT0), 0, 1);
        const smooth = u * u * (3 - 2 * u);
        vDeg = 90 * smooth;
        // 转子轻微滞后跟随定子矢量
        const lag = 6 * Math.sin(u * PI);
        eDeg = Math.max(0, vDeg - lag);
      } else {
        stage = 2;
        vDeg = 90;
        eDeg = 90;
      }

      const offsetLocked = t >= T_LOCK;
      const dirDetected = t >= T_ROT1 - 0.15;
      const encDeg = wrap360(TRUE_OFFSET + encDir * (eDeg / polePairs));
      const dEnc = wrap180(encDeg - TRUE_OFFSET);
      const calcThetaE = wrap360(encDir * wrap360(encDeg - TRUE_OFFSET) * polePairs);
      return { stage, vDeg, eDeg, offsetLocked, dirDetected, encDeg, dEnc, calcThetaE };
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const st = evalState(simT);
      const eRad = (st.eDeg * PI) / 180;
      const vRad = (st.vDeg * PI) / 180;

      // 三相强吸电流（沿 vRad 施加 Ud = U_align）
      const activeAlign = simT > 0.001;
      const iAmp = activeAlign ? 0.85 : 0.25;
      const ia = iAmp * Math.cos(vRad);
      const ib = iAmp * Math.cos(vRad - TAU / 3);
      const ic = iAmp * Math.cos(vRad + TAU / 3);

      // 顶部阶段标签
      const stageTitles = [
        simT <= 0.001 ? '就绪：点击「▶ 强吸对齐」观察磁极收敛' : '① 开环强吸：Ud = Ualign, Uq = 0 → 转子被吸向 A 相轴线',
        '② 慢转 +90° 测方向：按 Δθenc 符号自动判定 dir = ±1',
        '③ 标定完成：已锁存 offset 与 dir，可进入闭环 FOC'
      ];
      const stageCol = st.stage === 2 ? p.good : (st.stage === 1 ? p.warn : p.accent);
      Viz.draw.badge(ctx, 18, 20, stageTitles[st.stage], Viz.alpha(stageCol, Viz.isDark() ? 0.22 : 0.14), {
        align: 'left', textColor: stageCol, border: Viz.alpha(stageCol, 0.45), fontSize: 11.5, radius: 6
      });

      /* ---------- 左：定转子剖面 + 强吸磁场矢量 ---------- */
      const mx = 148, my = 158, R = 84;
      // A 相参考轴线（电角度 0°）
      S.line(ctx, mx - R - 22, my, mx + R + 32, my, Viz.alpha(p.a, 0.42), 1.3, [5, 4]);
      S.txt(ctx, 'A 轴 (0°)', mx + R + 18, my - 13, p.a, 10, 'center', { bold: true });

      // 电机剖面（实时取当前主题色）
      Viz.draw.motorRotor(ctx, mx, my, R, {
        palette: p,
        theta: eRad,
        ia, ib, ic, iMax: 1,
        showAxes: true,
        showCoils: true,
        showCoilLabels: true,
        showFieldLines: true
      });

      // 定子强吸电压矢量箭头 U_align
      const vLen = R * 1.04;
      Viz.draw.vector(ctx, mx, my, mx + vLen * Math.cos(-vRad), my + vLen * Math.sin(-vRad), {
        palette: p,
        color: p.warn,
        width: 2.8,
        head: 9,
        label: 'U_align',
        labelPos: 'tip',
        labelOffset: 16,
        labelSize: 10.5,
        labelBg: true
      });

      // 电角度偏差扇形弧（强吸阶段显示偏差收敛）
      if (Math.abs(st.eDeg - st.vDeg) > 2) {
        Viz.draw.arcAngle(ctx, mx, my, R * 0.62, vRad, eRad, {
          palette: p, math: true, color: p.accent, width: 1.8, fillAlpha: 0.16,
          label: Viz.fmt(st.eDeg - st.vDeg, 0, true) + '°', labelSize: 10, mono: true
        });
      }

      /* ---------- 中：实时标定 HUD + 进度条 ---------- */
      Viz.draw.hud(ctx, 286, 46, 250, [
        { label: '转子电角度 θe', value: Viz.fmt(st.eDeg, 1) + '°', color: p.a },
        { label: '指令矢量 θv', value: Viz.fmt(st.vDeg, 1) + '°', color: p.warn },
        { divider: true },
        { label: 'MT6701 读数', value: Viz.fmt(st.encDeg, 2) + '°', color: p.c },
        {
          label: '锁存 offset',
          value: st.offsetLocked ? TRUE_OFFSET.toFixed(1) + '° ✔' : '等待吸稳…',
          color: st.offsetLocked ? p.good : p.muted
        },
        {
          label: 'Δθenc (wrap180)',
          value: st.stage >= 1 ? Viz.fmt(st.dEnc, 2, true) + '°' : '--',
          color: st.stage >= 1 ? p.accent : p.muted
        },
        {
          label: '方向 dir / 极对数 p',
          value: (st.dirDetected ? (encDir > 0 ? '+1 ✔' : '−1 ✔') : (encDir > 0 ? '预设 +1' : '预设 −1')) + '  /  p=' + polePairs,
          color: st.dirDetected ? p.good : p.purple
        }
      ], { palette: p, title: '标定实时状态机', rowHeight: 20, fontSize: 11 });

      // 阶段进度条
      const pbX = 286, pbY = 236, pbW = 250, pbH = 8;
      ctx.fillStyle = p.grid;
      Viz.roundRectPath(ctx, pbX, pbY, pbW, pbH, 4);
      ctx.fill();
      const prog = Viz.clamp(simT / T_END, 0, 1);
      ctx.fillStyle = stageCol;
      Viz.roundRectPath(ctx, pbX, pbY, Math.max(4, pbW * prog), pbH, 4);
      ctx.fill();
      // 阶段节点标记
      [0, T_LOCK / T_END, T_ROT1 / T_END].forEach((u, idx) => {
        const nx = pbX + pbW * u;
        S.dot(ctx, nx, pbY + pbH / 2, prog >= u ? stageCol : p.muted, 3.8);
        S.txt(ctx, ['强吸', '读offset', '定dir'][idx], nx, pbY + 20, prog >= u ? p.text : p.muted, 9.8, idx === 0 ? 'left' : (idx === 2 ? 'right' : 'center'));
      });

      /* ---------- 右：MT6701 编码器刻度盘 ---------- */
      const ex = 708, ey = 156, er = 82;
      S.txt(ctx, 'MT6701 绝对磁编码器 (14-bit)', ex, 42, p.text, 11.5, 'center', { bold: true });

      // 外圈底盘
      ctx.fillStyle = Viz.alpha(p.surface, Viz.isDark() ? 0.35 : 0.75);
      ctx.strokeStyle = Viz.alpha(p.text, 0.28);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(ex, ey, er, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // 30° 刻度
      for (let d = 0; d < 360; d += 30) {
        const a = -(d * PI) / 180;
        const maj = d % 90 === 0;
        S.line(
          ctx,
          ex + Math.cos(a) * (er - (maj ? 10 : 6)),
          ey + Math.sin(a) * (er - (maj ? 10 : 6)),
          ex + Math.cos(a) * er,
          ey + Math.sin(a) * er,
          maj ? p.text : p.muted,
          maj ? 1.8 : 1.1
        );
        if (maj) {
          S.txt(ctx, d + '°', ex + Math.cos(a) * (er + 16), ey + Math.sin(a) * (er + 16), p.muted, 10, 'center', { mono: true });
        }
      }

      // offset = 350° 基准线
      const offRad = (TRUE_OFFSET * PI) / 180;
      S.line(ctx, ex, ey, ex + Math.cos(-offRad) * (er - 2), ey + Math.sin(-offRad) * (er - 2), Viz.alpha(p.accent, 0.7), 1.6, [4, 3]);
      S.dot(ctx, ex + Math.cos(-offRad) * er, ey + Math.sin(-offRad) * er, p.accent, 4.5);
      S.txt(ctx, 'offset 350°', ex + Math.cos(-offRad) * (er - 28), ey + Math.sin(-offRad) * (er - 28) + 18, p.accent, 9.5, 'center', { bold: true, mono: true });

      // 阶段 2 扫描机械角增量弧 Δθenc
      const encRad = (st.encDeg * PI) / 180;
      if (Math.abs(st.dEnc) > 0.3) {
        Viz.draw.arcAngle(ctx, ex, ey, er * 0.62, offRad, encRad, {
          palette: p, math: true, color: encDir > 0 ? p.good : p.danger, width: 2.2, fillAlpha: 0.22
        });
      }

      // 实时编码器指针
      Viz.draw.vector(ctx, ex, ey, ex + Math.cos(-encRad) * (er - 12), ey + Math.sin(-encRad) * (er - 12), {
        palette: p, color: p.warn, width: 3, head: 8, originDot: true
      });
      Viz.draw.badge(ctx, ex, ey + 38, Viz.fmt(st.encDeg, 1) + '°', p.hudBg, {
        palette: p, textColor: p.warn, border: Viz.alpha(p.warn, 0.5), fontSize: 11, mono: true, radius: 6
      });

      /* ---------- 底部公式代入条 ---------- */
      const fx = 18, fy = 286, fw = w - 36, fh = 32;
      ctx.fillStyle = p.card;
      ctx.strokeStyle = p.hudBorder;
      ctx.lineWidth = 1;
      Viz.roundRectPath(ctx, fx, fy, fw, fh, 8);
      ctx.fill();
      ctx.stroke();

      const dSign = encDir > 0 ? '+1' : '−1';
      const formulaStr = `θe = dir × wrap360(θenc − offset) × p  =  (${dSign}) × wrap360(${st.encDeg.toFixed(1)}° − 350.0°) × ${polePairs}  =  ${st.calcThetaE.toFixed(1)}°`;
      S.txt(ctx, formulaStr, w / 2, fy + fh / 2, p.accent, 11.5, 'center', { bold: true, mono: true });
    }

    const loop = Viz.createLoop('cv-align', {
      playing: false,
      onFrame(dt) {
        if (dt > 0) {
          simT += dt;
          if (simT >= T_END) {
            simT = T_END;
            loop.setPlaying(false);
          }
        }
        draw();
      },
      onReset() {
        simT = 0;
        loop.setPlaying(false);
      }
    });

    // 动态创建 .viz-controls
    if (ctrl) {
      const tb = document.createElement('div');
      tb.className = 'viz-toolbar';

      const playBtn = makeBtn('▶ 强吸对齐演示', () => {
        if (simT >= T_END - 0.05) simT = 0;
        loop.togglePlay();
      });
      loop.onUpdate(() => {
        playBtn.textContent = loop.playing ? '⏸ 暂停' : (simT >= T_END - 0.05 ? '↺ 重新强吸对齐' : '▶ 强吸对齐演示');
        playBtn.classList.toggle('active', loop.playing);
      });

      const resetBtn = makeBtn('↺ 复位重来', () => {
        simT = 0;
        loop.setPlaying(true);
      });

      const pSeg = makeSegGroup('极对数 p', [
        { label: 'p=4', value: 4 },
        { label: 'p=7', value: 7 },
        { label: 'p=14', value: 14 }
      ], polePairs, v => { polePairs = v; loop.markDirty(); });

      const dirSeg = makeSegGroup('安装方向 dir', [
        { label: '+1 同向', value: 1 },
        { label: '−1 反向', value: -1 }
      ], encDir, v => { encDir = v; loop.markDirty(); });

      tb.appendChild(playBtn);
      tb.appendChild(resetBtn);
      tb.appendChild(pSeg.el);
      tb.appendChild(dirSeg.el);

      const sInit = makeSlider('初始转子角 θe0', {
        min: -165, max: 165, step: 5, value: initDeg,
        fmt: v => (v > 0 ? '+' : '') + v + '°'
      }, v => {
        initDeg = v;
        simT = 0;
        loop.setPlaying(false);
        loop.markDirty();
      });

      ctrl.appendChild(tb);
      ctrl.appendChild(makeSliderGrid([sInit]));
    }
  });

  /* ============================================================
     2. 图 7-1：三相逆变桥主回路（6 种换流工况 + 电位标注 + HUD）
        (cv-hbridge, 860×400)
     ============================================================ */
  window.deferLesson('cv-hbridge', function bridgeTopology() {
    const cvObj = hwSetup('cv-hbridge');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ro = document.getElementById('hb-readout');
    const ctrl = ensureControls(cv);

    let state = 0;         // 0=A上管ON (Q4+Q8), 1=A下管ON (Q7+Q8 同步整流), 2=死区续流 (Q4/Q7均关, Q8通)
    let currMode = 'pos';  // 'pos' (ia>0) | 'neg' (ia<0) | 'auto' (自动交替)
    let tAcc = 0;

    const yVBUS = 68, yGND = 322;
    const legs = [185, 365, 545];
    const uT = 94, uB = 162;
    const lT = 224, lB = 292;
    const phY = [178, 194, 210];
    const cX = 742, cY = 204, cR = 54;
    const NAMES = [['Q4', 'Q7'], ['Q5', 'Q8'], ['Q6', 'Q9']];
    const RS = ['R26', 'R31', 'R38'];

    function currentIsPos() {
      if (currMode === 'pos') return true;
      if (currMode === 'neg') return false;
      return Math.floor(tAcc / 2.6) % 2 === 0;
    }

    function computeRegime(pos) {
      // 固定 B 桥臂下管 Q8=ON 作为返回相，演示 A 桥臂 3 开关态 × 2 电流极性 = 6 种真实换流工况
      if (state === 0 && pos) {
        return {
          on: [[true, false], [false, true], [false, false]],
          diode: [[false, false], [false, false], [false, false]],
          vaText: 'VA = +48.0 V (VBUS)',
          vaShort: '+48.0 V',
          vaColKey: 'good',
          device: 'Q4 + Q8 沟道正向',
          modeTag: '驱动供能',
          loopColorKey: 'good',
          loop: [[40, yVBUS], [legs[0], yVBUS], [legs[0], phY[0]], [cX - 24, phY[0]], [cX - 24, phY[1]], [legs[1], phY[1]], [legs[1], yGND], [40, yGND], [40, yVBUS]],
          hops: [[legs[1], phY[0]], [legs[2], phY[0]], [legs[2], phY[1]]],
          bgs: [[112, yVBUS, '①'], [628, phY[0], '②'], [470, phY[1], '③'], [180, yGND, '④']],
          txt: '上管导通 + ia>0：① VBUS → Q4 沟道 → ② MA 进电机 → ③ MB 出 → Q8 → R31 → ④ PGND（正向驱动）'
        };
      }
      if (state === 0 && !pos) {
        return {
          on: [[true, false], [false, true], [false, false]],
          diode: [[false, false], [false, false], [false, false]],
          vaText: 'VA = +48.0 V (VBUS)',
          vaShort: '+48.0 V',
          vaColKey: 'c',
          device: 'Q8 + Q4 沟道反向',
          modeTag: '能量回馈母线',
          loopColorKey: 'c',
          loop: [[40, yGND], [legs[1], yGND], [legs[1], phY[1]], [cX - 24, phY[1]], [cX - 24, phY[0]], [legs[0], phY[0]], [legs[0], yVBUS], [40, yVBUS], [40, yGND]],
          hops: [[legs[2], phY[1]], [legs[2], phY[0]], [legs[1], phY[0]]],
          bgs: [[180, yGND, '①'], [470, phY[1], '②'], [628, phY[0], '③'], [112, yVBUS, '④']],
          txt: '上管导通 + ia<0：① PGND → R31 → Q8 反向沟道 → ② MB 进电机 → ③ MA 出 → Q4 反向沟道 → ④ 回馈 VBUS'
        };
      }
      if (state === 1 && pos) {
        return {
          on: [[false, true], [false, true], [false, false]],
          diode: [[false, false], [false, false], [false, false]],
          vaText: 'VA ≈ 0.0 V (PGND)',
          vaShort: '≈ 0.0 V',
          vaColKey: 'accent',
          device: 'Q7(反向) + Q8 沟道',
          modeTag: '下管同步整流',
          loopColorKey: 'accent',
          loop: [[legs[0], yGND], [legs[0], phY[0]], [cX - 24, phY[0]], [cX - 24, phY[1]], [legs[1], phY[1]], [legs[1], yGND], [legs[0], yGND]],
          hops: [[legs[1], phY[0]], [legs[2], phY[0]], [legs[2], phY[1]]],
          bgs: [[legs[0], 266, '①'], [628, phY[0], '②'], [470, phY[1], '③'], [275, yGND, '④']],
          txt: '下管导通 + ia>0：① PGND → R26 → Q7 同步整流沟道 → ② MA 进电机 → ③ MB 出 → Q8 → R31 → ④ PGND（零矢量采样有效）'
        };
      }
      if (state === 1 && !pos) {
        return {
          on: [[false, true], [false, true], [false, false]],
          diode: [[false, false], [false, false], [false, false]],
          vaText: 'VA ≈ 0.0 V (PGND)',
          vaShort: '≈ 0.0 V',
          vaColKey: 'c',
          device: 'Q8(反向) + Q7 沟道',
          modeTag: '下管同步整流',
          loopColorKey: 'c',
          loop: [[legs[1], yGND], [legs[1], phY[1]], [cX - 24, phY[1]], [cX - 24, phY[0]], [legs[0], phY[0]], [legs[0], yGND], [legs[1], yGND]],
          hops: [[legs[2], phY[1]], [legs[2], phY[0]], [legs[1], phY[0]]],
          bgs: [[legs[1], 266, '①'], [470, phY[1], '②'], [628, phY[0], '③'], [275, yGND, '④']],
          txt: '下管导通 + ia<0：① PGND → R31 → Q8 同步整流沟道 → ② MB 进电机 → ③ MA 出 → Q7 → R26 → ④ PGND（零矢量采样有效）'
        };
      }
      if (state === 2 && pos) {
        return {
          on: [[false, false], [false, true], [false, false]],
          diode: [[false, true], [false, false], [false, false]],
          vaText: 'VA = −Vf (−0.7 V)',
          vaShort: '−0.7 V (−Vf)',
          vaColKey: 'warn',
          device: 'Q7 体二极管 + Q8',
          modeTag: '死区下管续流',
          loopColorKey: 'warn',
          loop: [[legs[0], yGND], [legs[0], phY[0]], [cX - 24, phY[0]], [cX - 24, phY[1]], [legs[1], phY[1]], [legs[1], yGND], [legs[0], yGND]],
          hops: [[legs[1], phY[0]], [legs[2], phY[0]], [legs[2], phY[1]]],
          bgs: [[legs[0] + 22, 258, '①'], [628, phY[0], '②'], [470, phY[1], '③'], [275, yGND, '④']],
          txt: '死区续流 + ia>0：Q4/Q7 全关，电感电流经 ① Q7 体二极管(橙色) → ② MA 进电机 → ③ MB → Q8 → ④ PGND，VA 跌至 −Vf'
        };
      }
      // state === 2 && !pos
      return {
        on: [[false, false], [false, true], [false, false]],
        diode: [[true, false], [false, false], [false, false]],
        vaText: 'VA = VBUS+Vf (+48.7 V)',
        vaShort: '+48.7 V (+Vf)',
        vaColKey: 'warn',
        device: 'Q4 体二极管 + Q8',
        modeTag: '死区上管续流',
        loopColorKey: 'warn',
        loop: [[40, yGND], [legs[1], yGND], [legs[1], phY[1]], [cX - 24, phY[1]], [cX - 24, phY[0]], [legs[0], phY[0]], [legs[0], yVBUS], [40, yVBUS], [40, yGND]],
        hops: [[legs[2], phY[1]], [legs[2], phY[0]], [legs[1], phY[0]]],
        bgs: [[180, yGND, '①'], [470, phY[1], '②'], [legs[0] + 22, 128, '③'], [112, yVBUS, '④']],
        txt: '死区续流 + ia<0：Q4/Q7 全关，电感电流经 ① Q8 → ② MB 进电机 → MA → ③ Q4 体二极管(橙色) → ④ 回馈 VBUS，VA 抬至 VBUS+Vf'
      };
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const pos = currentIsPos();
      const reg = computeRegime(pos);
      const loopCol = p[reg.loopColorKey] || p.good;
      const vaCol = p[reg.vaColKey] || p.accent;

      // 顶部标题与型号
      S.txt(ctx, '栅极 12R 来自 FD6288T 三相驱动（见 7.2）  ·  CSD18540Q5B × 6', 24, 22, p.muted, 11, 'left');

      // 母线与地轨
      S.line(ctx, 40, yVBUS, 575, yVBUS, p.text, 2.8);
      S.line(ctx, 40, yGND, 575, yGND, p.muted, 2.8);
      S.txt(ctx, 'VBUS (+48V)', 94, yVBUS - 14, p.text, 12, 'center', { bold: true, mono: true });
      S.txt(ctx, 'PGND (0V)', 86, yGND + 16, p.muted, 11, 'center', { mono: true });

      // 母线缓冲电容
      S.capV(ctx, 60, yVBUS, yGND, p);
      S.dot(ctx, 60, yVBUS, p.text, 3);
      S.dot(ctx, 60, yGND, p.muted, 3);
      S.txt(ctx, 'C42~C47', 76, 184, p.muted, 10, 'left', { mono: true });
      S.txt(ctx, '10μF×6', 76, 199, p.muted, 10, 'left', { mono: true });

      // 三个桥臂
      legs.forEach((x, i) => {
        S.line(ctx, x, yVBUS, x, uT, p.muted, 1.8);
        S.line(ctx, x, uB, x, lT, p.muted, 1.8);
        S.line(ctx, x, lB + 22, x, yGND, p.muted, 1.8);

        // 相线（全水平引出，跨右桥臂画跳线弧）
        S.hLine(ctx, x, cX - cR + 2, phY[i], legs.slice(i + 1).map(l => [l, phY[i]]), 1.6, p.muted);
        S.dot(ctx, x, yVBUS, p.text, 2.8);
        S.dot(ctx, x, phY[i], i === 0 ? vaCol : p.muted, i === 0 ? 3.8 : 2.6);
        S.dot(ctx, x, yGND, p.muted, 2.8);
        S.txt(ctx, ['MA', 'MB', 'MC'][i], x + 36, phY[i] - 8, i === 0 ? vaCol : p.muted, 10, 'left', { bold: i === 0, mono: true });

        // 栅极短桩 + 12R
        const guY = (uT + uB) / 2, glY = (lT + lB) / 2;
        S.line(ctx, x - 34, guY, x - 58, guY, p.muted, 1.4);
        S.gateRes(ctx, x - 58, guY, 24, '12R', p);
        S.line(ctx, x - 78, guY, x - 58, guY, p.muted, 1.4);
        S.txt(ctx, 'HO' + (i + 1), x - 82, guY, reg.on[i][0] ? p.good : p.muted, 9.5, 'right', { mono: true });

        S.line(ctx, x - 34, glY, x - 58, glY, p.muted, 1.4);
        S.gateRes(ctx, x - 58, glY, 24, '12R', p);
        S.line(ctx, x - 78, glY, x - 58, glY, p.muted, 1.4);
        S.txt(ctx, 'LO' + (i + 1), x - 82, glY, reg.on[i][1] ? p.good : p.muted, 9.5, 'right', { mono: true });

        // 下桥臂采样电阻
        const rsHot = (i === 1) || (i === 0 && (state === 1 || (state === 2 && pos)));
        S.resistorV(ctx, x, lB + 4, 18, RS[i] + ' 1mΩ', rsHot, p);
      });

      // 6 个 MOSFET（带沟道辉光 & 体二极管橙色脉冲）
      legs.forEach((x, i) => {
        S.mosfetV(ctx, x, uT, uB, {
          on: reg.on[i][0],
          bodyDiode: reg.diode[i][0],
          name: NAMES[i][0],
          stateTxt: i < 2,
          pulse: tAcc * 1.4
        }, p);
        S.mosfetV(ctx, x, lT, lB, {
          on: reg.on[i][1],
          bodyDiode: reg.diode[i][1],
          name: NAMES[i][1],
          stateTxt: i < 2,
          pulse: tAcc * 1.4
        }, p);
      });

      // 电机圆符号
      ctx.save();
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(p.text, 0.35);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cX, cY, cR, 0, TAU);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, 'M', cX, cY - 8, p.text, 24, 'center', { bold: true });
      S.txt(ctx, '3~ 感性负载', cX, cY + 18, p.muted, 10.5, 'center');
      ctx.restore();

      // 电流回路动画 + 编号步骤标
      S.flowPath(ctx, reg.loop, tAcc, loopCol, { nArrows: 4, nDots: 5, speed: 58, hops: reg.hops });
      S.stepBadges(ctx, reg.bgs, loopCol);

      // A 桥臂电位气泡标注
      Viz.draw.badge(ctx, legs[0] + 62, phY[0] - 25, reg.vaText, Viz.alpha(vaCol, Viz.isDark() ? 0.24 : 0.14), {
        palette: p, align: 'center', textColor: vaCol, border: Viz.alpha(vaCol, 0.6), fontSize: 10.5, mono: true, radius: 6
      });

      // 右上角实时状态 HUD
      Viz.draw.hud(ctx, w - 14, 12, 224, [
        { label: '桥臂 A 状态', value: ['上管 ON', '下管 ON', '双关死区'][state], color: loopCol },
        { label: '相电流极性', value: pos ? 'ia > 0 (+)' : 'ia < 0 (−)', color: pos ? p.good : p.c },
        { label: '节点电位 VA', value: reg.vaShort, color: vaCol },
        { label: '导通路径', value: reg.device, color: p.text }
      ], { palette: p, align: 'right', title: '换流工况 · ' + reg.modeTag, rowHeight: 19, fontSize: 10.8 });

      // 底部回路说明条
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(loopCol, 0.35);
      ctx.lineWidth = 1;
      Viz.roundRectPath(ctx, 20, 354, w - 40, 32, 8);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, reg.txt, w / 2, 370, state === 2 ? p.warn : p.text, 11.2, 'center', { bold: state === 2 });

      if (ro) {
        ro.textContent = `${reg.modeTag}（${pos ? 'ia>0' : 'ia<0'}）｜${reg.vaText}｜${reg.device}`;
      }
    }

    const loop = Viz.createLoop('cv-hbridge', {
      playing: false,
      playBtn: 'btn-hb-play',
      onFrame(dt) {
        tAcc += dt;
        draw();
      }
    });

    bindExistingSeg(['btn-hb-high', 'btn-hb-low', 'btn-hb-free'], 0, idx => {
      state = idx;
      loop.markDirty();
    });

    // 动态新增控件：电流方向独立切换（ia>0 / ia<0 / 自动交替）
    if (ctrl) {
      const dirSeg = makeSegGroup('电流方向', [
        { label: 'ia > 0', value: 'pos' },
        { label: 'ia < 0', value: 'neg' },
        { label: '自动交替', value: 'auto' }
      ], currMode, v => {
        currMode = v;
        loop.markDirty();
      });
      insertBeforeReadout(ctrl, dirSeg.el);
    }
  });

  /* ============================================================
     3. 图 7-2：自举驱动电路（电量槽 + UVLO 欠压报警 + 占空比滑块）
        (cv-bootstrap, 860×340)
     ============================================================ */
  window.deferLesson('cv-bootstrap', function bootstrapDrive() {
    const cvObj = hwSetup('cv-bootstrap');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ro = document.getElementById('bs-readout');
    const ctrl = ensureControls(cv);

    const VBUS = 48.0;
    const VCC = 12.0;
    const VF_D6 = 0.6;
    const V_FULL = VCC - VF_D6; // 11.4 V
    const V_UVLO = 8.5;         // 欠压保护阈值

    let state = 0;      // 0=下管ON充电, 1=上管ON供电
    let duty = 50;      // 上管占空比 10..100%
    let vCap = V_FULL;  // C50 实时电压
    let tAcc = 0;

    function targetSteadyVCap() {
      if (duty >= 98) return 5.2; // 无充电窗口，终态跌破 UVLO
      // 95% 时仍有轻微纹波压降，仍安全 > UVLO
      const droop = duty > 80 ? Math.pow((duty - 80) / 18, 1.8) * 1.15 : 0.15;
      return Math.max(V_UVLO + 0.6, V_FULL - droop);
    }

    const yRail = 34, yGND = 256;
    const icX = 64, icY = 86, icW = 148, icH = 152;
    const d6X = 144;
    const c50X = 278, c50T = 68, c50B = 112;
    const vb1Y = 68, ho1Y = 126, vs1Y = 172, lo1Y = 218;
    const hbX = 524, uT = 86, uB = 148, mid = 172, lT = 192, lB = 248;

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const uvloTripped = vCap < V_UVLO;
      const highActive = state === 1 && !uvloTripped;
      const vsNow = highActive ? VBUS : 0;
      const vbNow = vsNow + vCap;
      const ugsNow = highActive ? vCap : 0;
      const flash = 0.55 + 0.45 * Math.sin(tAcc * 9);

      // ---- 电源轨 ----
      S.line(ctx, 18, yRail, d6X, yRail, p.text, 2.8);
      S.line(ctx, 488, yRail, 560, yRail, p.text, 2.8);
      S.line(ctx, 18, yGND, 560, yGND, p.muted, 2.8);
      S.txt(ctx, 'VCC +12V', 74, yRail - 12, p.text, 11, 'center', { bold: true, mono: true });
      S.txt(ctx, 'VBUS +48V', 524, yRail - 12, p.text, 11, 'center', { bold: true, mono: true });
      S.txt(ctx, 'PGND', 44, yGND - 12, p.muted, 10.5, 'center', { mono: true });
      S.line(ctx, hbX, yRail, hbX, uT, p.muted, 1.8);

      // ---- FD6288T 驱动 IC ----
      S.icBox(ctx, icX, icY, icW, icH, 'FD6288T', '高端悬浮栅极驱动', p);
      // 左侧引脚
      S.line(ctx, 44, yRail, 44, 110, p.muted, 1.8);
      S.line(ctx, 44, 110, icX, 110, p.muted, 1.5);
      S.txt(ctx, 'VCC', 58, 103, p.muted, 9.5, 'right', { mono: true });
      S.line(ctx, 34, 156, 34, 198, p.muted, 1.4);
      S.line(ctx, 34, 156, icX, 156, p.muted, 1.4);
      S.line(ctx, 34, 198, icX, 198, p.muted, 1.4);
      S.txt(ctx, 'HIN1', 58, 150, p.muted, 9.5, 'right', { mono: true });
      S.txt(ctx, 'LIN1', 58, 192, p.muted, 9.5, 'right', { mono: true });
      S.txt(ctx, 'MCU', 34, 214, p.muted, 9.5, 'center', { mono: true });

      // 右侧引脚桩
      const pin = (nm, yy, hot) => {
        S.line(ctx, icX + icW, yy, 248, yy, hot ? p.warn : p.muted, 1.5);
        S.txt(ctx, nm, icX + icW + 6, yy - 9, hot ? p.warn : p.muted, 9.5, 'left', { bold: hot, mono: true });
      };
      pin('HO1', ho1Y, highActive);
      pin('VS1', vs1Y, false);
      pin('LO1', lo1Y, state === 0);

      // VB1 顶部引脚
      S.line(ctx, 174, icY, 174, vb1Y, highActive ? p.warn : p.muted, 1.6);
      S.txt(ctx, 'VB1', 162, 79, highActive ? p.warn : p.muted, 9.5, 'right', { bold: highActive, mono: true });

      // ---- 自举二极管 D6 + 自举电容 C50 ----
      const d6Blocked = state === 1 && !uvloTripped;
      S.diodeV(ctx, d6X, yRail, vb1Y, {
        dir: 'down',
        active: state === 0 && !uvloTripped,
        blocked: d6Blocked,
        name: d6Blocked ? 'D6 反偏阻断' : 'D6 导通充电',
        labelX: 13
      }, p);

      S.line(ctx, d6X, vb1Y, c50X, vb1Y, p.muted, 2);
      S.dot(ctx, 174, vb1Y, p.muted, 2.6);
      S.capV(ctx, c50X, c50T, c50B, p, uvloTripped ? p.danger : (state === 1 ? p.warn : p.good));
      S.txt(ctx, 'C50 1μF', c50X - 14, 90, p.text, 9.8, 'right', { bold: true, mono: true });
      S.line(ctx, c50X, c50B, c50X, vs1Y, p.muted, 2);
      S.dot(ctx, c50X, vs1Y, p.muted, 2.6);
      S.line(ctx, 248, vs1Y, hbX, vs1Y, p.muted, 2);

      // ---- C50 可视化电量槽（实时水位 + UVLO 8.5V 警戒线）----
      const bx = 304, by = 52, bw = 28, bh = 64;
      ctx.save();
      // 电池帽
      ctx.fillStyle = p.muted;
      Viz.roundRectPath(ctx, bx + 8, by - 5, bw - 16, 5, 2);
      ctx.fill();
      // 电池外壳
      ctx.fillStyle = p.card;
      ctx.strokeStyle = uvloTripped ? p.danger : Viz.alpha(p.text, 0.35);
      ctx.lineWidth = uvloTripped ? 2 : 1.5;
      Viz.roundRectPath(ctx, bx, by, bw, bh, 5);
      ctx.fill();
      ctx.stroke();

      // 内部电量填充
      const pct = Viz.clamp((vCap - 4) / (V_FULL - 4), 0.04, 1);
      const fillH = (bh - 6) * pct;
      const barCol = uvloTripped ? p.danger : (vCap < 10.0 ? p.warn : p.good);
      ctx.fillStyle = uvloTripped ? Viz.alpha(p.danger, flash) : barCol;
      Viz.roundRectPath(ctx, bx + 3, by + bh - 3 - fillH, bw - 6, fillH, 3);
      ctx.fill();

      // UVLO 8.5V 虚线标记
      const uvloPct = (V_UVLO - 4) / (V_FULL - 4);
      const uvloY = by + bh - 3 - (bh - 6) * uvloPct;
      S.line(ctx, bx - 4, uvloY, bx + bw + 4, uvloY, p.danger, 1.3, [3, 2]);
      S.txt(ctx, 'UVLO 8.5V', bx + bw + 8, uvloY, p.danger, 9.2, 'left', { bold: true, mono: true });
      S.txt(ctx, vCap.toFixed(1) + 'V', bx + bw + 8, by + 11, barCol, 11, 'left', { bold: true, mono: true });
      S.txt(ctx, 'C50电量', bx + bw / 2, by + bh + 11, p.muted, 9.2, 'center');
      ctx.restore();

      // ---- 悬浮电位醒目标注（供电态）----
      if (state === 1) {
        const vbTag = uvloTripped
          ? 'VB 欠压跌落！'
          : `VB = VBUS+${vCap.toFixed(1)}V = ${vbNow.toFixed(1)}V`;
        Viz.draw.badge(ctx, 355, 22, vbTag, Viz.alpha(uvloTripped ? p.danger : p.warn, Viz.isDark() ? 0.24 : 0.14), {
          palette: p, textColor: uvloTripped ? p.danger : p.warn, border: Viz.alpha(uvloTripped ? p.danger : p.warn, 0.55),
          fontSize: 10.2, mono: true, radius: 6
        });
      }

      // ---- 半桥 + 电机相线 ----
      S.mosfetV(ctx, hbX, uT, uB, { on: highActive, name: 'Q4', stateTxt: true }, p);
      S.mosfetV(ctx, hbX, lT, lB, { on: state === 0, name: 'Q7', stateTxt: true }, p);
      S.line(ctx, hbX, uB, hbX, lT, p.muted, 2);
      S.line(ctx, hbX, lB, hbX, yGND, p.muted, 2);
      S.line(ctx, hbX, mid, 586, mid, p.muted, 2);
      S.dot(ctx, hbX, mid, highActive ? p.warn : p.muted, 3.2);

      // 电机相线小圆符号
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(p.text, 0.3);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(608, mid, 22, 0, TAU);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, 'MA', 608, mid - 5, p.text, 11, 'center', { bold: true, mono: true });
      S.txt(ctx, '电感', 608, mid + 9, p.muted, 9, 'center');

      // 栅极虚线
      S.line(ctx, 174, icY, 174, ho1Y, highActive ? p.warn : p.muted, 1.4, [4, 3]);
      S.hLine(ctx, 174, hbX - 34, ho1Y, [[c50X, ho1Y]], 1.4, highActive ? p.warn : p.muted);
      S.line(ctx, icX + icW, lo1Y, hbX - 34, lo1Y, state === 0 ? p.good : p.muted, 1.4, [4, 3]);

      // ---- 电流回路 ----
      if (state === 0) {
        const loopPts = [[18, yRail], [d6X, yRail], [d6X, vb1Y], [c50X, vb1Y], [c50X, vs1Y], [hbX, vs1Y], [hbX, yGND], [18, yGND], [18, yRail]];
        S.flowPath(ctx, loopPts, tAcc, p.good, { nArrows: 4, nDots: 5 });
        S.stepBadges(ctx, [[84, yRail, '①'], [216, vb1Y, '②'], [412, vs1Y, '③'], [524, 240, '④']], p.good);
      } else if (!uvloTripped) {
        const loopPts = [[c50X, vb1Y], [174, vb1Y], [174, ho1Y], [hbX - 34, ho1Y], [hbX, ho1Y], [hbX, vs1Y], [c50X, vs1Y], [c50X, c50B]];
        S.flowPath(ctx, loopPts, tAcc, p.warn, { nArrows: 4, nDots: 5, hops: [[c50X, ho1Y]] });
        S.stepBadges(ctx, [[224, vb1Y, '①'], [392, ho1Y, '②'], [524, 162, '③'], [412, vs1Y, '④']], p.warn);
      }

      // ---- 右侧实时电压仪表 HUD ----
      Viz.draw.hud(ctx, w - 12, 14, 204, [
        { label: 'VB (悬浮轨)', value: vbNow.toFixed(1) + ' V', color: highActive ? p.warn : p.good },
        { label: 'VS (半桥中点)', value: vsNow.toFixed(1) + ' V', color: p.c },
        { label: 'uGS = VB−VS', value: ugsNow.toFixed(1) + ' V', color: uvloTripped ? p.danger : (highActive ? p.good : p.muted) },
        { divider: true },
        { label: 'C50 电压', value: vCap.toFixed(2) + ' V', color: uvloTripped ? p.danger : (vCap < 10 ? p.warn : p.good) },
        { label: '上管占空比 D', value: duty + ' %', color: duty >= 98 ? p.danger : (duty >= 92 ? p.warn : p.accent) },
        {
          label: '驱动状态',
          value: uvloTripped ? '⚠ UVLO 欠压' : (state === 0 ? '下管充电 ✔' : '悬浮供电 ✔'),
          color: uvloTripped ? p.danger : p.good
        }
      ], { palette: p, align: 'right', title: '自举电压仪表 HUD', rowHeight: 20, fontSize: 10.8 });

      // ---- 底部状态/报警栏 ----
      const barY = 276, barH = 50;
      const bannerCol = uvloTripped ? p.danger : (state === 0 ? p.good : p.warn);
      ctx.fillStyle = uvloTripped ? Viz.alpha(p.danger, Viz.isDark() ? 0.22 * flash : 0.14 * flash) : p.card;
      ctx.strokeStyle = Viz.alpha(bannerCol, uvloTripped ? 0.85 : 0.42);
      ctx.lineWidth = uvloTripped ? 1.8 : 1;
      Viz.roundRectPath(ctx, 18, barY, w - 36, barH, 8);
      ctx.fill();
      ctx.stroke();

      if (uvloTripped) {
        S.txt(ctx, '⚠ 100% 占空比欠压报警：无下管充电窗口 → C50 持续泄放跌破 UVLO(8.5V)，Q4 强制关断！', w / 2, barY + 16, p.danger, 11, 'center', { bold: true });
        S.txt(ctx, '工程对策：SVPWM 最大占空比限幅 ≤95%~97%，或改用隔离电源 / 电荷泵栅极驱动', w / 2, barY + 35, p.text, 10.5, 'center');
      } else if (state === 0) {
        S.txt(ctx, '充电回路：① VCC(+12V) → D6 正偏导通 → ② 给 C50 补电至 11.4V → ③ VS(0V) → ④ PGND', w / 2, barY + 16, p.good, 11, 'center', { bold: true });
        S.txt(ctx, `当前占空比 D=${duty}% → 下管充电窗口 ${(100 - duty)}%，C50 电量健康（${vCap.toFixed(1)}V > UVLO 8.5V）`, w / 2, barY + 35, p.muted, 10.5, 'center');
      } else {
        S.txt(ctx, `供电回路：① C50(+) → VB1(${vbNow.toFixed(1)}V) → HO1 → ② Q4栅极 → ③ VS(${vsNow.toFixed(0)}V) → ④ C50(−) ｜ D6 反偏阻断`, w / 2, barY + 16, p.warn, 10.8, 'center', { bold: true });
        S.txt(ctx, duty >= 98
          ? `⚠ 占空比 ${duty}% 几乎无下管补电窗口，C50 正在持续掉压 (${vCap.toFixed(2)}V → UVLO 8.5V)…`
          : `VB 被举升至 VBUS + ${vCap.toFixed(1)}V = ${vbNow.toFixed(1)}V，uGS 恒定维持 ${vCap.toFixed(1)}V（D=${duty}%）`,
        w / 2, barY + 35, duty >= 98 ? p.danger : p.muted, 10.5, 'center', { bold: duty >= 98 });
      }

      if (ro) {
        ro.textContent = uvloTripped
          ? `⚠ UVLO 欠压保护：C50=${vCap.toFixed(2)}V < 8.5V，上管关断！`
          : `D=${duty}%｜VB=${vbNow.toFixed(1)}V｜VS=${vsNow.toFixed(0)}V｜uGS=${ugsNow.toFixed(1)}V｜C50=${vCap.toFixed(2)}V`;
      }
    }

    const loop = Viz.createLoop('cv-bootstrap', {
      playing: false,
      playBtn: 'btn-bs-play',
      onFrame(dt) {
        tAcc += dt;
        if (dt > 0) {
          if (state === 0 && duty < 98) {
            // 充电态迅速补满
            vCap = Math.min(V_FULL, vCap + dt * 6.5);
          } else if (duty >= 98) {
            // 98~100% 占空比：持续泄放跌破 UVLO
            const rate = duty >= 100 ? 1.55 : 0.95;
            vCap = Math.max(5.0, vCap - dt * rate);
          } else {
            // 正常供电态趋向稳态纹波电压
            const tgt = targetSteadyVCap();
            vCap += (tgt - vCap) * Math.min(1, dt * 4);
          }
        }
        draw();
      }
    });

    const seg = bindExistingSeg(['btn-bs-charge', 'btn-bs-drive'], 0, idx => {
      state = idx;
      if (state === 0 && duty < 98) vCap = V_FULL;
      else if (state === 1 && duty < 98) vCap = targetSteadyVCap();
      loop.markDirty();
    });

    if (ctrl) {
      const sDuty = makeSlider('上管占空比 D', {
        min: 10, max: 100, step: 1, value: duty, fmt: v => v + '%'
      }, v => {
        duty = v;
        if (duty >= 98) {
          state = 1;
          seg.setActive(1);
          if (!loop.playing) loop.setPlaying(true);
        } else {
          vCap = targetSteadyVCap();
        }
        presetRow.setActive('');
        loop.markDirty();
      });

      const presetRow = makePresetRow('自举工况预设', [
        { key: 'norm', label: '正常 50%', active: true },
        { key: 'lim', label: '极限 95%' },
        { key: 'uvlo', label: '100% 占空比欠压报警' }
      ], key => {
        if (key === 'norm') {
          duty = 50; state = 0; vCap = V_FULL;
          seg.setActive(0); sDuty.set(50);
          loop.setPlaying(false);
        } else if (key === 'lim') {
          duty = 95; state = 1; vCap = 10.45;
          seg.setActive(1); sDuty.set(95);
          loop.setPlaying(true);
        } else if (key === 'uvlo') {
          duty = 100; state = 1; vCap = V_FULL;
          seg.setActive(1); sDuty.set(100);
          loop.setPlaying(true);
        }
        loop.markDirty();
      });

      insertBeforeReadout(ctrl, presetRow.el);
      insertBeforeReadout(ctrl, makeSliderGrid([sDuty]));
    }
  });

  /* ============================================================
     4. 图 7-3：电流采样电路 + 右侧实时采样窗口波形小图
        (cv-shunt, 860×360)
     ============================================================ */
  window.deferLesson('cv-shunt', function shuntSampling() {
    const cvObj = hwSetup('cv-shunt');
    if (!cvObj) return;
    const { ctx, w, h } = cvObj;
    const ro = document.getElementById('sh-readout');

    let mode = 0; // 0=三电阻 1=下桥臂两电阻 2=母线单电阻
    let tAcc = 0;
    const TXT = [
      '三电阻（相线采样）：每相独立串联 Rs，任意时刻连续可读相电流，无占空比盲区',
      '下桥臂两电阻：仅下管 ON 窗口可读（见 2.5），高占空比出现盲区，ic = −(ia+ib)',
      '母线单电阻：母线电流为 7 段式 SVPWM 拼块波，需在有效矢量 S1/S2 双点采样重构'
    ];

    const yT = 50, yB = 278;
    const legs = [118, 224, 330];
    const uT = 76, uB = 132;
    const lT = 192, lB = 248;
    const phY = [148, 164, 180];
    const mX = 418, mW = 104;

    function drawMiniWave(p) {
      const rx = 566, ry = 132, rw = 278, rh = 154;
      const rect = { x: rx, y: ry, w: rw, h: rh };

      if (mode === 0) {
        // 三电阻：全周期连续可读正弦
        const curNorm = (tAcc * 0.25) % 1;
        Viz.draw.scope(ctx, rect, {
          palette: p,
          title: '实时采样窗：全周期连续可读正弦',
          yMin: -1.25, yMax: 1.25,
          xMin: 0, xMax: 360, xUnit: '°',
          cursor: curNorm,
          grid: { xSteps: 4, ySteps: 4, subDiv: 1, showYTicks: false, tickSize: 9.5 },
          channels: [
            { label: 'ia', color: p.a, width: 2, fn: u => Math.cos(u * TAU) },
            { label: 'ib', color: p.b, width: 1.8, fn: u => Math.cos(u * TAU - TAU / 3) },
            { label: 'ic', color: p.c, width: 1.8, fn: u => Math.cos(u * TAU + TAU / 3) }
          ]
        });
        Viz.draw.badge(ctx, rx + rw - 6, ry + 14, '100% 占空比均有效 ✔', Viz.alpha(p.good, Viz.isDark() ? 0.24 : 0.14), {
          palette: p, align: 'right', textColor: p.good, border: Viz.alpha(p.good, 0.5), fontSize: 9.5, radius: 5
        });
      } else if (mode === 1) {
        // 下桥臂两电阻：有效窗口 + 高占空比盲区
        const curNorm = (tAcc * 0.28) % 1;
        Viz.draw.scope(ctx, rect, {
          palette: p,
          title: '下管 ON 采样窗 vs 高占空比盲区',
          yMin: -1.25, yMax: 1.25,
          xMin: 0, xMax: 100, xUnit: 'µs',
          cursor: curNorm,
          grid: { xSteps: 4, ySteps: 4, subDiv: 1, showYTicks: false, tickSize: 9.5 },
          channels: [
            { label: 'ia', color: p.a, width: 1.8, dash: [4, 3], fn: u => 0.85 * Math.sin(u * PI * 1.4 + 0.3) },
            { label: 'ib', color: p.b, width: 1.8, dash: [4, 3], fn: u => -0.7 * Math.cos(u * PI * 1.2) }
          ]
        });

        // 叠加绿色有效窗口（周期1：低占空比宽窗口）与红色盲区（周期2：高占空比窄窗口）
        ctx.save();
        // 有效窗口 1（u = 0.16..0.34）
        const w1x = rx + rw * 0.16, w1w = rw * 0.18;
        ctx.fillStyle = Viz.alpha(p.good, 0.20);
        ctx.fillRect(w1x, ry + 1, w1w, rh - 2);
        ctx.strokeStyle = Viz.alpha(p.good, 0.7);
        ctx.lineWidth = 1.2;
        ctx.strokeRect(w1x, ry + 1, w1w, rh - 2);
        S.txt(ctx, '下管 ON', w1x + w1w / 2, ry + 14, p.good, 9.2, 'center', { bold: true });
        S.txt(ctx, '可采 ✔', w1x + w1w / 2, ry + rh - 12, p.good, 9.2, 'center', { bold: true });
        // 采样点标记
        const s1y = ry + rh * (0.5 - 0.85 * Math.sin(0.25 * PI * 1.4 + 0.3) / 2.5);
        S.dot(ctx, rx + rw * 0.25, s1y, p.good, 4.5);

        // 高占空比盲区（u = 0.68..0.86）
        const b1x = rx + rw * 0.68, b1w = rw * 0.18;
        ctx.fillStyle = Viz.alpha(p.danger, 0.18);
        ctx.fillRect(b1x, ry + 1, b1w, rh - 2);
        ctx.strokeStyle = Viz.alpha(p.danger, 0.7);
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(b1x, ry + 1, b1w, rh - 2);
        ctx.setLineDash([]);
        S.txt(ctx, 'D>92%', b1x + b1w / 2, ry + 14, p.danger, 9.2, 'center', { bold: true });
        S.txt(ctx, '窗口盲区 ✕', b1x + b1w / 2, ry + rh - 12, p.danger, 9.2, 'center', { bold: true });
        ctx.restore();
      } else {
        // 母线单电阻：真实 7 段式母线拼块电流 + S1/S2 双采样点
        const curNorm = (tAcc * 0.25) % 1;
        // 7 段区间：[0..0.10] V0(0), [0.10..0.28] V1(+ia=0.85), [0.28..0.44] V2(-ic=0.42), [0.44..0.56] V7(0), 对称右半
        const ibusFn = u => {
          if (u < 0.10 || u > 0.90) return 0;
          if ((u >= 0.10 && u < 0.28) || (u > 0.72 && u <= 0.90)) return 0.86;
          if ((u >= 0.28 && u < 0.44) || (u > 0.56 && u <= 0.72)) return 0.42;
          return 0;
        };
        Viz.draw.scope(ctx, rect, {
          palette: p,
          title: '单电阻母线「拼块」电流 & S1/S2 双采样',
          yMin: -0.2, yMax: 1.25,
          xMin: 0, xMax: 50, xUnit: 'µs',
          cursor: curNorm,
          grid: { xSteps: 4, ySteps: 3, subDiv: 1, showYTicks: false, tickSize: 9.5 },
          channels: [
            { label: 'i_bus', color: p.warn, width: 2.3, fill: 0.22, samples: 260, fn: ibusFn }
          ]
        });

        // 标注 S1 (+ia) 与 S2 (-ic) 采样点
        const mapX = u => rx + u * rw;
        const mapY = v => ry + rh * (1 - (v - (-0.2)) / 1.45);
        const s1x = mapX(0.19), s1y = mapY(0.86);
        const s2x = mapX(0.36), s2y = mapY(0.42);
        S.line(ctx, s1x, ry + 4, s1x, ry + rh - 4, p.a, 1.3, [3, 2]);
        S.dot(ctx, s1x, s1y, p.a, 4.8);
        Viz.draw.badge(ctx, s1x, s1y - 16, 'S1:+ia', p.a, { palette: p, fontSize: 9.2, padX: 5, padY: 2, mono: true });

        S.line(ctx, s2x, ry + 4, s2x, ry + rh - 4, p.c, 1.3, [3, 2]);
        S.dot(ctx, s2x, s2y, p.c, 4.8);
        Viz.draw.badge(ctx, s2x, s2y - 16, 'S2:−ic', p.c, { palette: p, fontSize: 9.2, padX: 5, padY: 2, mono: true });

        S.txt(ctx, 'V0', mapX(0.05), ry + rh - 10, p.muted, 8.8, 'center', { mono: true });
        S.txt(ctx, 'V7', mapX(0.50), ry + rh - 10, p.muted, 8.8, 'center', { mono: true });
        S.txt(ctx, 'V0', mapX(0.95), ry + rh - 10, p.muted, 8.8, 'center', { mono: true });
        S.txt(ctx, 'ib = −(ia+ic)', rx + rw - 6, ry + 14, p.accent, 9.5, 'right', { bold: true, mono: true });
      }
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const pos = Math.floor(tAcc / 2.5) % 2 === 0;

      // ---- 左侧主回路 ----
      S.line(ctx, 32, yT, 400, yT, p.text, 2.8);
      if (mode === 2) {
        S.line(ctx, 32, yB, 56, yB, p.muted, 2.8);
        S.resistorH(ctx, 56, yB, 46, 'Rs 1mΩ', true, p);
        S.line(ctx, 102, yB, 400, yB, p.muted, 2.8);
      } else {
        S.line(ctx, 32, yB, 400, yB, p.muted, 2.8);
      }
      S.txt(ctx, 'VBUS', 66, yT - 14, p.text, 11.5, 'center', { bold: true, mono: true });
      S.txt(ctx, 'PGND', 54, yB + 16, p.muted, 10.5, 'center', { mono: true });

      legs.forEach((x, i) => {
        S.line(ctx, x, yT, x, uT, p.muted, 1.8);
        S.line(ctx, x, uB, x, lT, p.muted, 1.8);
        if (mode === 1) {
          S.line(ctx, x, lB, x, 254, p.muted, 1.8);
          if (i < 2) S.resistorV(ctx, x, 254, 18, 'Rs', true, p);
          else S.line(ctx, x, 254, x, yB, p.muted, 1.8);
        } else {
          S.line(ctx, x, lB, x, yB, p.muted, 1.8);
        }
        S.mosfetV(ctx, x, uT, uB, { on: i === 0 }, p);
        S.mosfetV(ctx, x, lT, lB, { on: i === 1 }, p);
        S.hLine(ctx, x, mX, phY[i], legs.slice(i + 1).map(l => [l, phY[i]]), 1.6, p.muted);
        S.dot(ctx, x, phY[i], p.muted, 2.5);
        S.dot(ctx, x, yB, p.muted, 2.5);
      });

      if (mode === 0) {
        phY.forEach(y => S.resistorH(ctx, 368, y, 24, '', true, p));
        S.txt(ctx, 'Rs 1mΩ ×3', 380, 134, p.warn, 9.5, 'center', { bold: true, mono: true });
      }

      // 电机盒
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(p.text, 0.3);
      ctx.lineWidth = 1.6;
      Viz.roundRectPath(ctx, mX, 132, mW, 96, 8);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, 'MA', mX + 10, phY[0], p.a, 9.5, 'left', { bold: true, mono: true });
      S.txt(ctx, 'MB', mX + 10, phY[1], p.b, 9.5, 'left', { bold: true, mono: true });
      S.txt(ctx, 'MC', mX + 10, phY[2], p.c, 9.5, 'left', { bold: true, mono: true });
      S.txt(ctx, '三相电机绕组', mX + mW / 2, 212, p.muted, 10, 'center');

      // 采样点箭头指示
      if (mode === 0) {
        Viz.draw.vector(ctx, 396, 110, 384, 126, { palette: p, color: p.warn, width: 1.8, head: 6, glow: false });
        S.txt(ctx, '采样点', 416, 108, p.warn, 10, 'left', { bold: true });
      } else if (mode === 1) {
        Viz.draw.vector(ctx, 84, 263, 108, 263, { palette: p, color: p.warn, width: 1.8, head: 6, glow: false });
        S.txt(ctx, '采样点', 78, 263, p.warn, 10, 'right', { bold: true });
      } else {
        Viz.draw.vector(ctx, 79, 244, 79, 268, { palette: p, color: p.warn, width: 1.8, head: 6, glow: false });
        S.txt(ctx, '采样点', 79, 234, p.warn, 10, 'center', { bold: true });
      }

      // 电流回路
      const loopPts = [
        [40, yT], [legs[0], yT], [legs[0], phY[0]], [mX + 54, phY[0]],
        [mX + 54, phY[1]], [legs[1], phY[1]], [legs[1], yB], [40, yB], [40, yT]
      ];
      const flowCol = pos ? p.good : p.c;
      S.flowPath(ctx, pos ? loopPts : loopPts.slice().reverse(), tAcc, flowCol, {
        nArrows: 3, nDots: 4, hops: [[legs[1], phY[0]], [legs[2], phY[0]], [legs[2], phY[1]]]
      });
      S.stepBadges(ctx, [[78, yT, '①'], [348, phY[0], '②'], [mX + 54, 156, '③'], [348, phY[1], '④'], [172, yB, '⑤']], flowCol);
      Viz.draw.badge(ctx, 212, yT - 14, pos ? '正半周 ia > 0' : '负半周 ia < 0', Viz.alpha(flowCol, Viz.isDark() ? 0.22 : 0.14), {
        palette: p, textColor: flowCol, border: Viz.alpha(flowCol, 0.5), fontSize: 10, mono: true
      });

      // ---- 右上：采样信号链 ----
      S.txt(ctx, '采样信号链  (V_ADC = G·i·Rs + Vref/2)', 704, 22, p.text, 11.2, 'center', { bold: true });
      const chain = [
        [562, 'Rs 压降', 'i·Rs (mV)', p.warn],
        [662, '差分运放', '×G + Vref/2', p.b],
        [762, 'ADC 12b', '→ MCU', p.c]
      ];
      chain.forEach(([x, a, b, col]) => {
        ctx.fillStyle = p.card;
        ctx.strokeStyle = Viz.alpha(col, 0.65);
        ctx.lineWidth = 1.4;
        Viz.roundRectPath(ctx, x, 38, 84, 48, 7);
        ctx.fill();
        ctx.stroke();
        S.txt(ctx, a, x + 42, 55, p.text, 11, 'center', { bold: true });
        S.txt(ctx, b, x + 42, 73, col, 9.2, 'center', { mono: true });
      });
      Viz.draw.vector(ctx, 647, 62, 661, 62, { palette: p, color: p.muted, width: 1.6, head: 5, glow: false });
      Viz.draw.vector(ctx, 747, 62, 761, 62, { palette: p, color: p.muted, width: 1.6, head: 5, glow: false });

      // ---- 右下：实时采样窗口波形小图 ----
      drawMiniWave(p);

      // ---- 底部说明条 ----
      ctx.fillStyle = p.card;
      ctx.strokeStyle = p.hudBorder;
      ctx.lineWidth = 1;
      Viz.roundRectPath(ctx, 18, 316, w - 36, 32, 8);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, TXT[mode], w / 2, 332, p.warn, 11.2, 'center', { bold: true });

      if (ro) ro.textContent = TXT[mode];
    }

    const loop = Viz.createLoop('cv-shunt', {
      playing: false,
      playBtn: 'btn-sh-play',
      onFrame(dt) {
        tAcc += dt;
        draw();
      }
    });

    bindExistingSeg(['btn-sh-3', 'btn-sh-2', 'btn-sh-1'], 0, idx => {
      mode = idx;
      loop.markDirty();
    });
  });

  /* ============================================================
     5. 图 7-4：Buck 辅助电源（可调 D & Vin + SW/iL 示波器 + 伏秒平衡）
        (cv-buck, 860×340)
     ============================================================ */
  window.deferLesson('cv-buck', function buckSupply() {
    const cvObj = hwSetup('cv-buck');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ro = document.getElementById('buck-readout');
    const ctrl = ensureControls(cv);

    const T_PER = 2.4; // 动画单周期秒数
    let vin = 24;      // 12 / 24 / 48 V
    let duty = 0.50;   // 0.15 .. 0.85
    let tAcc = 0;

    const yIn = 38, yGND = 254;
    const icX = 104, icY = 82, icW = 106, icH = 136;
    const swX = 166, swPinY = 144, d5X = 246, l1X0 = 278, l1W = 48, fbX = 362;

    function drawMiniScopes(p, phase, on, vout) {
      // 上示波器：SW 节点方波（显示 2 个周期）
      const sx = 576, sw = 268;
      const r1 = { x: sx, y: 122, w: sw, h: 64 };
      const curNorm = phase * 0.5; // 落在第 1 个周期内 [0..0.5]

      Viz.draw.scope(ctx, r1, {
        palette: p,
        title: `SW 节点方波 (0 ↔ ${vin}V) · 伏秒平衡面积相等`,
        yMin: -vin * 0.15, yMax: vin * 1.18,
        xMin: 0, xMax: 2, xUnit: 'T',
        cursor: curNorm,
        grid: { xSteps: 4, ySteps: 2, subDiv: 1, showXTicks: false, showYTicks: false },
        refLines: [{ y: vout, color: p.accent, label: `Vout=${vout.toFixed(1)}V`, dash: [4, 3] }],
        channels: [
          {
            label: 'V_SW',
            color: p.good,
            width: 2.1,
            samples: 260,
            fn: u => ((u * 2) % 1) < duty ? vin : 0
          }
        ]
      });

      // 填充正/负伏秒面积（第 1 周期）
      const mapX = u => r1.x + u * r1.w;
      const mapY = v => r1.y + r1.h * (1 - (v - (-vin * 0.15)) / (vin * 1.33));
      const yVout = mapY(vout);
      const yVin = mapY(vin);
      const yZero = mapY(0);
      ctx.save();
      ctx.fillStyle = Viz.alpha(p.good, 0.22);
      ctx.fillRect(mapX(0), yVin, mapX(duty * 0.5) - mapX(0), yVout - yVin);
      ctx.fillStyle = Viz.alpha(p.warn, 0.22);
      ctx.fillRect(mapX(duty * 0.5), yVout, mapX(0.5) - mapX(duty * 0.5), yZero - yVout);
      ctx.restore();

      // 下示波器：电感电流 iL 三角波
      const r2 = { x: sx, y: 208, w: sw, h: 64 };
      const iAvg = 1.2;
      // 纹波幅值正比于 D*(1-D)*Vin
      const rippleHalf = Viz.clamp(0.06 + (vin / 48) * duty * (1 - duty) * 2.2, 0.10, 0.55);
      const iLFn = u => {
        const ph = (u * 2) % 1;
        if (ph < duty) return iAvg - rippleHalf + (2 * rippleHalf) * (ph / duty);
        return iAvg + rippleHalf - (2 * rippleHalf) * ((ph - duty) / (1 - duty));
      };

      Viz.draw.scope(ctx, r2, {
        palette: p,
        title: `电感电流 iL 三角波 (ΔiL ≈ ${(rippleHalf * 2).toFixed(2)}A)`,
        yMin: 0.2, yMax: 2.2,
        xMin: 0, xMax: 2, xUnit: 'T',
        cursor: curNorm,
        grid: { xSteps: 4, ySteps: 2, subDiv: 1, showYTicks: false, tickSize: 9 },
        refLines: [{ y: iAvg, color: p.muted, label: 'I_load', dash: [3, 3] }],
        channels: [
          { label: 'iL', color: on ? p.good : p.warn, width: 2.2, fill: 0.18, samples: 240, fn: iLFn }
        ]
      });
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const phase = (tAcc % T_PER) / T_PER;
      const on = phase < duty;
      const vout = vin * duty;
      const vlOn = vin - vout;
      const vlOff = vout;
      const actCol = on ? p.good : p.warn;

      // ---- 电源轨 ----
      S.line(ctx, 26, yIn, 104, yIn, p.text, 2.8);
      S.line(ctx, 26, yGND, 556, yGND, p.muted, 2.8);
      S.txt(ctx, `VBUS (${vin}V)`, 68, yIn - 13, p.text, 11.2, 'center', { bold: true, mono: true });
      S.txt(ctx, 'PGND', 110, yGND - 12, p.muted, 10, 'center', { mono: true });

      // 输入电容
      S.capV(ctx, 50, yIn, yGND, p);
      S.dot(ctx, 50, yIn, p.text, 2.6);
      S.dot(ctx, 50, yGND, p.muted, 2.6);
      S.txt(ctx, 'C22', 64, 152, p.muted, 9.5, 'left', { mono: true });

      // ---- U2 TPS54560 ----
      S.icBox(ctx, icX, icY, icW, icH, 'TPS54560', 'Buck 60V/3A', p);
      S.line(ctx, 88, yIn, 88, 126, p.muted, 1.8);
      S.line(ctx, 88, 126, icX, 126, p.muted, 1.5);
      S.dot(ctx, 88, yIn, p.text, 2.6);
      S.txt(ctx, 'VIN', 100, 118, p.muted, 9.2, 'right', { mono: true });
      S.line(ctx, icX, 194, 88, 194, p.muted, 1.5);
      S.line(ctx, 88, 194, 88, yGND, p.muted, 1.8);
      S.dot(ctx, 88, yGND, p.muted, 2.6);
      S.txt(ctx, 'GND', 100, 186, p.muted, 9.2, 'right', { mono: true });

      // 内部开关动画
      S.line(ctx, icX, 126, swX, 126, p.muted, 1.5);
      S.line(ctx, swX, 126, swX, 132, actCol, 2);
      S.line(ctx, swX, 141, swX, swPinY, actCol, 2);
      ctx.save();
      if (on) {
        ctx.fillStyle = p.good;
        Viz.roundRectPath(ctx, swX - 5.5, 131.5, 11, 10, 2);
        ctx.fill();
      } else {
        ctx.fillStyle = p.card;
        ctx.strokeStyle = p.muted;
        ctx.lineWidth = 1.6;
        Viz.roundRectPath(ctx, swX - 5.5, 131.5, 11, 10, 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      S.txt(ctx, on ? 'ON' : 'OFF', swX - 18, 137, on ? p.good : p.muted, 9.5, 'right', { bold: true, mono: true });
      S.line(ctx, swX, swPinY, icX + icW, swPinY, actCol, 2);
      S.txt(ctx, 'SW', icX + icW + 6, swPinY - 10, actCol, 9.5, 'left', { bold: true, mono: true });

      // FB 反馈线
      S.hLine(ctx, icX + icW, 330, 184, [[d5X, 184]], 1.4, p.muted);
      S.txt(ctx, 'FB', icX + icW + 6, 175, p.muted, 9.2, 'left', { mono: true });

      // ---- SW → L1 → Vout ----
      S.line(ctx, icX + icW, swPinY, l1X0, swPinY, actCol, 2);
      S.dot(ctx, d5X, swPinY, actCol, 3);
      S.inductorH(ctx, l1X0, swPinY, l1W, on ? p.good : p.warn, true);
      S.txt(ctx, 'L1 6.8μH', l1X0 + l1W / 2, swPinY - 16, actCol, 10, 'center', { bold: true, mono: true });
      S.line(ctx, l1X0 + l1W, swPinY, 532, swPinY, p.text, 2);
      S.txt(ctx, `VOUT ${vout.toFixed(1)}V`, 432, swPinY - 14, p.accent, 11.2, 'center', { bold: true, mono: true });

      // ---- D5 续流二极管（阴极朝上）----
      S.diodeV(ctx, d5X, swPinY, yGND, { dir: 'up', active: !on, name: 'D5', labelX: 12 }, p);

      // ---- 反馈分压 R15 / R17 ----
      S.line(ctx, fbX, swPinY, fbX, 166, p.muted, 1.4);
      S.dot(ctx, fbX, swPinY, p.muted, 2.4);
      S.resistorV(ctx, fbX, 166, 30, 'R15', false, p);
      S.line(ctx, fbX, 196, fbX, 206, p.muted, 1.4);
      S.dot(ctx, fbX, 201, p.muted, 2.4);
      S.resistorV(ctx, fbX, 206, 30, 'R17', false, p);
      S.line(ctx, fbX, 236, fbX, yGND, p.muted, 1.4);
      S.dot(ctx, fbX, yGND, p.muted, 2.4);
      S.line(ctx, fbX, 201, 330, 201, p.muted, 1.4);
      S.line(ctx, 330, 201, 330, 184, p.muted, 1.4);

      // ---- 输出电容 & 负载 ----
      S.capV(ctx, 444, swPinY, yGND, p);
      S.capV(ctx, 470, swPinY, yGND, p);
      S.dot(ctx, 444, swPinY, p.muted, 2.4);
      S.dot(ctx, 444, yGND, p.muted, 2.4);
      S.dot(ctx, 470, swPinY, p.muted, 2.4);
      S.dot(ctx, 470, yGND, p.muted, 2.4);
      S.txt(ctx, 'C23/24', 457, 238, p.muted, 9.2, 'center', { mono: true });

      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(p.text, 0.3);
      ctx.lineWidth = 1.5;
      Viz.roundRectPath(ctx, 510, 178, 44, 58, 6);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, '负载', 532, 207, p.text, 10.5, 'center', { bold: true });
      S.line(ctx, 532, swPinY, 532, 178, p.muted, 1.6);
      S.line(ctx, 532, 236, 532, yGND, p.muted, 1.6);
      S.dot(ctx, 532, swPinY, p.muted, 2.4);
      S.dot(ctx, 532, yGND, p.muted, 2.4);

      // ---- 电流回路 ----
      if (on) {
        const loopPts = [
          [34, yIn], [88, yIn], [88, 126], [swX, 126], [swX, swPinY],
          [l1X0 + l1W, swPinY], [532, swPinY], [532, yGND], [34, yGND], [34, yIn]
        ];
        S.flowPath(ctx, loopPts, tAcc, p.good, { nArrows: 4, nDots: 5 });
        S.stepBadges(ctx, [[64, yIn, '①'], [226, swPinY, '②'], [342, swPinY, '③'], [532, 162, '④'], [320, yGND, '⑤']], p.good);
      } else {
        const loopPts = [
          [d5X, yGND], [d5X, swPinY], [l1X0 + l1W, swPinY], [532, swPinY], [532, yGND], [d5X, yGND]
        ];
        S.flowPath(ctx, loopPts, tAcc, p.warn, { nArrows: 3, nDots: 4 });
        S.stepBadges(ctx, [[d5X, 232, '①'], [342, swPinY, '②'], [532, 162, '③'], [398, yGND, '④']], p.warn);
      }

      // ---- 右上：伏秒平衡实时 HUD ----
      Viz.draw.hud(ctx, w - 14, 12, 272, [
        { label: '输入 V_in', value: vin.toFixed(0) + ' V', color: p.text },
        { label: '占空比 D', value: Math.round(duty * 100) + ' %', color: p.accent },
        { label: 'V_out = D·V_in', value: vout.toFixed(2) + ' V', color: p.good },
        { label: '电感阶段', value: on ? '储能 ↑' : '释能 ↓', color: actCol },
        { label: '正向伏秒', value: (vlOn * duty).toFixed(2) + ' V·T', color: p.good },
        { label: '反向伏秒', value: (vlOff * (1 - duty)).toFixed(2) + ' V·T', color: p.warn }
      ], { palette: p, align: 'right', cols: 2, title: '伏秒平衡实时校验 (VL+·D = VL−·(1−D) ✔)', rowHeight: 19, fontSize: 10.2 });

      // ---- 右下：SW 方波 + iL 三角波示波器 ----
      drawMiniScopes(p, phase, on, vout);

      // ---- 底部回路说明 + 电源链 ----
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(actCol, 0.4);
      ctx.lineWidth = 1;
      Viz.roundRectPath(ctx, 18, 282, 540, 44, 8);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, on
        ? `导通储能：① VBUS(${vin}V) → ② SW → ③ L1(vL=+${vlOn.toFixed(1)}V) → ④ 负载 → ⑤ PGND`
        : `关断续流：PGND → ① D5 续流 → ② L1(vL=−${vlOff.toFixed(1)}V) → ③ 负载 → ④ PGND`,
      288, 297, actCol, 10.8, 'center', { bold: true });
      S.txt(ctx, `稳态伏秒平衡：(${vin}−${vout.toFixed(1)})×${duty.toFixed(2)} = ${vout.toFixed(1)}×${(1 - duty).toFixed(2)} = ${(vlOn * duty).toFixed(2)} V·T`, 288, 315, p.muted, 10, 'center', { mono: true });

      // 右下角板上电源链胶囊
      Viz.draw.badge(ctx, 710, 304, `电源链：${vin}V → Buck ${vout.toFixed(1)}V → LDO 3.3V`, p.card, {
        palette: p, textColor: p.muted, border: p.hudBorder, fontSize: 10, mono: true, radius: 7
      });

      if (ro) {
        ro.textContent = `${on ? '储能阶段 (SW=ON)' : '续流阶段 (D5=ON)'}｜Vin=${vin}V, D=${Math.round(duty * 100)}% → Vout=${vout.toFixed(2)}V`;
      }
    }

    const loop = Viz.createLoop('cv-buck', {
      playing: false,
      playBtn: 'btn-buck-play',
      onFrame(dt) {
        tAcc += dt;
        draw();
      }
    });

    if (ctrl) {
      const vinSeg = makeSegGroup('输入 Vbus', [
        { label: '12V', value: 12 },
        { label: '24V', value: 24 },
        { label: '48V', value: 48 }
      ], vin, v => {
        vin = v;
        loop.markDirty();
      });

      const sDuty = makeSlider('占空比 D', {
        min: 15, max: 85, step: 1, value: Math.round(duty * 100),
        fmt: v => v + '%'
      }, v => {
        duty = v / 100;
        loop.markDirty();
      });

      insertBeforeReadout(ctrl, vinSeg.el);
      insertBeforeReadout(ctrl, makeSliderGrid([sDuty]));
    }
  });

  /* ============================================================
     6. 图 8-1：TIM1 中心对齐全景时序（修复采样窗宽度 & 死区标注 +
        JEOC→FOC ISR 窗口 + 浅色高对比 + 工程预设）
        (cv-tim1-timing, 880×600)
     ============================================================ */
  window.deferLesson('cv-tim1-timing', function tim1Timing() {
    const cvObj = hwSetup('cv-tim1-timing');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ctrl = ensureControls(cv);

    const ARR = 4249;
    const FCK = 170e6;
    const TPWM = 50; // µs
    const CCR4 = ARR - 3;

    const X0 = 128, X1 = w - 92;
    const R = {
      tri: { top: 64, bot: 174 },
      ch1: { hi: 204, lo: 234 },
      ch1n: { hi: 254, lo: 284 },
      mos: { y: 312, h: 30 },
      oc4: { hi: 390, lo: 416 },
      adc: { y: 446, h: 46 },
      axis: 520,
      legend: 576
    };

    const xOf = phi => X0 + phi * (X1 - X0);
    const cntOf = phi => ARR * (1 - Math.abs(2 * phi - 1));
    const yTri = cnt => R.tri.bot - (cnt / ARR) * (R.tri.bot - R.tri.top);

    let phi = 0.5, slow = false, dtC = 40, duty = 68;
    const CCR1 = () => Math.round((duty / 100) * ARR);

    // 2=上管ON, 1=死区(两管都关), 0=下管ON
    function mosState(pNorm) {
      const d = cntOf(pNorm) - CCR1();
      if (dtC > 0 && Math.abs(d) <= dtC / 2) return 1;
      return d < 0 ? 2 : 0;
    }

    const playBtn = document.getElementById('btn-t1-play');
    const slowBtn = document.getElementById('btn-t1-slow');
    const tSlider = document.getElementById('t1-time');
    const dSlider = document.getElementById('t1-dt');
    const uSlider = document.getElementById('t1-duty');
    const readout = document.getElementById('t1-readout');

    function digi(row, onFn, color) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      let prev = null;
      for (let i = 0; i <= 1000; i++) {
        const u = i / 1000, x = xOf(u), y = onFn(u) ? row.hi : row.lo;
        if (prev === null) ctx.moveTo(x, y);
        else if (prev !== y) { ctx.lineTo(x, prev); ctx.lineTo(x, y); }
        else ctx.lineTo(x, y);
        prev = y;
      }
      ctx.stroke();
      ctx.restore();
    }

    function baseLine(y, p) {
      S.line(ctx, X0 - 18, y, X1 + 6, y, p.grid, 1);
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const ccr1 = CCR1();
      const dtNs = dtC * (2 / FCK) * 1e9; // CKD=DIV2 → t_DTS = 2/170MHz = 11.76ns

      /* ---------- 修复 Bug 1：精准对称采样窗口（扣除死区半宽） ---------- */
      // 下管 ON 满足 cntOf(phi) > ccr1 + dtC/2  =>  |phi - 0.5| < (ARR - ccr1 - dtC/2)/(2*ARR)
      const halfPhi = Math.max(0, (ARR - ccr1 - dtC / 2) / (2 * ARR));
      const winUs = halfPhi * 2 * TPWM;
      const winTight = winUs < 3.0;
      const winCol = winTight ? p.danger : p.accent;
      const winX0 = xOf(0.5 - halfPhi);
      const winX1 = xOf(0.5 + halfPhi);

      if (halfPhi > 0.001) {
        ctx.save();
        ctx.fillStyle = Viz.alpha(winCol, Viz.isDark() ? 0.14 : 0.12);
        ctx.fillRect(winX0, R.tri.top - 10, winX1 - winX0, R.adc.y + R.adc.h - R.tri.top + 14);
        ctx.strokeStyle = Viz.alpha(winCol, 0.45);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(winX0, R.tri.top - 10); ctx.lineTo(winX0, R.adc.y + R.adc.h + 4);
        ctx.moveTo(winX1, R.tri.top - 10); ctx.lineTo(winX1, R.adc.y + R.adc.h + 4);
        ctx.stroke();
        ctx.restore();
      }
      S.line(ctx, xOf(0.5), R.tri.top - 10, xOf(0.5), R.adc.y + R.adc.h + 4, winCol, 1.2, [4, 4]);
      Viz.draw.badge(
        ctx, xOf(0.5), 24,
        winTight ? `⚠ 采样窗口被压缩：仅 ${winUs.toFixed(1)} µs` : `采样窗口（下管全通）：${winUs.toFixed(1)} µs`,
        Viz.alpha(winCol, Viz.isDark() ? 0.22 : 0.14),
        { palette: p, textColor: winCol, border: Viz.alpha(winCol, 0.55), fontSize: 11, mono: true, radius: 6 }
      );

      /* ---------- ① 计数器三角波 ---------- */
      S.txt(ctx, '① 计数器 CNT（中心对齐模式 1：0 → ARR → 0）', 14, R.tri.top - 18, p.text, 11.8, 'left', { bold: true });
      baseLine(R.tri.bot + 4, p);
      S.line(ctx, X0 - 18, R.tri.top, X1 + 6, R.tri.top, p.muted, 1, [3, 3]);
      S.line(ctx, X0, yTri(ccr1), X1, yTri(ccr1), Viz.alpha(p.a, 0.85), 1.5, [5, 4]);

      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= 400; i++) {
        const u = i / 400;
        if (i === 0) ctx.moveTo(xOf(u), yTri(cntOf(u)));
        else ctx.lineTo(xOf(u), yTri(cntOf(u)));
      }
      ctx.strokeStyle = p.text;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();

      S.txt(ctx, 'ARR=' + ARR, X0 - 10, R.tri.top, p.muted, 10.5, 'right', { mono: true });
      S.txt(ctx, '0', X0 - 10, R.tri.bot, p.muted, 10.5, 'right', { mono: true });
      S.txt(ctx, 'CCR1=' + ccr1, X1 + 10, yTri(ccr1), p.a, 10.5, 'left', { bold: true, mono: true });
      S.txt(ctx, '上数 →', xOf(0.24), R.tri.bot + 16, p.muted, 10);
      S.txt(ctx, '← 下数', xOf(0.76), R.tri.bot + 16, p.muted, 10);

      /* ---------- ②③ 互补输出 ---------- */
      S.txt(ctx, '② CH1 → A 相上管栅极', 14, R.ch1.hi - 12, p.a, 11.5, 'left', { bold: true });
      S.txt(ctx, '③ CH1N → A 相下管栅极', 14, R.ch1n.hi - 12, p.b, 11.5, 'left', { bold: true });
      [R.ch1, R.ch1n].forEach(r => { baseLine(r.hi, p); baseLine(r.lo, p); });
      digi(R.ch1, u => mosState(u) === 2, p.a);
      digi(R.ch1n, u => mosState(u) === 0, p.b);
      S.txt(ctx, 'ON', X0 - 10, R.ch1.hi, p.muted, 10, 'right', { mono: true });
      S.txt(ctx, 'OFF', X0 - 10, R.ch1.lo, p.muted, 10, 'right', { mono: true });
      S.txt(ctx, '上管通', X1 + 10, R.ch1.hi, p.a, 10.5, 'left', { bold: true });
      S.txt(ctx, '下管通', X1 + 10, R.ch1n.hi, p.b, 10.5, 'left', { bold: true });

      /* ---------- ④ MOS 桥臂实际状态带 ---------- */
      S.txt(ctx, '④ A 相桥臂实际状态', 14, R.mos.y - 13, p.text, 11.5, 'left', { bold: true });
      const seg = 900;
      for (let i = 0; i < seg; i++) {
        const p0 = i / seg, p1 = (i + 1) / seg, s = mosState(p0);
        const fill = s === 2 ? p.a : (s === 1 ? p.warn : p.b);
        ctx.fillStyle = fill;
        ctx.fillRect(xOf(p0) - 0.5, R.mos.y, xOf(p1) - xOf(p0) + 1.1, R.mos.h);
      }
      ctx.strokeStyle = Viz.alpha(p.text, 0.22);
      ctx.lineWidth = 1;
      ctx.strokeRect(X0, R.mos.y, X1 - X0, R.mos.h);

      // 高对比度条内文字（浅色/深色均锐利可读）
      const hiTxtCol = Viz.contrastText(p.a);
      const loTxtCol = Viz.contrastText(p.b);
      const leftHiW = (ccr1 / ARR) * 0.5;
      if (leftHiW > 0.08) {
        S.txt(ctx, '上管 ON', xOf(leftHiW * 0.5), R.mos.y + R.mos.h / 2, hiTxtCol, 11, 'center', { bold: true });
        S.txt(ctx, '上管 ON', xOf(1 - leftHiW * 0.5), R.mos.y + R.mos.h / 2, hiTxtCol, 11, 'center', { bold: true });
      }
      if (halfPhi > 0.055) {
        S.txt(ctx, '下管 ON', xOf(0.5), R.mos.y + R.mos.h / 2, loTxtCol, 11, 'center', { bold: true });
      }
      S.txt(ctx, '状态', X0 - 10, R.mos.y + R.mos.h / 2, p.muted, 10, 'right');

      /* ---------- 修复 Bug 2：死区标注精准指向真实上下管切换边沿 ---------- */
      if (dtC > 0 && duty > 2 && duty < 98) {
        const dtCenterL = (ccr1 / ARR) * 0.5;
        const dtCenterR = 1 - dtCenterL;
        const dtLx = xOf(dtCenterL);
        const dtRx = xOf(dtCenterR);
        // 死区边沿高亮放大指示线
        S.line(ctx, dtLx, R.mos.y - 14, dtLx, R.mos.y + R.mos.h + 8, p.warn, 1.4, [2, 2]);
        S.line(ctx, dtRx, R.mos.y - 14, dtRx, R.mos.y + R.mos.h + 10, p.warn, 1.5, [2, 2]);
        // 胶囊标注拉在右侧死区边沿（避开左侧行 ⑤ 标题，绝不压盖）
        const lblX = Viz.clamp(dtRx, xOf(0.5) + 92, X1 - 88);
        S.line(ctx, dtRx, R.mos.y + R.mos.h + 4, lblX, R.mos.y + R.mos.h + 14, p.warn, 1.4);
        Viz.draw.badge(ctx, lblX, R.mos.y + R.mos.h + 17, `死区 ${dtNs.toFixed(0)}ns（两管都关）`, p.warn, {
          palette: p, fontSize: 10, mono: true, padX: 7, padY: 2.5, radius: 5
        });
      }

      /* ---------- ⑤ OC4REF 扳机 ---------- */
      S.txt(ctx, '⑤ CH4 的 OC4REF（Mode 2, CCR4=ARR−3，无物理引脚）', 14, R.oc4.hi - 11, p.warn, 11.5, 'left', { bold: true });
      baseLine(R.oc4.hi, p);
      baseLine(R.oc4.lo, p);
      digi(R.oc4, u => cntOf(u) > CCR4, p.warn);
      S.txt(ctx, '扳机脉冲', X1 + 10, R.oc4.hi, p.warn, 10.5, 'left', { bold: true });
      const trigPhi = 0.5 - 3 / (2 * ARR);
      const ax = xOf(trigPhi);
      Viz.draw.vector(ctx, ax, R.oc4.hi - 2, ax, R.oc4.lo + 14, { palette: p, color: p.warn, width: 2, head: 6, glow: false });
      S.txt(ctx, '↑ 上升沿触发 ADC 注入', ax + 10, R.oc4.lo + 12, p.warn, 10.5, 'left', { bold: true });

      /* ---------- ⑥ ADC 注入转换 + JEOC → FOC ISR 计算窗口 ---------- */
      S.txt(ctx, '⑥ ADC 注入 + JEOC → FOC ISR 计算窗口（触发段放大示意）', 14, R.adc.y - 10, p.text, 11.5, 'left', { bold: true });
      S.line(ctx, ax, R.oc4.lo, ax, R.adc.y + R.adc.h + 4, p.muted, 1, [2, 3]);

      const bh = R.adc.h - 14;
      const by = R.adc.y + 6;
      const bw1 = 44, bw2 = 82, bwIsr = Math.max(115, X1 - (ax + bw1 + bw2 + 26));

      // 采样 59 ns
      ctx.fillStyle = p.c;
      Viz.roundRectPath(ctx, ax + 2, by, bw1, bh, 5);
      ctx.fill();
      const fgC = Viz.contrastText(p.c);
      S.txt(ctx, '采样', ax + 2 + bw1 / 2, by + 11, fgC, 10, 'center', { bold: true });
      S.txt(ctx, '59ns', ax + 2 + bw1 / 2, by + 24, fgC, 9, 'center', { mono: true });

      // 12bit SAR ≈353 ns
      const x2 = ax + 2 + bw1 + 4;
      ctx.fillStyle = p.dq;
      Viz.roundRectPath(ctx, x2, by, bw2, bh, 5);
      ctx.fill();
      const fgQ = Viz.contrastText(p.dq);
      S.txt(ctx, '12b SAR', x2 + bw2 / 2, by + 11, fgQ, 10, 'center', { bold: true });
      S.txt(ctx, '≈353ns', x2 + bw2 / 2, by + 24, fgQ, 9, 'center', { mono: true });

      // JEOC 中断节点
      const xJeoc = x2 + bw2 + 9;
      S.dot(ctx, xJeoc, by + bh / 2, p.warn, 5);
      S.txt(ctx, 'JEOC', xJeoc, by - 7, p.warn, 9.2, 'center', { bold: true, mono: true });

      // FOC ISR 计算窗口占用条
      const xIsr = xJeoc + 9;
      ctx.fillStyle = p.purple;
      Viz.roundRectPath(ctx, xIsr, by, bwIsr, bh, 5);
      ctx.fill();
      const fgP = Viz.contrastText(p.purple);
      S.txt(ctx, 'FOC ISR 计算 (~25 µs)', xIsr + bwIsr / 2, by + 11, fgP, 10.2, 'center', { bold: true });
      S.txt(ctx, 'Clarke→Park→PI→SVPWM→写CCR', xIsr + bwIsr / 2, by + 24, fgP, 8.8, 'center', { mono: true });

      /* ---------- 时间轴 ---------- */
      S.line(ctx, X0, R.axis, X1, R.axis, p.grid, 1.2);
      for (let k = 0; k <= 4; k++) {
        const x = xOf(k / 4);
        S.line(ctx, x, R.axis, x, R.axis + 5, p.muted, 1.2);
        S.txt(ctx, (k * TPWM / 4).toFixed(1) + ' µs', x, R.axis + 16, p.muted, 10, 'center', { mono: true });
      }
      S.txt(ctx, '1 PWM 周期 = 2×ARR ≈ 8500 计数 = 50 µs @170 MHz (PSC=0)', X1, R.axis + 34, p.muted, 10.2, 'right');

      /* ---------- 游标 ---------- */
      const xc = xOf(phi), cntNow = Math.round(cntOf(phi));
      S.line(ctx, xc, R.tri.top - 10, xc, R.axis, Viz.alpha(p.text, 0.78), 1.5);
      S.dot(ctx, xc, yTri(cntOf(phi)), p.text, 4.5);

      /* ---------- 底部图例 ---------- */
      const lg = [
        ['上管 ON', p.a],
        ['死区(两管关)', p.warn],
        ['下管 ON', p.b],
        ['ADC 采样/转换', p.c],
        ['FOC ISR 耗时', p.purple]
      ];
      let lx = 26;
      lg.forEach(([t, col]) => {
        ctx.fillStyle = col;
        Viz.roundRectPath(ctx, lx, R.legend - 7, 14, 14, 3);
        ctx.fill();
        S.txt(ctx, t, lx + 20, R.legend, p.muted, 10.5, 'left');
        lx += 20 + t.length * 10.5 + 24;
      });

      if (readout) {
        const st = mosState(phi);
        const txt = st === 2 ? '上管导通' : (st === 1 ? '死区(两管都关·续流)' : '下管导通(可采样)');
        readout.textContent = `t=${(phi * TPWM).toFixed(1)}µs｜CNT=${cntNow}｜CCR1=${ccr1}｜${txt}｜死区 ${dtNs.toFixed(0)}ns｜下管窗 ${winUs.toFixed(1)}µs`;
      }
    }

    const loop = Viz.createLoop('cv-tim1-timing', {
      playing: false,
      playBtn: playBtn,
      onFrame(dt) {
        if (dt > 0) {
          phi = (phi + dt / (slow ? 18 : 3.2)) % 1;
          if (tSlider) tSlider.value = String(Math.round(phi * 1000));
        }
        draw();
      }
    });

    if (slowBtn) {
      slowBtn.addEventListener('click', () => {
        slow = !slow;
        slowBtn.textContent = slow ? '🐢 慢放中 ×0.15' : '🐢 慢放 ×0.15';
        slowBtn.classList.toggle('active', slow);
      });
    }
    if (tSlider) tSlider.addEventListener('input', () => { phi = +tSlider.value / 1000; loop.markDirty(); });
    if (dSlider) dSlider.addEventListener('input', () => { dtC = +dSlider.value; presetRow && presetRow.setActive(''); loop.markDirty(); });
    if (uSlider) uSlider.addEventListener('input', () => { duty = +uSlider.value; presetRow && presetRow.setActive(''); loop.markDirty(); });

    let presetRow = null;
    if (ctrl) {
      presetRow = makePresetRow('工程时序预设', [
        { key: 'std', label: '20kHz 标配 470ns', active: true },
        { key: 'highD', label: '高占空比 95% 采样窗压缩' },
        { key: 'bigDt', label: '大死区 1.2µs 警示' }
      ], key => {
        if (key === 'std') { duty = 68; dtC = 40; phi = 0.5; }
        else if (key === 'highD') { duty = 95; dtC = 40; phi = 0.5; }
        else if (key === 'bigDt') { duty = 72; dtC = 102; phi = 0.36; }
        if (uSlider) uSlider.value = String(duty);
        if (dSlider) dSlider.value = String(dtC);
        if (tSlider) tSlider.value = String(Math.round(phi * 1000));
        loop.markDirty();
      });
      insertBeforeReadout(ctrl, presetRow.el);
    }
  });

  /* ============================================================
     7. 图 8-2：PSC / ARR / CCR / CNT 联动（动态 CNT 扫描游标 +
        PWM Mode 1 vs Mode 2 + 20kHz 一键复位）
        (cv-psc-arr, 880×420)
     ============================================================ */
  window.deferLesson('cv-psc-arr', function regConcept() {
    const cvObj = hwSetup('cv-psc-arr');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ctrl = ensureControls(cv);

    const FCK = 170e6;
    let psc = 0, arr = 4249, duty = 68, pwmMode = 1; // pwmMode: 1 (CNT<CCR=HIGH) | 2 (CNT>CCR=HIGH)
    let phi = 0.22; // 扫描相位 0..1

    const sP = document.getElementById('rg-psc');
    const sA = document.getElementById('rg-arr');
    const sD = document.getElementById('rg-duty');
    const ro = document.getElementById('rg-readout');

    function card(x, y, ww, hh, name, val, sub, color, p) {
      ctx.save();
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(color, 0.78);
      ctx.lineWidth = 1.6;
      Viz.roundRectPath(ctx, x, y, ww, hh, 9);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      S.txt(ctx, name, x + ww / 2, y + 17, color, 12.2, 'center', { bold: true });
      S.txt(ctx, val, x + ww / 2, y + 41, p.text, 16.5, 'center', { bold: true, mono: true });
      S.txt(ctx, sub, x + ww / 2, y + 63, p.muted, 10, 'center');
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const fck = FCK / (psc + 1);
      // RM0440 中心对齐精确公式：f_PWM = f_CK_CNT / (2 * ARR)
      const fpwm = fck / (2 * Math.max(1, arr));
      const ccr = Math.round((duty / 100) * arr);
      const cntNow = Math.round(arr * (1 - Math.abs(2 * phi - 1)));
      const outHigh = pwmMode === 1 ? (cntNow < ccr) : (cntNow > ccr);
      const ok20k = Math.abs(fpwm - 20000) < 12;

      /* ---- 顶部四张寄存器卡片 ---- */
      const cw = 196, chh = 80, cy = 18, gap = 18;
      const xs = [26, 26 + (cw + gap), 26 + 2 * (cw + gap), 26 + 3 * (cw + gap)];
      card(xs[0], cy, cw, chh, 'PSC  预分频器', String(psc), '170 MHz ÷ (PSC+1)', p.c, p);
      card(xs[1], cy, cw, chh, 'ARR  自动重装载', String(arr), '决定 PWM 周期与分辨率', p.a, p);
      card(xs[2], cy, cw, chh, 'CCR  比较阈值', String(ccr), '每 50µs 由 SVPWM 改写', p.b, p);
      card(
        xs[3], cy, cw, chh,
        'CNT  实时计数',
        String(cntNow),
        outHigh
          ? (pwmMode === 1 ? 'CNT < CCR → 输出 HIGH' : 'CNT > CCR → 输出 HIGH')
          : (pwmMode === 1 ? 'CNT ≥ CCR → 输出 LOW' : 'CNT ≤ CCR → 输出 LOW'),
        outHigh ? p.good : p.accent, p
      );

      /* ---- 计算链 ---- */
      const cy2 = 122;
      S.txt(ctx, '170 MHz', xs[0] + cw / 2, cy2, p.muted, 11.5, 'center', { mono: true });
      S.txt(ctx, '÷(PSC+1)', xs[0] + cw / 2, cy2 + 18, p.c, 10.5, 'center', { bold: true, mono: true });
      S.txt(ctx, (fck / 1e6).toFixed(2) + ' MHz', xs[1] + cw / 2, cy2, p.text, 12.5, 'center', { bold: true, mono: true });
      S.txt(ctx, '÷(2×ARR)', xs[1] + cw / 2, cy2 + 18, p.a, 10.5, 'center', { bold: true, mono: true });
      S.txt(ctx, (fpwm / 1000).toFixed(2) + ' kHz', xs[2] + cw / 2, cy2, ok20k ? p.good : p.warn, 13.5, 'center', { bold: true, mono: true });
      S.txt(ctx, 'PWM 频率', xs[2] + cw / 2, cy2 + 18, p.muted, 10.5, 'center');
      S.txt(ctx, `Mode ${pwmMode} · ${(pwmMode === 1 ? duty : 100 - duty).toFixed(0)}%`, xs[3] + cw / 2, cy2, p.warn, 13, 'center', { bold: true, mono: true });
      S.txt(ctx, pwmMode === 1 ? '高电平居谷底 (CH1~3)' : '高电平居顶点 (CH4扳机)', xs[3] + cw / 2, cy2 + 18, p.muted, 10, 'center');

      Viz.draw.vector(ctx, xs[0] + cw - 2, cy2 + 6, xs[1] + 2, cy2 + 6, { palette: p, color: p.muted, width: 1.6, head: 5, glow: false });
      Viz.draw.vector(ctx, xs[1] + cw - 2, cy2 + 6, xs[2] + 2, cy2 + 6, { palette: p, color: p.muted, width: 1.6, head: 5, glow: false });
      Viz.draw.vector(ctx, xs[2] + cw - 2, cy2 + 6, xs[3] + 2, cy2 + 6, { palette: p, color: p.muted, width: 1.6, head: 5, glow: false });

      /* ---- 波形区：三角波 CNT + CCR 比较线 + 实时扫描游标 ---- */
      const WX0 = 140, WX1 = w - 66, WTop = 180, WBot = 282;
      const xOf = u => WX0 + u * (WX1 - WX0);
      const yOfCnt = cVal => WBot - (cVal / Math.max(1, arr)) * (WBot - WTop);

      S.line(ctx, WX0 - 12, WBot + 4, WX1 + 4, WBot + 4, p.grid, 1);
      S.line(ctx, WX0 - 12, WTop, WX1 + 4, WTop, p.muted, 1, [3, 3]);
      S.txt(ctx, 'ARR=' + arr, WX0 - 10, WTop, p.a, 10.2, 'right', { bold: true, mono: true });
      S.txt(ctx, '0', WX0 - 10, WBot, p.muted, 10, 'right', { mono: true });

      // 三角波 CNT
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= 360; i++) {
        const u = i / 360;
        const cvVal = arr * (1 - Math.abs(2 * u - 1));
        if (i === 0) ctx.moveTo(xOf(u), yOfCnt(cvVal));
        else ctx.lineTo(xOf(u), yOfCnt(cvVal));
      }
      ctx.strokeStyle = p.text;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
      S.txt(ctx, 'CNT', WX1 + 8, (WTop + WBot) / 2, p.text, 10.5, 'left', { bold: true, mono: true });

      // CCR 水平比较刻线
      const yccr = yOfCnt(ccr);
      S.line(ctx, WX0 - 12, yccr, WX1 + 4, yccr, p.b, 1.8, [5, 4]);
      S.txt(ctx, 'CCR=' + ccr, WX0 - 10, yccr, p.b, 10.2, 'right', { bold: true, mono: true });

      /* ---- PWM 输出方波（支持 Mode 1 / Mode 2） ---- */
      const PY0 = 306, PY1 = 342;
      S.line(ctx, WX0 - 12, PY1, WX1 + 4, PY1, p.grid, 1);
      const outCol = pwmMode === 1 ? p.a : p.warn;

      // 高电平区域底色填充
      ctx.save();
      ctx.fillStyle = Viz.alpha(outCol, 0.16);
      for (let i = 0; i < 360; i++) {
        const u0 = i / 360, u1 = (i + 1) / 360;
        const cVal = arr * (1 - Math.abs(2 * u0 - 1));
        const hi = pwmMode === 1 ? (cVal < ccr) : (cVal > ccr);
        if (hi) ctx.fillRect(xOf(u0), PY0, xOf(u1) - xOf(u0) + 0.6, PY1 - PY0);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      let prevY = null;
      for (let i = 0; i <= 500; i++) {
        const u = i / 500;
        const cVal = arr * (1 - Math.abs(2 * u - 1));
        const hi = pwmMode === 1 ? (cVal < ccr) : (cVal > ccr);
        const y = hi ? PY0 : PY1;
        const x = xOf(u);
        if (prevY === null) ctx.moveTo(x, y);
        else if (prevY !== y) { ctx.lineTo(x, prevY); ctx.lineTo(x, y); }
        else ctx.lineTo(x, y);
        prevY = y;
      }
      ctx.strokeStyle = outCol;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      ctx.restore();

      S.txt(ctx, `PWM Mode ${pwmMode}`, WX0 - 10, (PY0 + PY1) / 2, outCol, 10.5, 'right', { bold: true });
      S.txt(ctx, pwmMode === 1 ? '规则：CNT < CCR → HIGH' : '规则：CNT > CCR → HIGH', WX1, PY0 - 11, p.muted, 10, 'right', { mono: true });

      /* ---- 实时 CNT 扫描游标 ---- */
      const xc = xOf(phi);
      const yc = yOfCnt(cntNow);
      const yp = outHigh ? PY0 : PY1;
      S.line(ctx, xc, WTop - 10, xc, PY1 + 6, Viz.alpha(p.accent, 0.85), 1.6, [4, 3]);
      // CNT 点光晕
      ctx.fillStyle = Viz.alpha(p.accent, 0.28);
      ctx.beginPath(); ctx.arc(xc, yc, 8, 0, TAU); ctx.fill();
      S.dot(ctx, xc, yc, p.accent, 4.2);
      // PWM 点光晕
      S.dot(ctx, xc, yp, outCol, 4.2);
      Viz.draw.badge(ctx, Viz.clamp(xc, WX0 + 52, WX1 - 52), WTop - 16, `CNT=${cntNow} ${outHigh ? 'HIGH' : 'LOW'}`, p.hudBg, {
        palette: p, textColor: outHigh ? p.good : p.muted, border: Viz.alpha(p.accent, 0.5), fontSize: 10, mono: true, radius: 5
      });

      /* ---- 公式与提示 ---- */
      S.txt(ctx, 'f_PWM = f_CK_CNT / (2 × ARR)     占空比 = CCR / ARR  (中心对齐 · RM0440)', w / 2, 372, p.text, 12, 'center', { bold: true, mono: true });
      const tip = ok20k
        ? '✔ 当前已精确匹配 20.00 kHz 工程标配（PSC=0, ARR=4250/4249，占空比分辨率 12.05 bit）'
        : '⚠ 当前频率偏离 20 kHz —— FOC 工程中 PSC 固定为 0、ARR 锁死定频，实时调压只改 CCR';
      S.txt(ctx, tip, w / 2, 396, ok20k ? p.good : p.warn, 11, 'center', { bold: true });

      if (ro) {
        ro.textContent = `Mode ${pwmMode}｜PSC=${psc}｜ARR=${arr} → f_PWM=${(fpwm / 1000).toFixed(2)} kHz (T=${(1e6 / fpwm).toFixed(1)}µs)｜CCR=${ccr}｜CNT=${cntNow}→${outHigh ? 'HIGH' : 'LOW'}`;
      }
    }

    const loop = Viz.createLoop('cv-psc-arr', {
      playing: false,
      onFrame(dt) {
        if (dt > 0) {
          phi = (phi + dt * 0.28) % 1;
        }
        draw();
      }
    });

    if (sP) sP.addEventListener('input', () => { psc = +sP.value; loop.markDirty(); });
    if (sA) sA.addEventListener('input', () => { arr = +sA.value; loop.markDirty(); });
    if (sD) sD.addEventListener('input', () => { duty = +sD.value; loop.markDirty(); });

    if (ctrl) {
      const playBtn = makeBtn('▶ 播放 CNT 扫描', () => loop.togglePlay());
      loop.onUpdate(() => {
        playBtn.textContent = loop.playing ? '⏸ 暂停扫描' : '▶ 播放 CNT 扫描';
        playBtn.classList.toggle('active', loop.playing);
      });

      const modeSeg = makeSegGroup('PWM 模式', [
        { label: 'Mode 1 (CH1~3)', value: 1 },
        { label: 'Mode 2 (CH4扳机)', value: 2 }
      ], pwmMode, v => {
        pwmMode = v;
        loop.markDirty();
      });

      const presetRow = makePresetRow('一键预设', [
        { key: 'std20k', label: '20kHz 工程标配 (PSC=0, ARR=4250)', active: true },
        { key: 'ch4trig', label: 'CH4 扳机示意 (Mode 2, 96%)' }
      ], key => {
        if (key === 'std20k') {
          psc = 0; arr = 4250; duty = 68; pwmMode = 1;
        } else if (key === 'ch4trig') {
          psc = 0; arr = 4250; duty = 96; pwmMode = 2; phi = 0.5;
        }
        if (sP) sP.value = String(psc);
        if (sA) sA.value = String(arr);
        if (sD) sD.value = String(duty);
        modeSeg.setValue(pwmMode);
        loop.markDirty();
      });

      ctrl.insertBefore(playBtn, ctrl.firstChild);
      insertBeforeReadout(ctrl, modeSeg.el);
      insertBeforeReadout(ctrl, presetRow.el);
    }
  });

  /* ============================================================
     8. 图 8-3：三相逆变桥 + 真实 SVPWM 开关状态时间轴
        （修复三线重叠 & 颜色快照 + 电角度 θe / 调制度 m 滑块）
        (cv-bridge-mos, 880×450)
     ============================================================ */
  window.deferLesson('cv-bridge-mos', function bridgeMOS() {
    const cvObj = hwSetup('cv-bridge-mos');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ctrl = ensureControls(cv);

    const ARR = 4249, TPWM = 50;
    let phi = 0.5;     // PWM 周期相位 0..1
    let thetaDeg = 30; // 电角度 θe (0..360°)
    let modIdx = 0.72; // 调制度 m (0.10..1.15)

    const playBtn = document.getElementById('btn-bm-play');
    const tSlider = document.getElementById('bm-time');
    const ro = document.getElementById('bm-readout');

    const X0 = 96, X1 = w - 38;
    const rowY = [252, 304, 356];
    const rowH = 26;
    const xOf = u => X0 + u * (X1 - X0);
    const cntOf = u => ARR * (1 - Math.abs(2 * u - 1));

    // 真实七段式 SVPWM（等价最小-最大零序注入）
    function calcSvpwmDuties(deg, m) {
      const rad = (deg * PI) / 180;
      const k = m / SQRT3;
      const va = k * Math.cos(rad);
      const vb = k * Math.cos(rad - TAU / 3);
      const vc = k * Math.cos(rad + TAU / 3);
      const vZero = -0.5 * (Math.max(va, vb, vc) + Math.min(va, vb, vc));
      return [
        Viz.clamp(0.5 + va + vZero, 0.01, 0.995),
        Viz.clamp(0.5 + vb + vZero, 0.01, 0.995),
        Viz.clamp(0.5 + vc + vZero, 0.01, 0.995)
      ];
    }

    const stateOf = (d, u) => (cntOf(u) < Math.round(d * ARR) ? 2 : 0);

    function vectorName(st) {
      const code = `${st[0] === 2 ? 1 : 0}${st[1] === 2 ? 1 : 0}${st[2] === 2 ? 1 : 0}`;
      const map = { '000': 'V0', '100': 'V1', '110': 'V2', '010': 'V3', '011': 'V4', '001': 'V5', '101': 'V6', '111': 'V7' };
      return `${map[code]}(${code})`;
    }

    function drawMos(x, y, on, col, p) {
      ctx.save();
      if (on) {
        ctx.fillStyle = Viz.alpha(col, Viz.isDark() ? 0.28 : 0.20);
        Viz.roundRectPath(ctx, x - 21, y - 4, 42, 38, 7);
        ctx.fill();
      }
      ctx.fillStyle = on ? col : p.card;
      ctx.strokeStyle = on ? col : p.muted;
      ctx.lineWidth = on ? 2.2 : 1.4;
      Viz.roundRectPath(ctx, x - 16, y, 32, 30, 5);
      ctx.fill();
      ctx.stroke();

      // 沟道线条
      const innerCol = on ? Viz.contrastText(col) : p.muted;
      ctx.strokeStyle = innerCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 7); ctx.lineTo(x + 8, y + 23);
      ctx.stroke();
      S.txt(ctx, on ? 'ON' : 'OFF', x - 3, y + 15, innerCol, 8.8, 'center', { bold: true, mono: true });
      ctx.restore();
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const cnt = cntOf(phi);
      const duties = calcSvpwmDuties(thetaDeg, modIdx);
      // 实时从 Viz.palette() 取色（彻底修复 PH 颜色快照 Bug）
      const PH = [
        { name: 'U', d: duties[0], col: p.a },
        { name: 'V', d: duties[1], col: p.b },
        { name: 'W', d: duties[2], col: p.c }
      ];
      const st = PH.map(ph => stateOf(ph.d, phi));
      const allLow = st.every(s => s === 0);
      const vecStr = vectorName(st);

      /* ================= 上半部分：三相桥（修复三线重叠） ================= */
      const busY = 44, gndY = 178;
      const armX = [215, 365, 515];
      const phaseY = [98, 111, 124]; // 三层清晰错开的正交走线！
      const mCx = 664, mCy = 111, mR = 28;

      S.txt(ctx, '三相逆变桥 · 实时开关状态（按 SVPWM 占空比驱动）', 136, 20, p.text, 12, 'left', { bold: true });
      S.line(ctx, 136, busY, 566, busY, p.text, 2.5);
      S.txt(ctx, 'V+ 母线', 128, busY, p.warn, 11, 'right', { bold: true });
      S.line(ctx, 136, gndY, 566, gndY, p.muted, 2.5);
      S.txt(ctx, 'V− (分流电阻)', 128, gndY, p.muted, 11, 'right');

      // 先画桥臂竖线与三层错开水平相线（带跳线弧）
      PH.forEach((ph, i) => {
        const x = armX[i];
        S.line(ctx, x, busY, x, 58, p.muted, 1.8);
        S.line(ctx, x, 88, x, 134, p.muted, 1.8);
        S.line(ctx, x, 164, x, gndY, p.muted, 1.8);
        S.dot(ctx, x, busY, p.text, 2.6);
        S.dot(ctx, x, gndY, p.muted, 2.6);

        // 三层错开水平走线（跨过右侧桥臂处画跳线弧）
        const hops = armX.slice(i + 1).map(lx => [lx, phaseY[i]]);
        const wireCol = st[i] === 2 ? ph.col : Viz.alpha(ph.col, 0.55);
        S.hLine(ctx, x, mCx - mR, phaseY[i], hops, st[i] === 2 ? 2.4 : 1.7, wireCol);
        S.dot(ctx, x, phaseY[i], ph.col, 3.6);
        S.dot(ctx, mCx - mR, phaseY[i], ph.col, 3);
        S.txt(ctx, ph.name, mCx - mR - 14, phaseY[i] - 6, ph.col, 9.5, 'right', { bold: true, mono: true });
      });

      // 再画 6 颗 MOSFET + 电流箭头
      PH.forEach((ph, i) => {
        const x = armX[i];
        drawMos(x, 58, st[i] === 2, ph.col, p);
        drawMos(x, 134, st[i] === 0, ph.col, p);
        S.txt(ctx, ph.name + '+', x + 26, 73, st[i] === 2 ? ph.col : p.muted, 10.8, 'left', { bold: st[i] === 2, mono: true });
        S.txt(ctx, ph.name + '−', x + 26, 149, st[i] === 0 ? ph.col : p.muted, 10.8, 'left', { bold: st[i] === 0, mono: true });
        if (st[i] === 2) Viz.draw.vector(ctx, x - 26, 68, x - 26, 86, { palette: p, color: ph.col, width: 2, head: 5.5, glow: false });
        if (st[i] === 0) Viz.draw.vector(ctx, x - 26, 140, x - 26, 158, { palette: p, color: ph.col, width: 2, head: 5.5, glow: false });
      });

      // 电机三相绕组圆符号
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(p.text, 0.38);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mCx, mCy, mR, 0, TAU);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, 'M', mCx, mCy - 5, p.text, 15, 'center', { bold: true });
      S.txt(ctx, '3~', mCx, mCy + 11, p.muted, 10, 'center');

      // 右上角 SVPWM 实时 HUD
      const maxD = Math.max(duties[0], duties[1], duties[2]);
      const winHalf = Math.max(0, (1 - maxD) / 2);
      const winUs = winHalf * 2 * TPWM;
      const winCol = winUs < 2.0 ? p.danger : (winUs < 5.0 ? p.warn : p.good);

      Viz.draw.hud(ctx, w - 14, 14, 158, [
        { label: '当前矢量', value: vecStr, color: allLow ? p.good : p.accent },
        { label: '电角度 θe', value: thetaDeg.toFixed(0) + '°', color: p.text },
        { label: '调制度 m', value: modIdx.toFixed(2), color: modIdx > 1.0 ? p.danger : p.warn },
        { label: 'V0 采样窗', value: winUs.toFixed(1) + ' µs', color: winCol }
      ], { palette: p, align: 'right', title: 'SVPWM 实时参数', rowHeight: 19, fontSize: 10.2 });

      // 状态总结条
      const bannerTxt = allLow
        ? `✔ ${vecStr} 零矢量：三相下管同时导通，当前 V0 采样窗口宽 ${winUs.toFixed(1)} µs`
        : (winUs < 2.0
          ? `⚠ 调制度 m=${modIdx.toFixed(2)} 过高：最大占空比 ${(maxD * 100).toFixed(1)}%，V0 采样窗被压窄至 ${winUs.toFixed(1)} µs！`
          : `当前处于有效矢量 ${vecStr}；唯有 CNT 靠近 ARR 顶点时三相才同时切至下管导通`);
      S.txt(ctx, bannerTxt, 136, 204, allLow ? p.good : (winUs < 2.0 ? p.danger : p.muted), 11.2, 'left', { bold: allLow || winUs < 2.0 });

      /* ================= 下半部分：U/V/W 时间轴状态 ================= */
      const winX0 = xOf(0.5 - winHalf);
      const winX1 = xOf(0.5 + winHalf);
      ctx.save();
      ctx.fillStyle = Viz.alpha(winCol, Viz.isDark() ? 0.16 : 0.13);
      ctx.fillRect(winX0, rowY[0] - 16, winX1 - winX0, rowY[2] + rowH + 12 - (rowY[0] - 16));
      ctx.restore();
      S.line(ctx, xOf(0.5), rowY[0] - 16, xOf(0.5), rowY[2] + rowH + 8, winCol, 1.3, [4, 4]);
      Viz.draw.badge(ctx, xOf(0.5), rowY[0] - 24, `V0 采样窗口 (${winUs.toFixed(1)} µs)`, Viz.alpha(winCol, Viz.isDark() ? 0.24 : 0.15), {
        palette: p, textColor: winCol, border: Viz.alpha(winCol, 0.55), fontSize: 10.2, mono: true, radius: 5
      });

      PH.forEach((ph, i) => {
        const y = rowY[i];
        S.txt(ctx, ph.name + ' 相', X0 - 14, y + rowH / 2, ph.col, 12, 'right', { bold: true });
        // 精确三段矩形（无须 700 次循环，零锯齿！）
        const edge = ph.d * 0.5;
        // 下管 ON 底色
        ctx.fillStyle = Viz.alpha(p.grid, Viz.isDark() ? 0.85 : 0.65);
        ctx.fillRect(X0, y, X1 - X0, rowH);
        // 左右上管 ON 实心块
        ctx.fillStyle = ph.col;
        ctx.fillRect(X0, y, xOf(edge) - X0, rowH);
        ctx.fillRect(xOf(1 - edge), y, X1 - xOf(1 - edge), rowH);
        ctx.strokeStyle = Viz.alpha(p.text, 0.25);
        ctx.lineWidth = 1;
        ctx.strokeRect(X0, y, X1 - X0, rowH);

        const fgOn = Viz.contrastText(ph.col);
        if (edge > 0.085) {
          S.txt(ctx, '上管ON', xOf(edge * 0.5), y + rowH / 2, fgOn, 10, 'center', { bold: true });
          S.txt(ctx, '上管ON', xOf(1 - edge * 0.5), y + rowH / 2, fgOn, 10, 'center', { bold: true });
        }
        if (1 - ph.d > 0.14) {
          S.txt(ctx, '下管ON', xOf(0.5), y + rowH / 2, p.text, 10, 'center', { bold: true });
        }
        // 占空比角标
        Viz.draw.badge(ctx, X1 - 6, y - 10, `${(ph.d * 100).toFixed(1)}%`, p.hudBg, {
          palette: p, align: 'right', textColor: ph.col, border: Viz.alpha(ph.col, 0.45), fontSize: 9.5, mono: true, padX: 5, padY: 1.5, radius: 4
        });
      });

      /* 时间轴与游标 */
      const axY = rowY[2] + rowH + 22;
      S.line(ctx, X0, axY, X1, axY, p.grid, 1.2);
      for (let k = 0; k <= 4; k++) {
        const x = xOf(k / 4);
        S.line(ctx, x, axY, x, axY + 5, p.muted, 1.2);
        if (k !== 2) S.txt(ctx, (k * TPWM / 4).toFixed(1) + ' µs', x, axY + 16, p.muted, 10, 'center', { mono: true });
      }
      S.txt(ctx, '25.0 µs · CNT = ARR 顶点', xOf(0.5), axY + 16, winCol, 10.2, 'center', { bold: true, mono: true });

      const xc = xOf(phi);
      S.line(ctx, xc, rowY[0] - 16, xc, axY, Viz.alpha(p.text, 0.85), 1.6);
      S.dot(ctx, xc, axY, p.text, 3.5);

      if (ro) {
        const onStr = PH.map((ph, i) => ph.name + (st[i] === 2 ? '+上' : '−下')).join(' ');
        ro.textContent = `t=${(phi * TPWM).toFixed(1)}µs｜${vecStr}｜${onStr}｜θe=${thetaDeg}°, m=${modIdx.toFixed(2)}｜V0窗=${winUs.toFixed(1)}µs`;
      }
    }

    const loop = Viz.createLoop('cv-bridge-mos', {
      playing: false,
      playBtn: playBtn,
      onFrame(dt) {
        if (dt > 0) {
          phi = (phi + dt / 4.8) % 1;
          if (tSlider) tSlider.value = String(Math.round(phi * 1000));
        }
        draw();
      }
    });

    if (tSlider) tSlider.addEventListener('input', () => { phi = +tSlider.value / 1000; loop.markDirty(); });

    if (ctrl) {
      const sTheta = makeSlider('电角度 θe', {
        min: 0, max: 360, step: 1, value: thetaDeg, fmt: v => v + '°'
      }, v => { thetaDeg = v; presetRow.setActive(''); loop.markDirty(); });

      const sMod = makeSlider('调制度 m', {
        min: 0.10, max: 1.15, step: 0.01, value: modIdx, fmt: v => v.toFixed(2)
      }, v => { modIdx = v; presetRow.setActive(''); loop.markDirty(); });

      const presetRow = makePresetRow('调制工况预设', [
        { key: 'mid', label: '标准调制 m=0.72', active: true },
        { key: 'high', label: '接近满调制 m=0.98 (窗口压窄)' },
        { key: 'over', label: '过调制 m=1.12 (盲区警示)' }
      ], key => {
        if (key === 'mid') { modIdx = 0.72; thetaDeg = 30; }
        else if (key === 'high') { modIdx = 0.98; thetaDeg = 30; phi = 0.5; }
        else if (key === 'over') { modIdx = 1.12; thetaDeg = 30; phi = 0.5; }
        sMod.set(modIdx);
        sTheta.set(thetaDeg);
        if (tSlider) tSlider.value = String(Math.round(phi * 1000));
        loop.markDirty();
      });

      insertBeforeReadout(ctrl, presetRow.el);
      insertBeforeReadout(ctrl, makeSliderGrid([sTheta, sMod]));
    }
  });

  /* ============================================================
     9. 图 8-4：电流采集链路（多硬件规格预设 + 满量程/LSB联动 +
        削顶饱和提示 + 高对比度排版）
        (cv-curr-chain, 880×360)
     ============================================================ */
  window.deferLesson('cv-curr-chain', function currChain() {
    const cvObj = hwSetup('cv-curr-chain');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ctrl = ensureControls(cv);

    const VREF = 3.3, VOFF = 1.65, ADC_MAX = 4095, ADC_MID = 2048;

    const SPECS = {
      ch8: {
        key: 'ch8',
        label: 'Ch8 教程板 5mΩ×30',
        title: 'Ch8 教程板 · 5 mΩ × 30（反相运放）',
        rsh: 0.005,
        rshTxt: '5 mΩ',
        gain: 30,
        inv: true,
        sliderMin: -120, sliderMax: 120, sliderScale: 10, initVal: 45 // ±12.0 A
      },
      ch14: {
        key: 'ch14',
        label: 'Ch14 实板 50mΩ×20 INA240',
        title: 'Ch14 实板 4310 · 50 mΩ × 20（INA240 同相）',
        rsh: 0.050,
        rshTxt: '50 mΩ',
        gain: 20,
        inv: false,
        sliderMin: -180, sliderMax: 180, sliderScale: 100, initVal: 80 // ±1.80 A
      },
      highI: {
        key: 'highI',
        label: '高流版 2mΩ×20',
        title: '高流功率板 · 2 mΩ × 20（同相电流检测）',
        rsh: 0.002,
        rshTxt: '2 mΩ',
        gain: 20,
        inv: false,
        sliderMin: -450, sliderMax: 450, sliderScale: 10, initVal: 180 // ±45.0 A
      }
    };

    let spec = SPECS.ch8;
    let I = 4.5;
    let sweepT = 0;

    const iSlider = document.getElementById('cc-i');
    const sweepBtn = document.getElementById('btn-cc-sweep');
    const readout = document.getElementById('cc-readout');

    function applySpec(key) {
      spec = SPECS[key] || SPECS.ch8;
      I = spec.initVal / spec.sliderScale;
      if (iSlider) {
        iSlider.min = String(spec.sliderMin);
        iSlider.max = String(spec.sliderMax);
        iSlider.value = String(spec.initVal);
      }
      sweepT = 0;
      loop.setPlaying(false);
      loop.markDirty();
    }

    function drawBox(x, y, ww, hh, title, value, sub, color, p) {
      ctx.save();
      ctx.fillStyle = p.card;
      ctx.strokeStyle = Viz.alpha(color, 0.8);
      ctx.lineWidth = 1.6;
      Viz.roundRectPath(ctx, x, y, ww, hh, 9);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      S.txt(ctx, title, x + ww / 2, y + 17, p.muted, 10.6, 'center', { bold: true });
      S.txt(ctx, value, x + ww / 2, y + 44, color, 15.5, 'center', { bold: true, mono: true });
      S.txt(ctx, sub, x + ww / 2, y + 68, p.muted, 9.5, 'center', { mono: true });
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const maPerLsb = (VREF * 1000) / ADC_MAX / spec.gain / spec.rsh;
      const iFs = (VOFF) / (spec.gain * spec.rsh); // 理论满量程电流 (A)
      const ushMv = I * spec.rsh * 1000;
      const vRaw = spec.inv ? (VOFF - I * spec.rsh * spec.gain) : (VOFF + I * spec.rsh * spec.gain);
      const clipped = vRaw < 0 || vRaw > VREF;
      const vOut = Viz.clamp(vRaw, 0, VREF);
      const code = Math.round((vOut / VREF) * ADC_MAX);
      const iBack = ((spec.inv ? (ADC_MID - code) : (code - ADC_MID)) * maPerLsb) / 1000;
      const pDiss = iFs * iFs * spec.rsh;

      // 顶部硬件规格标识
      Viz.draw.badge(ctx, 24, 21, '当前硬件规格：' + spec.title, Viz.alpha(p.accent, Viz.isDark() ? 0.20 : 0.12), {
        palette: p, align: 'left', textColor: p.accent, border: Viz.alpha(p.accent, 0.45), fontSize: 11, radius: 6
      });
      if (clipped) {
        Viz.draw.badge(ctx, w - 24, 21, '⚠ ADC 输入削顶饱和！读数失真', p.danger, {
          palette: p, align: 'right', fontSize: 10.8, radius: 6
        });
      }

      // 5 个级联方块
      const bw = 148, bh = 84, y0 = 44, gap = 22;
      const xs = [24, 24 + (bw + gap), 24 + 2 * (bw + gap), 24 + 3 * (bw + gap), 24 + 4 * (bw + gap)];
      drawBox(xs[0], y0, bw, bh, '① 相电流 I', Viz.fmt(I, 2, true) + ' A', `满量程 ±${iFs.toFixed(2)} A`, p.text, p);
      drawBox(xs[1], y0, bw, bh, `② 分流电阻 ${spec.rshTxt}`, Viz.fmt(ushMv, 1, true) + ' mV', `U = I × ${spec.rshTxt}`, p.a, p);
      drawBox(xs[2], y0, bw, bh, `③ 运放 ×${spec.gain} ${spec.inv ? '反相' : '同相'}`, vOut.toFixed(3) + ' V', clipped ? '⚠ 削顶限幅!' : '含 1.65V 偏置', clipped ? p.danger : p.b, p);
      drawBox(xs[3], y0, bw, bh, '④ ADC 12b / 3.3V', 'code = ' + code, `零点 ${ADC_MID}`, clipped ? p.danger : p.c, p);
      drawBox(xs[4], y0, bw, bh, '⑤ 软件安培还原', Viz.fmt(iBack, 2, true) + ' A', `${maPerLsb.toFixed(2)} mA/LSB`, clipped ? p.danger : p.accent, p);

      for (let i = 0; i < 4; i++) {
        Viz.draw.vector(ctx, xs[i] + bw + 3, y0 + bh / 2, xs[i + 1] - 3, y0 + bh / 2, {
          palette: p, color: p.muted, width: 1.8, head: 6, glow: false
        });
      }

      /* ---- 下左：ADC 输入电压标尺 (0V ~ 3.3V) ---- */
      const sx = 32, sy = 194, sw = 516, sh = 34;
      S.txt(ctx, 'ADC 输入电压标尺（0 V ~ 3.3 V）', sx, sy - 22, p.text, 11.5, 'left', { bold: true });
      ctx.fillStyle = Viz.alpha(p.grid, 0.7);
      Viz.roundRectPath(ctx, sx, sy, sw, sh, 7);
      ctx.fill();

      const frac = Viz.clamp(vOut / VREF, 0, 1);
      const grad = ctx.createLinearGradient(sx, 0, sx + sw, 0);
      grad.addColorStop(0, p.a);
      grad.addColorStop(0.5, p.accent);
      grad.addColorStop(1, p.b);
      ctx.fillStyle = Viz.alpha(clipped ? p.danger : p.accent, 0.16);
      // 填充当前值进度条
      ctx.save();
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.85;
      Viz.roundRectPath(ctx, sx, sy, Math.max(4, sw * frac), sh, 7);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = clipped ? p.danger : Viz.alpha(p.text, 0.35);
      ctx.lineWidth = clipped ? 1.8 : 1.1;
      Viz.roundRectPath(ctx, sx, sy, sw, sh, 7);
      ctx.stroke();

      // 1.65V 零点竖线
      S.line(ctx, sx + sw * 0.5, sy - 7, sx + sw * 0.5, sy + sh + 7, p.text, 1.3, [3, 3]);
      S.txt(ctx, '1.65 V (零点 2048)', sx + sw * 0.5, sy + sh + 18, p.text, 10.5, 'center', { bold: true, mono: true });
      S.txt(ctx, '0 V (code 0)', sx, sy + sh + 18, p.muted, 10, 'left', { mono: true });
      S.txt(ctx, '3.3 V (code 4095)', sx + sw, sy + sh + 18, p.muted, 10, 'right', { mono: true });

      // 游标三角与电压读数
      const px = sx + sw * frac;
      ctx.fillStyle = clipped ? p.danger : p.text;
      ctx.beginPath();
      ctx.moveTo(px, sy - 2); ctx.lineTo(px - 6, sy - 11); ctx.lineTo(px + 6, sy - 11);
      ctx.closePath();
      ctx.fill();
      Viz.draw.badge(ctx, Viz.clamp(px, sx + 48, sx + sw - 48), sy - 24, `${vOut.toFixed(3)} V`, p.hudBg, {
        palette: p, textColor: clipped ? p.danger : p.accent, border: Viz.alpha(clipped ? p.danger : p.accent, 0.55),
        fontSize: 10.5, mono: true, radius: 5
      });

      // 换算工程公式提示
      const signHint = spec.inv ? '(2048 − code)' : '(code − 2048)';
      S.txt(ctx, `软件公式：I = ${signHint} × ${maPerLsb.toFixed(3)} mA/LSB　｜　${spec.inv ? '反相：I>0 ⇒ code 减小' : '同相：I>0 ⇒ code 增大'}`,
        sx, 274, p.muted, 10.8, 'left', { mono: true });

      /* ---- 下右：硬件规格实时 HUD ---- */
      Viz.draw.hud(ctx, w - 24, 152, 282, [
        { label: '满量程电流 I_FS', value: '±' + iFs.toFixed(2) + ' A', color: p.accent },
        { label: '单 LSB 分辨率', value: maPerLsb.toFixed(3) + ' mA/LSB', color: p.c },
        { label: '满量程 Rs 压降', value: (iFs * spec.rsh * 1000).toFixed(1) + ' mV', color: p.a },
        { label: '满量程 Rs 功耗', value: pDiss.toFixed(2) + ' W', color: pDiss > 1.5 ? p.danger : p.warn },
        { label: '运放输出状态', value: clipped ? '⚠ 削顶饱和' : '线性区 ✔', color: clipped ? p.danger : p.good }
      ], { palette: p, align: 'right', title: '链路参数与精度核算', rowHeight: 20, fontSize: 10.6 });

      /* ---- 底部总结条 ---- */
      ctx.fillStyle = p.card;
      ctx.strokeStyle = p.hudBorder;
      ctx.lineWidth = 1;
      Viz.roundRectPath(ctx, 24, 312, w - 48, 32, 8);
      ctx.fill();
      ctx.stroke();
      S.txt(ctx, `选型权衡：增大 Rs 或增益 G 可提高分辨率（mA/LSB 更小），但满量程 ±I_FS 变小且电阻发热 I²R 增大`,
        w / 2, 328, p.muted, 11, 'center');

      if (readout) {
        readout.textContent = `[${spec.label}] I=${I.toFixed(2)}A → U=${ushMv.toFixed(1)}mV → Vout=${vOut.toFixed(3)}V → code=${code} → 回算 ${iBack.toFixed(2)}A (${maPerLsb.toFixed(2)} mA/LSB)`;
      }
    }

    const loop = Viz.createLoop('cv-curr-chain', {
      playing: false,
      onFrame(dt) {
        if (dt > 0) {
          sweepT += dt / 5.5;
          if (sweepT >= 1) {
            sweepT = 0;
            loop.setPlaying(false);
          }
          const lo = spec.sliderMin / spec.sliderScale;
          const hi = spec.sliderMax / spec.sliderScale;
          I = lo + (hi - lo) * sweepT;
          if (iSlider) iSlider.value = String(Math.round(I * spec.sliderScale));
        }
        draw();
      }
    });

    if (iSlider) {
      iSlider.addEventListener('input', () => {
        I = +iSlider.value / spec.sliderScale;
        loop.setPlaying(false);
        loop.markDirty();
      });
    }
    if (sweepBtn) {
      loop.onUpdate(() => {
        sweepBtn.textContent = loop.playing ? '⏸ 停止扫描' : '▶ 扫一遍全量程';
        sweepBtn.classList.toggle('active', loop.playing);
      });
      sweepBtn.addEventListener('click', () => {
        if (!loop.playing) sweepT = 0;
        loop.togglePlay();
      });
    }

    if (ctrl) {
      const presetRow = makePresetRow('硬件规格预设', [
        { key: 'ch8', label: 'Ch8 教程板 5mΩ×30', active: true },
        { key: 'ch14', label: 'Ch14 实板 50mΩ×20 INA240' },
        { key: 'highI', label: '高流版 2mΩ×20' }
      ], key => applySpec(key));
      insertBeforeReadout(ctrl, presetRow.el);
    }
  });

  /* ============================================================
     10. 图 8-5：三环分频调度 + PC13 示波器探针 + CPU 负载告警
         (cv-sched, 880×330)
     ============================================================ */
  window.deferLesson('cv-sched', function sched() {
    const cvObj = hwSetup('cv-sched');
    if (!cvObj) return;
    const { cv, ctx, w, h } = cvObj;
    const ctrl = ensureControls(cv);

    const X0 = 156, X1 = w - 26;
    const NBEAT = 30;
    const T_TICK = 50; // 50 µs (20 kHz)

    let beat = 0;
    let isrUs = 25; // 基础电流环 ISR 耗时 15..48 µs

    const playBtn = document.getElementById('btn-sc-play');
    const slider = document.getElementById('sc-time');
    const readout = document.getElementById('sc-readout');

    function beatDurationUs(idx) {
      let us = isrUs;
      if (idx % 5 === 0) us += 2.0;  // 速度环叠加少量耗时
      if (idx % 15 === 0) us += 1.5; // 位置环叠加少量耗时
      return Math.min(T_TICK, us);
    }

    function draw() {
      const p = Viz.beginFrame(ctx, w, h, true);
      const dx = (X1 - X0) / NBEAT;
      const cur = Math.floor(beat) % NBEAT;

      // 实时构造三环配色（修复旧版 rows 颜色快照 Bug）
      const rows = [
        { y: 80, name: '电流环', div: 1, col: p.a, note: '20 kHz · 50 µs' },
        { y: 132, name: '速度环', div: 5, col: p.b, note: '4 kHz · 250 µs (÷5)' },
        { y: 184, name: '位置环', div: 15, col: p.c, note: '1.33 kHz · 750 µs (÷15)' }
      ];

      // 顶部标题与 CPU 负载率告警 HUD 条
      const curUs = beatDurationUs(cur);
      const worstUs = beatDurationUs(0);
      const loadPct = (isrUs / T_TICK) * 100;
      const worstPct = (worstUs / T_TICK) * 100;
      const loadCol = worstPct >= 85 ? p.danger : (worstPct >= 68 ? p.warn : p.good);
      const loadTag = worstPct >= 95 ? '⚠ 超时丢拍风险!' : (worstPct >= 80 ? '⚠ 负载过高 · 需查表优化' : '✔ CPU 余量健康');

      S.txt(ctx, '单一定时器 20 kHz 中断 + 软件分频调度', 20, 22, p.text, 12, 'left', { bold: true });
      Viz.draw.badge(
        ctx, w - 24, 22,
        `ISR ${isrUs.toFixed(0)}µs / 50µs｜负载 ${loadPct.toFixed(0)}% (峰值 ${worstPct.toFixed(0)}%)｜${loadTag}`,
        Viz.alpha(loadCol, Viz.isDark() ? 0.22 : 0.14),
        { palette: p, align: 'right', textColor: loadCol, border: Viz.alpha(loadCol, 0.6), fontSize: 10.6, mono: true, radius: 6 }
      );

      // 绘制三环节拍
      rows.forEach(r => {
        S.txt(ctx, r.name, X0 - 16, r.y - 8, r.col, 12.2, 'right', { bold: true });
        S.txt(ctx, r.note, X0 - 16, r.y + 9, p.muted, 9.8, 'right', { mono: true });
        S.line(ctx, X0, r.y + 14, X1, r.y + 14, p.grid, 1);

        for (let i = 0; i < NBEAT; i++) {
          const x = X0 + dx * (i + 0.5);
          const on = i % r.div === 0;
          if (!on) {
            S.dot(ctx, x, r.y + 14, p.grid, 2.2);
            continue;
          }
          const isCur = i === cur;
          S.line(ctx, x, r.y + 14, x, r.y - 8, r.col, isCur ? 3.2 : 2.1);
          if (isCur) {
            ctx.fillStyle = Viz.alpha(r.col, 0.26);
            ctx.beginPath();
            ctx.arc(x, r.y - 8, 10, 0, TAU);
            ctx.fill();
          }
          S.dot(ctx, x, r.y - 8, r.col, isCur ? 4.8 : 3.2);
        }
      });

      /* ---- 第 4 行：PC13 示波器探针方波（实测 ISR 占用率） ---- */
      const pyHi = 230, pyLo = 266;
      S.txt(ctx, 'PC13 探针', X0 - 16, pyHi + 10, loadCol, 12, 'right', { bold: true, mono: true });
      S.txt(ctx, '进 ISR 拉高 / 出拉低', X0 - 16, pyHi + 26, p.muted, 9.5, 'right');

      // 探针底框与网格
      ctx.fillStyle = Viz.alpha(p.surface, Viz.isDark() ? 0.35 : 0.72);
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.fillRect(X0, pyHi - 6, X1 - X0, pyLo - pyHi + 12);
      ctx.strokeRect(X0, pyHi - 6, X1 - X0, pyLo - pyHi + 12);

      // 逐节拍绘制高电平脉宽（真实占空比 = beatIsrUs / 50）
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < NBEAT; i++) {
        const xStart = X0 + dx * i;
        const xEnd = X0 + dx * (i + 1);
        const dur = beatDurationUs(i);
        const wPulse = Math.max(2, (dur / T_TICK) * dx);
        const bCol = (dur / T_TICK) >= 0.85 ? p.danger : ((dur / T_TICK) >= 0.68 ? p.warn : p.good);

        // 脉宽底色
        ctx.fillStyle = Viz.alpha(bCol, i === cur ? 0.38 : 0.20);
        ctx.fillRect(xStart, pyHi, wPulse, pyLo - pyHi);

        if (i === 0) ctx.moveTo(xStart, pyLo);
        ctx.lineTo(xStart, pyHi);
        ctx.lineTo(xStart + wPulse, pyHi);
        ctx.lineTo(xStart + wPulse, pyLo);
        ctx.lineTo(xEnd, pyLo);
      }
      ctx.strokeStyle = loadCol;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();

      // 节拍刻度 #0, #5, #10 ...
      for (let i = 0; i < NBEAT; i += 5) {
        const x = X0 + dx * i;
        S.txt(ctx, '#' + i, x + 2, pyLo + 15, p.muted, 9.5, 'left', { mono: true });
      }

      // 执行游标竖线
      const xc = X0 + dx * (cur + 0.5);
      S.line(ctx, xc, 50, xc, pyLo + 6, Viz.alpha(p.text, 0.72), 1.4, [4, 3]);
      Viz.draw.badge(ctx, Viz.clamp(xc, X0 + 58, X1 - 58), pyHi - 15, `#${cur}: ${curUs.toFixed(1)}µs (${(curUs / T_TICK * 100).toFixed(0)}%)`, p.hudBg, {
        palette: p, textColor: loadCol, border: Viz.alpha(loadCol, 0.55), fontSize: 9.8, mono: true, radius: 5
      });

      // 底部工程说明
      S.txt(ctx, `第 14 章实测经验：原版浮点 sin/cos 耗时 42 µs (84% 危险) → 改用 CORDIC / 查表优化后降至 25 µs (50% 健康)，主循环余量 ${(T_TICK - curUs).toFixed(1)} µs`,
        w / 2, 308, p.muted, 10.6, 'center');

      if (readout) {
        const tasks = ['电流环'];
        if (cur % 5 === 0) tasks.push('速度环');
        if (cur % 15 === 0) tasks.push('位置环');
        readout.textContent = `节拍 #${cur} (t=${(cur * 0.05).toFixed(2)}ms)｜执行：${tasks.join('+')}｜PC13 脉宽 ${curUs.toFixed(1)}µs / 50µs (${(curUs / T_TICK * 100).toFixed(0)}%)`;
      }
    }

    const loop = Viz.createLoop('cv-sched', {
      playing: false,
      playBtn: playBtn,
      onFrame(dt) {
        if (dt > 0) {
          beat += dt * 6;
          if (beat >= 600) beat = 0;
          if (slider) slider.value = String(Math.floor(beat));
        }
        draw();
      }
    });

    if (slider) slider.addEventListener('input', () => { beat = +slider.value; loop.markDirty(); });

    if (ctrl) {
      const sIsr = makeSlider('ISR 计算耗时', {
        min: 15, max: 48, step: 1, value: isrUs,
        fmt: v => `${v} µs (${Math.round(v / 50 * 100)}%)`
      }, v => {
        isrUs = v;
        presetRow.setActive('');
        loop.markDirty();
      });

      const presetRow = makePresetRow('第 14 章实测对比', [
        { key: 'before', label: '优化前 42µs / 84% 危险' },
        { key: 'after', label: '查表优化后 25µs / 50% 健康', active: true },
        { key: 'over', label: '过载边缘 48µs / 96% 告警' }
      ], key => {
        if (key === 'before') isrUs = 42;
        else if (key === 'after') isrUs = 25;
        else if (key === 'over') isrUs = 48;
        sIsr.set(isrUs);
        loop.markDirty();
      });

      insertBeforeReadout(ctrl, presetRow.el);
      insertBeforeReadout(ctrl, makeSliderGrid([sIsr]));
    }
  });
})();
