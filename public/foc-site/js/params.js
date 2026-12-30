/* ============================================================
   第 6 章 · 电机建模与参数详解 —— 四个高精度交互可视化
   - 图 6-1  cv-bemf  反电动势示波器 + dq 电压矢量圆图 + 温度热效应
   - 图 6-2  cv-unit  口径换算器（幅值 vs 有效值 & 相/线电压 K_e/KV 互证）
   - 图 6-3  cv-tn    扭矩-转速 T-n 曲线（恒转矩/电压极限/弱磁/IPM MTPA + 悬停探针）
   - 图 6-4  cv-tau   电时间常数 τ_e = L/R（开环自然响应 vs 压摆率极限 vs 闭环 PI 强励）
   统一基于 Viz.setup / Viz.beginFrame / Viz.createLoop / Viz.palette，
   暂停态 0% CPU 空转，严格兼容 perf.js 离屏静音与三态主题切换。
   ============================================================ */
(function () {
  'use strict';

  if (typeof window === 'undefined' || !window.Viz) return;
  const Viz = window.Viz;
  const TAU = Viz.TAU;
  const PI = Math.PI;
  const S2 = Math.SQRT2;
  const S3 = Math.sqrt(3);
  const RPM2RAD = PI / 30;

  /* ---------- 例机基准参数：4310 关节电机（25°C） ---------- */
  const BASE = {
    p: 14,
    Rs: 5.35,        // 相电阻 Ω（25°C）
    Ld: 5.32e-3,     // d 轴电感 H
    Lq: 5.32e-3,     // q 轴电感 H
    Kt: 0.217,       // 扭矩常数 N·m/A_pk（有效值口径 = √2·0.217 ≈ 0.307）
    alphaCu: 0.004,  // 铜阻温度系数 +0.4%/°C
    alphaPm: -0.0011 // 钕铁硼磁链温度系数 -0.11%/°C
  };
  BASE.psi = BASE.Kt / (1.5 * BASE.p); // ≈ 10.33 mWb

  function motorAt(tempC, rho) {
    const dT = (tempC != null ? tempC : 25) - 25;
    const Rs = BASE.Rs * (1 + BASE.alphaCu * dT);
    const psi = BASE.psi * (1 + BASE.alphaPm * dT);
    const Ld = BASE.Ld;
    const Lq = BASE.Ld * (rho != null ? rho : 1);
    const Kt = 1.5 * BASE.p * psi;
    return { p: BASE.p, Rs, psi, Ld, Lq, Kt, temp: 25 + dT, rho: rho != null ? rho : 1 };
  }

  function uCeil(udc) {
    return udc / S3;
  }

  function weToRpm(we) {
    return (we / BASE.p) * (30 / PI);
  }

  function uDq(m, we, id, iq) {
    const ud = m.Rs * id - we * m.Lq * iq;
    const uq = m.Rs * iq + we * (m.Ld * id + m.psi);
    return { ud, uq, mag: Math.hypot(ud, uq) };
  }

  function torqueDq(m, id, iq) {
    return 1.5 * m.p * (m.psi * iq + (m.Ld - m.Lq) * id * iq);
  }

  /* id=0 时电压极限允许的最高电角速度 */
  function weMaxId0(m, iq, udc) {
    const U = uCeil(udc);
    const a = m.Lq * m.Lq * iq * iq + m.psi * m.psi;
    const b = 2 * m.Rs * iq * m.psi;
    const c = m.Rs * m.Rs * iq * iq - U * U;
    const disc = b * b - 4 * a * c;
    return disc < 0 ? 0 : Math.max(0, (-b + Math.sqrt(disc)) / (2 * a));
  }

  /* ---------- DOM 控件增强工具（保留所有原有 ID 100% 兼容） ---------- */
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
    const update = () => {
      badge.textContent = fmtFn(+slider.value);
    };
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

  /* ============================================================
     图 6-1：反电动势与电压预算（左：示波器+构成条 ｜ 右：dq 电压矢量圆图）
     ============================================================ */
  window.deferLesson('cv-bemf', function bemfViz() {
    const s = Viz.setup('cv-bemf');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const nSl = $id('bemf-n');
    const iqSl = $id('bemf-iq');
    const udcSl = $id('bemf-udc');
    const ro = $id('bemf-readout');
    const ctrlBox = getControlsBox(cv);

    const nBadge = attachValBadge(nSl, (v) => v.toFixed(0) + ' rpm');
    const iqBadge = attachValBadge(iqSl, (v) => v.toFixed(1) + ' A');
    const udcBadge = attachValBadge(udcSl, (v) => v.toFixed(0) + ' V');

    const tempCtrl = addSliderControl(ctrlBox, {
      id: 'bemf-temp',
      label: '绕组温度 T',
      min: 25,
      max: 120,
      step: 5,
      value: 25,
      format: (v) => v.toFixed(0) + ' °C'
    });
    const tempSl = tempCtrl.input;

    let phase = 0;
    let pulseT = 0;

    const loop = Viz.createLoop('cv-bemf', {
      playBtn: 'btn-bemf-play',
      playing: false,
      onFrame: function (dt, info) {
        if (info.playing) {
          phase += dt * 2.6;
          pulseT += dt * 5.2;
        }
        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();

        const n = nSl ? +nSl.value : 600;
        const iq = iqSl ? +iqSl.value : 0.5;
        const udc = udcSl ? +udcSl.value : 24;
        const temp = +tempSl.value;

        const m = motorAt(temp, 1.0);
        const wm = n * RPM2RAD;
        const we = wm * m.p;
        const Epk = we * m.psi;
        const U = uCeil(udc);
        const uR = m.Rs * iq;
        const uL = we * m.Lq * iq;
        const uq = uR + Epk;
        const ud = -uL;
        const us = Math.hypot(ud, uq);
        const uReactInc = Math.max(0, us - uq);
        const nMax = weToRpm(weMaxId0(m, iq, udc));
        const sat = us > U + 1e-4;
        const marginPct = ((U - us) / U) * 100;

        /* ---- 顶部标题栏 ---- */
        Viz.text(ctx, '图 6-1  反电动势波形与 dq 电压矢量预算', 16, 15, {
          color: p.text, size: 13.5, bold: true
        });
        Viz.text(
          ctx,
          '4310 @ ' + temp.toFixed(0) + '°C：Rs=' + m.Rs.toFixed(2) + 'Ω  ψf=' + (m.psi * 1e3).toFixed(2) + 'mWb',
          566, 15, { color: p.muted, size: 10.5, mono: true, align: 'right' }
        );

        /* ---- 左上：三相反电动势实时示波器 ---- */
        const scRect = { x: 52, y: 48, w: 514, h: 168 };
        const yRange = U * 1.36;
        Viz.draw.scope(ctx, scRect, {
          palette: p,
          yMin: -yRange,
          yMax: yRange,
          xMin: 0,
          xMax: 2,
          xUnit: 'T',
          yUnit: 'V',
          grid: { xSteps: 4, ySteps: 4, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
          limitBands: [
            { y0: U, y1: yRange, color: sat ? p.danger : p.warn, alpha: sat ? 0.14 : 0.06 },
            { y0: -yRange, y1: -U, color: sat ? p.danger : p.warn, alpha: sat ? 0.14 : 0.06 }
          ],
          refLines: [
            { y: U, color: sat ? p.danger : p.warn, width: 1.5, dash: [6, 4], label: '+Udc/√3 = +' + U.toFixed(1) + ' V' },
            { y: -U, color: sat ? p.danger : p.warn, width: 1.5, dash: [6, 4] }
          ],
          channels: [
            { label: 'e_a', color: p.a, width: 2.1, fn: (tn) => Epk * Math.cos(phase + tn * TAU * 2) },
            { label: 'e_b', color: p.b, width: 2.1, fn: (tn) => Epk * Math.cos(phase + tn * TAU * 2 - TAU / 3) },
            { label: 'e_c', color: p.c, width: 2.1, fn: (tn) => Epk * Math.cos(phase + tn * TAU * 2 + TAU / 3) }
          ]
        });

        Viz.text(
          ctx,
          'e_pk = ω_e·ψ_f = ' + Epk.toFixed(2) + ' V   (f_e = ' + (we / TAU).toFixed(1) + ' Hz)',
          scRect.x + 6, scRect.y + scRect.h + 13,
          { color: p.accent, size: 11.5, bold: true, mono: true }
        );
        Viz.text(
          ctx,
          '此工况极限转速 ≈ ' + nMax.toFixed(0) + ' rpm',
          scRect.x + scRect.w, scRect.y + scRect.h + 13,
          { color: sat ? p.danger : p.muted, size: 11.5, bold: sat, mono: true, align: 'right' }
        );

        /* ---- 左下：电压预算构成条 ---- */
        const bx = 52, by = 256, bw = 514, bh = 24;
        const barMax = Math.max(U * 1.38, us * 1.06);
        const bScale = bw / barMax;

        // 槽底
        ctx.fillStyle = p.card;
        Viz.roundRectPath(ctx, bx, by, bw, bh, 6);
        ctx.fill();
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        ctx.stroke();

        // 分段填充（裁剪在圆角槽内）
        ctx.save();
        Viz.roundRectPath(ctx, bx, by, bw, bh, 6);
        ctx.clip();

        const wE = Epk * bScale;
        const wR = uR * bScale;
        const wL = uReactInc * bScale;
        ctx.fillStyle = p.accent;
        ctx.fillRect(bx, by, wE, bh);
        ctx.fillStyle = p.warn;
        ctx.fillRect(bx + wE, by, wR, bh);
        ctx.fillStyle = p.purple;
        ctx.fillRect(bx + wE + wR, by, wL, bh);

        if (sat) {
          const xCeil = bx + U * bScale;
          const wOver = Math.min(bw - (xCeil - bx), (us - U) * bScale);
          ctx.fillStyle = Viz.alpha(p.danger, 0.85);
          ctx.fillRect(xCeil, by, Math.max(0, wOver), bh);
        }
        ctx.restore();

        // 上限刻线
        const xLim = bx + U * bScale;
        ctx.strokeStyle = sat ? p.danger : p.warn;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(xLim, by - 6);
        ctx.lineTo(xLim, by + bh + 6);
        ctx.stroke();
        Viz.text(ctx, '上限 ' + U.toFixed(1) + 'V', xLim, by - 12, {
          color: sat ? p.danger : p.warn, size: 10.5, bold: true, mono: true, align: 'center'
        });

        // 底部图例
        const ly = by + bh + 18;
        const legItems = [
          { col: p.accent, txt: '反电动势 ωe·ψf ' + Epk.toFixed(1) + 'V' },
          { col: p.warn, txt: '电阻压降 Rs·iq ' + uR.toFixed(1) + 'V' },
          { col: p.purple, txt: '电抗增量 ' + uReactInc.toFixed(1) + 'V' }
        ];
        let lx = bx;
        legItems.forEach((it) => {
          ctx.fillStyle = it.col;
          Viz.roundRectPath(ctx, lx, ly - 4, 10, 8, 2);
          ctx.fill();
          Viz.text(ctx, it.txt, lx + 14, ly, { color: p.muted, size: 11, mono: true });
          lx += 168;
        });

        // 底部总状态文字
        Viz.text(
          ctx,
          sat ? '⚠ 超出线性区 +' + (us - U).toFixed(2) + ' V' : '线性区裕量 ' + marginPct.toFixed(0) + '%',
          bx + bw, ly + 22,
          { color: sat ? p.danger : p.good, size: 12, bold: true, mono: true, align: 'right' }
        );
        Viz.text(
          ctx,
          '|u| = √((−ωe·Lq·iq)² + (Rs·iq + ωe·ψf)²) = ' + us.toFixed(2) + ' V',
          bx, ly + 22,
          { color: p.text, size: 11.5, bold: true, mono: true }
        );

        /* ---- 右侧面板：dq 电压矢量圆图 ---- */
        const rPanel = { x: 584, y: 12, w: 304, h: 316 };
        ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.45 : 0.78);
        Viz.roundRectPath(ctx, rPanel.x, rPanel.y, rPanel.w, rPanel.h, 12);
        ctx.fill();
        ctx.strokeStyle = sat ? Viz.alpha(p.danger, 0.55) : p.hudBorder;
        ctx.lineWidth = sat ? 1.5 : 1;
        ctx.stroke();

        Viz.text(ctx, 'dq 电压矢量圆（id = 0）', rPanel.x + 12, rPanel.y + 18, {
          color: p.text, size: 12, bold: true
        });

        const cx = rPanel.x + rPanel.w * 0.54;
        const cy = rPanel.y + 174;
        const rLim = 92; // U_dc / √3 对应半径
        const v2px = rLim / U;

        // 极坐标辅助网格
        Viz.draw.polarGrid(ctx, cx, cy, rLim, {
          palette: p,
          rings: [0.5, 1.0],
          sectors: 4,
          showAngles: false,
          crossAxes: true,
          axisExtend: 18
        });

        // 外圈 SVPWM 线性极限圆高亮（饱和时闪烁红光）
        const blink = sat ? (info.playing ? (0.55 + 0.45 * Math.sin(pulseT)) : 0.92) : 0;
        ctx.save();
        if (sat) {
          ctx.strokeStyle = Viz.alpha(p.danger, 0.25 + 0.35 * blink);
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.arc(cx, cy, rLim, 0, TAU);
          ctx.stroke();
        }
        ctx.strokeStyle = sat ? p.danger : p.warn;
        ctx.lineWidth = sat ? 2.4 : 1.8;
        ctx.setLineDash(sat ? [] : [5, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, rLim, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // d / q 轴标签（+u_q 右移避开左上方 −ωeLqiq 标签）
        Viz.text(ctx, '+u_d', cx + rLim + 22, cy, { color: p.dAxis, size: 11, bold: true, align: 'center' });
        Viz.text(ctx, '−u_d', cx - rLim - 22, cy, { color: p.dAxis, size: 11, bold: true, align: 'center' });
        Viz.text(ctx, '+u_q', cx + 18, cy - rLim - 14, { color: p.qAxis, size: 11, bold: true, align: 'left' });
        Viz.text(ctx, 'Udc/√3=' + U.toFixed(1) + 'V', cx + 4, cy + rLim + 14, {
          color: sat ? p.danger : p.warn, size: 10.5, mono: true, align: 'center'
        });

        // 矢量分解（头尾相连，比例夹紧防止溢出面板）
        const maxDrawR = rLim * 1.18;
        const scaleClamp = (us * v2px > maxDrawR && us > 1e-6) ? (maxDrawR / (us * v2px)) : 1;
        const kPx = v2px * scaleClamp;

        const yE = cy - Epk * kPx;
        const yQ = cy - uq * kPx;
        const xD = cx + ud * kPx; // ud <= 0 → 向左

        // 1) ωe·ψf（沿 +q 轴向上）
        if (Epk > 0.08) {
          Viz.draw.vector(ctx, cx, cy, cx, yE, {
            palette: p, color: p.accent, width: 2.8, head: 8, glow: false,
            label: Epk * kPx > 22 ? 'ωeψf' : '', labelPos: 'mid', labelSide: 1, labelOffset: 22, labelSize: 10.5
          });
        }
        // 2) Rs·iq（接在 ωe·ψf 顶端向上）
        if (uR > 0.08) {
          Viz.draw.vector(ctx, cx, yE, cx, yQ, {
            palette: p, color: p.warn, width: 2.8, head: 7.5, glow: false,
            label: uR * kPx > 14 ? 'Rsiq' : '', labelPos: 'mid', labelSide: 1, labelOffset: 21, labelSize: 10.5
          });
        }
        // 3) -ωe·Lq·iq（从 +q 顶端向左水平，标签置于向量下方避免与 +u_q 及圆顶冲突）
        if (uL > 0.08) {
          Viz.draw.vector(ctx, cx, yQ, xD, yQ, {
            palette: p, color: p.purple, width: 2.4, head: 7.5, glow: false,
            label: uL * kPx > 20 ? '−ωeLqiq' : '', labelPos: 'mid', labelSide: 1, labelOffset: 13, labelSize: 10
          });
          // 正交小直角记号
          if (uL * kPx > 9 && uq * kPx > 9) {
            ctx.strokeStyle = Viz.alpha(p.muted, 0.7);
            ctx.lineWidth = 1;
            ctx.strokeRect(cx - 6, yQ, 6, 6);
          }
        }
        // 4) 合成矢量 |u|
        if (us > 0.08) {
          Viz.draw.vector(ctx, cx, cy, xD, yQ, {
            palette: p, color: sat ? p.danger : p.cyan, width: 3.0, head: 9.5, originDot: true,
            label: '|u|', labelPos: 'mid', labelSide: -1, labelOffset: 15, labelSize: 11.5, labelBg: true
          });
        }

        // 饱和交点光晕 & 顶部状态徽章
        if (sat) {
          const ang = Math.atan2(yQ - cy, xD - cx);
          const ix = cx + rLim * Math.cos(ang);
          const iy = cy + rLim * Math.sin(ang);
          ctx.fillStyle = Viz.alpha(p.danger, 0.35 + 0.35 * blink);
          ctx.beginPath(); ctx.arc(ix, iy, 9, 0, TAU); ctx.fill();
          ctx.fillStyle = p.danger;
          ctx.beginPath(); ctx.arc(ix, iy, 4, 0, TAU); ctx.fill();

          Viz.draw.badge(ctx, rPanel.x + rPanel.w - 10, rPanel.y + 18, '⚠ 电压饱和', p.danger, {
            align: 'right', fontSize: 11, padX: 8, padY: 3
          });
        } else {
          Viz.draw.badge(ctx, rPanel.x + rPanel.w - 10, rPanel.y + 18, '✓ 线性区 ' + (us / U * 100).toFixed(0) + '%', p.good, {
            align: 'right', fontSize: 10.5, padX: 8, padY: 3
          });
        }

        // 右下迷你分量数值条
        Viz.text(
          ctx,
          'u_d=' + ud.toFixed(2) + 'V   u_q=' + uq.toFixed(2) + 'V   |u|=' + us.toFixed(2) + 'V',
          rPanel.x + rPanel.w / 2, rPanel.y + rPanel.h - 14,
          { color: p.muted, size: 10.5, mono: true, align: 'center' }
        );

        if (ro) {
          ro.textContent = 'n=' + n + 'rpm  iq=' + iq.toFixed(1) + 'A  T=' + temp + '°C(Rs=' + m.Rs.toFixed(2) + 'Ω)  |u|=' +
            us.toFixed(2) + 'V / ' + U.toFixed(1) + 'V  ' +
            (sat ? '⚠电压饱和' : '裕量' + marginPct.toFixed(0) + '%') +
            '  最高≈' + nMax.toFixed(0) + 'rpm';
        }
      }
    });

    const presets = addPresetRow(ctrlBox, '工况预设', [
      { label: '4310 空载 916rpm', n: 916, iq: 0.0, udc: 24, temp: 25 },
      { label: '4310 满载 1A 522rpm', n: 522, iq: 1.0, udc: 24, temp: 25 },
      { label: '100°C 热态掉速', n: 522, iq: 1.0, udc: 24, temp: 100 }
    ], (it) => {
      if (nSl) { nSl.value = String(it.n); nBadge && nBadge.update(); }
      if (iqSl) { iqSl.value = String(it.iq); iqBadge && iqBadge.update(); }
      if (udcSl) { udcSl.value = String(it.udc); udcBadge && udcBadge.update(); }
      tempSl.value = String(it.temp); tempCtrl.update();
      loop.markDirty();
    });

    [nSl, iqSl, udcSl, tempSl].forEach((el) => {
      if (el) el.addEventListener('input', () => { presets.clearActive(); loop.markDirty(); });
    });
  });

  /* ============================================================
     图 6-2：口径换算器（按需绘制，修复 K_t^rms = √2·K_t^pk + 相/线电压互证）
     ============================================================ */
  window.deferLesson('cv-unit', function unitViz() {
    const s = Viz.setup('cv-unit');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const iSl = $id('un-i');
    const ro = $id('un-readout');
    const ctrlBox = getControlsBox(cv);
    const iBadge = attachValBadge(iSl, (v) => v.toFixed(2) + ' A_rms');

    let tab = 'current'; // 'current' | 'voltage'

    const KT_PK = BASE.Kt;           // 0.217 N·m/A_pk
    const KT_RMS = KT_PK * S2;       // 0.3069 N·m/A_rms
    const KE_PH_PK_RAD = BASE.p * BASE.psi;           // 0.1447 V·s/rad
    const KE_PH_PK_KRPM = KE_PH_PK_RAD * 1000 * RPM2RAD; // 15.15 V/krpm
    const KE_PH_RMS_KRPM = KE_PH_PK_KRPM / S2;        // 10.71 V/krpm
    const KE_LL_RMS_KRPM = KE_PH_RMS_KRPM * S3;       // 18.55 V/krpm
    const KV_4310 = 1000 / KE_LL_RMS_KRPM;            // ≈ 53.9 ≈ 54 rpm/V

    const loop = Viz.createLoop('cv-unit', {
      playing: false,
      onFrame: function () {
        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();
        const irms = iSl ? +iSl.value : 1.0;
        const ipk = irms * S2;
        const T = KT_PK * ipk;              // = KT_RMS * irms
        const Pcu = 1.5 * BASE.Rs * ipk * ipk; // = 3 * BASE.Rs * irms^2

        if (tab === 'current') {
          /* ---- 标题 ---- */
          Viz.text(ctx, '口径换算 · 电流与扭矩（幅值口径 vs 有效值口径）', 16, 17, {
            color: p.text, size: 13.5, bold: true
          });

          /* ---- 左：同一股正弦电流波形 ---- */
          const scRect = { x: 48, y: 40, w: 320, h: 212 };
          const iRange = 2.0 * S2 * 1.16;
          Viz.draw.scope(ctx, scRect, {
            palette: p,
            yMin: -iRange,
            yMax: iRange,
            xMin: 0,
            xMax: 2,
            yUnit: 'A',
            grid: { xSteps: 4, ySteps: 4, subDiv: 2, fill: true, showXTicks: false, yDigits: 1 },
            limitBands: [
              { y0: -irms, y1: irms, color: p.good, alpha: 0.10 }
            ],
            refLines: [
              { y: ipk, color: p.accent, width: 1.6, dash: [6, 4], label: '峰值 I_pk = ' + ipk.toFixed(2) + ' A' },
              { y: irms, color: p.good, width: 1.6, dash: [4, 3], label: '有效值 I_rms = ' + irms.toFixed(2) + ' A' },
              { y: -ipk, color: p.accent, width: 1.2, dash: [6, 4] },
              { y: -irms, color: p.good, width: 1.2, dash: [4, 3] }
            ],
            channels: [
              { label: 'i(t)', color: p.text, width: 2.5, fn: (tn) => ipk * Math.sin(tn * TAU * 2) }
            ]
          });
          Viz.text(ctx, '同一股正弦电流：I_pk = √2 · I_rms ≈ 1.414 × I_rms', scRect.x, scRect.y + scRect.h + 18, {
            color: p.muted, size: 11.5
          });

          /* ---- 右：双栏对照卡片 ---- */
          const cY = 38, cH = 178, cW = 242, gap = 14;
          const xA = 386, xB = xA + cW + gap;

          function drawCard(x, title, badgeText, col, rows) {
            ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.52 : 0.88);
            Viz.roundRectPath(ctx, x, cY, cW, cH, 10);
            ctx.fill();
            ctx.strokeStyle = Viz.alpha(col, 0.55);
            ctx.lineWidth = 1.4;
            ctx.stroke();

            // 顶部色条
            ctx.fillStyle = Viz.alpha(col, dark ? 0.18 : 0.11);
            Viz.roundRectPath(ctx, x + 1, cY + 1, cW - 2, 34, 9);
            ctx.fill();

            Viz.text(ctx, title, x + 12, cY + 18, { color: col, size: 12.5, bold: true });
            Viz.draw.badge(ctx, x + cW - 10, cY + 18, badgeText, col, {
              align: 'right', fontSize: 10, padX: 7, padY: 2.5
            });

            let ry = cY + 54;
            rows.forEach((r) => {
              if (r.divider) {
                ctx.strokeStyle = p.grid;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x + 12, ry - 4);
                ctx.lineTo(x + cW - 12, ry - 4);
                ctx.stroke();
                ry += 8;
                return;
              }
              Viz.text(ctx, r.k, x + 12, ry, { color: p.muted, size: 11 });
              Viz.text(ctx, r.v, x + cW - 12, ry, {
                color: r.hi ? col : p.text, size: r.hi ? 12.5 : 11.5, bold: !!r.hi, mono: true, align: 'right'
              });
              ry += 24;
            });
          }

          drawCard(xA, '幅值口径（峰值）', 'FOC / dq', p.accent, [
            { k: '电流报数 I_pk', v: ipk.toFixed(3) + ' A' },
            { k: '扭矩常数 K_t^pk', v: KT_PK.toFixed(3) + ' N·m/A' },
            { k: 'T = K_t^pk · I_pk', v: T.toFixed(3) + ' N·m', hi: true },
            { divider: true },
            { k: '铜损 1.5·Rs·I_pk²', v: Pcu.toFixed(2) + ' W', hi: true }
          ]);

          drawCard(xB, '有效值口径（RMS）', '规格书 / 仪表', p.good, [
            { k: '电流报数 I_rms', v: irms.toFixed(3) + ' A' },
            { k: '扭矩常数 K_t^rms', v: KT_RMS.toFixed(3) + ' N·m/A' },
            { k: 'T = K_t^rms · I_rms', v: T.toFixed(3) + ' N·m', hi: true },
            { divider: true },
            { k: '铜损 3·Rs·I_rms²', v: Pcu.toFixed(2) + ' W', hi: true }
          ]);

          // 底部恒等式高亮框（修正后的正确公式！）
          const bY = cY + cH + 12, bW = cW * 2 + gap, bH = 56;
          ctx.fillStyle = Viz.alpha(p.accent, dark ? 0.12 : 0.08);
          Viz.roundRectPath(ctx, xA, bY, bW, bH, 9);
          ctx.fill();
          ctx.strokeStyle = Viz.alpha(p.accent, 0.45);
          ctx.lineWidth = 1.2;
          ctx.stroke();

          Viz.text(
            ctx,
            '✓ 同一物理扭矩 T = ' + T.toFixed(3) + ' N·m  ｜  同一发热铜损 P_cu = ' + Pcu.toFixed(2) + ' W',
            xA + bW / 2, bY + 18,
            { color: p.good, size: 12, bold: true, mono: true, align: 'center' }
          );
          Viz.text(
            ctx,
            '严格换算：K_t^rms = √2 · K_t^pk ≈ 0.307   ⇔   K_t^pk = K_t^rms / √2 ≈ 0.217',
            xA + bW / 2, bY + 39,
            { color: p.text, size: 12, bold: true, mono: true, align: 'center' }
          );

          if (ro) {
            ro.textContent = 'I_rms=' + irms.toFixed(2) + 'A ⇔ I_pk=' + ipk.toFixed(2) + 'A  ｜  ' +
              'K_t^rms = √2·K_t^pk（0.307 = √2×0.217）  ｜  ' +
              '同扭矩 T=' + T.toFixed(3) + 'N·m  ｜  同铜损 P_cu=' + Pcu.toFixed(1) + 'W';
          }
        } else {
          /* ---- Tab 2：相/线电压 & K_e / KV 互证 ---- */
          Viz.text(ctx, '口径换算 · 相电压 vs 线-线电压 & 4310 K_e / KV 互证', 16, 17, {
            color: p.text, size: 13.5, bold: true
          });

          // 左：相电压 V_a 与 线电压 V_ab = √3·V_a∠+30° 示波器
          const scRect = { x: 48, y: 40, w: 320, h: 212 };
          const vPhPk = KE_PH_PK_KRPM; // 1000 rpm 下相峰值 15.15 V
          const vLlPk = vPhPk * S3;    // 线-线峰值 26.24 V
          const vLlRms = KE_LL_RMS_KRPM; // 18.55 V
          Viz.draw.scope(ctx, scRect, {
            palette: p,
            yMin: -30,
            yMax: 30,
            xMin: 0,
            xMax: 1,
            yUnit: 'V',
            grid: { xSteps: 4, ySteps: 4, subDiv: 2, fill: true, showXTicks: false, yDigits: 0 },
            refLines: [
              { y: vLlRms, color: p.warn, width: 1.4, dash: [5, 4], label: '线有效值 ' + vLlRms.toFixed(1) + 'V' },
              { y: vPhPk, color: p.accent, width: 1.4, dash: [4, 3], label: '相峰值 ' + vPhPk.toFixed(1) + 'V' }
            ],
            channels: [
              { label: 'u_ab (线)', color: p.warn, width: 2.2, fn: (tn) => vLlPk * Math.sin(tn * TAU + PI / 6) },
              { label: 'u_a (相)', color: p.accent, width: 2.2, fn: (tn) => vPhPk * Math.sin(tn * TAU) }
            ]
          });
          Viz.text(ctx, '@1000 rpm：线电压 = √3 × 相电压（超前 30°），有效值 = 峰值 / √2', scRect.x, scRect.y + scRect.h + 18, {
            color: p.muted, size: 11
          });

          // 右：两个互证卡片
          const xA = 386, cY = 38, cW = 242, gap = 14, cH = 186;
          const xB = xA + cW + gap;

          // 卡 1：K_e 全家福
          ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.52 : 0.88);
          Viz.roundRectPath(ctx, xA, cY, cW, cH, 10);
          ctx.fill();
          ctx.strokeStyle = Viz.alpha(p.cyan, 0.5);
          ctx.lineWidth = 1.3;
          ctx.stroke();
          Viz.text(ctx, '4310 反电势系数 K_e 全家福', xA + 12, cY + 18, { color: p.cyan, size: 12, bold: true });
          const keRows = [
            ['磁链 ψ_f = Kt/(1.5p)', (BASE.psi * 1e3).toFixed(2) + ' mWb'],
            ['相峰值 / rad·s⁻¹', KE_PH_PK_RAD.toFixed(4) + ' V·s/rad'],
            ['相峰值 / krpm', KE_PH_PK_KRPM.toFixed(2) + ' V/krpm'],
            ['相有效值 (÷√2)', KE_PH_RMS_KRPM.toFixed(2) + ' V/krpm'],
            ['线-线有效值 (×√3)', KE_LL_RMS_KRPM.toFixed(2) + ' V/krpm'],
            ['反推 KV = 1000/Ke_LL', KV_4310.toFixed(1) + ' ≈ 54 ✓']
          ];
          keRows.forEach((r, idx) => {
            const ry = cY + 46 + idx * 23;
            Viz.text(ctx, r[0], xA + 12, ry, { color: p.muted, size: 10.8 });
            Viz.text(ctx, r[1], xA + cW - 12, ry, {
              color: idx >= 4 ? p.cyan : p.text, size: 11, bold: idx >= 4, mono: true, align: 'right'
            });
          });

          // 卡 2：Kt=0.30 与 KV=54 互证
          ctx.fillStyle = Viz.alpha(p.surface, dark ? 0.52 : 0.88);
          Viz.roundRectPath(ctx, xB, cY, cW, cH, 10);
          ctx.fill();
          ctx.strokeStyle = Viz.alpha(p.good, 0.5);
          ctx.lineWidth = 1.3;
          ctx.stroke();
          Viz.text(ctx, '规格书 Kt=0.30 ↔ KV=54 互证', xB + 12, cY + 18, { color: p.good, size: 12, bold: true });
          const pfRows = [
            ['① KV=54 ⇒ Ke(LL,rms)', '18.52 V/krpm', p.text],
            ['② Kt^pk = Ke / 85.5', '0.217 N·m/A', p.accent],
            ['③ Kt^rms = √2·Kt^pk', '0.306 ≈ 0.30 ✓', p.good],
            ['④ KV · Kt^rms 恒等式', '16.54 ✓', p.good],
            ['⑤ 反证：若0.30当峰值', '25.6V > 24V ✗', p.danger],
            ['⑥ 当前电流电阻压降', (BASE.Rs * ipk).toFixed(2) + ' V_pk', p.warn]
          ];
          pfRows.forEach((r, idx) => {
            const ry = cY + 46 + idx * 23;
            Viz.text(ctx, r[0], xB + 12, ry, { color: p.muted, size: 10.8 });
            Viz.text(ctx, r[1], xB + cW - 12, ry, { color: r[2], size: 11, bold: idx >= 2, mono: true, align: 'right' });
          });

          // 底部速算提示条
          const bY = cY + cH + 12, bW = cW * 2 + gap, bH = 48;
          ctx.fillStyle = Viz.alpha(p.warn, dark ? 0.12 : 0.08);
          Viz.roundRectPath(ctx, xA, bY, bW, bH, 9);
          ctx.fill();
          ctx.strokeStyle = Viz.alpha(p.warn, 0.45);
          ctx.lineWidth = 1.1;
          ctx.stroke();
          Viz.text(
            ctx,
            '速算：K_e[V/krpm, LL, rms] ≈ 85.5 × K_t^pk   ｜   K_t^rms = √2 · K_t^pk ≈ 16.54 / KV',
            xA + bW / 2, bY + 16,
            { color: p.text, size: 11.5, bold: true, mono: true, align: 'center' }
          );
          Viz.text(
            ctx,
            '当前滑块 I_rms=' + irms.toFixed(2) + 'A (I_pk=' + ipk.toFixed(2) + 'A) → Rs·I_pk=' +
              (BASE.Rs * ipk).toFixed(2) + 'V，占 24V SVPWM 上限(13.86V) 的 ' +
              ((BASE.Rs * ipk) / uCeil(24) * 100).toFixed(0) + '%',
            xA + bW / 2, bY + 35,
            { color: p.muted, size: 11, mono: true, align: 'center' }
          );

          if (ro) {
            ro.textContent = '4310 互证：Ke(LL,rms)=18.55V/krpm ↔ KV=54 ↔ Kt^pk=0.217 ↔ Kt^rms=0.307(规格0.30) ✓  ｜  当前 Rs·I_pk=' +
              (BASE.Rs * ipk).toFixed(2) + 'V';
          }
        }
      }
    });

    addPresetRow(ctrlBox, '视图切换', [
      { label: '电流/扭矩：幅值 vs 有效值', key: 'current', active: true },
      { label: '相/线电压 & K_e / KV 互证', key: 'voltage' }
    ], (it) => {
      tab = it.key;
      loop.markDirty();
    });

    if (iSl) iSl.addEventListener('input', () => { iBadge && iBadge.update(); loop.markDirty(); });
  });

  /* ============================================================
     图 6-3：扭矩-转速 T-n 曲线（分层渐变、等功率曲线、温度/凸极比、悬停探针）
     ============================================================ */
  window.deferLesson('cv-tn', function tnViz() {
    const s = Viz.setup('cv-tn');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const udcSl = $id('tn-udc');
    const imaxSl = $id('tn-imax');
    const fwChk = $id('tn-fw');
    const ro = $id('tn-readout');
    const ctrlBox = getControlsBox(cv);

    const udcBadge = attachValBadge(udcSl, (v) => v.toFixed(0) + ' V');
    const imaxBadge = attachValBadge(imaxSl, (v) => v.toFixed(1) + ' A');

    const tempCtrl = addSliderControl(ctrlBox, {
      id: 'tn-temp',
      label: '绕组温度 T',
      min: 25,
      max: 120,
      step: 5,
      value: 25,
      format: (v) => v.toFixed(0) + ' °C'
    });
    const rhoCtrl = addSliderControl(ctrlBox, {
      id: 'tn-rho',
      label: '凸极比 ρ=Lq/Ld',
      min: 1.0,
      max: 2.2,
      step: 0.1,
      value: 1.0,
      format: (v) => v.toFixed(1) + (v <= 1.01 ? ' (SPM)' : ' (IPM)')
    });
    const tempSl = tempCtrl.input;
    const rhoSl = rhoCtrl.input;

    const NMAX = 1500;
    const NSAMP = 250;
    const PLOT = { x: 58, y: 44, w: W - 58 - 22, h: H - 44 - 50 };

    let cache = null;
    let scanN = 450;
    let hover = null; // { lx, ly }

    function solveMaxIqForId(m, we, id, imax, U) {
      const iCircle = Math.sqrt(Math.max(0, imax * imax - id * id));
      if (iCircle <= 1e-9) return 0;
      const psiD = m.psi + m.Ld * id;
      const A = m.Rs * m.Rs + we * we * m.Lq * m.Lq;
      const B = 2 * m.Rs * we * (psiD - m.Lq * id);
      const C = m.Rs * m.Rs * id * id + we * we * psiD * psiD - U * U;
      // 检验 iq = iCircle 是否直接满足电压约束
      const uAtCircle = A * iCircle * iCircle + B * iCircle + C;
      if (uAtCircle <= 0) return iCircle;
      // 否则求正根（最大允许 iq）
      const disc = B * B - 4 * A * C;
      if (disc <= 0) return -1;
      const rHi = (-B + Math.sqrt(disc)) / (2 * A);
      const rLo = (-B - Math.sqrt(disc)) / (2 * A);
      if (rHi < 0) return -1;
      const iqCand = Math.min(iCircle, rHi);
      if (iqCand < Math.max(0, rLo)) return -1;
      return iqCand;
    }

    function compute() {
      const udc = udcSl ? +udcSl.value : 24;
      const imax = imaxSl ? +imaxSl.value : 1.0;
      const fw = fwChk ? fwChk.checked : true;
      const temp = +tempSl.value;
      const rho = +rhoSl.value;

      const m = motorAt(temp, rho);
      const U = uCeil(udc);
      const pts0 = [];
      const ptsOpt = [];
      let nBase0 = NMAX, nNoLoad0 = 0;
      let pBest0 = 0, pBestN0 = 0, pBestT0 = 0;
      let pBestOpt = 0, pBestNOpt = 0, pBestTOpt = 0;
      let tMaxAll = m.Kt * imax;

      const isIPM = rho > 1.01;
      const needOpt = fw || isIPM;

      for (let i = 0; i <= NSAMP; i++) {
        const n = (i / NSAMP) * NMAX;
        const wm = n * RPM2RAD;
        const we = wm * m.p;

        // 1) id = 0 曲线
        const iq0Raw = solveMaxIqForId(m, we, 0, imax, U);
        const iq0 = iq0Raw > 0 ? iq0Raw : 0;
        const T0 = torqueDq(m, 0, iq0);
        const u0 = uDq(m, we, 0, iq0).mag;
        if (iq0 < imax - 1e-4 && nBase0 === NMAX && n > 0) nBase0 = n;
        if (iq0 > 1e-4) nNoLoad0 = n;
        const P0 = T0 * wm;
        if (P0 > pBest0) { pBest0 = P0; pBestN0 = n; pBestT0 = T0; }
        pts0.push({ n, T: T0, id: 0, iq: iq0, u: u0, P: P0 });

        // 2) 弱磁 / MTPA 最优曲线
        let best = { n, T: T0, id: 0, iq: iq0, u: u0, P: P0 };
        if (needOpt) {
          // 若关闭弱磁仅看 IPM MTPA，将 id 限制在解析 MTPA 深度以内，确保曲线平滑无跳变
          let idFloor = -imax;
          if (!fw && isIPM) {
            const dL = m.Lq - m.Ld;
            idFloor = (m.psi - Math.sqrt(m.psi * m.psi + 8 * dL * dL * imax * imax)) / (4 * dL);
          }
          const K = 48;
          for (let k = 1; k <= K; k++) {
            const id = idFloor * (k / K);
            const psiD = m.psi + m.Ld * id;
            if (psiD < 0.15 * m.psi) continue;
            const iq = solveMaxIqForId(m, we, id, imax, U);
            if (iq <= 0) continue;
            const T = torqueDq(m, id, iq);
            if (T > best.T) {
              const u = uDq(m, we, id, iq).mag;
              best = { n, T, id, iq, u, P: T * wm };
            }
          }
        }
        if (best.T > tMaxAll) tMaxAll = best.T;
        if (best.P > pBestOpt) { pBestOpt = best.P; pBestNOpt = n; pBestTOpt = best.T; }
        ptsOpt.push(best);
      }

      cache = {
        udc, imax, fw, temp, rho, m, U, isIPM, needOpt,
        pts0, ptsOpt, nBase0, nNoLoad0,
        Tstall0: m.Kt * imax, TstallOpt: ptsOpt[0].T, tMaxAll,
        pBest0, pBestN0, pBestT0,
        pBestOpt, pBestNOpt, pBestTOpt
      };
    }

    function sampleAt(arr, nVal) {
      const idx = Viz.clamp((nVal / NMAX) * NSAMP, 0, NSAMP);
      const i0 = Math.floor(idx);
      const i1 = Math.min(NSAMP, i0 + 1);
      const f = idx - i0;
      const a = arr[i0], b = arr[i1];
      return {
        n: Viz.lerp(a.n, b.n, f),
        T: Viz.lerp(a.T, b.T, f),
        id: Viz.lerp(a.id, b.id, f),
        iq: Viz.lerp(a.iq, b.iq, f),
        u: Viz.lerp(a.u, b.u, f),
        P: Viz.lerp(a.P, b.P, f)
      };
    }

    const loop = Viz.createLoop('cv-tn', {
      playBtn: 'btn-tn-play',
      playing: false,
      onFrame: function (dt, info) {
        if (!cache) compute();
        if (info.playing) {
          scanN += dt * 130;
          if (scanN > NMAX) scanN = 0;
        }

        const p = Viz.beginFrame(ctx, W, H, true);
        const dark = Viz.isDark();
        const c = cache;
        const Taxis = Math.max(0.15, c.tMaxAll * 1.18);
        const X = (n) => PLOT.x + (n / NMAX) * PLOT.w;
        const Y = (T) => PLOT.y + PLOT.h - (T / Taxis) * PLOT.h;

        /* ---- 顶部标题与防重叠图例栏 ---- */
        Viz.text(ctx, '图 6-2  扭矩-转速 T-n 特性包络', 16, 16, { color: p.text, size: 13.5, bold: true });

        // 紧凑图例（固定在绘图区上方 y=16，绝不与曲线重叠）
        let lx = W - 22;
        const leg = [];
        leg.push({ col: p.good, label: '峰值功率点', dot: true });
        if (c.needOpt) {
          leg.push({ col: p.warn, label: c.isIPM ? (c.fw ? 'IPM MTPA+弱磁' : 'IPM MTPA') : '弱磁包络 (id<0)', dash: true });
        }
        leg.push({ col: p.accent, label: 'id=0 包络' });
        ctx.font = '600 11px ' + Viz.FONT_SANS;
        leg.forEach((it) => {
          const tw = ctx.measureText(it.label).width;
          Viz.text(ctx, it.label, lx, 16, { color: it.col, size: 11, bold: true, align: 'right' });
          if (it.dot) {
            ctx.fillStyle = it.col;
            ctx.beginPath(); ctx.arc(lx - tw - 9, 16, 3.8, 0, TAU); ctx.fill();
          } else {
            ctx.strokeStyle = it.col; ctx.lineWidth = 2.4;
            ctx.setLineDash(it.dash ? [5, 3] : []);
            ctx.beginPath(); ctx.moveTo(lx - tw - 20, 16); ctx.lineTo(lx - tw - 5, 16); ctx.stroke();
            ctx.setLineDash([]);
          }
          lx -= (tw + 32);
        });

        /* ---- 主网格 ---- */
        Viz.draw.grid(ctx, PLOT, {
          palette: p,
          xMin: 0, xMax: NMAX, xSteps: 6, xDigits: 0, xUnit: ' rpm',
          yMin: 0, yMax: Taxis, ySteps: 4, yDigits: 2, yUnit: ' N·m',
          xLabel: '机械转速 n',
          yLabel: '电磁扭矩 T (N·m)',
          fill: true
        });

        /* ---- 裁剪区域内：分层填色 + 等功率双曲线 + 包络曲线 ---- */
        ctx.save();
        ctx.beginPath();
        ctx.rect(PLOT.x, PLOT.y, PLOT.w, PLOT.h);
        ctx.clip();

        // 1) 恒转矩区填色（0 .. nBase0）
        const gConst = ctx.createLinearGradient(0, PLOT.y, 0, PLOT.y + PLOT.h);
        gConst.addColorStop(0, Viz.alpha(p.accent, dark ? 0.22 : 0.16));
        gConst.addColorStop(1, Viz.alpha(p.accent, 0.02));
        ctx.fillStyle = gConst;
        ctx.beginPath();
        ctx.moveTo(X(0), Y(0));
        for (let i = 0; i < c.pts0.length; i++) {
          const pt = c.pts0[i];
          if (pt.n > c.nBase0) break;
          ctx.lineTo(X(pt.n), Y(pt.T));
        }
        const tAtBase = sampleAt(c.pts0, Math.min(c.nBase0, NMAX)).T;
        ctx.lineTo(X(Math.min(c.nBase0, NMAX)), Y(tAtBase));
        ctx.lineTo(X(Math.min(c.nBase0, NMAX)), Y(0));
        ctx.closePath();
        ctx.fill();

        // 2) 电压极限区填色（nBase0 .. nNoLoad0）
        if (c.nBase0 < NMAX) {
          const gVolt = ctx.createLinearGradient(0, PLOT.y, 0, PLOT.y + PLOT.h);
          gVolt.addColorStop(0, Viz.alpha(p.cyan, dark ? 0.20 : 0.14));
          gVolt.addColorStop(1, Viz.alpha(p.cyan, 0.02));
          ctx.fillStyle = gVolt;
          ctx.beginPath();
          ctx.moveTo(X(c.nBase0), Y(0));
          ctx.lineTo(X(c.nBase0), Y(tAtBase));
          for (let i = 0; i < c.pts0.length; i++) {
            const pt = c.pts0[i];
            if (pt.n <= c.nBase0) continue;
            ctx.lineTo(X(pt.n), Y(pt.T));
          }
          ctx.lineTo(X(NMAX), Y(0));
          ctx.closePath();
          ctx.fill();
        }

        // 3) 弱磁 / MTPA 扩展区填色（ptsOpt 与 pts0 之间）
        if (c.needOpt) {
          const gFW = ctx.createLinearGradient(0, PLOT.y, 0, PLOT.y + PLOT.h);
          gFW.addColorStop(0, Viz.alpha(p.warn, dark ? 0.28 : 0.22));
          gFW.addColorStop(1, Viz.alpha(p.warn, 0.04));
          ctx.fillStyle = gFW;
          ctx.beginPath();
          for (let i = 0; i < c.ptsOpt.length; i++) {
            const pt = c.ptsOpt[i];
            i ? ctx.lineTo(X(pt.n), Y(pt.T)) : ctx.moveTo(X(pt.n), Y(pt.T));
          }
          for (let i = c.pts0.length - 1; i >= 0; i--) {
            const pt = c.pts0[i];
            ctx.lineTo(X(pt.n), Y(pt.T));
          }
          ctx.closePath();
          ctx.fill();
        }

        // 4) 等功率双曲线虚线 P = T · ω_m
        const pRefMax = Math.max(c.pBestOpt, c.pBest0, 5);
        const stepP = pRefMax > 30 ? 10 : (pRefMax > 14 ? 5 : 2.5);
        ctx.strokeStyle = Viz.alpha(p.muted, dark ? 0.30 : 0.34);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        for (let lv = 1; lv <= 4; lv++) {
          const Plv = lv * stepP;
          ctx.beginPath();
          let started = false;
          let labelPt = null;
          for (let i = 2; i <= 160; i++) {
            const n = (i / 160) * NMAX;
            const T = Plv / (n * RPM2RAD);
            if (T > Taxis * 1.05) continue;
            const px = X(n), py = Y(T);
            started ? ctx.lineTo(px, py) : (ctx.moveTo(px, py), started = true);
            // 优先在右侧高转速区或明显高于恒转矩线的位置标功率，绝不压在恒转矩水平线上
            if (!labelPt && px > PLOT.x + PLOT.w * 0.72 && T < Taxis * 0.88 && Math.abs(T - tAtBase) > Taxis * 0.08) {
              labelPt = { x: px, y: py };
            }
          }
          ctx.stroke();
          if (labelPt) {
            Viz.text(ctx, Plv.toFixed(Plv % 1 ? 1 : 0) + 'W', labelPt.x + 2, labelPt.y - 7, {
              color: Viz.alpha(p.muted, 0.82), size: 9.5, mono: true
            });
          }
        }
        ctx.setLineDash([]);

        // 5) 基速分隔虚线与区域水印
        if (c.nBase0 < NMAX && c.nBase0 > 20) {
          const xb = X(c.nBase0);
          ctx.strokeStyle = Viz.alpha(p.text, 0.35);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(xb, PLOT.y);
          ctx.lineTo(xb, PLOT.y + PLOT.h);
          ctx.stroke();
          ctx.setLineDash([]);
          Viz.draw.badge(ctx, xb, PLOT.y + 16, '基速 ' + c.nBase0.toFixed(0) + ' rpm', p.hudBg, {
            align: xb > PLOT.x + PLOT.w * 0.75 ? 'right' : 'center',
            textColor: p.text, border: p.hudBorder, mono: true, fontSize: 10, padX: 6, padY: 2.5, radius: 5
          });
          if (xb - PLOT.x > 85) {
            Viz.text(ctx, '恒转矩区', (PLOT.x + xb) / 2, PLOT.y + PLOT.h - 14, {
              color: Viz.alpha(p.accent, 0.75), size: 11, bold: true, align: 'center'
            });
          }
          if (X(c.nNoLoad0) - xb > 85) {
            Viz.text(ctx, '电压极限区', (xb + X(Math.min(NMAX, c.nNoLoad0))) / 2, PLOT.y + PLOT.h - 14, {
              color: Viz.alpha(p.cyan, 0.78), size: 11, bold: true, align: 'center'
            });
          }
        }

        // 6) id=0 主曲线
        ctx.strokeStyle = p.accent;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        c.pts0.forEach((pt, i) => { i ? ctx.lineTo(X(pt.n), Y(pt.T)) : ctx.moveTo(X(pt.n), Y(pt.T)); });
        ctx.stroke();

        // 7) 弱磁 / IPM MTPA 曲线
        if (c.needOpt) {
          ctx.strokeStyle = p.warn;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([7, 4]);
          ctx.beginPath();
          c.ptsOpt.forEach((pt, i) => { i ? ctx.lineTo(X(pt.n), Y(pt.T)) : ctx.moveTo(X(pt.n), Y(pt.T)); });
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 8) 峰值功率点标注
        const pbN = c.needOpt ? c.pBestNOpt : c.pBestN0;
        const pbT = c.needOpt ? c.pBestTOpt : c.pBestT0;
        const pbW = c.needOpt ? c.pBestOpt : c.pBest0;
        if (pbN > 0) {
          const px = X(pbN), py = Y(pbT);
          ctx.fillStyle = Viz.alpha(p.good, 0.25);
          ctx.beginPath(); ctx.arc(px, py, 8, 0, TAU); ctx.fill();
          ctx.fillStyle = p.good;
          ctx.beginPath(); ctx.arc(px, py, 4, 0, TAU); ctx.fill();
          Viz.draw.badge(ctx, px, Math.max(PLOT.y + 34, py - 18), '峰值 ' + pbW.toFixed(1) + 'W @' + pbN.toFixed(0) + 'rpm', p.good, {
            align: px > PLOT.x + PLOT.w * 0.72 ? 'right' : 'center',
            fontSize: 10.5, mono: true, padX: 7, padY: 2.5
          });
        }

        ctx.restore(); // 结束裁剪

        /* ---- 悬停探针或播放游标 + 实时数值 HUD ---- */
        const probeActive = hover && hover.lx >= PLOT.x && hover.lx <= PLOT.x + PLOT.w &&
                            hover.ly >= PLOT.y && hover.ly <= PLOT.y + PLOT.h;
        const evalN = probeActive
          ? Viz.clamp(((hover.lx - PLOT.x) / PLOT.w) * NMAX, 0, NMAX)
          : scanN;
        const pt0 = sampleAt(c.pts0, evalN);
        const ptO = sampleAt(c.ptsOpt, evalN);
        const showPt = c.needOpt && ptO.T > pt0.T + 1e-4 ? ptO : pt0;
        const cxPos = X(evalN);
        const cyPos = Y(showPt.T);

        if (probeActive) {
          Viz.draw.crosshair(ctx, PLOT, cxPos, hover.ly, {
            palette: p, color: p.accent, pointY: cyPos, horizontal: true
          });
        } else {
          ctx.strokeStyle = Viz.alpha(p.text, 0.35);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(cxPos, PLOT.y); ctx.lineTo(cxPos, PLOT.y + PLOT.h); ctx.stroke();
          ctx.setLineDash([]);
        }

        // 交点亮点
        ctx.fillStyle = p.accent;
        ctx.beginPath(); ctx.arc(cxPos, Y(pt0.T), 4, 0, TAU); ctx.fill();
        if (c.needOpt) {
          ctx.fillStyle = p.warn;
          ctx.beginPath(); ctx.arc(cxPos, Y(ptO.T), 4, 0, TAU); ctx.fill();
        }

        // 悬停或播放时右上/左上自适应 HUD
        if (probeActive || info.playing) {
          const hudW = 198;
          const onRight = cxPos < PLOT.x + PLOT.w * 0.58;
          const hx = onRight ? (PLOT.x + PLOT.w - 10) : (PLOT.x + 10);
          const uPct = Math.min(100, (showPt.u / c.U) * 100);
          const items = [
            { label: '转速 n', value: evalN.toFixed(0), unit: 'rpm', color: p.text },
            { label: '扭矩 T (id=0)', value: pt0.T.toFixed(3), unit: 'N·m', color: p.accent }
          ];
          if (c.needOpt) {
            items.push({ label: c.isIPM ? '最优 T (MTPA/FW)' : '弱磁 T', value: ptO.T.toFixed(3), unit: 'N·m', color: p.warn });
          }
          items.push(
            { label: '输出功率 P', value: showPt.P.toFixed(1), unit: 'W', color: p.good },
            { label: '电流 id / iq', value: showPt.id.toFixed(2) + ' / ' + showPt.iq.toFixed(2), unit: 'A', color: p.cyan },
            { label: '电压利用率', value: uPct.toFixed(0), unit: '%', color: uPct > 98 ? p.warn : p.muted }
          );
          Viz.draw.hud(ctx, hx, PLOT.y + 32, hudW, items, {
            palette: p,
            align: onRight ? 'right' : 'left',
            title: probeActive ? '探针实时工况' : '扫描工况',
            rowHeight: 18,
            fontSize: 11
          });
        }

        if (ro) {
          ro.textContent = '堵转 T=' + (c.isIPM ? c.TstallOpt : c.Tstall0).toFixed(3) + 'N·m  基速≈' +
            (c.nBase0 < NMAX ? c.nBase0.toFixed(0) + 'rpm' : '>' + NMAX) +
            '  T=' + c.temp + '°C  ρ=' + c.rho.toFixed(1) +
            '  峰值功率≈' + pbW.toFixed(1) + 'W  当前 n=' + evalN.toFixed(0) + 'rpm T=' + showPt.T.toFixed(3) + 'N·m';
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

    const presets = addPresetRow(ctrlBox, '工况预设', [
      { label: '4310 SPM 25°C', udc: 24, imax: 1.0, temp: 25, rho: 1.0, fw: true },
      { label: '4310 热态 100°C', udc: 24, imax: 1.0, temp: 100, rho: 1.0, fw: true },
      { label: 'IPM 凸极电机', udc: 24, imax: 1.5, temp: 25, rho: 2.0, fw: true }
    ], (it) => {
      if (udcSl) { udcSl.value = String(it.udc); udcBadge && udcBadge.update(); }
      if (imaxSl) { imaxSl.value = String(it.imax); imaxBadge && imaxBadge.update(); }
      if (fwChk) fwChk.checked = it.fw;
      tempSl.value = String(it.temp); tempCtrl.update();
      rhoSl.value = String(it.rho); rhoCtrl.update();
      compute();
      loop.markDirty();
    });

    [udcSl, imaxSl, tempSl, rhoSl].forEach((el) => {
      if (el) el.addEventListener('input', () => { presets.clearActive(); compute(); loop.markDirty(); });
    });
    if (fwChk) fwChk.addEventListener('change', () => { compute(); loop.markDirty(); });
    compute();
  });

  /* ============================================================
     图 6-4：电时间常数 τ_e = L/R（开环自然 vs 母线压摆率限幅 vs 闭环 PI 强励）
     ============================================================ */
  window.deferLesson('cv-tau', function tauViz() {
    const s = Viz.setup('cv-tau');
    if (!s) return;
    const { cv, ctx, w: W, h: H } = s;

    const rSl = $id('tau-r');
    const lSl = $id('tau-l');
    const ro = $id('tau-readout');
    const ctrlBox = getControlsBox(cv);

    // 放宽滑块下限以完整支持「高速航模低感 0.1Ω/0.05mH」预设，同时保留原 ID
    if (rSl) { rSl.min = '0.1'; rSl.step = '0.05'; }
    if (lSl) { lSl.min = '0.05'; lSl.step = '0.05'; }

    const rBadge = attachValBadge(rSl, (v) => v.toFixed(2) + ' Ω');
    const lBadge = attachValBadge(lSl, (v) => v.toFixed(2) + ' mH');

    const I_REF = 1.0;        // 1 A 阶跃目标
    const U_MAX = uCeil(24);  // 24V 母线 SVPWM 线性相电压峰值 ≈ 13.86 V
    let tFrac = 0.25;         // 光标位置 0..1
    let simCache = null;

    function computeSim() {
      const R = Math.max(0.05, rSl ? +rSl.value : 5.35);
      const L = Math.max(0.02e-3, (lSl ? +lSl.value : 5.3) * 1e-3);
      const tau = L / R;
      const tMax = 6 * tau;
      const N = 300;
      const dtSim = tMax / N;

      // 1) 开环自然响应（小信号阶跃 u = R·I_REF）
      const openArr = [];
      // 2) 母线电压压摆率限幅极限（满电压 u = U_MAX，直到达到 I_REF）
      const slewArr = [];
      // 3) 闭环 PI 强励响应（极点对消 Kp = ω_bw·L, Ki = ω_bw·R, 目标带宽 = 5×开环带宽，带母线限幅与抗饱和）
      const piArr = [];

      const wBw = Math.min(TAU * 2500, 5.0 / tau);
      const Kp = wBw * L;
      const Ki = wBw * R;
      let iPi = 0, uInt = 0;
      let tPi90 = -1, tSlew90 = -1;

      const subSteps = 8;
      const hSub = dtSim / subSteps;

      for (let k = 0; k <= N; k++) {
        const t = k * dtSim;
        const iOpen = I_REF * (1 - Math.exp(-t / tau));
        const iSlewRaw = (U_MAX / R) * (1 - Math.exp(-t / tau));
        const iSlew = Math.min(I_REF, iSlewRaw);
        if (tSlew90 < 0 && iSlew >= 0.9 * I_REF) tSlew90 = t;

        openArr.push(iOpen);
        slewArr.push(iSlew);
        piArr.push(iPi);
        if (tPi90 < 0 && iPi >= 0.9 * I_REF) tPi90 = t;

        // 推进闭环 PI
        for (let m = 0; m < subSteps; m++) {
          const err = I_REF - iPi;
          const uUnsat = Kp * err + uInt;
          const uCmd = Viz.clamp(uUnsat, -U_MAX, U_MAX);
          // 条件积分抗饱和
          if (Math.abs(uUnsat) < U_MAX || err * uUnsat < 0) {
            uInt += Ki * err * hSub;
          }
          iPi += ((uCmd - R * iPi) / L) * hSub;
        }
      }

      simCache = {
        R, L, tau, tMax, N,
        openArr, slewArr, piArr,
        tPi90, tSlew90,
        bwOpen: 1 / (TAU * tau),
        bwPi: wBw / TAU,
        slewRate: U_MAX / L // A/s
      };
    }

    const loop = Viz.createLoop('cv-tau', {
      playBtn: 'btn-tau-play',
      playing: false,
      onFrame: function (dt, info) {
        if (!simCache) computeSim();
        if (info.playing) {
          tFrac += dt * 0.28;
          if (tFrac > 1) tFrac = 0;
        }

        const p = Viz.beginFrame(ctx, W, H, true);
        const c = simCache;
        const rect = { x: 56, y: 40, w: 590, h: 204 };
        const msMax = c.tMax * 1e3;
        const msDigits = msMax < 2 ? 2 : 1;

        Viz.text(ctx, '图 6-3  电时间常数 τ_e = L/R：开环自然响应 vs 压摆率极限 vs 闭环 PI 强励', 16, 16, {
          color: p.text, size: 13, bold: true
        });

        // 示波器主体
        const sc = Viz.draw.scope(ctx, rect, {
          palette: p,
          xMin: 0, xMax: msMax,
          yMin: 0, yMax: 1.18,
          xUnit: ' ms', yUnit: ' A',
          cursor: tFrac,
          grid: { xSteps: 6, ySteps: 4, subDiv: 2, fill: true, xDigits: msDigits, yDigits: 1 },
          refLines: [
            { y: 1.0, color: p.muted, width: 1, dash: [3, 4] },
            { y: 0.632, color: p.warn, width: 1.3, dash: [5, 4], label: '63.2% (t = τ)' }
          ],
          channels: [
            { label: '大信号压摆率限幅', color: p.purple, width: 1.8, dash: [6, 4], data: c.slewArr },
            { label: '闭环 PI 强励', color: p.good, width: 2.4, data: c.piArr },
            { label: '开环自然 (1−e^−t/τ)', color: p.accent, width: 2.4, fill: 0.14, data: c.openArr }
          ]
        });

        // τ 垂直虚线 + 10→90% = 2.2τ 括号
        const xTau = sc.mapX(1 / 6, false);
        const y632 = sc.mapY(0.632);
        ctx.strokeStyle = p.warn;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(xTau, sc.mapY(0));
        ctx.lineTo(xTau, y632);
        ctx.stroke();
        ctx.setLineDash([]);
        Viz.draw.badge(ctx, xTau, rect.y + 14, 'τ=' + (c.tau * 1e3).toFixed(msDigits) + 'ms', p.warn, {
          fontSize: 10, mono: true, padX: 6, padY: 2
        });

        const x10 = sc.mapX(0.10536 / 6, false);
        const x90 = sc.mapX(2.3026 / 6, false);
        const yBr = rect.y + rect.h - 14;
        ctx.strokeStyle = p.muted;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x10, yBr - 4); ctx.lineTo(x10, yBr + 4);
        ctx.moveTo(x10, yBr); ctx.lineTo(x90, yBr);
        ctx.moveTo(x90, yBr - 4); ctx.lineTo(x90, yBr + 4);
        ctx.stroke();
        Viz.text(ctx, '开环 10→90% = 2.2τ = ' + (2.2 * c.tau * 1e3).toFixed(msDigits) + ' ms', (x10 + x90) / 2, yBr - 10, {
          color: p.muted, size: 10.5, mono: true, align: 'center'
        });

        // 右侧玻璃 HUD 面板
        const idx = Math.min(c.N, Math.round(tFrac * c.N));
        const tCurMs = tFrac * msMax;
        Viz.draw.hud(ctx, 662, 40, 204, [
          { label: '时间常数 τ', value: (c.tau * 1e3).toFixed(msDigits), unit: 'ms', color: p.warn },
          { label: '开环带宽 f_0', value: c.bwOpen.toFixed(0), unit: 'Hz', color: p.accent },
          { label: '最大压摆率', value: (c.slewRate / 1000).toFixed(1), unit: 'A/ms', color: p.purple },
          { divider: true },
          { label: '开环 10→90%', value: (2.2 * c.tau * 1e3).toFixed(msDigits), unit: 'ms', color: p.accent },
          { label: 'PI 强励 0→90%', value: c.tPi90 >= 0 ? (c.tPi90 * 1e3).toFixed(msDigits) : '--', unit: 'ms', color: p.good },
          { divider: true },
          { label: '游标时刻 t', value: tCurMs.toFixed(msDigits), unit: 'ms', color: p.muted },
          { label: 'i_开环 / i_PI', value: c.openArr[idx].toFixed(2) + ' / ' + c.piArr[idx].toFixed(2), unit: 'A', color: p.text }
        ], {
          palette: p,
          title: '时间常数与强励提速',
          rowHeight: 19,
          fontSize: 11
        });

        Viz.text(
          ctx,
          '注：24V 母线线性上限 U_max=13.86 V；闭环 PI 通过大电压强励大幅突破自然时间常数 τ，物理极限受 di/dt ≤ U_max/L 约束。',
          rect.x, H - 14,
          { color: p.muted, size: 10.8 }
        );

        if (ro) {
          ro.textContent = 'R=' + c.R.toFixed(2) + 'Ω  L=' + (c.L * 1e3).toFixed(2) + 'mH  →  τ=' +
            (c.tau * 1e3).toFixed(msDigits) + 'ms  开环 2.2τ=' + (2.2 * c.tau * 1e3).toFixed(msDigits) +
            'ms  PI强励 90%≈' + (c.tPi90 >= 0 ? (c.tPi90 * 1e3).toFixed(msDigits) + 'ms' : '--') +
            '  压摆率=' + (c.slewRate / 1000).toFixed(1) + 'A/ms';
        }
      }
    });

    const presets = addPresetRow(ctrlBox, '电机预设', [
      { label: '4310 规格书 5.35Ω', R: 5.35, L: 5.32 },
      { label: '4310 实测含线阻 7.5Ω', R: 7.50, L: 5.32 },
      { label: '高速航模低感 0.1Ω/0.05mH', R: 0.10, L: 0.05 }
    ], (it) => {
      if (rSl) { rSl.value = String(it.R); rBadge && rBadge.update(); }
      if (lSl) { lSl.value = String(it.L); lBadge && lBadge.update(); }
      tFrac = 0.25;
      computeSim();
      loop.markDirty();
    });

    [rSl, lSl].forEach((el) => {
      if (el) el.addEventListener('input', () => {
        presets.clearActive();
        computeSim();
        loop.markDirty();
      });
    });
    computeSim();
  });
})();
