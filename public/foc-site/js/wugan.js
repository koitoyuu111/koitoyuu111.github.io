/* ============================================================
   第 11 章 · 从有感到无感 —— 三个高精度交互可视化
   - 图 11-1  cv-obs-conv  观测器/PLL 收敛过程（精密罗盘 + Δθ 与 n̂ 双轨示波器）
   - 图 11-2  cv-pll-gain  PLL 幅值归一化对比（Δθ + 转速误差双视图 + 右侧实时 HUD）
   - 图 11-3  cv-low-speed 低速必然失效曲线（悬停探针 + 三项误差源堆叠柱 + 补偿开关）
   统一基于 Viz.setup / Viz.beginFrame / Viz.createLoop / Viz.palette，
   删除冗余 IntersectionObserver，暂停态 0% CPU 空转，严格兼容三态主题与 perf.js。
   ============================================================ */
(function () {
  'use strict';

  if (typeof window === 'undefined' || !window.Viz) return;
  const Viz = window.Viz;
  const TAU = Viz.TAU;
  const PI = Math.PI;
  const D2R = PI / 180;
  const R2D = 180 / PI;
  const P_POLES = 14;
  const rpm2we = (n, p) => (n / 60) * TAU * (p || P_POLES);
  const we2rpm = (we, p) => (we * 60) / (TAU * (p || P_POLES));

  const $id = (id) => document.getElementById(id);

  function getControlsBox(cv) {
    if (!cv) return null;
    const blk = cv.closest ? cv.closest('.viz-block') : null;
    return blk ? blk.querySelector('.viz-controls') : null;
  }

  function insertBeforeReadout(ctrlBox, node) {
    if (!ctrlBox || !node) return;
    const ro = ctrlBox.querySelector('.readout');
    if (ro) ctrlBox.insertBefore(node, ro);
    else ctrlBox.appendChild(node);
  }

  function attachValBadge(slider, fmtFn) {
    if (!slider || !slider.parentElement) return null;
    let badge = slider.parentElement.querySelector('.viz-val');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'viz-val';
      slider.parentElement.appendChild(badge);
    }
    const update = () => { badge.textContent = fmtFn(+slider.value); };
    update();
    slider.addEventListener('input', update);
    return { badge, update };
  }

  function addSliderControl(ctrlBox, opts) {
    const lbl = document.createElement('label');
    const nameSpan = document.createElement('span');
    nameSpan.textContent = opts.label + ' ';
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.id = opts.id;
    inp.min = String(opts.min);
    inp.max = String(opts.max);
    inp.step = String(opts.step != null ? opts.step : 1);
    inp.value = String(opts.value);
    const valSpan = document.createElement('span');
    valSpan.className = 'viz-val';
    const update = () => { valSpan.textContent = opts.format(+inp.value); };
    update();
    inp.addEventListener('input', update);
    lbl.appendChild(nameSpan);
    lbl.appendChild(inp);
    lbl.appendChild(valSpan);
    insertBeforeReadout(ctrlBox, lbl);
    return { input: inp, val: valSpan, update };
  }

  function addCheckboxControl(ctrlBox, opts) {
    const lbl = document.createElement('label');
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.id = opts.id;
    chk.checked = !!opts.checked;
    const txt = document.createElement('span');
    txt.textContent = ' ' + opts.label;
    lbl.appendChild(chk);
    lbl.appendChild(txt);
    insertBeforeReadout(ctrlBox, lbl);
    return chk;
  }

  function addButtonControl(ctrlBox, opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = opts.id;
    btn.className = opts.className || 'btn btn-ghost';
    btn.textContent = opts.label;
    insertBeforeReadout(ctrlBox, btn);
    return btn;
  }

  /* 确定性伪随机（用于静态预览与噪声复现） */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ============================================================
     图 11-1：观测器/PLL 收敛过程（精密罗盘 + Δθ / n̂ 双轨 + 阻尼/频差/噪声）
     ============================================================ */
  window.deferLesson('cv-obs-conv', function obsConv() {
    const s = Viz.setup('cv-obs-conv');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const nSl = $id('oc-n');
    const bwSl = $id('oc-bw');
    const errSl = $id('oc-err');
    const btnReset = $id('oc-reset');
    const ro = $id('oc-readout');
    const ctrlBox = getControlsBox(cv);

    attachValBadge(nSl, (v) => v.toFixed(0) + ' rpm');
    attachValBadge(bwSl, (v) => v.toFixed(0) + ' Hz');
    attachValBadge(errSl, (v) => v.toFixed(0) + '°');

    const zetaCtrl = addSliderControl(ctrlBox, {
      id: 'oc-zeta',
      label: '阻尼比 ζ',
      min: 0.30,
      max: 1.20,
      step: 0.05,
      value: 0.71,
      format: (v) => v.toFixed(2)
    });
    const dwCtrl = addSliderControl(ctrlBox, {
      id: 'oc-dw',
      label: '初始频差 Δω₀',
      min: -300,
      max: 300,
      step: 20,
      value: 0,
      format: (v) => (v > 0 ? '+' : '') + v.toFixed(0) + ' rpm'
    });
    const noiseChk = addCheckboxControl(ctrlBox, {
      id: 'oc-noise',
      label: '注入测量噪声（对比高带宽抗噪）',
      checked: false
    });

    const zetaSl = zetaCtrl.input;
    const dwSl = dwCtrl.input;

    const SLOW = 0.01;          // 慢放 100×
    const T_WIN_MS = 45;        // 波形窗口 45 ms（真实物理时间）
    const MAX_PTS = 300;
    const DT_SAMPLE = (T_WIN_MS * 1e-3) / MAX_PTS; // 0.15 ms / 点

    let th = 0, thHat = 0, wInt = 0, wOut = 0, dth = 0;
    let tRun = 0, tSettle = -1, settledHold = 0, accT = 0;
    let histDth = [], histN = [];
    let preview = null;
    let liveRng = mulberry32(20261101);

    function getParams() {
      const n = nSl ? +nSl.value : 300;
      const bw = bwSl ? +bwSl.value : 150;
      const err0 = errSl ? +errSl.value : 60;
      const zeta = +zetaSl.value;
      const dwRpm = +dwSl.value;
      const noiseOn = noiseChk.checked;
      return { n, we: rpm2we(n), bw, wn: TAU * bw, err0, zeta, dwRpm, noiseOn };
    }

    function simStep(st, par, dtStep, rng) {
      const Kp = 2 * par.zeta * par.wn;
      const Ki = par.wn * par.wn;
      const hMax = 5e-5;
      const steps = Math.max(1, Math.ceil(dtStep / hMax));
      const h = dtStep / steps;
      // 测量噪声（按 20kHz 采样节拍重抽）
      const nAmp = par.noiseOn ? 0.095 : 0;
      let nCur = nAmp ? (rng() * 2 - 1 + rng() * 2 - 1) * 0.5 * nAmp : 0;
      for (let k = 0; k < steps; k++) {
        if (nAmp && k % 2 === 0) nCur = (rng() * 2 - 1 + rng() * 2 - 1) * 0.5 * nAmp;
        st.th += par.we * h;
        const eps = Math.sin(st.th - st.thHat) + nCur;
        st.wInt += h * (Ki * eps);
        st.wOut = st.wInt + Kp * eps;
        st.thHat += h * st.wOut;
      }
      st.dth = Viz.wrapPI(st.th - st.thHat);
    }

    function computePreview() {
      const par = getParams();
      const rng = mulberry32(11012026);
      const st = {
        th: 0,
        thHat: -par.err0 * D2R,
        wInt: par.we + rpm2we(par.dwRpm),
        wOut: par.we + rpm2we(par.dwRpm),
        dth: par.err0 * D2R
      };
      const arrD = [st.dth * R2D];
      const arrN = [we2rpm(st.wOut)];
      let tSet = -1, hold = 0;
      for (let i = 1; i <= MAX_PTS; i++) {
        simStep(st, par, DT_SAMPLE, rng);
        arrD.push(st.dth * R2D);
        arrN.push(we2rpm(st.wOut));
        if (Math.abs(st.dth) < 5 * D2R) {
          hold += DT_SAMPLE;
          if (tSet < 0 && hold >= 1.5e-3) tSet = i * DT_SAMPLE - hold;
        } else {
          hold = 0;
          tSet = -1;
        }
      }
      preview = { arrD, arrN, tSet };
    }

    function resetState() {
      const par = getParams();
      th = 0;
      thHat = -par.err0 * D2R;
      wInt = par.we + rpm2we(par.dwRpm);
      wOut = wInt;
      dth = Viz.wrapPI(th - thHat);
      tRun = 0;
      tSettle = -1;
      settledHold = 0;
      accT = 0;
      liveRng = mulberry32(20261101);
      histDth = [dth * R2D];
      histN = [we2rpm(wOut)];
      computePreview();
    }

    function drawMiniRotor(cx, cy, r, angle, p, dark) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-angle);
      // N 极红、S 极蓝
      ctx.fillStyle = Viz.alpha(p.a, 0.85);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, -PI / 2, PI / 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = Viz.alpha(p.c, 0.85);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, PI / 2, PI * 1.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = Viz.alpha(p.text, 0.55);
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      // 中心轴
      ctx.fillStyle = dark ? '#1e293b' : '#f8fafc';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, TAU); ctx.fill();
      ctx.stroke();
      ctx.restore();
      // 保持正立的 N / S 字样
      const pd = r * 0.58;
      Viz.text(ctx, 'N', cx + pd * Math.cos(-angle), cy + pd * Math.sin(-angle), { color: '#ffffff', size: 10, bold: true, align: 'center' });
      Viz.text(ctx, 'S', cx - pd * Math.cos(-angle), cy - pd * Math.sin(-angle), { color: '#ffffff', size: 10, bold: true, align: 'center' });
    }

    resetState();

    const loop = Viz.createLoop('cv-obs-conv', {
      playBtn: 'btn-oc-play',
      resetBtn: btnReset,
      playing: false,
      onReset: resetState,
      onFrame: function (dt, info) {
        const par = getParams();
        if (info.playing && dt > 0) {
          const dts = dt * SLOW;
          accT += dts;
          while (accT >= DT_SAMPLE) {
            accT -= DT_SAMPLE;
            const st = { th, thHat, wInt, wOut, dth };
            simStep(st, par, DT_SAMPLE, liveRng);
            th = st.th; thHat = st.thHat; wInt = st.wInt; wOut = st.wOut; dth = st.dth;
            tRun += DT_SAMPLE;
            if (Math.abs(dth) < 5 * D2R) {
              settledHold += DT_SAMPLE;
              if (tSettle < 0 && settledHold >= 1.5e-3) tSettle = tRun - settledHold;
            } else {
              settledHold = 0;
              if (tRun < 0.04) tSettle = -1;
            }
            histDth.push(dth * R2D);
            histN.push(we2rpm(wOut));
            if (histDth.length > MAX_PTS + 1) {
              histDth.shift();
              histN.shift();
            }
          }
        }

        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();
        const isLive = histDth.length > 2;

        /* ---- 顶部标题 ---- */
        Viz.text(ctx, '图 11-1  观测器 / PLL 收敛过程（相位与转速联合追踪）', 16, 16, {
          color: p.text, size: 13.5, bold: true
        });
        Viz.text(
          ctx,
          'ω_n=' + par.bw.toFixed(0) + ' Hz   ζ=' + par.zeta.toFixed(2) +
            '   Δω₀=' + (par.dwRpm >= 0 ? '+' : '') + par.dwRpm + ' rpm' +
            (par.noiseOn ? '   [噪声注入 ON]' : ''),
          W - 18, 16,
          { color: par.noiseOn ? p.warn : p.muted, size: 11, mono: true, align: 'right', bold: par.noiseOn }
        );

        /* ---- 左侧精密罗盘面板 ---- */
        const lp = { x: 14, y: 32, w: 236, h: 294 };
        ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.45 : 0.78);
        Viz.roundRectPath(ctx, lp.x, lp.y, lp.w, lp.h, 12);
        ctx.fill();
        ctx.strokeStyle = p.hudBorder;
        ctx.lineWidth = 1;
        ctx.stroke();

        const cx = lp.x + lp.w * 0.5;
        const cy = lp.y + 138;
        const R = 86;

        Viz.draw.polarGrid(ctx, cx, cy, R, {
          palette: p,
          rings: [0.45, 0.75, 1.0],
          sectors: 8,
          angleStep: 90,
          axisExtend: 10,
          axesLabels: { x: 'α', y: 'β' }
        });

        // 最短有向误差角扇形弧（彻底修复跨象限反转 Bug）
        Viz.draw.arcAngle(ctx, cx, cy, R * 0.62, thHat, th, {
          palette: p,
          math: true,
          color: Math.abs(dth * R2D) < 5 ? p.good : p.warn,
          width: 2.2,
          fillAlpha: 0.20,
          arrow: true,
          arrowSize: 6.5
        });

        // 真实转子磁钢微盘
        drawMiniRotor(cx, cy, R * 0.27, th, p, dark);

        // 真/估双矢量
        Viz.draw.vector(ctx, cx, cy, cx + R * Math.cos(-th), cy + R * Math.sin(-th), {
          palette: p, color: p.text, width: 3.0, head: 9,
          label: 'θ', labelPos: 'tip', labelOffset: 11, labelSize: 11.5
        });
        Viz.draw.vector(ctx, cx, cy, cx + R * 0.94 * Math.cos(-thHat), cy + R * 0.94 * Math.sin(-thHat), {
          palette: p, color: p.accent, width: 2.8, head: 8.5,
          label: 'θ̂', labelPos: 'tip', labelOffset: 11, labelSize: 11.5
        });

        // 底部状态徽章与图例
        const degNow = dth * R2D;
        const locked = Math.abs(degNow) < 5;
        Viz.draw.badge(
          ctx, cx, lp.y + lp.h - 42,
          'Δθ = ' + (degNow >= 0 ? '+' : '') + degNow.toFixed(1) + '°' + (locked ? '  ✓ 锁定' : ''),
          locked ? p.good : p.warn,
          { fontSize: 11.5, mono: true, padX: 10, padY: 3.5 }
        );
        Viz.text(ctx, '实线 = 真实 θ     青线 = 估计 θ̂', cx, lp.y + lp.h - 15, {
          color: p.muted, size: 10.5, align: 'center'
        });

        /* ---- 右上：Δθ(t) 角度误差轨迹 ---- */
        const r1 = { x: 304, y: 46, w: W - 304 - 20, h: 146 };
        const showDth = isLive ? histDth : preview.arrD;
        const showN = isLive ? histN : preview.arrN;
        const activeSettle = isLive ? tSettle : preview.tSet;

        const dthPts = showDth.map((v, i) => [i * DT_SAMPLE * 1e3, Viz.clamp(v, -95, 95)]);
        const sc1 = Viz.draw.scope(ctx, r1, {
          palette: p,
          title: '① 角度误差 Δθ(t)' + (isLive ? '' : '（预览，点 ▶ 播放实时演进）'),
          xMin: 0, xMax: T_WIN_MS,
          yMin: -90, yMax: 90,
          yUnit: '°',
          grid: { xSteps: 5, ySteps: 4, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
          limitBands: [
            { y0: -5, y1: 5, color: p.good, alpha: 0.16, label: '±5° 收敛绿带' }
          ],
          channels: [
            {
              label: isLive ? 'Δθ 实时' : 'Δθ 预览',
              color: p.accent,
              width: isLive ? 2.3 : 1.9,
              dash: isLive ? null : [5, 3],
              dot: true,
              data: dthPts
            }
          ]
        });

        // 收敛时间垂直标线与徽章
        if (activeSettle >= 0 && activeSettle * 1e3 <= T_WIN_MS) {
          const xs = sc1.mapX(activeSettle * 1e3, true);
          ctx.strokeStyle = p.good;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(xs, r1.y); ctx.lineTo(xs, r1.y + r1.h); ctx.stroke();
          ctx.setLineDash([]);
          Viz.draw.badge(ctx, xs, r1.y + 15, '收敛 ' + (activeSettle * 1e3).toFixed(1) + 'ms', p.good, {
            align: xs > r1.x + r1.w - 60 ? 'right' : 'left',
            fontSize: 10, mono: true, padX: 6, padY: 2
          });
        }

        /* ---- 右下：实时估算转速 n̂(t) 轨迹 ---- */
        const r2 = { x: 304, y: 218, w: W - 304 - 20, h: 90 };
        let nMin = par.n - 220, nMax = par.n + 220;
        for (let i = 0; i < showN.length; i++) {
          if (showN[i] < nMin) nMin = showN[i];
          if (showN[i] > nMax) nMax = showN[i];
        }
        const padN = Math.max(40, (nMax - nMin) * 0.14);
        nMin = Math.floor((nMin - padN) / 50) * 50;
        nMax = Math.ceil((nMax + padN) / 50) * 50;

        const nPts = showN.map((v, i) => [i * DT_SAMPLE * 1e3, v]);
        Viz.draw.scope(ctx, r2, {
          palette: p,
          title: '② 估算转速 n̂(t) vs 真实转速 n',
          xMin: 0, xMax: T_WIN_MS,
          yMin: nMin, yMax: nMax,
          xUnit: ' ms', yUnit: ' rpm',
          grid: { xSteps: 5, ySteps: 2, subDiv: 2, fill: true, xDigits: 0, yDigits: 0 },
          refLines: [
            { y: par.n, color: p.muted, width: 1.3, dash: [5, 4], label: '真值 ' + par.n + ' rpm' }
          ],
          channels: [
            {
              label: 'n̂ (rpm)',
              color: p.purple,
              width: isLive ? 2.1 : 1.7,
              dash: isLive ? null : [5, 3],
              dot: true,
              data: nPts
            }
          ]
        });

        if (ro) {
          const nCur = showN[showN.length - 1];
          ro.textContent = 'n=' + par.n + 'rpm  ωn=' + par.bw + 'Hz  ζ=' + par.zeta.toFixed(2) +
            '  Δω₀=' + (par.dwRpm >= 0 ? '+' : '') + par.dwRpm + 'rpm  ' +
            'Δθ=' + degNow.toFixed(2) + '°  n̂=' + nCur.toFixed(0) + 'rpm  ' +
            (activeSettle >= 0 ? '收敛用时 ' + (activeSettle * 1e3).toFixed(1) + 'ms' : '未完全进入±5°') +
            (par.noiseOn ? '  [噪声 ON：拉高 ωn 抖动剧增]' : '  [慢放 100×]');
        }
      }
    });

    [nSl, bwSl, errSl, zetaSl, dwSl].forEach((el) => {
      if (el) el.addEventListener('input', () => { resetState(); loop.markDirty(); });
    });
    noiseChk.addEventListener('change', () => { resetState(); loop.markDirty(); });
  });

  /* ============================================================
     图 11-2：PLL 幅值归一化对比（修复 COLS 快照 Bug + 双视图 + 右侧 HUD + 重来按钮）
     ============================================================ */
  window.deferLesson('cv-pll-gain', function pllGain() {
    const s = Viz.setup('cv-pll-gain');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const normChk = $id('pg-norm');
    const bwSl = $id('pg-bw');
    const ro = $id('pg-readout');
    const ctrlBox = getControlsBox(cv);

    attachValBadge(bwSl, (v) => v.toFixed(0) + ' Hz');
    const btnReset = addButtonControl(ctrlBox, {
      id: 'pg-reset',
      label: '↺ 重来',
      className: 'btn btn-ghost'
    });

    const PSI = 0.005;
    const SPEEDS = [150, 1000, 3000];
    const SLOW = 0.01;
    const T_WIN_MS = 45;
    const MAX_PTS = 300;
    const DT_SAMPLE = (T_WIN_MS * 1e-3) / MAX_PTS;

    let sims = [];
    let previews = [];
    let accT = 0;

    function buildSimList() {
      const wn0 = TAU * (bwSl ? +bwSl.value : 150);
      const norm = normChk ? normChk.checked : true;
      const E0 = rpm2we(1000) * PSI;
      return SPEEDS.map((n) => {
        const we = rpm2we(n);
        const E = we * PSI;
        const k = norm ? 1 : (E / E0);
        const wn = wn0 * Math.sqrt(k);
        const zeta = 0.707 * Math.sqrt(k);
        return {
          n, we, E, k, wn, zeta,
          th: 0, thHat: -60 * D2R, wInt: we, wOut: we,
          histDth: [60], histDn: [0]
        };
      });
    }

    function stepOne(sim, dtStep) {
      const Kp = 2 * sim.zeta * sim.wn;
      const Ki = sim.wn * sim.wn;
      const hMax = 5e-5;
      const steps = Math.max(1, Math.ceil(dtStep / hMax));
      const h = dtStep / steps;
      for (let k = 0; k < steps; k++) {
        sim.th += sim.we * h;
        const eps = Math.sin(sim.th - sim.thHat);
        sim.wInt += h * (Ki * eps);
        sim.wOut = sim.wInt + Kp * eps;
        sim.thHat += h * sim.wOut;
      }
      const dDeg = Viz.wrapPI(sim.th - sim.thHat) * R2D;
      const dn = we2rpm(sim.wOut) - sim.n;
      sim.histDth.push(dDeg);
      sim.histDn.push(dn);
      if (sim.histDth.length > MAX_PTS + 1) {
        sim.histDth.shift();
        sim.histDn.shift();
      }
    }

    function resetState() {
      accT = 0;
      sims = buildSimList();
      previews = buildSimList();
      for (let i = 0; i < MAX_PTS; i++) {
        for (let m = 0; m < previews.length; m++) stepOne(previews[m], DT_SAMPLE);
      }
    }

    resetState();

    const loop = Viz.createLoop('cv-pll-gain', {
      playBtn: 'btn-pg-play',
      resetBtn: btnReset,
      playing: false,
      onReset: resetState,
      onFrame: function (dt, info) {
        if (info.playing && dt > 0) {
          accT += dt * SLOW;
          while (accT >= DT_SAMPLE) {
            accT -= DT_SAMPLE;
            for (let m = 0; m < sims.length; m++) stepOne(sims[m], DT_SAMPLE);
          }
        }

        const p = Viz.beginFrame(ctx, W, H, true);
        const norm = normChk ? normChk.checked : true;
        const bw0 = bwSl ? +bwSl.value : 150;
        // 实时从调色板取三色，彻底消除颜色快照 Bug
        const cols = [p.c, p.accent, p.warn];
        const isLive = sims[0].histDth.length > 2;
        const src = isLive ? sims : previews;

        /* ---- 顶部标题与防溢出状态栏 ---- */
        Viz.text(ctx, '图 11-2  PLL 幅值归一化对比（150 / 1000 / 3000 rpm）', 16, 17, {
          color: p.text, size: 13.5, bold: true
        });
        Viz.draw.badge(
          ctx, W - 16, 17,
          norm ? '✔ 已归一化：全速段 ω_n / ζ 恒定' : '✘ 未归一化：低速迟钝 · 高速振荡',
          norm ? p.good : p.danger,
          { align: 'right', fontSize: 11, padX: 9, padY: 3 }
        );

        /* ---- 上部主示波器：角度误差 Δθ(t) ---- */
        const r1 = { x: 56, y: 52, w: 586, h: 170 };
        const ch1 = src.map((sim, idx) => ({
          label: sim.n + ' rpm',
          color: cols[idx],
          width: idx === 1 ? 2.6 : 2.1,
          dash: isLive ? (idx === 0 && norm ? [6, 3] : null) : [5, 3],
          dot: true,
          data: sim.histDth.map((v, j) => [j * DT_SAMPLE * 1e3, Viz.clamp(v, -68, 68)])
        }));

        Viz.draw.scope(ctx, r1, {
          palette: p,
          title: '① 角度误差 Δθ(t)' + (isLive ? '' : '（预览，点 ▶ 播放）'),
          xMin: 0, xMax: T_WIN_MS,
          yMin: -65, yMax: 65,
          yUnit: '°',
          grid: { xSteps: 5, ySteps: 4, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
          limitBands: [
            { y0: -3, y1: 3, color: p.good, alpha: 0.16, label: '±3° 稳定带' }
          ],
          channels: ch1
        });

        /* ---- 下部子视图：估算转速瞬态偏差 (n̂ - n) ---- */
        const r2 = { x: 56, y: 248, w: 586, h: 86 };
        let dnLim = 60;
        for (let m = 0; m < src.length; m++) {
          const arr = src[m].histDn;
          for (let j = 0; j < arr.length; j++) {
            const a = Math.abs(arr[j]);
            if (a > dnLim) dnLim = a;
          }
        }
        dnLim = Math.min(800, Math.ceil(dnLim / 50) * 50);

        const ch2 = src.map((sim, idx) => ({
          color: cols[idx],
          width: idx === 1 ? 2.2 : 1.8,
          dash: isLive ? null : [5, 3],
          data: sim.histDn.map((v, j) => [j * DT_SAMPLE * 1e3, Viz.clamp(v, -dnLim, dnLim)])
        }));

        Viz.draw.scope(ctx, r2, {
          palette: p,
          title: '② 估算转速偏差 Δn̂ = n̂ − n (rpm)',
          xMin: 0, xMax: T_WIN_MS,
          yMin: -dnLim, yMax: dnLim,
          xUnit: ' ms', yUnit: ' rpm',
          legend: false,
          grid: { xSteps: 5, ySteps: 2, subDiv: 2, fill: true, xDigits: 0, yDigits: 0 },
          channels: ch2
        });

        /* ---- 右侧实时参数与状态 HUD ---- */
        const hudItems = [
          { label: '基准整定 @1000', value: bw0.toFixed(0), unit: 'Hz', color: p.accent },
          { label: '归一化开关', value: norm ? 'ON' : 'OFF', color: norm ? p.good : p.danger },
          { divider: true }
        ];
        src.forEach((sim, idx) => {
          const hz = sim.wn / TAU;
          const dLast = sim.histDth[sim.histDth.length - 1];
          const stateStr = norm ? '恒定 ✓' : (sim.n < 500 ? '迟钝' : sim.n > 1500 ? '欠阻尼' : '基准');
          hudItems.push(
            { label: sim.n + ' rpm 带宽', value: hz.toFixed(0), unit: 'Hz', color: cols[idx] },
            { label: '  ζ / 当前Δθ', value: sim.zeta.toFixed(2) + ' / ' + dLast.toFixed(1) + '°', color: p.muted },
            { label: '  响应评估', value: stateStr, color: norm ? p.good : (sim.n === 1000 ? p.accent : p.warn) }
          );
          if (idx < 2) hudItems.push({ divider: true });
        });

        Viz.draw.hud(ctx, 658, 52, 206, hudItems, {
          palette: p,
          title: '三转速环路实时参数',
          rowHeight: 19.5,
          fontSize: 10.8
        });

        if (ro) {
          ro.textContent = (norm ? '归一化 ON' : '归一化 OFF') +
            '  基准 ωn=' + bw0.toFixed(0) + 'Hz  ' +
            src.map((sim) => sim.n + 'rpm:ωn=' + (sim.wn / TAU).toFixed(0) + 'Hz/ζ=' + sim.zeta.toFixed(2)).join('  ');
        }
      }
    });

    if (normChk) normChk.addEventListener('change', () => { resetState(); loop.markDirty(); });
    if (bwSl) bwSl.addEventListener('input', () => { resetState(); loop.markDirty(); });
  });

  /* ============================================================
     图 11-3：低速为什么必然失效（悬停探针 + 误差源拆解堆叠柱 + 补偿开关）
     ============================================================ */
  window.deferLesson('cv-low-speed', function lowSpeed() {
    const s = Viz.setup('cv-low-speed');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const nSl = $id('ls-n');
    const tdSl = $id('ls-td');
    const fSl = $id('ls-f');
    const ro = $id('ls-readout');
    const ctrlBox = getControlsBox(cv);

    const NMIN = 5, NMAX = 3000;
    const logMin = Math.log10(NMIN), logMax = Math.log10(NMAX);
    const sliderToN = (val) => Math.max(NMIN, Math.round(Math.pow(10, logMin + (val / 100) * (logMax - logMin))));
    const nToNorm = (n) => (Math.log10(Viz.clamp(n, NMIN, NMAX)) - logMin) / (logMax - logMin);

    const nBadge = attachValBadge(nSl, (v) => sliderToN(v) + ' rpm');
    attachValBadge(tdSl, (v) => v.toFixed(1) + ' µs');
    attachValBadge(fSl, (v) => (v / 1000).toFixed(0) + ' kHz');

    const iCtrl = addSliderControl(ctrlBox, {
      id: 'ls-i',
      label: '负载电流 i',
      min: 0.2,
      max: 2.0,
      step: 0.1,
      value: 1.0,
      format: (v) => v.toFixed(1) + ' A'
    });
    const compRsChk = addCheckboxControl(ctrlBox, {
      id: 'ls-comp-rs',
      label: 'R_s 辨识/温补',
      checked: false
    });
    const compDeadChk = addCheckboxControl(ctrlBox, {
      id: 'ls-comp-dead',
      label: '死区补偿',
      checked: false
    });
    const iSl = iCtrl.input;

    // 参数集（不含颜色快照，颜色每帧实时从 Viz.palette() 读取）
    const SETS_META = [
      { id: 'old', name: '旧占位参数 (ψf=5mWb, Rs=1Ω)', psi: 0.005, Rs: 1.0 },
      { id: '4310', name: '4310 规格书 (ψf=10.3mWb, Rs=5.35Ω)', psi: 0.01032, Rs: 5.35 }
    ];

    const PLOT = { x: 56, y: 46, w: 556, h: 252 };
    let hover = null;

    function breakdown(meta, n, td, f, iLoad, compRs, compDead) {
      const we = rpm2we(n);
      const E = we * meta.psi;
      const dVDead = td * 1e-6 * f * 24 * (compDead ? 0.12 : 1.0);
      const dVDev = 0.7 * (compDead ? 0.22 : 1.0);
      const dVRs = (compRs ? 0.03 : 0.20) * meta.Rs * iLoad;
      const dVTot = dVDead + dVDev + dVRs;
      if (E <= 1e-9) {
        return { E: 0, dVDead, dVDev, dVRs, dVTot, degDead: 180, degDev: 0, degRs: 0, degTot: 180 };
      }
      const degDead = (dVDead / E) * R2D;
      const degDev = (dVDev / E) * R2D;
      const degRs = (dVRs / E) * R2D;
      const degTot = Math.min(180, degDead + degDev + degRs);
      return { E, dVDead, dVDev, dVRs, dVTot, degDead, degDev, degRs, degTot };
    }

    /* 解析求 Δθ 等于 targetDeg 时的转速下限 */
    function minRpmForDeg(meta, targetDeg, td, f, iLoad, compRs, compDead) {
      const dVDead = td * 1e-6 * f * 24 * (compDead ? 0.12 : 1.0);
      const dVDev = 0.7 * (compDead ? 0.22 : 1.0);
      const dVRs = (compRs ? 0.03 : 0.20) * meta.Rs * iLoad;
      const dV = dVDead + dVDev + dVRs;
      const Ereq = dV / (targetDeg * D2R);
      return we2rpm(Ereq / meta.psi);
    }

    const loop = Viz.createLoop('cv-low-speed', {
      playing: false,
      onFrame: function () {
        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();

        const nSlide = nSl ? sliderToN(+nSl.value) : 200;
        const td = tdSl ? +tdSl.value : 1.0;
        const f = fSl ? +fSl.value : 10000;
        const iLoad = +iSl.value;
        const compRs = compRsChk.checked;
        const compDead = compDeadChk.checked;
        const anyComp = compRs || compDead;

        const probeActive = hover && hover.lx >= PLOT.x && hover.lx <= PLOT.x + PLOT.w &&
                            hover.ly >= PLOT.y && hover.ly <= PLOT.y + PLOT.h;
        const evalN = probeActive
          ? Math.max(NMIN, Math.round(Math.pow(10, logMin + ((hover.lx - PLOT.x) / PLOT.w) * (logMax - logMin))))
          : nSlide;

        const setCols = [p.c, p.warn];

        /* ---- 顶部标题与图例 ---- */
        Viz.text(ctx, '图 11-3  低速反电动势观测必然失效曲线与误差拆解', 16, 17, {
          color: p.text, size: 13.5, bold: true
        });
        if (anyComp) {
          Viz.draw.badge(
            ctx, W - 16, 17,
            '补偿已启用：' + [compRs ? 'Rs 辨识' : '', compDead ? '死区补偿' : ''].filter(Boolean).join(' + '),
            p.good,
            { align: 'right', fontSize: 10.5, padX: 8, padY: 3 }
          );
        }

        /* ---- 左侧对数坐标绘图区 ---- */
        const X = (n) => PLOT.x + nToNorm(n) * PLOT.w;
        const Y = (deg) => PLOT.y + PLOT.h - (Math.min(180, deg) / 180) * PLOT.h;

        // 底板
        ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.36 : 0.78);
        ctx.fillRect(PLOT.x, PLOT.y, PLOT.w, PLOT.h);

        // 三段风险底色带（失效 >90° / 劣化 30~90° / 可用 <30°）
        ctx.fillStyle = Viz.alpha(p.danger, dark ? 0.14 : 0.10);
        ctx.fillRect(PLOT.x, PLOT.y, PLOT.w, Y(90) - PLOT.y);
        ctx.fillStyle = Viz.alpha(p.warn, dark ? 0.08 : 0.06);
        ctx.fillRect(PLOT.x, Y(90), PLOT.w, Y(30) - Y(90));
        ctx.fillStyle = Viz.alpha(p.good, dark ? 0.08 : 0.06);
        ctx.fillRect(PLOT.x, Y(30), PLOT.w, PLOT.y + PLOT.h - Y(30));

        // 水平网格与阈值线
        [0, 30, 60, 90, 120, 150, 180].forEach((deg) => {
          const y = Math.round(Y(deg)) + 0.5;
          const is90 = deg === 90, is30 = deg === 30;
          ctx.strokeStyle = is90 ? p.danger : (is30 ? p.good : p.grid);
          ctx.lineWidth = (is90 || is30) ? 1.4 : 1;
          ctx.setLineDash((is90 || is30) ? [5, 4] : []);
          ctx.beginPath(); ctx.moveTo(PLOT.x, y); ctx.lineTo(PLOT.x + PLOT.w, y); ctx.stroke();
          ctx.setLineDash([]);
          if (deg % 30 === 0) {
            Viz.text(ctx, deg + '°', PLOT.x - 6, y, {
              color: is90 ? p.danger : (is30 ? p.good : p.muted),
              size: 10.5, mono: true, align: 'right', bold: is90 || is30
            });
          }
        });
        Viz.text(ctx, '> 90° 观测器彻底失效', PLOT.x + PLOT.w - 6, Y(90) - 10, {
          color: p.danger, size: 10.5, bold: true, align: 'right'
        });
        Viz.text(ctx, '< 30° 可用区', PLOT.x + PLOT.w - 6, Y(30) + 12, {
          color: p.good, size: 10.5, bold: true, align: 'right'
        });

        // 对数转速纵网格
        [10, 30, 100, 300, 1000, 3000].forEach((nn) => {
          const x = Math.round(X(nn)) + 0.5;
          ctx.strokeStyle = p.grid;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, PLOT.y); ctx.lineTo(x, PLOT.y + PLOT.h); ctx.stroke();
          Viz.text(ctx, String(nn), x, PLOT.y + PLOT.h + 12, {
            color: p.muted, size: 10.5, mono: true, align: 'center'
          });
        });

        // 外框与轴标题
        ctx.strokeStyle = Viz.alpha(p.text, 0.25);
        ctx.lineWidth = 1;
        ctx.strokeRect(PLOT.x + 0.5, PLOT.y + 0.5, PLOT.w, PLOT.h);
        Viz.text(ctx, '转速 n (rpm，对数轴)', PLOT.x + PLOT.w / 2, PLOT.y + PLOT.h + 32, {
          color: p.muted, size: 11.5, align: 'center'
        });
        Viz.text(ctx, '角度误差 Δθ (°)', PLOT.x + 2, PLOT.y - 10, {
          color: p.muted, size: 11, baseline: 'bottom'
        });

        // 裁剪区绘制曲线
        ctx.save();
        ctx.beginPath();
        ctx.rect(PLOT.x, PLOT.y, PLOT.w, PLOT.h);
        ctx.clip();

        // 若开启补偿，先画一条淡虚线显示「未补偿 4310 基准」，直观对比左移幅度
        if (anyComp) {
          ctx.strokeStyle = Viz.alpha(p.warn, 0.42);
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          for (let i = 0; i <= 260; i++) {
            const nn = Math.pow(10, logMin + (logMax - logMin) * (i / 260));
            const b = breakdown(SETS_META[1], nn, td, f, iLoad, false, false);
            const px = PLOT.x + (i / 260) * PLOT.w;
            i ? ctx.lineTo(px, Y(b.degTot)) : ctx.moveTo(px, Y(b.degTot));
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 两条主曲线
        SETS_META.forEach((meta, idx) => {
          ctx.strokeStyle = setCols[idx];
          ctx.lineWidth = idx === 1 ? 2.6 : 2.1;
          ctx.beginPath();
          for (let i = 0; i <= 260; i++) {
            const nn = Math.pow(10, logMin + (logMax - logMin) * (i / 260));
            const b = breakdown(meta, nn, td, f, iLoad, compRs, compDead);
            const px = PLOT.x + (i / 260) * PLOT.w;
            i ? ctx.lineTo(px, Y(b.degTot)) : ctx.moveTo(px, Y(b.degTot));
          }
          ctx.stroke();
        });
        ctx.restore();

        // 曲线图例（放在绘图区上方右侧，零遮挡）
        let lgX = PLOT.x + PLOT.w;
        const lgItems = [
          { col: setCols[1], label: '4310 规格书' },
          { col: setCols[0], label: '旧占位参数' }
        ];
        if (anyComp) lgItems.unshift({ col: Viz.alpha(p.warn, 0.65), label: '未补偿 4310', dash: true });
        ctx.font = '600 10.5px ' + Viz.FONT_SANS;
        lgItems.forEach((it) => {
          const tw = ctx.measureText(it.label).width;
          Viz.text(ctx, it.label, lgX, PLOT.y - 10, { color: it.col, size: 10.5, bold: true, align: 'right', baseline: 'bottom' });
          ctx.strokeStyle = it.col; ctx.lineWidth = 2.2;
          ctx.setLineDash(it.dash ? [4, 3] : []);
          ctx.beginPath(); ctx.moveTo(lgX - tw - 16, PLOT.y - 15); ctx.lineTo(lgX - tw - 4, PLOT.y - 15); ctx.stroke();
          ctx.setLineDash([]);
          lgX -= (tw + 26);
        });

        // 当前评估转速准星与双曲线交点
        const xm = X(evalN);
        const bOld = breakdown(SETS_META[0], evalN, td, f, iLoad, compRs, compDead);
        const b4310 = breakdown(SETS_META[1], evalN, td, f, iLoad, compRs, compDead);

        if (probeActive) {
          Viz.draw.crosshair(ctx, PLOT, xm, hover.ly, {
            palette: p, color: p.accent, pointY: Y(b4310.degTot), horizontal: true
          });
        } else {
          ctx.strokeStyle = Viz.alpha(p.text, 0.55);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(xm, PLOT.y); ctx.lineTo(xm, PLOT.y + PLOT.h); ctx.stroke();
          ctx.setLineDash([]);
        }

        [bOld, b4310].forEach((bk, idx) => {
          const py = Y(bk.degTot);
          ctx.fillStyle = Viz.alpha(setCols[idx], 0.28);
          ctx.beginPath(); ctx.arc(xm, py, 7, 0, TAU); ctx.fill();
          ctx.fillStyle = setCols[idx];
          ctx.beginPath(); ctx.arc(xm, py, 3.8, 0, TAU); ctx.fill();
        });

        /* ---- 右侧面板：4310 误差来源实时拆解堆叠柱 ---- */
        const rp = { x: 632, y: 46, w: 254, h: 294 };
        ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.48 : 0.85);
        Viz.roundRectPath(ctx, rp.x, rp.y, rp.w, rp.h, 12);
        ctx.fill();
        ctx.strokeStyle = p.hudBorder;
        ctx.lineWidth = 1;
        ctx.stroke();

        Viz.text(ctx, '4310 误差源实时拆解', rp.x + 12, rp.y + 18, { color: p.text, size: 12, bold: true });
        const stCol = b4310.degTot < 30 ? p.good : (b4310.degTot < 90 ? p.warn : p.danger);
        const stTxt = b4310.degTot < 30 ? '可用' : (b4310.degTot < 90 ? '劣化' : '失效');
        Viz.draw.badge(ctx, rp.x + rp.w - 10, rp.y + 18, stTxt + ' ' + b4310.degTot.toFixed(1) + '°', stCol, {
          align: 'right', fontSize: 10.5, mono: true, padX: 7, padY: 2.5
        });

        Viz.text(
          ctx,
          (probeActive ? '探针 ' : '当前 ') + 'n = ' + evalN + ' rpm   E = ' + b4310.E.toFixed(2) + ' V',
          rp.x + 12, rp.y + 40,
          { color: p.muted, size: 11, mono: true }
        );

        // 垂直堆叠柱（左侧）+ 数值明细（右侧）
        const barX = rp.x + 26, barY = rp.y + 58, barW = 46, barH = 160;
        const barMaxDeg = Math.max(100, Math.min(180, Math.ceil((b4310.degDead + b4310.degDev + b4310.degRs) / 30) * 30));
        const d2h = (d) => (d / barMaxDeg) * barH;

        ctx.fillStyle = p.card;
        Viz.roundRectPath(ctx, barX, barY, barW, barH, 6);
        ctx.fill();
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        ctx.stroke();

        // 裁剪绘制三段堆叠（自下而上：死区 -> 器件 -> ΔRs·i）
        ctx.save();
        Viz.roundRectPath(ctx, barX, barY, barW, barH, 6);
        ctx.clip();
        let curBot = barY + barH;
        const segs = [
          { name: '死区压降', deg: b4310.degDead, dv: b4310.dVDead, col: p.purple, note: compDead ? '已补偿' : '未补' },
          { name: '器件压降', deg: b4310.degDev, dv: b4310.dVDev, col: p.c, note: compDead ? '已补残余' : '0.70V' },
          { name: 'ΔRs · i', deg: b4310.degRs, dv: b4310.dVRs, col: p.danger, note: compRs ? '3%残余' : '20%失配' }
        ];
        segs.forEach((sg) => {
          const sh = Math.min(curBot - barY, d2h(sg.deg));
          if (sh > 0.5) {
            ctx.fillStyle = sg.col;
            ctx.fillRect(barX, curBot - sh, barW, sh);
            curBot -= sh;
          }
        });
        ctx.restore();

        // 30° 与 90° 参考刻线
        [30, 90].forEach((refD) => {
          if (refD <= barMaxDeg) {
            const ry = barY + barH - d2h(refD);
            const rCol = refD === 90 ? p.danger : p.good;
            ctx.strokeStyle = rCol;
            ctx.lineWidth = 1.2;
            ctx.setLineDash([3, 2]);
            ctx.beginPath(); ctx.moveTo(barX - 6, ry); ctx.lineTo(barX + barW + 6, ry); ctx.stroke();
            ctx.setLineDash([]);
            Viz.text(ctx, refD + '°', barX - 8, ry, { color: rCol, size: 9.5, mono: true, align: 'right' });
          }
        });

        // 右侧三段逐项明细卡片
        let sy = barY + 12;
        const mx = barX + barW + 14;
        segs.slice().reverse().forEach((sg) => {
          ctx.fillStyle = sg.col;
          Viz.roundRectPath(ctx, mx, sy - 5, 9, 9, 2);
          ctx.fill();
          Viz.text(ctx, sg.name + ' (' + sg.note + ')', mx + 14, sy, { color: p.text, size: 11, bold: true });
          Viz.text(ctx, sg.deg.toFixed(1) + '°   (' + sg.dv.toFixed(2) + ' V)', mx + 14, sy + 17, {
            color: sg.col, size: 11.5, mono: true, bold: true
          });
          sy += 52;
        });

        // 底部最低可用转速对比
        const nMin30 = minRpmForDeg(SETS_META[1], 30, td, f, iLoad, compRs, compDead);
        const nMin30Base = minRpmForDeg(SETS_META[1], 30, td, f, iLoad, false, false);
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(rp.x + 12, rp.y + 232); ctx.lineTo(rp.x + rp.w - 12, rp.y + 232); ctx.stroke();

        Viz.text(ctx, '可用转速下限 (Δθ < 30°)', rp.x + 12, rp.y + 250, { color: p.muted, size: 10.5 });
        Viz.text(ctx, '≈ ' + nMin30.toFixed(0) + ' rpm', rp.x + rp.w - 12, rp.y + 250, {
          color: p.good, size: 12.5, mono: true, bold: true, align: 'right'
        });
        Viz.text(
          ctx,
          anyComp
            ? '未补偿基线 ≈ ' + nMin30Base.toFixed(0) + ' rpm（下探 ' + Math.max(0, (1 - nMin30 / nMin30Base) * 100).toFixed(0) + '%）'
            : '勾选 Rs/死区补偿 可大幅下探低速极限',
          rp.x + 12, rp.y + 273,
          { color: anyComp ? p.accent : p.muted, size: 10.5 }
        );

        if (ro) {
          ro.textContent = 'n=' + evalN + 'rpm  i=' + iLoad.toFixed(1) + 'A  t_dead=' + td.toFixed(1) + 'µs  PWM=' +
            (f / 1000).toFixed(0) + 'kHz  4310 拆解：死区' + b4310.degDead.toFixed(1) + '° + 器件' +
            b4310.degDev.toFixed(1) + '° + ΔRs·i ' + b4310.degRs.toFixed(1) + '° = ' + b4310.degTot.toFixed(1) +
            '°  可用下限(<30°)≈' + nMin30.toFixed(0) + 'rpm';
        }
      }
    });

    Viz.hoverProbe(cv, (lx, ly) => {
      hover = { lx, ly };
      loop.markDirty();
    }, () => {
      hover = null;
      loop.markDirty();
    });

    [nSl, tdSl, fSl, iSl].forEach((el) => {
      if (el) el.addEventListener('input', () => { nBadge && nBadge.update(); loop.markDirty(); });
    });
    [compRsChk, compDeadChk].forEach((el) => {
      el.addEventListener('change', () => loop.markDirty());
    });
  });
})();
