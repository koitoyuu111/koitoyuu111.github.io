/* ============================================================
   性能优化（2026-09-26 / 2026-12 深度优化）
   措施：
   ① 全局限帧 30 fps + 配对 cancelAnimationFrame + 后台标签页零空转
   ② 离屏画布静音：合并为单一共享 IntersectionObserver（原 36 个独立实例）
      + requestRedraw 合帧去抖（避免滚过多个画布时连发多次全局重绘）
   ③ KaTeX 按章懒渲染：首屏只渲染可见章节，其余章节在滚近时立即渲染、
      空闲时 via requestIdleCallback 分批渲染，彻底消除进站长任务卡顿
   ============================================================ */
(function () {
  'use strict';

  /* ---------- ① 全局限帧 + 后台暂停 + 可取消 ---------- */
  var FPS = 30;
  var INTERVAL = 1000 / FPS;
  var _raf = window.requestAnimationFrame.bind(window);
  var nextId = 1;
  var queue = [];
  var cancelled = Object.create(null);
  var pending = false;
  var last = 0;

  window.requestAnimationFrame = function (cb) {
    var id = nextId++;
    queue.push({ id: id, cb: cb });
    if (!pending && !document.hidden) {
      pending = true;
      _raf(flush);
    }
    return id;
  };

  window.cancelAnimationFrame = function (id) {
    if (id) cancelled[id] = true;
  };

  function flush(t) {
    pending = false;
    if (document.hidden) return;
    if (!last || t - last >= INTERVAL) {
      last = t;
      var list = queue.splice(0, queue.length);
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (cancelled[item.id]) {
          delete cancelled[item.id];
          continue;
        }
        try { item.cb(t); } catch (e) { /* 单个动画出错不影响其它 */ }
      }
    }
    if (queue.length && !document.hidden) {
      pending = true;
      _raf(flush);
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      last = 0;
      if (queue.length && !pending) {
        pending = true;
        _raf(flush);
      }
    }
  });

  /* ---------- ② 离屏画布静音（单一共享 IntersectionObserver） ---------- */
  var DRAW = ['clearRect', 'fillRect', 'strokeRect', 'fill', 'stroke',
              'fillText', 'strokeText', 'drawImage', 'putImageData'];
  var noop = function () {};
  var redrawScheduled = false;

  function requestRedraw() {
    if (redrawScheduled) return;
    redrawScheduled = true;
    _raf(function () {
      redrawScheduled = false;
      try { document.dispatchEvent(new CustomEvent('canvas-redraw')); } catch (e) { /* 忽略 */ }
    });
  }

  function initCanvasMute() {
    if (typeof IntersectionObserver === 'undefined') return;
    var list = [].slice.call(document.querySelectorAll('canvas'));
    if (!list.length) return;

    var stateMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var io = new IntersectionObserver(function (entries) {
      var needRedraw = false;
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var st = stateMap ? stateMap.get(e.target) : e.target.__perfState;
        if (!st) continue;
        var shouldMute = !e.isIntersecting;
        if (st.muted !== shouldMute) {
          st.muted = shouldMute;
          for (var j = 0; j < DRAW.length; j++) {
            var m = DRAW[j];
            if (!st.orig[m]) continue;
            st.ctx[m] = shouldMute ? noop : st.orig[m];
          }
        }
        if (e.isIntersecting) needRedraw = true;
      }
      if (needRedraw) requestRedraw();
    }, { rootMargin: '240px 0px' });

    for (var i = 0; i < list.length; i++) {
      var cv = list[i];
      if (cv.dataset && cv.dataset.noMute) continue;
      var ctx = null;
      try { ctx = cv.getContext('2d'); } catch (e) { continue; }
      if (!ctx) continue;
      var orig = {};
      for (var j = 0; j < DRAW.length; j++) {
        var m = DRAW[j];
        if (typeof ctx[m] === 'function') orig[m] = ctx[m];
      }
      var st = { ctx: ctx, orig: orig, muted: null };
      if (stateMap) stateMap.set(cv, st);
      else cv.__perfState = st;
      io.observe(cv);
    }
  }

  /* ---------- ③ KaTeX 按章懒渲染 ---------- */
  var KATEX_OPTS = {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '$', right: '$', display: false }
    ],
    throwOnError: false
  };
  var katexInited = false;

  function renderSectionMath(sec) {
    if (!sec || sec.dataset.katexDone === '1') return;
    if (typeof window.renderMathInElement !== 'function') return;
    sec.dataset.katexDone = '1';
    try {
      window.renderMathInElement(sec, KATEX_OPTS);
    } catch (e) { /* 忽略单个公式异常 */ }
  }

  function initLazyKatex() {
    if (katexInited || typeof window.renderMathInElement !== 'function') return;
    katexInited = true;

    var sections = [].slice.call(document.querySelectorAll('section.chapter'));
    if (!sections.length) {
      window.renderMathInElement(document.body, KATEX_OPTS);
      return;
    }

    // 如果 URL 带 hash，立刻渲染目标所在章
    function renderHashTarget() {
      var hash = location.hash ? location.hash.slice(1) : '';
      if (!hash) return;
      var target = document.getElementById(hash);
      if (target) {
        var sec = target.closest ? target.closest('section.chapter') : null;
        if (sec) renderSectionMath(sec);
      }
    }
    renderHashTarget();
    window.addEventListener('hashchange', renderHashTarget);

    // 视口附近章节优先渲染
    if (typeof IntersectionObserver !== 'undefined') {
      var katexIO = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            renderSectionMath(entries[i].target);
            katexIO.unobserve(entries[i].target);
          }
        }
      }, { rootMargin: '800px 0px' });
      for (var i = 0; i < sections.length; i++) {
        katexIO.observe(sections[i]);
      }
    }

    // 后台空闲时逐章补齐剩余章节，确保搜索/打印完整且不阻塞交互
    var pendingIdx = 0;
    function renderNextIdle() {
      while (pendingIdx < sections.length && sections[pendingIdx].dataset.katexDone === '1') {
        pendingIdx++;
      }
      if (pendingIdx >= sections.length) return;
      renderSectionMath(sections[pendingIdx++]);
      scheduleIdle(renderNextIdle);
    }
    function scheduleIdle(fn) {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(fn, { timeout: 1500 });
      } else {
        setTimeout(fn, 120);
      }
    }
    scheduleIdle(renderNextIdle);
  }

  window.__initLazyKatex = initLazyKatex;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      initCanvasMute();
      initLazyKatex();
    });
  } else {
    initCanvasMute();
    initLazyKatex();
  }
})();
