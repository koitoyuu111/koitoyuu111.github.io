/* ============================================================
   第 12 章 · SMO + PLL 无感全流程推导 —— 两个高精度交互可视化
   - 图 12-1  cv-smo-err  滑模观测器内部波形 + ±Φ 边界层阴影 + 微型相平面窗口
                          + 转速滑块 / 固定 vs 自适应增益 / Rs 失配开关
   - 图 12-2  cv-smo-pll  SMO → PLL 全流程 + 理论加速滞后线 α/ω_n² + 悬停游标 HUD
                          + 加速时间滑块 / SMO 真实抖振注入 / 一键预设
   统一基于 Viz.setup / Viz.beginFrame / Viz.createLoop / Viz.palette，
   暂停态 0% CPU 空转，严格兼容 perf.js 离屏静音与三态主题切换。
   ============================================================ */
(function () {
  'use strict';

  /* 启动自证标记（保留用于排查脚本加载状态） */
  try {
    window.__smoBoot = (window.__smoBoot || 0) + 1;
    window.__smoDbg = {
      err: !!document.getElementById('cv-smo-err'),
      pll: !!document.getElementById('cv-smo-pll'),
      btn: !!document.getElementById('btn-smo-play'),
      ready: document.readyState
    };
  } catch (e) { /* 忽略 */ }

  if (typeof window === 'undefined' || !window.Viz) return;
  const Viz = window.Viz;
  const TAU = Viz.TAU;
  const PI = Math.PI;
  const R2D = 180 / PI;
  const $ = (id) => document.getElementById(id);

  /* ---------------- 4310 规格书定版参数 ---------------- */
  const MOT = {
    p: 14,
    Rs: 5.35,        // 规格书相电阻 Ω（实测含线阻 7.5 Ω）
    RsRealMis: 7.50, // 失配工况下的真实相电阻 Ω
    Ls: 5.32e-3,
    psi: 10.3e-3,    // ψf（峰值口径）
    Ts: 50e-6        // PWM 20 kHz 控制周期
  };
  const rpmToWe = (n) => (n / 60) * TAU * MOT.p;
  const weToRpm = (we) => (we * 60) / (TAU * MOT.p);
  const E_REF_916 = rpmToWe(916) * MOT.psi; // 916 rpm 设计点反电势 ≈ 13.83 V

  /* ---------- DOM 控件增强工具（保留原 ID 100% 兼容） ---------- */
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

  function addPresetRow(ctrlBox, labelText, items, onSelect) {
    const row = document.createElement('div');
    row.className = 'viz-presets';
    if (labelText) {
      const cap = document.createElement('span');
      cap.className = 'viz-presets-label';
      cap.textContent = labelText;
      row.appendChild(cap);
    }
    const btns = [];
    items.forEach((it, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'viz-preset-btn' + (it.active ? ' active' : '');
      b.textContent = it.label;
      b.addEventListener('click', () => {
        btns.forEach((x) => x.classList.toggle('active', x === b));
        onSelect(it, idx, b);
      });
      row.appendChild(b);
      btns.push(b);
    });
    insertBeforeReadout(ctrlBox, row);
    return { row, btns, clearActive: () => btns.forEach((x) => x.classList.remove('active')) };
  }

  /* 确定性伪随机（确保相同参数下预览与重放稳定可比） */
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
     图 12-1：滑模观测器内部波形 + ±Φ 边界层阴影 + 相平面窗口
     ============================================================ */
  window.deferLesson('cv-smo-err', function smoErr() {
    const s = Viz.setup('cv-smo-err');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const btnReset = $('btn-smo-reset');
    const kSl = $('smo-k'), phiSl = $('smo-phi'), fcSl = $('smo-fc');
    const kVal = $('smo-k-val'), phiVal = $('smo-phi-val'), fcVal = $('smo-fc-val');
    const ro = $('smo-readout');
    const ctrlBox = getControlsBox(cv);

    // 动态新增：转速滑块 + 自适应增益开关 + Rs 失配开关
    const nCtrl = addSliderControl(ctrlBox, {
      id: 'smo-n',
      label: '转速 n',
      min: 100,
      max: 916,
      step: 10,
      value: 916,
      format: (v) => v.toFixed(0) + ' rpm'
    });
    const adaptChk = addCheckboxControl(ctrlBox, {
      id: 'smo-k-adapt',
      label: '自适应增益 k = k₀ + k₁|ω̂_e|',
      checked: false
    });
    const rsMisChk = addCheckboxControl(ctrlBox, {
      id: 'smo-rs-mis',
      label: 'R_s 失配 (5.35Ω→7.5Ω)',
      checked: false
    });
    const nSl = nCtrl.input;

    let mode = 'sat'; // sign | sat | sig
    const btnMode = { sign: $('btn-smo-f-sign'), sat: $('btn-smo-f-sat'), sig: $('btn-smo-f-sig') };
    Object.keys(btnMode).forEach((kk) => {
      if (btnMode[kk]) btnMode[kk].classList.add('btn-ghost');
    });

    const I_AMP = 1.0;
    const TS = MOT.Ts, SUB = 40, HH = TS / SUB;
    const T_WIN = 15e-3, N_ENV = Math.round(T_WIN / TS); // 300 步 = 15 ms
    const N_DET = 32;                                    // 32 × 50 µs = 1.6 ms
    const NOISE = 3 * 5.3724e-3;                         // ≈ 16 mA

    let t = 0, iah = 0, ibh = 0, lpfA = 0, lpfB = 0, zA = 0, zB = 0;
    let env = [], det = [], phasePts = [];
    let tReach = -1, p2p = 0, relErr = 0;
    let noiseA = 0, noiseB = 0;
    let rng = mulberry32(12012026);
    let isPreview = true;

    function getParams() {
      const nRpm = +nSl.value;
      const we = rpmToWe(nRpm);
      const epk = we * MOT.psi;
      const adapt = adaptChk.checked;
      const kFixed = kSl ? +kSl.value : 21;
      const kEff = adapt ? (0.5 + 2.0 * MOT.psi * we) : kFixed; // 正文 3 节 Step 5 公式
      const phi = (phiSl ? +phiSl.value : 40) * 1e-3;
      const fc = fcSl ? +fcSl.value : 500;
      const rsMis = rsMisChk.checked;
      const rsReal = rsMis ? MOT.RsRealMis : MOT.Rs;
      return { nRpm, we, epk, adapt, kFixed, kEff, phi, fc, rsMis, rsReal };
    }

    function truth(tt, par) {
      const th = par.we * tt;
      const ia = I_AMP * Math.cos(th), ib = I_AMP * Math.sin(th);
      const dia = -I_AMP * par.we * Math.sin(th), dib = I_AMP * par.we * Math.cos(th);
      const ea = -par.epk * Math.sin(th), eb = par.epk * Math.cos(th);
      const ua = par.rsReal * ia + MOT.Ls * dia + ea;
      const ub = par.rsReal * ib + MOT.Ls * dib + eb;
      return { th, ia, ib, ea, eb, ua, ub };
    }

    function sw(x) {
      if (mode === 'sign') return x > 0 ? 1 : (x < 0 ? -1 : 0);
      if (mode === 'sat') return Viz.clamp(x, -1, 1);
      return 2 / (1 + Math.exp(-6 * x)) - 1;
    }

    function initZero() {
      const par = getParams();
      t = 0;
      rng = mulberry32(12012026);
      const tr = truth(0, par);
      iah = tr.ia + 0.50;
      ibh = tr.ib + 0.30;
      lpfA = 0; lpfB = 0; zA = 0; zB = 0;
      noiseA = 0; noiseB = 0;
      env = [];
      det = [];
      phasePts = [{ a: 0.50, b: 0.30 }];
      tReach = -1;
      p2p = 0;
      relErr = 0;
    }

    function stepOnce(par) {
      const alpha = 1 - Math.exp(-TAU * par.fc * TS);
      const tr = truth(t, par);
      const imA = tr.ia + noiseA;
      const imB = tr.ib + noiseB;
      const sA = iah - imA;
      const sB = ibh - imB;

      zA = par.kEff * sw(sA / par.phi);
      zB = par.kEff * sw(sB / par.phi);

      for (let i = 0; i < SUB; i++) {
        const tt = t + i * HH;
        const u = truth(tt, par);
        // 观测器内部固定使用规格书 Rs = 5.35 Ω（当 rsMis=true 时与真实 7.5 Ω 失配）
        iah += (HH * (u.ua - MOT.Rs * iah - zA)) / MOT.Ls;
        ibh += (HH * (u.ub - MOT.Rs * ibh - zB)) / MOT.Ls;
      }
      lpfA += alpha * (zA - lpfA);
      lpfB += alpha * (zB - lpfB);

      noiseA = (rng() * 2 - 1) * NOISE;
      noiseB = (rng() * 2 - 1) * NOISE;

      const sMag = Math.hypot(sA, sB);
      if (env.length < N_ENV) env.push(sMag);
      if (tReach < 0 && env.length > 3 && sMag < par.phi) tReach = t;

      phasePts.push({ a: sA, b: sB });
      if (phasePts.length > 320) phasePts.shift();

      det.push({ s: sA, z: zA, e: tr.ea, l: lpfA });
      if (det.length > N_DET) det.shift();

      let mn = 1e9, mx = -1e9, se = 0;
      for (let j = 0; j < det.length; j++) {
        const d = det[j];
        const rp = d.z - d.l;
        if (rp < mn) mn = rp;
        if (rp > mx) mx = rp;
        se += Math.abs(d.l - d.e);
      }
      p2p = det.length ? mx - mn : 0;
      relErr = det.length && par.epk > 1e-6 ? ((se / det.length) / par.epk) * 100 : 0;

      t += TS;
    }

    function runPreviewSnapshot() {
      const par = getParams();
      initZero();
      for (let i = 0; i < N_ENV; i++) stepOnce(par);
      isPreview = true;
    }

    function syncValLabels(par) {
      if (kVal) kVal.textContent = par.adapt ? ('自适应 ' + par.kEff.toFixed(1) + 'V') : (par.kFixed.toFixed(0) + ' V');
      if (phiVal) phiVal.textContent = (par.phi * 1e3).toFixed(0) + ' mA';
      if (fcVal) fcVal.textContent = par.fc.toFixed(0) + ' Hz';
      if (kSl) kSl.disabled = par.adapt;
    }

    function setModeUI(m) {
      mode = m;
      Object.keys(btnMode).forEach((kk) => {
        if (btnMode[kk]) btnMode[kk].classList.toggle('active', kk === m);
      });
    }

    setModeUI('sat');
    runPreviewSnapshot();

    const loop = Viz.createLoop('cv-smo-err', {
      playBtn: 'btn-smo-play',
      resetBtn: btnReset,
      playing: false,
      onPlayChange: function (playing) {
        if (playing && isPreview) {
          initZero();
          isPreview = false;
        }
      },
      onReset: function () {
        if (loop.playing) {
          initZero();
          isPreview = false;
        } else {
          runPreviewSnapshot();
        }
      },
      onFrame: function (dt, info) {
        const par = getParams();
        syncValLabels(par);

        if (info.playing && dt > 0) {
          isPreview = false;
          // 慢放约 80×：每帧推进 2~4 个控制周期
          const nSteps = Viz.clamp(Math.round((dt / 80) / TS), 1, 5);
          for (let i = 0; i < nSteps; i++) stepOnce(par);
        }

        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();

        /* ---- 顶部标题与工况摘要 ---- */
        Viz.text(ctx, '图 12-1  滑模观测器内部波形与电流误差相平面', 16, 16, {
          color: p.text, size: 13.5, bold: true
        });
        const marginX = par.epk > 1e-6 ? (par.kEff / par.epk) : 0;
        const kStateCol = marginX < 1.05 ? p.danger : (marginX > 4.0 ? p.warn : p.muted);
        Viz.text(
          ctx,
          par.nRpm + ' rpm  E_pk=' + par.epk.toFixed(2) + 'V  切换:' + mode +
            '  k=' + par.kEff.toFixed(1) + 'V(' + marginX.toFixed(1) + '×)' +
            '  Φ=' + (par.phi * 1e3).toFixed(0) + 'mA' +
            (par.rsMis ? '  ⚠Rs失配+2.15Ω' : ''),
          W - 18, 16,
          { color: par.rsMis ? p.danger : kStateCol, size: 11, mono: true, align: 'right', bold: par.rsMis || marginX < 1.05 }
        );

        const X0 = 64, W_LEFT = 620;

        /* ---- 行 1：到达阶段 |ĩ| ---- */
        const r1 = { x: X0, y: 44, w: W_LEFT, h: 74 };
        const envMax = 0.62;
        const envPts = env.map((v, i) => [(i / (N_ENV - 1)) * (T_WIN * 1e3), Math.min(envMax, v)]);
        const sc1 = Viz.draw.scope(ctx, r1, {
          palette: p,
          title: '① 到达阶段 → 滑模阶段：|ĩ(t)|',
          xMin: 0, xMax: T_WIN * 1e3,
          yMin: 0, yMax: envMax,
          xUnit: ' ms', yUnit: ' A',
          grid: { xSteps: 5, ySteps: 2, subDiv: 2, fill: true, xDigits: 0, yDigits: 1 },
          limitBands: [
            { y0: 0, y1: Math.min(envMax, par.phi), color: p.warn, alpha: 0.16 }
          ],
          refLines: [
            { y: Math.min(envMax, par.phi), color: p.warn, width: 1.3, dash: [5, 4], label: '边界层 Φ=' + (par.phi * 1e3).toFixed(0) + 'mA' }
          ],
          channels: [
            { label: '|ĩ|', color: p.accent, width: 2.0, fill: 0.12, data: envPts }
          ]
        });
        if (tReach >= 0 && tReach <= T_WIN) {
          const xr = sc1.mapX(tReach * 1e3, true);
          ctx.strokeStyle = p.good;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(xr, r1.y); ctx.lineTo(xr, r1.y + r1.h); ctx.stroke();
          ctx.setLineDash([]);
          Viz.draw.badge(ctx, xr, r1.y + 13, '到达 ' + (tReach * 1e3).toFixed(2) + 'ms', p.good, {
            align: xr > r1.x + r1.w - 72 ? 'right' : 'left',
            fontSize: 9.5, mono: true, padX: 5, padY: 2
          });
        }

        /* ---- 行 2：细节窗 ĩ_α（含 ±Φ 边界层阴影带） ---- */
        const r2 = { x: X0, y: 156, w: W_LEFT, h: 74 };
        const phiMa = par.phi * 1e3;
        const sLim = Math.max(phiMa * 2.0, 45);
        const sPts = det.map((d, i) => [det.length > 1 ? i / (det.length - 1) : 0, Viz.clamp(d.s * 1e3, -sLim, sLim)]);
        Viz.draw.scope(ctx, r2, {
          palette: p,
          title: '② 滑模细节窗：ĩ_α 在 ±Φ 边界层内高频抖动（最近 ' + (N_DET * TS * 1e3).toFixed(1) + ' ms）',
          xMin: 0, xMax: 1,
          yMin: -sLim, yMax: sLim,
          yUnit: ' mA',
          grid: { xSteps: 4, ySteps: 2, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
          limitBands: [
            { y0: -phiMa, y1: phiMa, color: p.warn, alpha: 0.18, label: '±Φ 边界层' }
          ],
          refLines: [
            { y: phiMa, color: p.warn, width: 1.2, dash: [4, 3] },
            { y: -phiMa, color: p.warn, width: 1.2, dash: [4, 3] }
          ],
          channels: [
            { label: 'ĩ_α', color: p.c, width: 1.9, dot: true, data: sPts }
          ]
        });

        /* ---- 行 3：z_α / e_α / LPF(z_α) ---- */
        const r3 = { x: X0, y: 262, w: W_LEFT, h: 98 };
        const vMax = Math.max(par.epk * 1.45, par.kEff * 1.12, 6);
        const mkDet = (key) => det.map((d, i) => [det.length > 1 ? i / (det.length - 1) : 0, Viz.clamp(d[key], -vMax, vMax)]);
        Viz.draw.scope(ctx, r3, {
          palette: p,
          title: '③ 切换项 z_α → LPF(z_α) 提取反电动势 ê_α' + (par.rsMis ? '（⚠ Rs 失配产生 ΔRs·i 偏置）' : ''),
          xMin: 0, xMax: 1,
          yMin: -vMax, yMax: vMax,
          yUnit: ' V',
          grid: { xSteps: 4, ySteps: 2, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
          channels: [
            { label: 'e_α 真值', color: p.muted, width: 2.2, dash: [5, 3], data: mkDet('e') },
            { label: 'z_α 切换项', color: p.warn, width: 1.4, data: mkDet('z') },
            { label: 'LPF(z_α)', color: par.rsMis ? p.danger : p.good, width: 2.3, data: mkDet('l') }
          ]
        });

        /* ---- 右上：微型相平面窗口 (ĩ_α vs ĩ_β 螺旋收敛进边界圆) ---- */
        const pp = { x: 702, y: 40, w: 204, h: 204 };
        ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.50 : 0.86);
        Viz.roundRectPath(ctx, pp.x, pp.y, pp.w, pp.h, 11);
        ctx.fill();
        ctx.strokeStyle = p.hudBorder;
        ctx.lineWidth = 1;
        ctx.stroke();

        Viz.text(ctx, '相平面：ĩ_α vs ĩ_β', pp.x + 10, pp.y + 15, { color: p.text, size: 11.5, bold: true });
        Viz.text(ctx, '±0.6A', pp.x + pp.w - 10, pp.y + 15, { color: p.muted, size: 10, mono: true, align: 'right' });

        const pcx = pp.x + pp.w / 2;
        const pcy = pp.y + 122;
        const pR = 62;
        const pLim = 0.60; // ±0.6 A

        // 坐标网格与外圆
        Viz.draw.polarGrid(ctx, pcx, pcy, pR, {
          palette: p,
          rings: [0.5, 1.0],
          sectors: 4,
          showAngles: false,
          crossAxes: true,
          axisExtend: 8
        });
        Viz.text(ctx, 'ĩ_α', pcx + pR + 12, pcy, { color: p.muted, size: 10, align: 'center' });
        Viz.text(ctx, 'ĩ_β', pcx, pcy - pR - 10, { color: p.muted, size: 10, align: 'center' });

        // |ĩ| = Φ 边界圆（半透明阴影 + 描边）
        const rPhi = Math.max(4, Math.min(pR, (par.phi / pLim) * pR));
        ctx.fillStyle = Viz.alpha(p.warn, dark ? 0.22 : 0.18);
        ctx.beginPath(); ctx.arc(pcx, pcy, rPhi, 0, TAU); ctx.fill();
        ctx.strokeStyle = p.warn;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 2]);
        ctx.beginPath(); ctx.arc(pcx, pcy, rPhi, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);

        // 相平面轨迹（起点红点 → 螺旋收敛进边界圆 → 当前青亮点）
        if (phasePts.length > 1) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(pcx, pcy, pR + 4, 0, TAU);
          ctx.clip();
          ctx.strokeStyle = p.accent;
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          for (let i = 0; i < phasePts.length; i++) {
            const pt = phasePts[i];
            const px = pcx + (pt.a / pLim) * pR;
            const py = pcy - (pt.b / pLim) * pR;
            i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
          }
          ctx.stroke();

          // 起点标记
          const p0 = phasePts[0];
          ctx.fillStyle = p.danger;
          ctx.beginPath();
          ctx.arc(pcx + (p0.a / pLim) * pR, pcy - (p0.b / pLim) * pR, 3.2, 0, TAU);
          ctx.fill();

          // 当前状态点
          const pLast = phasePts[phasePts.length - 1];
          const lx = pcx + (pLast.a / pLim) * pR;
          const ly = pcy - (pLast.b / pLim) * pR;
          ctx.fillStyle = Viz.alpha(p.cyan, 0.35);
          ctx.beginPath(); ctx.arc(lx, ly, 6, 0, TAU); ctx.fill();
          ctx.fillStyle = p.cyan;
          ctx.beginPath(); ctx.arc(lx, ly, 3, 0, TAU); ctx.fill();
          ctx.restore();
        }

        /* ---- 右下：紧凑指标 HUD ---- */
        const fe = par.we / TAU;
        const lagDeg = Math.atan2(fe, par.fc) * R2D;
        const ssMa = env.length ? env[env.length - 1] * 1e3 : 0;
        Viz.draw.hud(ctx, 702, 254, 204, [
          { label: '有效增益 k', value: par.kEff.toFixed(1), unit: 'V', color: par.adapt ? p.good : p.accent },
          { label: '抖振峰峰值', value: p2p.toFixed(1), unit: 'V', color: p.warn },
          { label: 'LPF 滞后', value: lagDeg.toFixed(1), unit: '°', color: p.purple },
          { label: '|ĩ| 稳态值', value: ssMa.toFixed(0), unit: 'mA', color: p.c },
          { label: 'Rs 误差', value: par.rsMis ? '+2.15' : '0.00', unit: 'Ω', color: par.rsMis ? p.danger : p.good }
        ], {
          palette: p,
          rowHeight: 19.5,
          padY: 7,
          fontSize: 10.8
        });

        if (ro) {
          const reachTxt = tReach >= 0
            ? '到达 ' + (tReach * 1e3).toFixed(2) + 'ms'
            : (marginX < 1.0 ? '⚠ k < E_pk 不满足到达条件' : '⚠ 未压进边界层');
          ro.textContent = par.nRpm + 'rpm  k=' + par.kEff.toFixed(1) + 'V(' + marginX.toFixed(1) + '×)  ' +
            '抖振[z−LPF(z)]=' + p2p.toFixed(1) + 'V  LPF滞后=' + lagDeg.toFixed(1) + '°  ' +
            '瞬时偏差=' + relErr.toFixed(1) + '%E_pk  |ĩ|稳态≈' + ssMa.toFixed(0) + 'mA  ' + reachTxt +
            (par.rsMis ? '  [Rs失配→ΔRs·i=2.15V偏置]' : '');
        }
      }
    });

    function onParamChange() {
      if (loop.playing) {
        initZero();
        isPreview = false;
      } else {
        runPreviewSnapshot();
      }
      loop.markDirty();
    }

    Object.keys(btnMode).forEach((kk) => {
      if (btnMode[kk]) {
        btnMode[kk].addEventListener('click', () => {
          setModeUI(kk);
          onParamChange();
        });
      }
    });
    [kSl, phiSl, fcSl, nSl].forEach((el) => {
      if (el) el.addEventListener('input', onParamChange);
    });
    [adaptChk, rsMisChk].forEach((el) => {
      el.addEventListener('change', onParamChange);
    });
  });

  /* ============================================================
     图 12-2：SMO → PLL 全流程（修复 3 个真实 Bug + 理论滞后线 + 游标 HUD + 抖振注入 + 预设）
     ============================================================ */
  window.deferLesson('cv-smo-pll', function smoPll() {
    const s = Viz.setup('cv-smo-pll');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const wnSl = $('pll-wn'), ztSl = $('pll-zeta'), spdSl = $('pll-n');
    const wnVal = $('pll-wn-val'), ztVal = $('pll-zeta-val'), spdVal = $('pll-n-val');
    const normBtn = $('btn-pll-norm'), resetBtn = $('btn-pll-reset');
    const ro = $('pll-readout');
    const ctrlBox = getControlsBox(cv);

    // 动态新增控件：加速时间滑块 + 注入 SMO 真实抖振开关 + 一键预设
    const rampCtrl = addSliderControl(ctrlBox, {
      id: 'pll-ramp',
      label: '加速时间',
      min: 5,
      max: 50,
      step: 1,
      value: 10,
      format: (v) => v.toFixed(0) + ' ms'
    });
    const chatterChk = addCheckboxControl(ctrlBox, {
      id: 'pll-chatter',
      label: '注入 SMO 真实抖振',
      checked: false
    });
    const rampSl = rampCtrl.input;

    let normalized = true;
    function syncNormBtn() {
      if (!normBtn) return;
      normBtn.classList.toggle('active', normalized);
      normBtn.textContent = normalized ? '√ E_pk 归一化：开' : '√ E_pk 归一化：关';
    }
    syncNormBtn();

    const TS2 = 20e-6;         // 20 µs 仿真步长
    const STEPS_PER_FRAME = 32;
    const PLOT_X0 = 66, PLOT_X1 = W - 22;

    let t = 0, thE = 0, thH = 0, wH = 0, integ = 0;
    let smoIaH = 0, smoIbH = 0, smoZA = 0, smoZB = 0, smoStepCnt = 0;
    let curve = [];
    let wnEff = 0, zetaEff = 0, overshoot = 0, dthMax = 0, dthSS = 0, wPeak = 0, settled = -1;
    let isPreview = true;
    let hover = null;
    let rng = mulberry32(12022026);

    function getParams() {
      const wnHz = wnSl ? +wnSl.value : 80;
      const wn = TAU * wnHz;
      const ze = (ztSl ? +ztSl.value : 71) / 100; // 修正：始终除以 100 → 0.30..1.20
      const nTgt = spdSl ? +spdSl.value : 916;
      const weTgt = rpmToWe(nTgt);
      const epkTgt = weTgt * MOT.psi;
      const ramp = (+rampSl.value) * 1e-3;
      const tEnd = Math.max(60e-3, ramp + 50e-3);
      const chatter = chatterChk.checked;
      // 未归一化时：按 916 rpm 设计点固定 Kp/Ki，从而在低速时真实呈现第 6.4 节带宽与阻尼漂移
      const Kp = normalized ? (2 * ze * wn) : (2 * ze * wn / E_REF_916);
      const Ki = normalized ? (wn * wn) : (wn * wn / E_REF_916);
      return { wnHz, wn, ze, nTgt, weTgt, epkTgt, ramp, tEnd, chatter, Kp, Ki };
    }

    function initZero() {
      t = 0;
      thE = 0; thH = 0; wH = 0; integ = 0;
      smoIaH = 1.0; smoIbH = 0; smoZA = 0; smoZB = 0; smoStepCnt = 0;
      curve = [];
      wnEff = 0; zetaEff = 0;
      overshoot = 0;
      dthMax = 0; // 修复 Bug 2：必须清零 dthMax
      dthSS = 0;
      wPeak = 0;
      settled = -1;
      rng = mulberry32(12022026);
    }

    function stepSim(par) {
      const we = t < par.ramp ? (par.weTgt * t / par.ramp) : par.weTgt;
      const epk = we * MOT.psi;
      thE += we * TS2;

      const dth = Viz.wrapPI(thE - thH);
      let eps;

      if (par.chatter) {
        // 真实 20 kHz SMO 切换项 z_α, z_β 直接送入 PLL 鉴相器（路线 B）
        const ia = Math.cos(thE), ib = Math.sin(thE);
        const dia = -we * Math.sin(thE), dib = we * Math.cos(thE);
        const ea = -epk * Math.sin(thE), eb = epk * Math.cos(thE);
        const ua = MOT.Rs * ia + MOT.Ls * dia + ea;
        const ub = MOT.Rs * ib + MOT.Ls * dib + eb;

        // 每 3 步（60 µs ≈ 16.7 kHz PWM）采样保持更新一次 SMO 开关量 z（含 3 LSB 采样噪声）
        if (smoStepCnt % 3 === 0) {
          const nA = (rng() * 2 - 1) * 0.016;
          const nB = (rng() * 2 - 1) * 0.016;
          const sA = smoIaH - (ia + nA);
          const sB = smoIbH - (ib + nB);
          const kSmo = Math.max(2.2, 1.8 * epk + 0.8);
          const phi = 0.04;
          smoZA = kSmo * Viz.clamp(sA / phi, -1, 1);
          smoZB = kSmo * Viz.clamp(sB / phi, -1, 1);
        }
        smoStepCnt++;
        // 子步细化（4×5 µs）确保边界层内高增益极点显式欧拉绝对数值稳定
        const hSub = TS2 * 0.25;
        for (let m = 0; m < 4; m++) {
          smoIaH += (hSub * (ua - MOT.Rs * smoIaH - smoZA)) / MOT.Ls;
          smoIbH += (hSub * (ub - MOT.Rs * smoIbH - smoZB)) / MOT.Ls;
        }

        // 鉴相器：ε = -z_α cos(θ̂) - z_β sin(θ̂)
        eps = -smoZA * Math.cos(thH) - smoZB * Math.sin(thH);
      } else {
        eps = epk * Math.sin(dth);
      }

      /* E_pk 归一化：除以 Ê = |ω̂_e|·ψf（修复 Bug 3：下限 0.55 V，不再多乘 MOT.psi！） */
      let epsIn = eps;
      if (normalized) {
        const epkHat = Math.max(Math.abs(wH) * MOT.psi, 0.55); // 0.55 V ≈ 55 rpm 下限
        epsIn = eps / epkHat;
      }

      integ += par.Ki * epsIn * TS2;
      wH = par.Kp * epsIn + integ;
      thH += wH * TS2;

      /* 统计 */
      const epkForEff = Math.max(0, epk);
      wnEff = normalized ? par.wn : Math.sqrt(epkForEff * par.Ki);
      zetaEff = normalized ? par.ze : (wnEff > 1e-6 ? (epkForEff * par.Kp) / (2 * wnEff) : 0);

      const nHat = weToRpm(wH);
      const nTrue = weToRpm(we);
      if (nHat > wPeak) wPeak = nHat;
      if (t <= par.ramp && Math.abs(dth) > dthMax) dthMax = Math.abs(dth);
      if (settled < 0 && t > par.ramp && Math.abs(nHat - par.nTgt) < par.nTgt * 0.02) {
        settled = t;
      }

      // 均匀抽样存储（全长约 600 点，保证平滑且高效）
      const stride = Math.max(1, Math.round((par.tEnd / TS2) / 600));
      if (Math.round(t / TS2) % stride === 0 || t + TS2 >= par.tEnd) {
        curve.push({
          t,
          dth,
          w: nHat,
          we: nTrue,
          sn: Math.sin(thE),
          sh: Math.sin(thH)
        });
      }

      t += TS2;
      if (t >= par.tEnd) {
        overshoot = par.nTgt > 0 ? Math.max(0, ((wPeak - par.nTgt) / par.nTgt) * 100) : 0;
        dthSS = Math.abs(Viz.wrapPI(thE - thH));
      }
    }

    function runPreviewSnapshot() {
      const par = getParams();
      initZero();
      const total = Math.ceil(par.tEnd / TS2);
      for (let i = 0; i < total; i++) stepSim(par);
      isPreview = true;
    }

    runPreviewSnapshot();

    const loop = Viz.createLoop('cv-smo-pll', {
      playBtn: 'btn-pll-play',
      resetBtn: resetBtn,
      playing: false,
      onPlayChange: function (playing) {
        const par = getParams();
        if (playing && (isPreview || t >= par.tEnd)) {
          initZero();
          isPreview = false;
        }
      },
      onReset: function () {
        if (loop.playing) {
          initZero();
          isPreview = false;
        } else {
          runPreviewSnapshot();
        }
      },
      onFrame: function (dt, info) {
        const par = getParams();
        if (wnVal) wnVal.textContent = par.wnHz.toFixed(0) + ' Hz';
        if (ztVal) ztVal.textContent = par.ze.toFixed(2);
        if (spdVal) spdVal.textContent = par.nTgt.toFixed(0) + ' rpm';

        if (info.playing && dt > 0) {
          isPreview = false;
          for (let i = 0; i < STEPS_PER_FRAME && t < par.tEnd; i++) {
            stepSim(par);
          }
          if (t >= par.tEnd) {
            loop.setPlaying(false);
          }
        }

        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();
        const tEndMs = par.tEnd * 1e3;
        const rampMs = par.ramp * 1e3;
        const plotW = PLOT_X1 - PLOT_X0;

        /* ---- 顶部标题与修正后的副标题（修复 Bug 1：ζ = 0.71 而非 71.00！） ---- */
        Viz.text(ctx, '图 12-2  SMO → PLL 全流程：θ̂ 追踪与 ω̂ 收敛', 16, 16, {
          color: p.text, size: 13.5, bold: true
        });
        Viz.text(
          ctx,
          'ω_n=' + par.wnHz.toFixed(0) + ' Hz   ζ=' + par.ze.toFixed(2) +
            '   目标 ' + par.nTgt + ' rpm (E_pk=' + par.epkTgt.toFixed(2) + 'V)   斜坡 ' + rampMs.toFixed(0) + 'ms   ' +
            (normalized ? 'E_pk归一化:开' : '归一化:关(@916整定)') +
            (par.chatter ? '  [SMO抖振ON]' : ''),
          W - 18, 16,
          { color: normalized ? p.muted : p.warn, size: 10.8, mono: true, align: 'right', bold: !normalized || par.chatter }
        );

        const r1 = { x: PLOT_X0, y: 48, w: plotW, h: 82 };
        const r2 = { x: PLOT_X0, y: 152, w: plotW, h: 86 };
        const r3 = { x: PLOT_X0, y: 260, w: plotW, h: 88 };

        // 加速期底色提示（贯通三行）
        const xRamp = PLOT_X0 + (par.ramp / par.tEnd) * plotW;
        [r1, r2, r3].forEach((rr) => {
          ctx.fillStyle = Viz.alpha(p.accent, dark ? 0.055 : 0.045);
          ctx.fillRect(rr.x, rr.y, xRamp - rr.x, rr.h);
        });

        /* ---- 行 1：sin θ_e vs sin θ̂ ---- */
        Viz.draw.scope(ctx, r1, {
          palette: p,
          title: '① 相位追踪：sin θ̂（青）追上 sin θ_e（灰虚线）',
          xMin: 0, xMax: tEndMs,
          yMin: -1.15, yMax: 1.15,
          grid: { xSteps: 6, ySteps: 2, subDiv: 2, fill: true, showXTicks: false, yDigits: 1 },
          channels: [
            { label: 'sin θ_e', color: p.muted, width: 2.2, dash: [4, 3], data: curve.map((q) => [q.t * 1e3, q.sn]) },
            { label: 'sin θ̂', color: p.accent, width: 1.8, data: curve.map((q) => [q.t * 1e3, q.sh]) }
          ]
        });

        /* ---- 行 2：Δθ + 理论加速滞后参考虚线 α/ω_n² ---- */
        const wnUse = normalized ? par.wn : Math.sqrt(Math.max(0.01, par.epkTgt) * par.Ki);
        const zeUse = normalized ? par.ze : (wnUse > 1e-6 ? (par.epkTgt * par.Kp) / (2 * wnUse) : 0);
        const alphaAcc = par.weTgt / par.ramp;
        const thTheoryDeg = wnUse > 1e-6 ? (alphaAcc / (wnUse * wnUse)) * R2D : 0;

        let dMaxAxis = 60;
        for (let i = 0; i < curve.length; i++) {
          const ad = Math.abs(curve[i].dth * R2D);
          if (ad > dMaxAxis * 0.85) dMaxAxis = Math.min(180, Math.ceil((ad * 1.15) / 30) * 30);
        }
        if (thTheoryDeg > dMaxAxis * 0.85) dMaxAxis = Math.min(180, Math.ceil((thTheoryDeg * 1.15) / 30) * 30);

        const sc2 = Viz.draw.scope(ctx, r2, {
          palette: p,
          title: '② 角度误差 Δθ(t)（加速期理论滞后 Δθ_ss = α/ω_n² = ' + thTheoryDeg.toFixed(1) + '°，稳态→0）',
          xMin: 0, xMax: tEndMs,
          yMin: -dMaxAxis, yMax: dMaxAxis,
          yUnit: '°',
          grid: { xSteps: 6, ySteps: 4, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
          channels: [
            { label: 'Δθ (°)', color: p.warn, width: 2.1, fill: 0.12, data: curve.map((q) => [q.t * 1e3, Viz.clamp(q.dth * R2D, -dMaxAxis, dMaxAxis)]) }
          ]
        });

        // 理论加速滞后参考虚线（覆盖加速段 0..t_ramp 并延伸淡提示）
        if (thTheoryDeg > 0.3 && thTheoryDeg <= dMaxAxis) {
          const yTh = sc2.mapY(thTheoryDeg);
          ctx.save();
          ctx.strokeStyle = p.purple;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(r2.x, yTh);
          ctx.lineTo(xRamp, yTh);
          ctx.stroke();
          ctx.strokeStyle = Viz.alpha(p.purple, 0.32);
          ctx.beginPath();
          ctx.moveTo(xRamp, yTh);
          ctx.lineTo(r2.x + r2.w, yTh);
          ctx.stroke();
          ctx.setLineDash([]);
          Viz.draw.badge(ctx, Math.min(r2.x + r2.w - 6, xRamp + 6), yTh, '理论 α/ω_n² = ' + thTheoryDeg.toFixed(1) + '°', p.purple, {
            align: xRamp > r2.x + r2.w - 130 ? 'right' : 'left',
            fontSize: 9.8, mono: true, padX: 6, padY: 2
          });
          ctx.restore();
        }

        /* ---- 行 3：转速斜坡 ω_e vs PLL 输出 ω̂ ---- */
        const wMax = Math.max(par.nTgt * 1.38, wPeak * 1.10, 200);
        const sc3 = Viz.draw.scope(ctx, r3, {
          palette: p,
          title: '③ 转速追踪：ω̂（青，PLL 输出）跟随转速斜坡 ω_e（灰虚线）',
          xMin: 0, xMax: tEndMs,
          yMin: 0, yMax: wMax,
          xUnit: ' ms', yUnit: ' rpm',
          grid: { xSteps: 6, ySteps: 3, subDiv: 2, fill: true, xDigits: 0, yDigits: 0 },
          limitBands: [
            { y0: par.nTgt * 0.98, y1: par.nTgt * 1.02, color: p.good, alpha: 0.16 }
          ],
          channels: [
            { label: 'ω_e (斜坡)', color: p.muted, width: 1.8, dash: [5, 3], data: curve.map((q) => [q.t * 1e3, q.we]) },
            { label: 'ω̂ (PLL)', color: p.accent, width: 2.2, data: curve.map((q) => [q.t * 1e3, Viz.clamp(q.w, 0, wMax)]) }
          ]
        });

        // 加速结束竖虚线（贯通三行）
        ctx.strokeStyle = Viz.alpha(p.accent, 0.45);
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xRamp, r1.y); ctx.lineTo(xRamp, r1.y + r1.h);
        ctx.moveTo(xRamp, r2.y); ctx.lineTo(xRamp, r2.y + r2.h);
        ctx.moveTo(xRamp, r3.y); ctx.lineTo(xRamp, r3.y + r3.h);
        ctx.stroke();
        ctx.setLineDash([]);

        if (settled >= 0 && settled <= par.tEnd) {
          const xs = sc3.mapX(settled * 1e3, true);
          ctx.strokeStyle = p.good;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(xs, r3.y); ctx.lineTo(xs, r3.y + r3.h); ctx.stroke();
          ctx.setLineDash([]);
          Viz.draw.badge(ctx, xs, r3.y + 13, '±2% @' + (settled * 1e3).toFixed(1) + 'ms', p.good, {
            align: xs > r3.x + r3.w - 86 ? 'right' : 'left',
            fontSize: 9.5, mono: true, padX: 5, padY: 2
          });
        }

        /* ---- 悬停联动三行游标 + 玻璃态实时 HUD ---- */
        const inPlot = hover && hover.lx >= PLOT_X0 && hover.lx <= PLOT_X1 &&
                       hover.ly >= r1.y && hover.ly <= r3.y + r3.h && curve.length > 1;
        if (inPlot) {
          const tProbe = ((hover.lx - PLOT_X0) / plotW) * par.tEnd;
          // 二分/线性查找最近点
          let best = curve[0], bestD = Math.abs(curve[0].t - tProbe);
          for (let i = 1; i < curve.length; i++) {
            const d = Math.abs(curve[i].t - tProbe);
            if (d < bestD) { bestD = d; best = curve[i]; }
          }
          const cx = PLOT_X0 + (best.t / par.tEnd) * plotW;

          ctx.strokeStyle = Viz.alpha(p.text, 0.58);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(cx, r1.y); ctx.lineTo(cx, r1.y + r1.h);
          ctx.moveTo(cx, r2.y); ctx.lineTo(cx, r2.y + r2.h);
          ctx.moveTo(cx, r3.y); ctx.lineTo(cx, r3.y + r3.h);
          ctx.stroke();
          ctx.setLineDash([]);

          // 交点亮点
          const yD = sc2.mapY(Viz.clamp(best.dth * R2D, -dMaxAxis, dMaxAxis));
          const yW = sc3.mapY(Viz.clamp(best.w, 0, wMax));
          ctx.fillStyle = p.warn;
          ctx.beginPath(); ctx.arc(cx, yD, 4, 0, TAU); ctx.fill();
          ctx.fillStyle = p.accent;
          ctx.beginPath(); ctx.arc(cx, yW, 4, 0, TAU); ctx.fill();

          const onRight = cx < PLOT_X0 + plotW * 0.60;
          Viz.draw.hud(ctx, onRight ? PLOT_X1 - 8 : PLOT_X0 + 8, r1.y + 6, 198, [
            { label: '游标时刻 t', value: (best.t * 1e3).toFixed(2), unit: 'ms', color: p.text },
            { label: '角度误差 Δθ', value: (best.dth * R2D).toFixed(2), unit: '°', color: p.warn },
            { label: '真实 / 估算', value: best.we.toFixed(0) + ' / ' + best.w.toFixed(0), unit: 'rpm', color: p.accent },
            { divider: true },
            { label: '实际 ω_n / ζ', value: (wnUse / TAU).toFixed(0) + 'Hz / ' + zeUse.toFixed(2), color: normalized ? p.good : p.danger },
            { label: '加速峰值 Δθ', value: (dthMax * R2D).toFixed(1), unit: '°', color: p.purple }
          ], {
            palette: p,
            align: onRight ? 'right' : 'left',
            title: '实时游标读数',
            rowHeight: 17.5,
            fontSize: 10.5
          });
        }

        if (ro) {
          const dthNow = Math.abs(Viz.wrapPI(thE - thH)) * R2D;
          ro.textContent = '实际 ω_n=' + wnUse.toFixed(0) + ' rad/s(' + (wnUse / TAU).toFixed(0) +
            ' Hz)　实际 ζ=' + zeUse.toFixed(3) +
            '　加速理论 α/ω_n²=' + thTheoryDeg.toFixed(1) + '°' +
            '　加速峰值 Δθ=' + (dthMax * R2D).toFixed(1) + '°' +
            '　超调 ' + overshoot.toFixed(1) + '%' +
            (t >= par.tEnd ? '　稳态 Δθ=' + (dthSS * R2D).toFixed(2) + '°' : '　当前 Δθ=' + dthNow.toFixed(1) + '°') +
            (settled >= 0 ? '　进入±2% 用 ' + (settled * 1e3).toFixed(1) + ' ms' : '');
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

    function onParamChange() {
      if (loop.playing) {
        initZero();
        isPreview = false;
      } else {
        runPreviewSnapshot();
      }
      loop.markDirty();
    }

    const presets = addPresetRow(ctrlBox, '一键预设', [
      { label: '80Hz 临界阻尼', wn: 80, zeta: 71, n: 916, ramp: 10, norm: true, chatter: false, active: true },
      { label: '欠阻尼振铃 ζ=0.35', wn: 80, zeta: 35, n: 916, ramp: 10, norm: true, chatter: false },
      { label: '不归一化低速退化', wn: 80, zeta: 71, n: 220, ramp: 15, norm: false, chatter: false }
    ], (it) => {
      if (wnSl) wnSl.value = String(it.wn);
      if (ztSl) ztSl.value = String(it.zeta);
      if (spdSl) spdSl.value = String(it.n);
      rampSl.value = String(it.ramp); rampCtrl.update();
      normalized = it.norm; syncNormBtn();
      chatterChk.checked = it.chatter;
      onParamChange();
    });

    if (normBtn) {
      normBtn.addEventListener('click', () => {
        normalized = !normalized;
        syncNormBtn();
        presets.clearActive();
        onParamChange();
      });
    }
    [wnSl, ztSl, spdSl, rampSl].forEach((el) => {
      if (el) el.addEventListener('input', () => { presets.clearActive(); onParamChange(); });
    });
    chatterChk.addEventListener('change', () => { presets.clearActive(); onParamChange(); });
  });
})();
