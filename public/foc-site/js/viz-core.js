/* ============================================================
   FOC 学习站 · 科学可视化核心引擎 (viz-core.js)
   ------------------------------------------------------------
   零依赖、纯 IIFE 全局模块 window.Viz：
   1. HiDPI 渲染管线：逻辑坐标不变、最高 2x dpr、灯箱动态升采样、
      严守 perf.js 离屏静音兼容铁律（绝不代理/覆盖 ctx 绘制方法）。
   2. 三态高对比语义调色板：dark / light / sakura，满足 WCAG AA，
      无缝兼容 blog-theme.js 主站 oklch() 主题桥接与全局 COL。
   3. 统一按需脏标记循环管理器：暂停态 0% CPU 空转，自动响应
      canvas-theme-change 与 perf.js canvas-redraw 补绘。
   4. 高精科学可视化绘图原语：清屏、网格、极坐标、矢量箭头、
      wrapPI 有向角度弧、多通道示波器、PMSM 电机截面、玻璃态 HUD、
      自适应对比度徽章、逻辑坐标悬停探针与十字准星。
   ============================================================ */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var PI = Math.PI;
  var FONT_SANS = '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  var FONT_MONO = '"Cascadia Code", "JetBrains Mono", Consolas, "SFMono-Regular", monospace';

  /* ============================================================
     1. 数学与颜色基础工具
     ============================================================ */
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /** 将任意弧度折叠到 (-π, π]，用于最短有向角，彻底避免跨 0° 反转 */
  function wrapPI(rad) {
    var a = ((rad + PI) % TAU + TAU) % TAU - PI;
    return a <= -PI ? a + TAU : a;
  }

  /** 将任意弧度折叠到 [0, 2π) */
  function wrap2PI(rad) {
    return ((rad % TAU) + TAU) % TAU;
  }

  /** 格式化数值，避免 -0.00 闪烁 */
  function fmt(num, digits, signed) {
    var d = digits == null ? 2 : digits;
    if (!isFinite(num)) return '--';
    var v = Math.abs(num) < Math.pow(10, -d) * 0.5 ? 0 : num;
    var s = v.toFixed(d);
    if (signed && v > 0) return '+' + s;
    return s;
  }

  /* 探测浏览器 Canvas 2D 是否原生支持 color-mix() */
  var SUPPORTS_COLOR_MIX = (function () {
    try {
      if (typeof document === 'undefined') return false;
      var c = document.createElement('canvas');
      var g = c.getContext('2d');
      if (!g) return false;
      g.fillStyle = '#010203';
      g.fillStyle = 'color-mix(in srgb, #ff0000 50%, transparent)';
      return g.fillStyle !== '#010203';
    } catch (e) {
      return false;
    }
  })();

  /** 解析 hex / rgb / rgba 为 {r, g, b, a}（供回退与对比度计算使用） */
  function parseColorRGB(color) {
    if (!color || typeof color !== 'string') return null;
    var s = color.trim();
    var m;
    if (s[0] === '#') {
      var hex = s.slice(1);
      if (hex.length === 3 || hex.length === 4) {
        return {
          r: parseInt(hex[0] + hex[0], 16),
          g: parseInt(hex[1] + hex[1], 16),
          b: parseInt(hex[2] + hex[2], 16),
          a: hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1
        };
      }
      if (hex.length === 6 || hex.length === 8) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
          a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
        };
      }
    }
    m = s.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (m) {
      var aVal = 1;
      if (m[4] != null) {
        aVal = m[4].indexOf('%') >= 0 ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      }
      return {
        r: Math.round(parseFloat(m[1])),
        g: Math.round(parseFloat(m[2])),
        b: Math.round(parseFloat(m[3])),
        a: clamp(isNaN(aVal) ? 1 : aVal, 0, 1)
      };
    }
    return null;
  }

  /**
   * 兼容 oklch() / rgb() / hex 的透明度合成工具
   * 彻底替代 color + '55' 拼接写法
   */
  function alpha(color, a) {
    if (!color) return 'transparent';
    var k = clamp(a == null ? 1 : +a, 0, 1);
    if (k <= 0) return 'transparent';
    if (k >= 1) return color;
    if (SUPPORTS_COLOR_MIX) {
      var pct = Math.round(k * 1000) / 10;
      return 'color-mix(in srgb, ' + color + ' ' + pct + '%, transparent)';
    }
    var rgb = parseColorRGB(color);
    if (rgb) {
      var oa = Math.round(rgb.a * k * 1000) / 1000;
      return 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + oa + ')';
    }
    return color;
  }

  /** 根据背景色自动计算高对比度前景色（黑字或白字） */
  function contrastText(bgColor) {
    if (!bgColor || typeof bgColor !== 'string') return '#ffffff';
    var s = bgColor.trim();
    // 直接支持 oklch(L C H) 亮度判断
    var om = s.match(/^oklch\(\s*([\d.]+)(%?)/i);
    if (om) {
      var L = parseFloat(om[1]);
      if (om[2] === '%') L /= 100;
      return L >= 0.68 ? '#0f172a' : '#ffffff';
    }
    var rgb = parseColorRGB(s);
    if (!rgb && typeof document !== 'undefined') {
      try {
        var c = document.createElement('canvas');
        c.width = c.height = 1;
        var g = c.getContext('2d');
        if (g) {
          g.fillStyle = s;
          g.fillRect(0, 0, 1, 1);
          var px = g.getImageData(0, 0, 1, 1).data;
          rgb = { r: px[0], g: px[1], b: px[2], a: px[3] / 255 };
        }
      } catch (e) { /* 忽略 */ }
    }
    if (!rgb) return '#ffffff';
    // WCAG 相对亮度
    function lin(v) {
      var u = v / 255;
      return u <= 0.03928 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
    }
    var lum = 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
    return lum > 0.36 ? '#0f172a' : '#ffffff';
  }

  /* ============================================================
     2. 三态高对比语义调色板 & COL 双向同步
     ============================================================ */
  var PALETTES = {
    dark: {
      bg: '#0b0f17',
      surface: '#111827',
      card: '#161f30',
      hudBg: 'rgba(13, 20, 34, 0.86)',
      hudBorder: 'rgba(148, 163, 184, 0.24)',
      text: '#edf2f7',
      white: '#edf2f7',
      muted: '#94a3b8',
      dim: '#94a3b8',
      faint: 'rgba(226, 232, 240, 0.14)',
      grid: 'rgba(148, 163, 184, 0.18)',
      gridSub: 'rgba(148, 163, 184, 0.08)',
      accent: '#4dd0a6',
      a: '#f87171',
      b: '#34d399',
      c: '#60a5fa',
      alpha: '#f87171',
      beta: '#60a5fa',
      dq: '#34d399',
      dAxis: '#fbbf24',
      qAxis: '#34d399',
      warn: '#fbbf24',
      good: '#34d399',
      danger: '#fb7185',
      purple: '#c084fc',
      cyan: '#22d3ee',
      fb: '#94a3b8',
      boxFill: '#162033'
    },
    light: {
      bg: '#f8fafc',
      surface: '#ffffff',
      card: '#f1f5f9',
      hudBg: 'rgba(255, 255, 255, 0.92)',
      hudBorder: 'rgba(15, 23, 42, 0.15)',
      text: '#0f172a',
      white: '#0f172a',
      muted: '#475569',
      dim: '#475569',
      faint: 'rgba(15, 23, 42, 0.11)',
      grid: 'rgba(15, 23, 42, 0.14)',
      gridSub: 'rgba(15, 23, 42, 0.06)',
      accent: '#047857',
      a: '#c81e1e',
      b: '#047857',
      c: '#1d4ed8',
      alpha: '#c81e1e',
      beta: '#1d4ed8',
      dq: '#047857',
      dAxis: '#b45309',
      qAxis: '#047857',
      warn: '#b45309',
      good: '#15803d',
      danger: '#be123c',
      purple: '#7e22ce',
      cyan: '#0e7490',
      fb: '#475569',
      boxFill: '#edf2f7'
    },
    sakura: {
      bg: '#fff7fa',
      surface: '#ffffff',
      card: '#fdf0f5',
      hudBg: 'rgba(255, 251, 253, 0.93)',
      hudBorder: 'rgba(131, 46, 82, 0.18)',
      text: '#4a1d31',
      white: '#4a1d31',
      muted: '#7d4e61',
      dim: '#7d4e61',
      faint: 'rgba(190, 48, 107, 0.14)',
      grid: 'rgba(166, 72, 108, 0.16)',
      gridSub: 'rgba(166, 72, 108, 0.07)',
      accent: '#be185d',
      a: '#be123c',
      b: '#0f766e',
      c: '#4338ca',
      alpha: '#be123c',
      beta: '#2563eb',
      dq: '#0f766e',
      dAxis: '#b45309',
      qAxis: '#0f766e',
      warn: '#b45309',
      good: '#15803d',
      danger: '#be123c',
      purple: '#7e22ce',
      cyan: '#0e7490',
      fb: '#7d4e61',
      boxFill: '#fae8f0'
    }
  };

  /* 博客主题桥接注入的覆盖值（按 theme 隔离，避免跨明暗污染） */
  var _bridgeOverrides = null;
  var _bridgeTheme = null;

  function currentTheme() {
    if (typeof document === 'undefined' || !document.documentElement) return 'dark';
    var t = document.documentElement.getAttribute('data-theme');
    return PALETTES[t] ? t : 'dark';
  }

  function isDark() {
    return currentTheme() === 'dark';
  }

  /**
   * 获取当前完整语义调色板（返回浅拷贝，安全只读）
   * 自动合并 blog-theme.js 的桥接覆盖（若处于 iframe 模式）
   */
  function palette(forceTheme) {
    var t = (forceTheme && PALETTES[forceTheme]) ? forceTheme : currentTheme();
    var out = Object.assign({}, PALETTES[t]);
    if (_bridgeOverrides && _bridgeTheme === t) {
      var keys = Object.keys(_bridgeOverrides);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (_bridgeOverrides[k] != null) out[k] = _bridgeOverrides[k];
      }
    } else if (typeof COL !== 'undefined' && COL && !forceTheme) {
      // 兼容独立模式或外部直接覆写 COL 的 6 个桥接字段
      if (COL.accent) out.accent = COL.accent;
      if (COL.white) { out.white = COL.white; out.text = COL.white; }
      if (COL.dim) { out.dim = COL.dim; out.muted = COL.dim; }
      if (COL.grid) out.grid = COL.grid;
      if (COL.boxFill) out.boxFill = COL.boxFill;
      if (COL.fb) out.fb = COL.fb;
    }
    return out;
  }

  /**
   * 将完整语义调色板同步写入目标 COL 对象（含 bg 等全部 26+ 键值）
   * 支持：
   *   Viz.syncCOL(COL)
   *   Viz.syncCOL(COL, 'light')
   *   Viz.syncCOL(COL, { theme: 'light', accent: ..., ... })
   */
  function syncCOL(targetCOL, themeOrOverrides) {
    var target = targetCOL || (typeof COL !== 'undefined' ? COL : null);
    var t = currentTheme();
    var ov = null;

    if (typeof themeOrOverrides === 'string') {
      if (PALETTES[themeOrOverrides]) t = themeOrOverrides;
    } else if (themeOrOverrides && typeof themeOrOverrides === 'object') {
      if (themeOrOverrides.theme && PALETTES[themeOrOverrides.theme]) {
        t = themeOrOverrides.theme;
      } else if (typeof themeOrOverrides.isDark === 'boolean') {
        t = themeOrOverrides.isDark ? 'dark' : 'light';
      }
      ov = Object.assign({}, themeOrOverrides);
      delete ov.theme;
      delete ov.isDark;
      // 双向同步 text/white 与 muted/dim
      if (ov.white && !ov.text) ov.text = ov.white;
      if (ov.text && !ov.white) ov.white = ov.text;
      if (ov.dim && !ov.muted) ov.muted = ov.dim;
      if (ov.muted && !ov.dim) ov.dim = ov.muted;
      _bridgeTheme = t;
      _bridgeOverrides = ov;
    }

    var merged = Object.assign({}, PALETTES[t]);
    if (ov) {
      var okeys = Object.keys(ov);
      for (var i = 0; i < okeys.length; i++) {
        var k = okeys[i];
        if (ov[k] != null) merged[k] = ov[k];
      }
    } else if (_bridgeOverrides && _bridgeTheme === t) {
      var bkeys = Object.keys(_bridgeOverrides);
      for (var j = 0; j < bkeys.length; j++) {
        var bk = bkeys[j];
        if (_bridgeOverrides[bk] != null) merged[bk] = _bridgeOverrides[bk];
      }
    }

    if (target && typeof target === 'object') {
      Object.assign(target, merged);
    }
    return merged;
  }

  /* ============================================================
     3. HiDPI 管线 & 灯箱重采样（严守 perf.js 兼容铁律）
     ============================================================ */
  // 记录每个 canvas 关联的循环列表，方便灯箱缩放时精准触发重绘
  var _canvasLoops = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function _registerCanvasLoop(cv, loop) {
    if (!cv || !_canvasLoops) return;
    var arr = _canvasLoops.get(cv);
    if (!arr) {
      arr = [];
      _canvasLoops.set(cv, arr);
    }
    if (arr.indexOf(loop) < 0) arr.push(loop);
  }

  function _notifyCanvasRedraw(cv) {
    if (cv && _canvasLoops) {
      var arr = _canvasLoops.get(cv);
      if (arr) {
        for (var i = 0; i < arr.length; i++) {
          if (arr[i] && typeof arr[i].markDirty === 'function') {
            arr[i].markDirty();
          }
        }
      }
    }
    try {
      if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('canvas-redraw'));
      }
    } catch (e) { /* 忽略 */ }
  }

  function resolveCanvas(idOrEl) {
    if (!idOrEl) return null;
    if (typeof idOrEl === 'string') {
      return typeof document !== 'undefined' ? document.getElementById(idOrEl) : null;
    }
    return idOrEl.tagName === 'CANVAS' ? idOrEl : null;
  }

  /**
   * 初始化 HiDPI 画布（幂等，重复调用安全）
   * - 保留原始 width/height 至 dataset.lw / dataset.lh
   * - 严守 perf.js 铁律：直接返回原生 ctx，不代理任何绘制方法
   */
  function setup(idOrEl) {
    var cv = resolveCanvas(idOrEl);
    if (!cv) return null;

    var lw = parseFloat(cv.dataset.lw);
    var lh = parseFloat(cv.dataset.lh);
    if (!lw || !lh) {
      lw = parseFloat(cv.getAttribute('width')) || cv.width || 600;
      lh = parseFloat(cv.getAttribute('height')) || cv.height || 360;
      cv.dataset.lw = String(lw);
      cv.dataset.lh = String(lh);
    }

    var baseDpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    var targetW = Math.round(lw * baseDpr);
    var targetH = Math.round(lh * baseDpr);

    // 仅在未处于灯箱放大态且尺寸不一致时重设后备缓冲
    if (cv.dataset.lightboxActive !== '1') {
      cv.dataset.baseDpr = String(baseDpr);
      cv.dataset.dpr = String(baseDpr);
      if (cv.width !== targetW || cv.height !== targetH) {
        cv.width = targetW;
        cv.height = targetH;
      }
      cv.style.width = lw + 'px';
      cv.style.maxWidth = '100%';
      cv.style.height = 'auto';
      cv.style.aspectRatio = lw + ' / ' + lh;
    }

    var ctx = cv.getContext('2d');
    if (!ctx) return null;

    var curDpr = parseFloat(cv.dataset.dpr) || baseDpr;
    ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);

    return {
      cv: cv,
      ctx: ctx,
      w: lw,
      h: lh,
      cx: lw / 2,
      cy: lh / 2,
      dpr: curDpr
    };
  }

  /**
   * 每帧绘制前调用：重置 HiDPI 变换与渲染状态，返回当前语义调色板
   * 若第 4 参数 clear 为 true，同时使用 Viz.draw.clear 清屏
   */
  function beginFrame(ctx, w, h, clearOpts) {
    if (!ctx) return palette();
    var cv = ctx.canvas;
    var dpr = (cv && cv.dataset && parseFloat(cv.dataset.dpr)) ||
              Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    var p = palette();
    if (clearOpts) {
      var lw = w || (cv && parseFloat(cv.dataset.lw)) || (cv ? cv.width / dpr : 0);
      var lh = h || (cv && parseFloat(cv.dataset.lh)) || (cv ? cv.height / dpr : 0);
      draw.clear(ctx, lw, lh, p, typeof clearOpts === 'object' ? clearOpts : null);
    }
    return p;
  }

  /**
   * 灯箱放大/还原时的动态 HiDPI 升采样与精准复位
   * - scale > 0：进入灯箱模式，按 effDpr = min(2.5, dpr * min(scale, 1.5)) 重设缓冲并重绘
   * - scale <= 0 / null / false：退出灯箱，精准还原 lw / lh 与原 dpr 并重绘
   */
  function resizeForLightbox(cvOrId, scale) {
    var cv = resolveCanvas(cvOrId);
    if (!cv) return;

    var lw = parseFloat(cv.dataset.lw);
    var lh = parseFloat(cv.dataset.lh);
    if (!lw || !lh) {
      lw = parseFloat(cv.getAttribute('width')) || cv.width || 600;
      lh = parseFloat(cv.getAttribute('height')) || cv.height || 360;
      cv.dataset.lw = String(lw);
      cv.dataset.lh = String(lh);
    }

    var baseDpr = parseFloat(cv.dataset.baseDpr) ||
                  Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    cv.dataset.baseDpr = String(baseDpr);

    var ctx = cv.getContext('2d');
    if (scale && scale > 0) {
      var effDpr = Math.min(2.5, baseDpr * Math.min(Math.max(scale, 1), 1.5));
      cv.dataset.lightboxActive = '1';
      cv.dataset.dpr = String(effDpr);
      cv.width = Math.round(lw * effDpr);
      cv.height = Math.round(lh * effDpr);
      cv.style.width = Math.round(lw * scale) + 'px';
      cv.style.height = Math.round(lh * scale) + 'px';
      cv.style.maxWidth = 'none';
      if (ctx) ctx.setTransform(effDpr, 0, 0, effDpr, 0, 0);
    } else {
      delete cv.dataset.lightboxActive;
      cv.dataset.dpr = String(baseDpr);
      cv.width = Math.round(lw * baseDpr);
      cv.height = Math.round(lh * baseDpr);
      cv.style.width = lw + 'px';
      cv.style.maxWidth = '100%';
      cv.style.height = 'auto';
      cv.style.aspectRatio = lw + ' / ' + lh;
      if (ctx) ctx.setTransform(baseDpr, 0, 0, baseDpr, 0, 0);
    }

    _notifyCanvasRedraw(cv);
  }

  /* ============================================================
     4. 统一按需脏标记循环管理器（暂停态 0% CPU 空转）
     ============================================================ */
  function createLoop(idOrIds, opts) {
    var o = opts || {};
    var canvases = [];
    var rawList = Array.isArray(idOrIds) ? idOrIds : (idOrIds ? [idOrIds] : []);
    for (var i = 0; i < rawList.length; i++) {
      var cv = resolveCanvas(rawList[i]);
      if (cv) canvases.push(cv);
    }

    var playing = !!o.playing;
    var speedMul = o.speedMul != null ? +o.speedMul : 1;
    var stepDt = o.stepDt != null ? +o.stepDt : (1 / 30);
    var dirty = true; // 首次启动默认画一帧
    var pendingStepDt = 0;
    var rafId = 0;
    var lastTs = 0;
    var frameCount = 0;
    var destroyed = false;
    var listeners = [];
    var visible = new Set();
    var observer = canvases.length && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) visible.add(entry.target);
            else visible.delete(entry.target);
          });
          if (visible.size) markDirty();
          else lastTs = 0;
        }, {rootMargin:'96px 0px'}) : null;
    if (observer) canvases.forEach(function (cv) { observer.observe(cv); });

    function emitState() {
      for (var k = 0; k < listeners.length; k++) {
        try { listeners[k](api); } catch (e) { /* 忽略 */ }
      }
      if (typeof o.onPlayChange === 'function') {
        try { o.onPlayChange(playing, api); } catch (e) { /* 忽略 */ }
      }
    }

    function schedule() {
      if (destroyed || rafId || (observer && !visible.size)) return;
      if (!playing && !dirty) return;
      rafId = window.requestAnimationFrame(tick);
    }

    function tick(ts) {
      rafId = 0;
      if (destroyed) return;
      if (!playing && !dirty) return;

      var dt = 0;
      var reason = 'dirty';
      if (playing) {
        var rawDt = lastTs ? (ts - lastTs) / 1000 : (1 / 30);
        rawDt = clamp(rawDt, 0, 0.05);
        dt = rawDt * speedMul;
        lastTs = ts;
        reason = 'play';
      } else {
        lastTs = 0;
        if (pendingStepDt > 0) {
          dt = pendingStepDt;
          pendingStepDt = 0;
          reason = 'step';
        }
      }

      dirty = false;
      frameCount++;

      if (typeof o.onFrame === 'function') {
        try {
          o.onFrame(dt, {
            playing: playing,
            speedMul: speedMul,
            frame: frameCount,
            reason: reason,
            palette: palette()
          });
        } catch (err) {
          if (typeof console !== 'undefined' && console.error) {
            console.error('[Viz.createLoop]', err);
          }
        }
      }

      if (playing || dirty) {
        schedule();
      }
    }

    function markDirty() {
      if (destroyed) return;
      dirty = true;
      schedule();
    }

    function setPlaying(flag) {
      var next = !!flag;
      if (playing === next) return;
      playing = next;
      lastTs = 0;
      if (playing) {
        dirty = true;
        schedule();
      } else {
        // 停止时补画一帧以刷新暂停态 UI，随后自动停止 rAF
        dirty = true;
        schedule();
      }
      emitState();
    }

    function togglePlay() {
      setPlaying(!playing);
      return playing;
    }

    function setSpeed(mul) {
      var v = +mul;
      if (!isFinite(v) || v <= 0) return;
      speedMul = v;
      emitState();
      markDirty();
    }

    function step(customDt) {
      if (playing) {
        playing = false;
        lastTs = 0;
        emitState();
      }
      var d = customDt != null ? +customDt : stepDt;
      pendingStepDt = d * speedMul;
      markDirty();
    }

    function reset() {
      lastTs = 0;
      pendingStepDt = 0;
      if (typeof o.onReset === 'function') {
        try { o.onReset(api); } catch (e) { /* 忽略 */ }
      }
      markDirty();
    }

    function onThemeOrRedraw() {
      markDirty();
    }

    function destroy() {
      if (observer) observer.disconnect();
      destroyed = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('canvas-theme-change', onThemeOrRedraw);
        document.removeEventListener('canvas-redraw', onThemeOrRedraw);
      }
    }

    var api = {
      get playing() { return playing; },
      set playing(v) { setPlaying(v); },
      get speedMul() { return speedMul; },
      set speedMul(v) { setSpeed(v); },
      get dirty() { return dirty; },
      canvases: canvases,
      markDirty: markDirty,
      setPlaying: setPlaying,
      togglePlay: togglePlay,
      setSpeed: setSpeed,
      step: step,
      reset: reset,
      destroy: destroy,
      onUpdate: function (fn) {
        if (typeof fn === 'function') listeners.push(fn);
        return api;
      }
    };

    for (var c = 0; c < canvases.length; c++) {
      _registerCanvasLoop(canvases[c], api);
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('canvas-theme-change', onThemeOrRedraw);
      document.addEventListener('canvas-redraw', onThemeOrRedraw);
    }

    // 便捷绑定单个播放 / 重置按钮
    if (o.playBtn) {
      var pBtn = typeof o.playBtn === 'string' ? document.getElementById(o.playBtn) : o.playBtn;
      if (pBtn) {
        var syncPlayBtn = function () {
          pBtn.textContent = playing ? '⏸ 暂停' : '▶ 播放';
          pBtn.classList.toggle('active', playing);
          pBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
        };
        syncPlayBtn();
        pBtn.addEventListener('click', function () { togglePlay(); });
        api.onUpdate(syncPlayBtn);
      }
    }
    if (o.resetBtn) {
      var rBtn = typeof o.resetBtn === 'string' ? document.getElementById(o.resetBtn) : o.resetBtn;
      if (rBtn) {
        rBtn.addEventListener('click', function () { reset(); });
      }
    }
    if (o.controls) {
      bindToolbar(o.controls, api, o.toolbarOpts);
    }

    // 初始补绘一帧
    if (o.immediate !== false) {
      schedule();
    }

    return api;
  }

  /**
   * 快捷绑定控制条：播放/暂停、单步、重置、倍速、预设、滑块脏标记与放大按钮
   * 属性约定：
   *   [data-viz-play]
   *   [data-viz-step]       可选值：步进秒数
   *   [data-viz-reset]
   *   [data-viz-speed="0.5"]
   *   [data-viz-preset="key"]
   */
  function bindToolbar(controlsElOrId, loop, opts) {
    if (!controlsElOrId || !loop) return null;
    var root = typeof controlsElOrId === 'string'
      ? (document.getElementById(controlsElOrId) || document.querySelector(controlsElOrId))
      : controlsElOrId;
    if (!root) return null;
    var o = opts || {};

    // 播放/暂停按钮
    var playBtns = [].slice.call(root.querySelectorAll('[data-viz-play]'));
    function syncPlayUI() {
      for (var i = 0; i < playBtns.length; i++) {
        var b = playBtns[i];
        var playLabel = b.dataset.playLabel || '▶ 播放';
        var pauseLabel = b.dataset.pauseLabel || '⏸ 暂停';
        b.textContent = loop.playing ? pauseLabel : playLabel;
        b.classList.toggle('active', loop.playing);
        b.setAttribute('aria-pressed', loop.playing ? 'true' : 'false');
      }
    }
    for (var i = 0; i < playBtns.length; i++) {
      playBtns[i].addEventListener('click', function () { loop.togglePlay(); });
    }
    syncPlayUI();

    // 单步按钮
    var stepBtns = [].slice.call(root.querySelectorAll('[data-viz-step]'));
    for (var s = 0; s < stepBtns.length; s++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var custom = parseFloat(btn.dataset.vizStep);
          loop.step(isFinite(custom) && custom > 0 ? custom : undefined);
        });
      })(stepBtns[s]);
    }

    // 重置按钮
    var resetBtns = [].slice.call(root.querySelectorAll('[data-viz-reset]'));
    for (var r = 0; r < resetBtns.length; r++) {
      resetBtns[r].addEventListener('click', function () { loop.reset(); });
    }

    // 倍速按钮
    var speedBtns = [].slice.call(root.querySelectorAll('[data-viz-speed]'));
    function syncSpeedUI() {
      for (var k = 0; k < speedBtns.length; k++) {
        var val = parseFloat(speedBtns[k].dataset.vizSpeed);
        var active = Math.abs(val - loop.speedMul) < 1e-6;
        speedBtns[k].classList.toggle('active', active);
        speedBtns[k].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
    for (var k = 0; k < speedBtns.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var val = parseFloat(btn.dataset.vizSpeed);
          if (isFinite(val) && val > 0) loop.setSpeed(val);
        });
      })(speedBtns[k]);
    }
    syncSpeedUI();

    // 预设按钮
    var presetBtns = [].slice.call(root.querySelectorAll('[data-viz-preset]'));
    var presets = o.presets || null;
    for (var p = 0; p < presetBtns.length; p++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.dataset.vizPreset;
          for (var m = 0; m < presetBtns.length; m++) {
            presetBtns[m].classList.toggle('active', presetBtns[m] === btn);
          }
          if (presets && typeof presets[key] === 'function') {
            presets[key](loop, btn);
          } else if (typeof o.onPreset === 'function') {
            o.onPreset(key, loop, btn);
          }
          loop.markDirty();
        });
      })(presetBtns[p]);
    }

    // 控件变更自动标记重绘（避免手动逐个绑定）
    if (o.autoDirty !== false) {
      var inputs = [].slice.call(root.querySelectorAll('input, select'));
      for (var n = 0; n < inputs.length; n++) {
        inputs[n].addEventListener('input', function () {
          // 拖动滑块时自动取消预设激活态（若存在）
          if (o.clearPresetOnInput !== false && presetBtns.length) {
            for (var m = 0; m < presetBtns.length; m++) {
              presetBtns[m].classList.remove('active');
            }
          }
          loop.markDirty();
        });
        inputs[n].addEventListener('change', function () { loop.markDirty(); });
      }
    }

    // 绑定所在 .viz-block 的右上角放大提示按钮（若存在）
    var block = root.closest ? root.closest('.viz-block') : null;
    if (block) {
      var zoomBtn = block.querySelector('.viz-zoom-btn');
      if (zoomBtn && !zoomBtn.dataset.vizZoomBound) {
        zoomBtn.dataset.vizZoomBound = '1';
        zoomBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var targetCv = (loop.canvases && loop.canvases[0]) || block.querySelector('canvas');
          if (targetCv) targetCv.click();
        });
      }
    }

    loop.onUpdate(function () {
      syncPlayUI();
      syncSpeedUI();
    });

    return {
      syncUI: function () { syncPlayUI(); syncSpeedUI(); }
    };
  }

  /* ============================================================
     5. 高精科学可视化绘图原语 (Viz.draw.*)
     ============================================================ */
  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    if (rad <= 0) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function normRect(r) {
    if (Array.isArray(r)) return { x: r[0], y: r[1], w: r[2], h: r[3] };
    return r;
  }

  /** 精细文字输出工具 */
  function drawText(ctx, str, x, y, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var size = o.size || 12;
    var weight = o.weight || (o.bold ? '600' : '400');
    var family = o.mono ? FONT_MONO : FONT_SANS;
    ctx.save();
    ctx.fillStyle = o.color || p.text;
    ctx.font = weight + ' ' + size + 'px ' + family;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'middle';
    if (o.alpha != null) ctx.globalAlpha = o.alpha;
    ctx.fillText(String(str), x, y);
    ctx.restore();
  }

  var draw = {};

  /**
   * 5.1 清屏：细腻背景色 + 微弱径向环境光 + 精致 1px 边框
   */
  draw.clear = function (ctx, w, h, p, opts) {
    var pal = p || palette();
    var o = opts || {};
    var dark = isDark();

    ctx.save();
    ctx.fillStyle = o.bg || pal.bg;
    ctx.fillRect(0, 0, w, h);

    if (o.gradient !== false) {
      var cx = w * 0.5;
      var cy = h * 0.42;
      var rad = Math.max(w, h) * 0.72;
      var grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      if (dark) {
        grad.addColorStop(0, alpha(pal.accent, 0.055));
        grad.addColorStop(0.55, 'rgba(255,255,255,0.015)');
        grad.addColorStop(1, 'rgba(0,0,0,0.18)');
      } else {
        grad.addColorStop(0, alpha(pal.surface, 0.85));
        grad.addColorStop(0.7, alpha(pal.bg, 0.0));
        grad.addColorStop(1, alpha(pal.accent, 0.045));
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    if (o.border !== false) {
      ctx.strokeStyle = o.borderColor || pal.gridSub;
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    }
    ctx.restore();
  };

  /**
   * 5.2 亚像素对齐笛卡尔主/次网格、刻度与单位标注
   */
  draw.grid = function (ctx, rect, opts) {
    var r = normRect(rect);
    var o = opts || {};
    var p = o.palette || palette();
    var xSteps = o.xSteps != null ? o.xSteps : 8;
    var ySteps = o.ySteps != null ? o.ySteps : 4;
    var subDiv = o.subDiv != null ? o.subDiv : 2;

    ctx.save();

    // 可选内底色
    if (o.fill) {
      ctx.fillStyle = o.fill === true ? alpha(p.surface, isDark() ? 0.35 : 0.72) : o.fill;
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }

    // 次网格
    if (subDiv > 1) {
      ctx.strokeStyle = o.subColor || p.gridSub;
      ctx.lineWidth = 1;
      ctx.beginPath();
      var totX = xSteps * subDiv;
      for (var ix = 1; ix < totX; ix++) {
        if (ix % subDiv === 0) continue;
        var sx = Math.round(r.x + (r.w * ix) / totX) + 0.5;
        ctx.moveTo(sx, r.y);
        ctx.lineTo(sx, r.y + r.h);
      }
      var totY = ySteps * subDiv;
      for (var iy = 1; iy < totY; iy++) {
        if (iy % subDiv === 0) continue;
        var sy = Math.round(r.y + (r.h * iy) / totY) + 0.5;
        ctx.moveTo(r.x, sy);
        ctx.lineTo(r.x + r.w, sy);
      }
      ctx.stroke();
    }

    // 主网格
    ctx.strokeStyle = o.color || p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var mx = 0; mx <= xSteps; mx++) {
      var gx = Math.round(r.x + (r.w * mx) / xSteps) + 0.5;
      ctx.moveTo(gx, r.y);
      ctx.lineTo(gx, r.y + r.h);
    }
    for (var my = 0; my <= ySteps; my++) {
      var gy = Math.round(r.y + (r.h * my) / ySteps) + 0.5;
      ctx.moveTo(r.x, gy);
      ctx.lineTo(r.x + r.w, gy);
    }
    ctx.stroke();

    // 零轴高亮
    var hasXRange = o.xMin != null && o.xMax != null && o.xMax !== o.xMin;
    var hasYRange = o.yMin != null && o.yMax != null && o.yMax !== o.yMin;

    if (o.zeroY !== false && hasYRange && o.yMin < 0 && o.yMax > 0) {
      var zy = Math.round(r.y + r.h * (o.yMax / (o.yMax - o.yMin))) + 0.5;
      ctx.strokeStyle = alpha(p.text, isDark() ? 0.34 : 0.36);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(r.x, zy);
      ctx.lineTo(r.x + r.w, zy);
      ctx.stroke();
    }
    if (o.zeroX && hasXRange && o.xMin < 0 && o.xMax > 0) {
      var zx = Math.round(r.x + r.w * (-o.xMin / (o.xMax - o.xMin))) + 0.5;
      ctx.strokeStyle = alpha(p.text, isDark() ? 0.34 : 0.36);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(zx, r.y);
      ctx.lineTo(zx, r.y + r.h);
      ctx.stroke();
    }

    // 外框
    if (o.border !== false) {
      ctx.strokeStyle = o.borderColor || alpha(p.text, isDark() ? 0.22 : 0.24);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w), Math.round(r.h));
    }

    // 刻度标注
    var tickSize = o.tickSize || 10.5;
    if (o.showTicks !== false) {
      ctx.fillStyle = p.muted;
      ctx.font = tickSize + 'px ' + FONT_MONO;

      if (hasXRange && o.showXTicks !== false) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        var xUnit = o.xUnit || '';
        for (var tx = 0; tx <= xSteps; tx++) {
          var xv = lerp(o.xMin, o.xMax, tx / xSteps);
          var xPos = r.x + (r.w * tx) / xSteps;
          var xStr = typeof o.xFormat === 'function'
            ? o.xFormat(xv, tx)
            : (fmt(xv, o.xDigits != null ? o.xDigits : (Math.abs(o.xMax - o.xMin) >= 10 ? 0 : 1)) + (tx === xSteps ? xUnit : ''));
          ctx.fillText(xStr, xPos, r.y + r.h + 5);
        }
      }

      if (hasYRange && o.showYTicks !== false) {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        var yUnit = o.yUnit || '';
        for (var ty = 0; ty <= ySteps; ty++) {
          var yv = lerp(o.yMax, o.yMin, ty / ySteps);
          var yPos = r.y + (r.h * ty) / ySteps;
          var yStr = typeof o.yFormat === 'function'
            ? o.yFormat(yv, ty)
            : (fmt(yv, o.yDigits != null ? o.yDigits : (Math.abs(o.yMax - o.yMin) >= 10 ? 0 : 1)) + (ty === 0 ? yUnit : ''));
          ctx.fillText(yStr, r.x - 6, yPos);
        }
      }
    }

    // 轴名称
    if (o.xLabel) {
      drawText(ctx, o.xLabel, r.x + r.w, r.y + r.h + (hasXRange ? 21 : 14), {
        color: p.muted, size: 11, align: 'right', baseline: 'top'
      });
    }
    if (o.yLabel) {
      drawText(ctx, o.yLabel, r.x + 2, r.y - 10, {
        color: p.muted, size: 11, align: 'left', baseline: 'bottom'
      });
    }

    ctx.restore();
  };

  /**
   * 5.3 极坐标网格：同心虚线圆、扇区辐射线、外圈角度刻度（默认数学逆时针 +β 向上）
   */
  draw.polarGrid = function (ctx, cx, cy, R, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var rings = Array.isArray(o.rings) ? o.rings : [0.333, 0.667, 1];
    var sectors = o.sectors != null ? o.sectors : 6;
    var angleStep = o.angleStep != null ? o.angleStep : 60;
    var ccw = o.ccw !== false; // FOC 默认数学逆时针

    ctx.save();

    // 同心圆
    for (var i = 0; i < rings.length; i++) {
      var rr = R * rings[i];
      var isOuter = i === rings.length - 1;
      ctx.strokeStyle = isOuter ? alpha(p.text, isDark() ? 0.28 : 0.26) : p.grid;
      ctx.lineWidth = isOuter ? 1.25 : 1;
      ctx.setLineDash(isOuter ? [] : [4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 扇区辐射线
    if (sectors > 0) {
      ctx.strokeStyle = p.gridSub;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var s = 0; s < sectors; s++) {
        var ang = (s * TAU) / sectors;
        var ca = ccw ? -ang : ang;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + R * Math.cos(ca), cy + R * Math.sin(ca));
      }
      ctx.stroke();
    }

    // 扇区罗马数字标签（如 SVPWM I~VI）
    if (Array.isArray(o.sectorLabels)) {
      var lr = R * (o.sectorLabelRadius != null ? o.sectorLabelRadius : 0.78);
      for (var si = 0; si < o.sectorLabels.length; si++) {
        var midAng = ((si + 0.5) * TAU) / o.sectorLabels.length;
        var mca = ccw ? -midAng : midAng;
        drawText(ctx, o.sectorLabels[si], cx + lr * Math.cos(mca), cy + lr * Math.sin(mca), {
          color: alpha(p.muted, 0.78), size: 11, bold: true, align: 'center'
        });
      }
    }

    // 正交坐标十字轴
    if (o.crossAxes !== false) {
      var ext = o.axisExtend != null ? o.axisExtend : 12;
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R - ext, cy);
      ctx.lineTo(cx + R + ext, cy);
      ctx.moveTo(cx, cy - R - ext);
      ctx.lineTo(cx, cy + R + ext);
      ctx.stroke();
    }

    // 外圈角度刻度
    if (o.showAngles !== false && angleStep > 0) {
      var tickOut = o.angleRadius != null ? o.angleRadius : (R + 14);
      for (var deg = 0; deg < 360; deg += angleStep) {
        var rad = (deg * PI) / 180;
        var a = ccw ? -rad : rad;
        var cos = Math.cos(a), sin = Math.sin(a);
        ctx.strokeStyle = alpha(p.muted, 0.55);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx + (R - 3) * cos, cy + (R - 3) * sin);
        ctx.lineTo(cx + (R + 3) * cos, cy + (R + 3) * sin);
        ctx.stroke();

        if (o.showAngleLabels !== false) {
          drawText(ctx, deg + '°', cx + tickOut * cos, cy + tickOut * sin, {
            color: p.muted, size: 10, mono: true, align: 'center'
          });
        }
      }
    }

    // α / β 轴标注
    if (o.axesLabels) {
      var al = o.axesLabels;
      var ext2 = (o.axisExtend != null ? o.axisExtend : 12) + 12;
      if (al.x) drawText(ctx, al.x, cx + R + ext2, cy, { color: p.alpha || p.text, size: 12, bold: true, align: 'center' });
      if (al.y) drawText(ctx, al.y, cx, cy - R - ext2, { color: p.beta || p.text, size: 12, bold: true, align: 'center' });
    }

    ctx.restore();
  };

  /**
   * 5.4 高精抗锯齿矢量箭头：支持深色柔光、虚线、法向防重叠标签
   */
  draw.vector = function (ctx, x0, y0, x1, y1, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var dx = x1 - x0;
    var dy = y1 - y0;
    var len = Math.hypot(dx, dy);
    if (len < 0.5) return;

    var color = o.color || p.accent;
    var width = o.width != null ? o.width : 2.5;
    var head = Math.min(o.head != null ? o.head : (7 + width * 1.4), len * 0.55);
    var headAngle = o.headAngle != null ? o.headAngle : 0.42;
    var ang = Math.atan2(dy, dx);
    var ux = dx / len, uy = dy / len;

    ctx.save();
    if (o.alpha != null) ctx.globalAlpha = o.alpha;

    // 仅在深色主题默认启用柔和发光，避免浅色主题脏边
    var useGlow = o.glow != null ? o.glow : isDark();
    if (useGlow) {
      ctx.shadowColor = alpha(color, 0.52);
      ctx.shadowBlur = o.glowBlur != null ? o.glowBlur : 9;
    }

    // 箭杆（适当回退，不戳穿箭头尖端）
    var shaftEndX = x1 - ux * head * 0.72;
    var shaftEndY = y1 - uy * head * 0.72;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (o.dash) ctx.setLineDash(o.dash);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    // 实心锐利箭头
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(ang - headAngle), y1 - head * Math.sin(ang - headAngle));
    ctx.lineTo(x1 - head * 0.72 * ux, y1 - head * 0.72 * uy);
    ctx.lineTo(x1 - head * Math.cos(ang + headAngle), y1 - head * Math.sin(ang + headAngle));
    ctx.closePath();
    ctx.fill();

    // 可选起点锚点
    if (o.originDot) {
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(x0, y0, Math.max(2.2, width * 0.9), 0, TAU);
      ctx.fill();
    }

    // 法向偏移防重叠标签
    if (o.label) {
      ctx.shadowBlur = 0;
      var pos = o.labelPos != null ? o.labelPos : 'tip';
      var off = o.labelOffset != null ? o.labelOffset : 14;
      var lx, ly;
      if (pos === 'tip') {
        lx = x1 + ux * off;
        ly = y1 + uy * off;
        if (o.labelSide) {
          var side = o.labelSide === 'auto' ? (uy > 0 ? 1 : -1) : o.labelSide;
          lx += -uy * off * 0.55 * side;
          ly += ux * off * 0.55 * side;
        }
      } else {
        var frac = pos === 'mid' ? 0.52 : clamp(+pos, 0, 1);
        var nx = -uy, ny = ux;
        var dir = o.labelSide != null && o.labelSide !== 'auto' ? o.labelSide : (ny < 0 ? 1 : -1);
        lx = x0 + dx * frac + nx * off * dir;
        ly = y0 + dy * frac + ny * off * dir;
      }

      var lSize = o.labelSize || 12;
      if (o.labelBg) {
        ctx.font = '600 ' + lSize + 'px ' + (o.labelMono ? FONT_MONO : FONT_SANS);
        var tw = ctx.measureText(o.label).width;
        ctx.fillStyle = alpha(p.bg, 0.84);
        roundRectPath(ctx, lx - tw / 2 - 4, ly - lSize * 0.65, tw + 8, lSize * 1.3, 4);
        ctx.fill();
      }
      drawText(ctx, o.label, lx, ly, {
        color: o.labelColor || color,
        size: lSize,
        bold: true,
        mono: !!o.labelMono,
        align: 'center'
      });
    }

    ctx.restore();
  };

  /**
   * 5.5 自动 wrapPI 最短有向角扇形弧与标签（彻底杜绝跨 0° 反转）
   * - 默认使用 canvas 弧度坐标系；传 opts.math = true 时使用 FOC 数学逆时针弧度（0 向右，+π/2 向上）
   */
  draw.arcAngle = function (ctx, cx, cy, r, angFrom, angTo, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var color = o.color || p.warn;

    var a0 = o.math ? -angFrom : angFrom;
    var a1 = o.math ? -angTo : angTo;
    var delta = o.raw ? (a1 - a0) : wrapPI(a1 - a0);
    if (Math.abs(delta) < 1e-4) return;

    var anticlockwise = delta < 0;
    var end = a0 + delta;

    ctx.save();

    // 半透明扇形填充
    var fillAlpha = o.fillAlpha != null ? o.fillAlpha : 0.16;
    if (fillAlpha > 0) {
      ctx.fillStyle = alpha(color, fillAlpha);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, a0, end, anticlockwise);
      ctx.closePath();
      ctx.fill();
    }

    // 圆弧描边
    ctx.strokeStyle = color;
    ctx.lineWidth = o.width != null ? o.width : 1.8;
    if (o.dash) ctx.setLineDash(o.dash);
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, end, anticlockwise);
    ctx.stroke();
    ctx.setLineDash([]);

    // 弧末端方向小箭头
    if (o.arrow !== false && Math.abs(delta) > 0.14) {
      var ex = cx + r * Math.cos(end);
      var ey = cy + r * Math.sin(end);
      var tanAng = end + (anticlockwise ? -PI / 2 : PI / 2);
      var ah = o.arrowSize || 6;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - ah * Math.cos(tanAng - 0.5), ey - ah * Math.sin(tanAng - 0.5));
      ctx.lineTo(ex - ah * Math.cos(tanAng + 0.5), ey - ah * Math.sin(tanAng + 0.5));
      ctx.closePath();
      ctx.fill();
    }

    // 居中角平分线标签
    if (o.label) {
      var mid = a0 + delta * 0.5;
      var lr = o.labelRadius != null ? o.labelRadius : (r + 14);
      drawText(ctx, o.label, cx + lr * Math.cos(mid), cy + lr * Math.sin(mid), {
        color: o.labelColor || color,
        size: o.labelSize || 11.5,
        bold: true,
        mono: !!o.mono,
        align: 'center'
      });
    }

    ctx.restore();
  };

  /**
   * 5.6 多通道精密示波器
   * 支持：参考线、限幅带、渐变填充、垂直游标、端点高亮与通道图例
   */
  draw.scope = function (ctx, rect, opts) {
    var r = normRect(rect);
    var o = opts || {};
    var p = o.palette || palette();
    var yMin = o.yMin != null ? o.yMin : -1.2;
    var yMax = o.yMax != null ? o.yMax : 1.2;
    var xMin = o.xMin != null ? o.xMin : 0;
    var xMax = o.xMax != null ? o.xMax : 1;
    var spanY = (yMax - yMin) || 1;
    var spanX = (xMax - xMin) || 1;

    function mapX(xNormOrVal, isVal) {
      var t = isVal ? (xNormOrVal - xMin) / spanX : xNormOrVal;
      return r.x + t * r.w;
    }
    function mapY(yv) {
      return r.y + r.h * (1 - (yv - yMin) / spanY);
    }

    ctx.save();

    // 标题
    if (o.title) {
      drawText(ctx, o.title, r.x, r.y - 11, {
        color: p.text, size: 12, bold: true, align: 'left', baseline: 'bottom'
      });
    }

    // 网格底板
    if (o.grid !== false) {
      var gOpts = Object.assign({
        xMin: o.xMin,
        xMax: o.xMax,
        yMin: yMin,
        yMax: yMax,
        xLabel: o.xLabel,
        yLabel: o.yLabel,
        xUnit: o.xUnit,
        yUnit: o.yUnit,
        fill: true
      }, typeof o.grid === 'object' ? o.grid : null);
      draw.grid(ctx, r, gOpts);
    }

    // 裁剪波形区域
    ctx.save();
    if (o.clip !== false) {
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
    }

    // 限幅带 / 安全区阴影
    if (Array.isArray(o.limitBands)) {
      for (var bi = 0; bi < o.limitBands.length; bi++) {
        var b = o.limitBands[bi];
        var by0 = mapY(Math.max(b.y0, b.y1));
        var by1 = mapY(Math.min(b.y0, b.y1));
        var bCol = b.color || p.danger;
        ctx.fillStyle = alpha(bCol, b.alpha != null ? b.alpha : 0.12);
        ctx.fillRect(r.x, by0, r.w, by1 - by0);
        if (b.label) {
          drawText(ctx, b.label, r.x + r.w - 6, (by0 + by1) * 0.5, {
            color: bCol, size: 10.5, bold: true, align: 'right'
          });
        }
      }
    }

    // 水平参考线
    if (Array.isArray(o.refLines)) {
      for (var ri = 0; ri < o.refLines.length; ri++) {
        var rl = o.refLines[ri];
        var ry = Math.round(mapY(rl.y)) + 0.5;
        var rCol = rl.color || p.warn;
        ctx.strokeStyle = rCol;
        ctx.lineWidth = rl.width || 1.25;
        ctx.setLineDash(rl.dash || [5, 4]);
        ctx.beginPath();
        ctx.moveTo(r.x, ry);
        ctx.lineTo(r.x + r.w, ry);
        ctx.stroke();
        ctx.setLineDash([]);
        if (rl.label) {
          drawText(ctx, rl.label, r.x + r.w - 6, ry - 7, {
            color: rCol, size: 10.5, bold: true, align: 'right'
          });
        }
      }
    }

    // 多通道波形绘制
    var channels = Array.isArray(o.channels) ? o.channels : [];
    var zeroY = clamp(mapY(0), r.y, r.y + r.h);
    var cursorNorm = o.cursor != null ? clamp(o.cursor, 0, 1)
      : (o.cursorX != null ? clamp((o.cursorX - xMin) / spanX, 0, 1) : null);
    var cursorHits = [];

    for (var ci = 0; ci < channels.length; ci++) {
      var ch = channels[ci];
      var col = ch.color || p.accent;
      var pts = [];

      if (typeof ch.fn === 'function') {
        var nSamples = ch.samples || Math.max(120, Math.round(r.w * 0.6));
        for (var si = 0; si <= nSamples; si++) {
          var tn = si / nSamples;
          var xv = lerp(xMin, xMax, tn);
          var yv = ch.fn(tn, xv);
          if (isFinite(yv)) pts.push({ x: mapX(tn, false), y: mapY(yv), v: yv, t: tn });
        }
      } else if (Array.isArray(ch.data) && ch.data.length) {
        var arr = ch.data;
        var n = arr.length;
        for (var di = 0; di < n; di++) {
          var item = arr[di];
          if (typeof item === 'number') {
            if (!isFinite(item)) continue;
            var tn2 = n > 1 ? di / (n - 1) : 0;
            pts.push({ x: mapX(tn2, false), y: mapY(item), v: item, t: tn2 });
          } else if (Array.isArray(item)) {
            if (!isFinite(item[0]) || !isFinite(item[1])) continue;
            var isVal = o.xMin != null && o.xMax != null;
            pts.push({ x: mapX(item[0], isVal), y: mapY(item[1]), v: item[1], t: isVal ? (item[0] - xMin) / spanX : item[0] });
          } else if (item && typeof item === 'object') {
            if (!isFinite(item.x) || !isFinite(item.y)) continue;
            var isVal2 = o.xMin != null && o.xMax != null;
            pts.push({ x: mapX(item.x, isVal2), y: mapY(item.y), v: item.y, t: isVal2 ? (item.x - xMin) / spanX : item.x });
          }
        }
      }

      if (pts.length < 2) continue;

      // 渐变面积填充
      if (ch.fill) {
        var fillA = typeof ch.fill === 'number' ? ch.fill : 0.18;
        var gFill = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
        gFill.addColorStop(0, alpha(col, fillA));
        gFill.addColorStop(0.5, alpha(col, fillA * 0.25));
        gFill.addColorStop(1, alpha(col, fillA));
        ctx.fillStyle = gFill;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, zeroY);
        for (var fi = 0; fi < pts.length; fi++) ctx.lineTo(pts[fi].x, pts[fi].y);
        ctx.lineTo(pts[pts.length - 1].x, zeroY);
        ctx.closePath();
        ctx.fill();
      }

      // 波形主线
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = ch.width != null ? ch.width : 2;
      if (ch.dash) ctx.setLineDash(ch.dash);
      if (ch.alpha != null) ctx.globalAlpha = ch.alpha;
      if (ch.glow && isDark()) {
        ctx.shadowColor = alpha(col, 0.45);
        ctx.shadowBlur = 7;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (var pi = 1; pi < pts.length; pi++) ctx.lineTo(pts[pi].x, pts[pi].y);
      ctx.stroke();
      ctx.restore();

      // 端点高亮
      if (ch.dot) {
        var lastPt = pts[pts.length - 1];
        ctx.fillStyle = alpha(col, 0.25);
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 6, 0, TAU);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 3.2, 0, TAU);
        ctx.fill();
      }

      // 游标交点采样
      if (cursorNorm != null) {
        var cxPos = mapX(cursorNorm, false);
        var best = pts[0];
        var bestDist = Math.abs(pts[0].x - cxPos);
        for (var ki = 1; ki < pts.length; ki++) {
          var dist = Math.abs(pts[ki].x - cxPos);
          if (dist < bestDist) {
            bestDist = dist;
            best = pts[ki];
          }
        }
        cursorHits.push({ x: best.x, y: best.y, v: best.v, color: col, label: ch.label });
      }
    }

    // 垂直游标与交点光晕
    if (cursorNorm != null) {
      var curX = Math.round(mapX(cursorNorm, false)) + 0.5;
      ctx.strokeStyle = alpha(p.text, isDark() ? 0.68 : 0.55);
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(curX, r.y);
      ctx.lineTo(curX, r.y + r.h);
      ctx.stroke();
      ctx.setLineDash([]);

      for (var hi = 0; hi < cursorHits.length; hi++) {
        var hPt = cursorHits[hi];
        ctx.fillStyle = alpha(hPt.color, 0.28);
        ctx.beginPath();
        ctx.arc(hPt.x, hPt.y, 6.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = hPt.color;
        ctx.beginPath();
        ctx.arc(hPt.x, hPt.y, 3.3, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = p.bg;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    ctx.restore(); // 结束裁剪

    // 顶部紧凑图例
    if (o.legend !== false) {
      var labeled = [];
      for (var li = 0; li < channels.length; li++) {
        if (channels[li].label) labeled.push(channels[li]);
      }
      if (labeled.length) {
        var lx = r.x + r.w;
        var ly = r.y - 11;
        ctx.font = '600 11px ' + FONT_SANS;
        for (var j = labeled.length - 1; j >= 0; j--) {
          var lc = labeled[j];
          var tw = ctx.measureText(lc.label).width;
          drawText(ctx, lc.label, lx, ly, {
            color: lc.color || p.accent, size: 11, bold: true, align: 'right', baseline: 'bottom'
          });
          // 语义小线段图标
          ctx.save();
          ctx.strokeStyle = lc.color || p.accent;
          ctx.lineWidth = 2.4;
          if (lc.dash) ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.moveTo(lx - tw - 16, ly - 5);
          ctx.lineTo(lx - tw - 4, ly - 5);
          ctx.stroke();
          ctx.restore();
          lx -= (tw + 28);
        }
      }
    }

    ctx.restore();
    return { mapX: mapX, mapY: mapY, cursorHits: cursorHits };
  };

  /**
   * 5.7 高精细 PMSM 电机截面：
   * - 定子金属外壳 + 三相六槽绕组（随电流呼吸发光 + ⊗ / ⊙ 电流方向符号）
   * - 气隙磁场弧线 + 内部永磁转子 N/S 磁钢（文字始终保持正立可读）
   * - 可选切向转矩力箭头 + 旋转 d/q 轴指示
   */
  draw.motorRotor = function (ctx, cx, cy, R, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var dark = isDark();
    var theta = o.theta != null ? o.theta : 0; // 数学逆时针弧度（0 = 向右 +α）
    var iMax = o.iMax || 1;
    var ia = clamp((o.ia || 0) / iMax, -1, 1);
    var ib = clamp((o.ib || 0) / iMax, -1, 1);
    var ic = clamp((o.ic || 0) / iMax, -1, 1);

    var rOuter = R;
    var rStatorIn = R * 0.67;
    var rCoil = R * 0.835;
    var rRotor = R * 0.54;
    var rShaft = R * 0.14;

    ctx.save();

    // 1. 定子硅钢外环（微质感渐变）
    var stGrad = ctx.createRadialGradient(cx, cy, rStatorIn * 0.9, cx, cy, rOuter);
    if (dark) {
      stGrad.addColorStop(0, '#1a2335');
      stGrad.addColorStop(0.7, '#222d42');
      stGrad.addColorStop(1, '#151c2b');
    } else {
      stGrad.addColorStop(0, '#e2e8f0');
      stGrad.addColorStop(0.7, '#cbd5e1');
      stGrad.addColorStop(1, '#94a3b8');
    }
    ctx.fillStyle = stGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, TAU);
    ctx.arc(cx, cy, rStatorIn, 0, TAU, true);
    ctx.fill('evenodd');

    // 定子内外边线
    ctx.strokeStyle = alpha(p.text, dark ? 0.25 : 0.35);
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(cx, cy, rOuter, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, rStatorIn, 0, TAU); ctx.stroke();

    // 气隙底色
    ctx.fillStyle = dark ? '#090d14' : '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx, cy, rStatorIn - 0.5, 0, TAU);
    ctx.fill();

    // 2. 气隙磁场弧线（从 N 极发散、绕气隙回到 S 极）
    if (o.showFieldLines !== false) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-theta); // 数学逆时针：canvas 旋转 -theta 使 +x 指向 N 极
      ctx.strokeStyle = alpha(p.dAxis || p.warn, dark ? 0.30 : 0.34);
      ctx.lineWidth = 1.15;
      ctx.setLineDash([3, 3]);
      var gapMid = (rRotor + rStatorIn) * 0.5;
      var offsets = [-0.45, 0, 0.45];
      for (var fi = 0; fi < offsets.length; fi++) {
        var off = offsets[fi];
        var span = (rStatorIn - rRotor) * (0.45 + 0.35 * Math.abs(off));
        ctx.beginPath();
        // 上半气隙磁力线
        ctx.moveTo(rRotor * Math.cos(off), rRotor * Math.sin(off));
        ctx.bezierCurveTo(
          (gapMid + span) * 0.9, -rStatorIn * 0.68,
          -(gapMid + span) * 0.9, -rStatorIn * 0.68,
          -rRotor * Math.cos(off), rRotor * Math.sin(off)
        );
        ctx.stroke();
        // 下半气隙磁力线
        ctx.beginPath();
        ctx.moveTo(rRotor * Math.cos(off), -rRotor * Math.sin(off));
        ctx.bezierCurveTo(
          (gapMid + span) * 0.9, rStatorIn * 0.68,
          -(gapMid + span) * 0.9, rStatorIn * 0.68,
          -rRotor * Math.cos(off), -rRotor * Math.sin(off)
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. 三相定子绕组（A/B/C 正负槽，电流呼吸高亮 + ⊙ / ⊗ 标志）
    if (o.showCoils !== false) {
      // 标准右手螺旋：A+ 绕组在 +90°（上）、A- 在 -90°（下），这样 i_a > 0 时产生指向 0° (+α) 的磁场！
      var coils = [
        { name: 'A+', ang: PI / 2, val: ia, col: p.a },
        { name: 'A−', ang: -PI / 2, val: -ia, col: p.a },
        { name: 'B+', ang: PI / 2 + TAU / 3, val: ib, col: p.b },
        { name: 'B−', ang: -PI / 2 + TAU / 3, val: -ib, col: p.b },
        { name: 'C+', ang: PI / 2 - TAU / 3, val: ic, col: p.c },
        { name: 'C−', ang: -PI / 2 - TAU / 3, val: -ic, col: p.c }
      ];
      var coilR = Math.max(8, R * 0.115);

      for (var ci = 0; ci < coils.length; ci++) {
        var c = coils[ci];
        var ca = -c.ang; // 数学逆时针
        var sx = cx + rCoil * Math.cos(ca);
        var sy = cy + rCoil * Math.sin(ca);
        var mag = Math.abs(c.val);

        // 呼吸光晕
        if (mag > 0.05) {
          ctx.save();
          ctx.fillStyle = alpha(c.col, (dark ? 0.36 : 0.24) * mag);
          ctx.beginPath();
          ctx.arc(sx, sy, coilR * (1.28 + 0.32 * mag), 0, TAU);
          ctx.fill();
          ctx.restore();
        }

        // 绕组圆槽
        ctx.fillStyle = alpha(c.col, 0.18 + 0.62 * mag);
        ctx.strokeStyle = c.col;
        ctx.lineWidth = 1.5 + mag * 1.1;
        ctx.beginPath();
        ctx.arc(sx, sy, coilR, 0, TAU);
        ctx.fill();
        ctx.stroke();

        // 电流方向符号：正值 = ⊙（流出屏幕），负值 = ⊗（流入屏幕）
        var symCol = mag > 0.45 ? contrastText(c.col) : p.text;
        if (mag > 0.08) {
          if (c.val > 0) {
            // ⊙ 中心实心点
            ctx.fillStyle = symCol;
            ctx.beginPath();
            ctx.arc(sx, sy, coilR * 0.28, 0, TAU);
            ctx.fill();
          } else {
            // ⊗ 交叉线
            var cr = coilR * 0.42;
            ctx.strokeStyle = symCol;
            ctx.lineWidth = 1.7;
            ctx.beginPath();
            ctx.moveTo(sx - cr, sy - cr); ctx.lineTo(sx + cr, sy + cr);
            ctx.moveTo(sx + cr, sy - cr); ctx.lineTo(sx - cr, sy + cr);
            ctx.stroke();
          }
        }

        // 外圈相名标注
        if (o.showCoilLabels !== false) {
          var lr = rOuter + 12;
          drawText(ctx, c.name, cx + lr * Math.cos(ca), cy + lr * Math.sin(ca), {
            color: c.col, size: 10.5, bold: true, align: 'center'
          });
        }
      }
    }

    // 4. 永磁转子本体（N 极红、S 极蓝）
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-theta);

    var nCol = p.a;
    var sCol = p.c;

    // N 极半圆（+x 侧）
    var nGrad = ctx.createLinearGradient(0, 0, rRotor, 0);
    nGrad.addColorStop(0, alpha(nCol, 0.78));
    nGrad.addColorStop(1, nCol);
    ctx.fillStyle = nGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, rRotor, -PI / 2, PI / 2);
    ctx.closePath();
    ctx.fill();

    // S 极半圆（-x 侧）
    var sGrad = ctx.createLinearGradient(0, 0, -rRotor, 0);
    sGrad.addColorStop(0, alpha(sCol, 0.78));
    sGrad.addColorStop(1, sCol);
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, rRotor, PI / 2, PI * 1.5);
    ctx.closePath();
    ctx.fill();

    // 磁极分界线与外缘高光
    ctx.strokeStyle = alpha(p.bg, 0.75);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -rRotor);
    ctx.lineTo(0, rRotor);
    ctx.stroke();

    ctx.strokeStyle = alpha(p.text, dark ? 0.55 : 0.45);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, rRotor, 0, TAU);
    ctx.stroke();

    // 中心转轴与键槽点
    ctx.fillStyle = dark ? '#1e293b' : '#f1f5f9';
    ctx.strokeStyle = alpha(p.text, 0.55);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, rShaft, 0, TAU);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = p.accent;
    ctx.beginPath();
    ctx.arc(rShaft * 0.55, 0, Math.max(2, rShaft * 0.24), 0, TAU);
    ctx.fill();

    ctx.restore();

    // 正立的 N / S 磁极文字（反旋转，永不倒置）
    var poleDist = rRotor * 0.56;
    var nX = cx + poleDist * Math.cos(-theta);
    var nY = cy + poleDist * Math.sin(-theta);
    var sX = cx - poleDist * Math.cos(-theta);
    var sY = cy - poleDist * Math.sin(-theta);
    var poleSize = Math.max(11, Math.round(R * 0.16));
    drawText(ctx, 'N', nX, nY, { color: '#ffffff', size: poleSize, bold: true, align: 'center' });
    drawText(ctx, 'S', sX, sY, { color: '#ffffff', size: poleSize, bold: true, align: 'center' });

    // 5. 切向转矩力弧形箭头
    var torque = o.torque != null ? o.torque : 0;
    if (o.showTorque && Math.abs(torque) > 0.04) {
      var tMag = clamp(Math.abs(torque), 0, 1);
      var tDir = torque > 0 ? 1 : -1; // +1 = 逆时针正转矩
      var tCol = torque > 0 ? p.good : p.warn;
      var tRad = (rRotor + rStatorIn) * 0.5;
      var arcSpan = (0.35 + 0.45 * tMag) * tDir;
      // 对称画两组切向转矩箭头（N 极侧与 S 极侧）
      for (var ti = 0; ti < 2; ti++) {
        var baseAng = theta + ti * PI;
        draw.arcAngle(ctx, cx, cy, tRad, baseAng, baseAng + arcSpan, {
          math: true,
          color: tCol,
          width: 2.2 + tMag * 1.4,
          fillAlpha: 0,
          arrow: true,
          arrowSize: 7.5
        });
      }
    }

    // 6. 可选旋转 d / q 坐标系叠加
    if (o.showAxes) {
      var axLen = R * 1.06;
      draw.vector(ctx, cx, cy, cx + axLen * Math.cos(-theta), cy + axLen * Math.sin(-theta), {
        color: p.dAxis, width: 2, head: 8, label: 'd', labelOffset: 11, glow: false
      });
      var qAng = theta + PI / 2;
      draw.vector(ctx, cx, cy, cx + axLen * Math.cos(-qAng), cy + axLen * Math.sin(-qAng), {
        color: p.qAxis, width: 2, head: 8, label: 'q', labelOffset: 11, glow: false
      });
    }

    ctx.restore();
  };

  /**
   * 5.8 圆角玻璃拟态实时数值仪表板 HUD
   * items: [{ label, value, unit, color }] 或 { divider: true }
   */
  draw.hud = function (ctx, x, y, w, items, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var list = Array.isArray(items) ? items : [];
    var padX = o.padX != null ? o.padX : 12;
    var padY = o.padY != null ? o.padY : 9;
    var rowH = o.rowHeight != null ? o.rowHeight : 20;
    var radius = o.radius != null ? o.radius : 10;
    var fontSize = o.fontSize || 11.5;
    var cols = o.cols === 2 ? 2 : 1;

    var titleH = o.title ? 22 : 0;
    var bodyH = 0;
    if (cols === 2) {
      var validCount = 0;
      for (var c0 = 0; c0 < list.length; c0++) if (list[c0] && !list[c0].divider) validCount++;
      bodyH = Math.ceil(validCount / 2) * rowH;
    } else {
      for (var i = 0; i < list.length; i++) {
        if (!list[i]) continue;
        bodyH += list[i].divider ? 8 : rowH;
      }
    }
    var h = padY * 2 + titleH + bodyH;
    var bx = o.align === 'right' ? (x - w) : x;
    var by = o.baseline === 'bottom' ? (y - h) : y;

    ctx.save();

    // 玻璃拟态底板 + 阴影
    ctx.shadowColor = isDark() ? 'rgba(0,0,0,0.42)' : 'rgba(15,23,42,0.10)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = o.bg || p.hudBg;
    roundRectPath(ctx, bx, by, w, h, radius);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = o.border || p.hudBorder;
    ctx.lineWidth = 1;
    roundRectPath(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, radius);
    ctx.stroke();

    var curY = by + padY;

    // 标题栏
    if (o.title) {
      drawText(ctx, o.title, bx + padX, curY + 7, {
        color: p.accent, size: fontSize - 0.5, bold: true, align: 'left'
      });
      ctx.strokeStyle = p.gridSub;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx + padX, curY + titleH - 4);
      ctx.lineTo(bx + w - padX, curY + titleH - 4);
      ctx.stroke();
      curY += titleH;
    }

    // 行渲染
    if (cols === 2) {
      var colW = (w - padX * 2 - 12) / 2;
      var idx = 0;
      for (var j = 0; j < list.length; j++) {
        var it2 = list[j];
        if (!it2 || it2.divider) continue;
        var col = idx % 2;
        var row = Math.floor(idx / 2);
        var cx0 = bx + padX + col * (colW + 12);
        var cy0 = curY + row * rowH + rowH * 0.5;
        renderHudRow(ctx, cx0, cy0, colW, it2, p, fontSize);
        idx++;
      }
    } else {
      for (var k = 0; k < list.length; k++) {
        var it = list[k];
        if (!it) continue;
        if (it.divider) {
          ctx.strokeStyle = p.gridSub;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(bx + padX, curY + 4);
          ctx.lineTo(bx + w - padX, curY + 4);
          ctx.stroke();
          curY += 8;
          continue;
        }
        renderHudRow(ctx, bx + padX, curY + rowH * 0.5, w - padX * 2, it, p, fontSize);
        curY += rowH;
      }
    }

    ctx.restore();
    return { x: bx, y: by, w: w, h: h };
  };

  function renderHudRow(ctx, x, y, w, item, p, fontSize) {
    var dotOffset = 0;
    if (item.color) {
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(x + 3.5, y, 3.2, 0, TAU);
      ctx.fill();
      dotOffset = 11;
    }
    if (item.label != null) {
      drawText(ctx, item.label, x + dotOffset, y, {
        color: p.muted, size: fontSize - 0.5, align: 'left'
      });
    }
    var valStr = (item.value != null ? String(item.value) : '') + (item.unit ? ' ' + item.unit : '');
    drawText(ctx, valStr, x + w, y, {
      color: item.valueColor || item.color || p.text,
      size: fontSize,
      bold: true,
      mono: true,
      align: 'right'
    });
  }

  /**
   * 5.9 自适应文字黑白对比度的胶囊徽章
   */
  draw.badge = function (ctx, x, y, text, bgColor, opts) {
    var o = opts || {};
    var p = o.palette || palette();
    var bg = bgColor || p.accent;
    var size = o.fontSize || 11;
    var padX = o.padX != null ? o.padX : 9;
    var padY = o.padY != null ? o.padY : 4;
    var bold = o.bold !== false;
    var family = o.mono ? FONT_MONO : FONT_SANS;

    ctx.save();
    ctx.font = (bold ? '600 ' : '400 ') + size + 'px ' + family;
    var tw = ctx.measureText(String(text)).width;
    var bw = tw + padX * 2;
    var bh = size + padY * 2;

    var bx = x;
    if (o.align === 'center' || !o.align) bx = x - bw * 0.5;
    else if (o.align === 'right') bx = x - bw;
    var by = y - bh * 0.5;

    var radius = o.radius != null ? o.radius : bh * 0.5;
    ctx.fillStyle = bg;
    roundRectPath(ctx, bx, by, bw, bh, radius);
    ctx.fill();

    if (o.border) {
      ctx.strokeStyle = o.border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    var fg = o.textColor || contrastText(bg);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(text), bx + bw * 0.5, by + bh * 0.5 + 0.5);

    ctx.restore();
    return { x: bx, y: by, w: bw, h: bh };
  };

  /**
   * 5.10 悬停十字准星与读数胶囊（配合 hoverProbe 使用）
   */
  draw.crosshair = function (ctx, rect, lx, ly, opts) {
    var r = normRect(rect);
    if (lx < r.x || lx > r.x + r.w || ly < r.y || ly > r.y + r.h) return false;
    var o = opts || {};
    var p = o.palette || palette();
    var col = o.color || p.accent;
    var sx = Math.round(lx) + 0.5;
    var sy = Math.round(ly) + 0.5;

    ctx.save();
    ctx.strokeStyle = alpha(col, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, r.y); ctx.lineTo(sx, r.y + r.h);
    if (o.horizontal !== false) {
      ctx.moveTo(r.x, sy); ctx.lineTo(r.x + r.w, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (o.pointY != null) {
      var py = clamp(o.pointY, r.y, r.y + r.h);
      ctx.fillStyle = alpha(col, 0.25);
      ctx.beginPath(); ctx.arc(lx, py, 6.5, 0, TAU); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(lx, py, 3.2, 0, TAU); ctx.fill();
    }

    if (o.text) {
      var alignRight = lx > r.x + r.w * 0.65;
      var tx = alignRight ? lx - 10 : lx + 10;
      var ty = clamp((o.pointY != null ? o.pointY : ly) - 14, r.y + 14, r.y + r.h - 14);
      draw.badge(ctx, tx, ty, o.text, p.hudBg, {
        align: alignRight ? 'right' : 'left',
        textColor: p.text,
        border: p.hudBorder,
        mono: true,
        fontSize: 11,
        radius: 6
      });
    }

    ctx.restore();
    return true;
  };

  /**
   * 5.11 逻辑坐标悬停探针：精准换算缩放/HiDPI/灯箱后的鼠标坐标 (lx, ly)
   */
  draw.hoverProbe = function (cvOrId, onMove, onLeave) {
    var cv = resolveCanvas(cvOrId);
    if (!cv) return function () {};

    function toLogical(e) {
      var rect = cv.getBoundingClientRect();
      var lw = parseFloat(cv.dataset.lw) || cv.width;
      var lh = parseFloat(cv.dataset.lh) || cv.height;
      var lx = (e.clientX - rect.left) * (lw / (rect.width || 1));
      var ly = (e.clientY - rect.top) * (lh / (rect.height || 1));
      return { x: lx, y: ly };
    }

    function handleMove(e) {
      var pt = toLogical(e);
      if (typeof onMove === 'function') onMove(pt.x, pt.y, e);
    }

    function handleLeave(e) {
      if (typeof onLeave === 'function') onLeave(e);
    }

    cv.addEventListener('pointermove', handleMove);
    cv.addEventListener('pointerleave', handleLeave);

    return function detach() {
      cv.removeEventListener('pointermove', handleMove);
      cv.removeEventListener('pointerleave', handleLeave);
    };
  };

  /* ============================================================
     6. 导出全局 window.Viz
     ============================================================ */
  var Viz = {
    version: '1.0.0',
    TAU: TAU,
    FONT_SANS: FONT_SANS,
    FONT_MONO: FONT_MONO,

    // HiDPI 与帧管线
    setup: setup,
    beginFrame: beginFrame,
    resizeForLightbox: resizeForLightbox,

    // 主题与语义配色
    theme: currentTheme,
    isDark: isDark,
    palette: palette,
    alpha: alpha,
    contrastText: contrastText,
    syncCOL: syncCOL,
    PALETTES: PALETTES,

    // 循环与控制条
    createLoop: createLoop,
    bindToolbar: bindToolbar,

    // 数学与路径辅助
    clamp: clamp,
    lerp: lerp,
    wrapPI: wrapPI,
    wrap2PI: wrap2PI,
    fmt: fmt,
    roundRectPath: roundRectPath,
    text: drawText,

    // 绘图原语集合
    draw: draw,
    hoverProbe: draw.hoverProbe
  };

  global.Viz = Viz;
})(typeof window !== 'undefined' ? window : globalThis);
