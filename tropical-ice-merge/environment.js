(function (api) {
  'use strict';
  const { Math2D, VIEWPORT, TABLE_BOUNDS, UI_LAYOUT, traceRoundedRect } = api;

  function fillWoodGrain(c, x, y, w, h, opts = {}) {
    const {
      vertical = true,
      baseColors = ['#e3b37a', '#d49d62', '#c58b4e'],
      grainColor = 'rgba(110, 58, 18, 0.13)',
      highlightColor = 'rgba(255, 240, 215, 0.16)',
      seed = 101,
      knots = 2,
    } = opts;
    const rng = Math2D.createSeededRandom(seed);

    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();

    const g = vertical
      ? c.createLinearGradient(x, y, x + w, y)
      : c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, baseColors[0]);
    g.addColorStop(0.5, baseColors[1]);
    g.addColorStop(1, baseColors[2]);
    c.fillStyle = g;
    c.fillRect(x, y, w, h);

    const lines = vertical ? Math.max(18, Math.floor(w * 0.55)) : Math.max(18, Math.floor(h * 0.55));
    for (let i = 0; i < lines; i++) {
      const t = i / lines;
      const freq = 0.012 + rng() * 0.022;
      const amp = 2.2 + rng() * 5.5;
      const phase = rng() * Math.PI * 2;
      c.strokeStyle = i % 3 === 0 ? highlightColor : grainColor;
      c.lineWidth = 0.7 + rng() * 1.3;
      c.beginPath();
      if (vertical) {
        const bx = x + t * w;
        for (let py = y - 8; py <= y + h + 8; py += 14) {
          const ox = bx + Math.sin(py * freq + phase) * amp;
          if (py === y - 8) c.moveTo(ox, py);
          else c.lineTo(ox, py);
        }
      } else {
        const by = y + t * h;
        for (let px = x - 8; px <= x + w + 8; px += 14) {
          const oy = by + Math.sin(px * freq + phase) * amp;
          if (px === x - 8) c.moveTo(px, oy);
          else c.lineTo(px, oy);
        }
      }
      c.stroke();
    }

    for (let k = 0; k < knots; k++) {
      const kx = x + (0.18 + rng() * 0.64) * w;
      const ky = y + (0.15 + rng() * 0.7) * h;
      const rx = vertical ? 3.5 + rng() * 3.5 : 8 + rng() * 7;
      const ry = vertical ? 9 + rng() * 8 : 3.5 + rng() * 3.5;

      const kg = c.createRadialGradient(kx, ky, 0.5, kx, ky, Math.max(rx, ry));
      kg.addColorStop(0, 'rgba(92, 45, 12, 0.42)');
      kg.addColorStop(0.55, 'rgba(130, 72, 26, 0.18)');
      kg.addColorStop(1, 'rgba(130, 72, 26, 0)');
      c.fillStyle = kg;
      c.beginPath();
      c.ellipse(kx, ky, rx * 1.5, ry * 1.5, 0, 0, Math.PI * 2);
      c.fill();

      c.strokeStyle = 'rgba(105, 54, 16, 0.22)';
      c.lineWidth = 1;
      for (let r = 1; r <= 3; r++) {
        c.beginPath();
        c.ellipse(kx, ky, rx * (0.7 + r * 0.42), ry * (0.7 + r * 0.45), 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
    c.restore();
  }

  function drawPalmFrond(c, ox, oy, angle, length, arch, darkPass = false) {
    c.save();
    c.translate(ox, oy);

    const endX = Math.cos(angle) * length;
    const endY = Math.sin(angle) * length + arch;
    const ctrlX = Math.cos(angle) * length * 0.52;
    const ctrlY = Math.sin(angle) * length * 0.45 - arch * 0.32;

    const steps = 24;
    for (let i = 2; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const pt = Math2D.quadBezierPoint(0, 0, ctrlX, ctrlY, endX, endY, t);
      const tx = 2 * inv * ctrlX + 2 * t * (endX - ctrlX);
      const ty = 2 * inv * ctrlY + 2 * t * (endY - ctrlY);
      const tang = Math.atan2(ty, tx);
      const leafLen = (14 + 32 * Math.sin(t * Math.PI * 0.92)) * (darkPass ? 0.95 : 1);

      [-1, 1].forEach((side) => {
        const la = tang + side * (0.55 + t * 0.35);
        const lx = pt.x + Math.cos(la) * leafLen;
        const ly = pt.y + Math.sin(la) * leafLen + leafLen * 0.34;

        const lg = c.createLinearGradient(pt.x, pt.y, lx, ly);
        if (darkPass) {
          lg.addColorStop(0, '#165b23');
          lg.addColorStop(1, '#267a31');
        } else {
          lg.addColorStop(0, '#2a8c2e');
          lg.addColorStop(0.55, '#5ec43b');
          lg.addColorStop(1, '#8be053');
        }
        c.fillStyle = lg;
        c.beginPath();
        c.moveTo(pt.x, pt.y);
        c.quadraticCurveTo((pt.x + lx) * 0.5 + side * 2.5, (pt.y + ly) * 0.5 - 3.5, lx, ly);
        c.quadraticCurveTo((pt.x + lx) * 0.5 - side * 1.5, (pt.y + ly) * 0.5 + 1.5, pt.x, pt.y);
        c.fill();
      });
    }

    c.strokeStyle = darkPass ? '#1d6124' : '#76cc46';
    c.lineWidth = darkPass ? 3.2 : 2.6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    c.stroke();
    c.restore();
  }

  function createEnvironmentAtlas() {
    const SCALE = 2;
    let layers = null;

    function createScaledCanvas(w, h) {
      const cvs = document.createElement('canvas');
      cvs.width = w * SCALE;
      cvs.height = h * SCALE;
      const context = cvs.getContext('2d');
      context.scale(SCALE, SCALE);
      return { cvs, context };
    }

    function buildBeachLayer() {
      const { cvs, context: bc } = createScaledCanvas(VIEWPORT.width, VIEWPORT.height);

      // 空と太陽ハロー
      const skyGrad = bc.createLinearGradient(0, 0, 0, 260);
      skyGrad.addColorStop(0, '#1e88e5');
      skyGrad.addColorStop(0.45, '#4fc3f7');
      skyGrad.addColorStop(0.82, '#a7e8ff');
      skyGrad.addColorStop(1, '#e3f9ff');
      bc.fillStyle = skyGrad;
      bc.fillRect(0, 0, VIEWPORT.width, 265);

      const sunGlow = bc.createRadialGradient(440, 115, 10, 440, 115, 240);
      sunGlow.addColorStop(0, 'rgba(255, 253, 232, 0.55)');
      sunGlow.addColorStop(0.4, 'rgba(255, 250, 215, 0.18)');
      sunGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      bc.fillStyle = sunGlow;
      bc.fillRect(0, 0, VIEWPORT.width, 265);

      // 夏雲
      const drawCloudCluster = (cx, cy, sc) => {
        bc.save();
        bc.translate(cx, cy);
        bc.scale(sc, sc);
        const puffs = [[-48, 8, 24], [-22, -6, 34], [12, -12, 38], [44, -2, 28], [66, 10, 20], [0, 10, 32]];
        bc.fillStyle = 'rgba(176, 210, 235, 0.65)';
        puffs.forEach(([px, py, pr]) => {
          bc.beginPath();
          bc.arc(px + 2, py + 6, pr, 0, Math.PI * 2);
          bc.fill();
        });
        puffs.forEach(([px, py, pr]) => {
          const cg = bc.createRadialGradient(px - pr * 0.25, py - pr * 0.35, pr * 0.1, px, py, pr);
          cg.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
          cg.addColorStop(0.7, 'rgba(248, 253, 255, 0.88)');
          cg.addColorStop(1, 'rgba(215, 236, 250, 0.72)');
          bc.fillStyle = cg;
          bc.beginPath();
          bc.arc(px, py, pr, 0, Math.PI * 2);
          cFill(bc);
        });
        bc.restore();
      };
      const cFill = (target) => target.fill();
      drawCloudCluster(118, 188, 0.95);
      drawCloudCluster(428, 178, 0.85);
      drawCloudCluster(275, 212, 0.62);

      // 遠景の島
      const drawDistantIsland = (x0, x1, peakX, peakY) => {
        const ig = bc.createLinearGradient(peakX, peakY, peakX, 250);
        ig.addColorStop(0, '#5c9ead');
        ig.addColorStop(0.55, '#6eb09f');
        ig.addColorStop(1, '#8ec9b5');
        bc.fillStyle = ig;
        bc.beginPath();
        bc.moveTo(x0, 249);
        bc.quadraticCurveTo((x0 + peakX) * 0.5, peakY + 6, peakX, peakY);
        bc.quadraticCurveTo((peakX + x1) * 0.5, peakY + 10, x1, 249);
        bc.closePath();
        bc.fill();

        bc.fillStyle = 'rgba(190, 235, 195, 0.25)';
        bc.beginPath();
        bc.moveTo(peakX, peakY);
        bc.quadraticCurveTo((peakX + x1) * 0.5, peakY + 10, x1, 249);
        bc.lineTo(peakX + 6, 249);
        bc.closePath();
        bc.fill();

        bc.strokeStyle = 'rgba(255, 248, 225, 0.65)';
        bc.lineWidth = 1.6;
        bc.beginPath();
        bc.moveTo(x0 + 8, 248.5);
        bc.lineTo(x1 - 6, 248.5);
        bc.stroke();
      };
      drawDistantIsland(348, 522, 432, 221);
      drawDistantIsland(22, 140, 74, 232);

      // サンゴ礁の海
      const seaGrad = bc.createLinearGradient(0, 248, 0, 322);
      seaGrad.addColorStop(0, '#01579b');
      seaGrad.addColorStop(0.22, '#0083b0');
      seaGrad.addColorStop(0.55, '#00b4cc');
      seaGrad.addColorStop(0.82, '#48e5c2');
      seaGrad.addColorStop(1, '#a8f5e0');
      bc.fillStyle = seaGrad;
      bc.fillRect(0, 248, VIEWPORT.width, 74);

      [[95, 268, 75, 5], [390, 264, 90, 6], [240, 278, 110, 5.5], [465, 286, 65, 4.5]].forEach(([rx, ry, rw, rh]) => {
        const rg = bc.createRadialGradient(rx, ry, 2, rx, ry, rw);
        rg.addColorStop(0, 'rgba(3, 83, 128, 0.26)');
        rg.addColorStop(1, 'rgba(3, 83, 128, 0)');
        bc.fillStyle = rg;
        bc.beginPath();
        bc.ellipse(rx, ry, rw, rh, 0, 0, Math.PI * 2);
        bc.fill();
      });

      // 砂浜と砂粒スペックル
      const sandGrad = bc.createLinearGradient(0, 312, 0, VIEWPORT.height);
      sandGrad.addColorStop(0, '#d6b27c');
      sandGrad.addColorStop(0.045, '#ecd09e');
      sandGrad.addColorStop(0.14, '#faeccf');
      sandGrad.addColorStop(0.55, '#f4dcb1');
      sandGrad.addColorStop(1, '#dfbe88');
      bc.fillStyle = sandGrad;
      bc.fillRect(0, 312, VIEWPORT.width, VIEWPORT.height - 312);

      const sandRng = Math2D.createSeededRandom(777);
      for (let i = 0; i < 14; i++) {
        const sy = 345 + i * 44;
        bc.strokeStyle = i % 2 === 0 ? 'rgba(255, 250, 238, 0.35)' : 'rgba(196, 154, 98, 0.16)';
        bc.lineWidth = 8 + (i % 3) * 4;
        bc.beginPath();
        bc.moveTo(-10, sy);
        bc.quadraticCurveTo(160, sy - 10, 330, sy + 6);
        bc.quadraticCurveTo(450, sy + 14, 550, sy - 4);
        bc.stroke();
      }
      for (let i = 0; i < 2400; i++) {
        const sx = sandRng() * VIEWPORT.width;
        const sy = 320 + sandRng() * (VIEWPORT.height - 320);
        const r = 0.5 + sandRng() * 1.1;
        bc.fillStyle = sandRng() > 0.48 ? 'rgba(255, 252, 242, 0.45)' : 'rgba(168, 122, 68, 0.22)';
        bc.fillRect(sx, sy, r, r);
      }

      // ヤシの木影とヒトデ
      [[35, 45, 0.18], [505, 495, -0.18]].forEach(([gx, cx, rot]) => {
        const sh = bc.createRadialGradient(gx, 390, 8, cx, 405, 95);
        sh.addColorStop(0, 'rgba(135, 96, 52, 0.24)');
        sh.addColorStop(1, 'rgba(135, 96, 52, 0)');
        bc.fillStyle = sh;
        bc.beginPath();
        bc.ellipse(cx, 395, 95, 32, rot, 0, Math.PI * 2);
        bc.fill();
      });

      const drawStarfish = (sx, sy, sr, rot) => {
        bc.save();
        bc.translate(sx, sy);
        bc.rotate(rot);
        const traceStar = (ox, oy) => {
          bc.beginPath();
          for (let i = 0; i < 5; i++) {
            const a1 = (i * Math.PI * 2) / 5;
            const a2 = a1 + Math.PI / 5;
            bc.lineTo(Math.cos(a1) * sr + ox, Math.sin(a1) * sr + oy);
            bc.lineTo(Math.cos(a2) * sr * 0.38 + ox, Math.sin(a2) * sr * 0.38 + oy);
          }
          bc.closePath();
        };
        bc.fillStyle = 'rgba(120, 75, 35, 0.22)';
        traceStar(1.5, 2);
        bc.fill();

        const sg = bc.createRadialGradient(-2, -2, 1, 0, 0, sr);
        sg.addColorStop(0, '#ffb499');
        sg.addColorStop(0.6, '#e76f51');
        sg.addColorStop(1, '#b5442a');
        bc.fillStyle = sg;
        traceStar(0, 0);
        bc.fill();
        bc.restore();
      };
      drawStarfish(26, 625, 13, 0.4);
      drawStarfish(516, 715, 11, -0.3);

      // 左右のココヤシ
      const drawPalmTree = (baseX, baseY, topX, topY, flip) => {
        const ctrlX = (baseX + topX) * 0.5 + flip * 22;
        const ctrlY = (baseY + topY) * 0.5 - 6;
        const segs = 28;

        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const p0 = { ...Math2D.quadBezierPoint(baseX, baseY, ctrlX, ctrlY, topX, topY, t0), w: 13.5 - t0 * 5.8 };
          const p1 = { ...Math2D.quadBezierPoint(baseX, baseY, ctrlX, ctrlY, topX, topY, t1), w: 13.5 - t1 * 5.8 };
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;

          const tg = bc.createLinearGradient(p0.x - nx * p0.w, p0.y - ny * p0.w, p0.x + nx * p0.w, p0.y + ny * p0.w);
          tg.addColorStop(0, '#5e3c23');
          tg.addColorStop(0.45, '#9e724d');
          tg.addColorStop(0.78, '#c29770');
          tg.addColorStop(1, '#6e472b');

          bc.fillStyle = tg;
          bc.beginPath();
          bc.moveTo(p0.x - nx * p0.w, p0.y - ny * p0.w);
          bc.lineTo(p0.x + nx * p0.w, p0.y + ny * p0.w);
          bc.lineTo(p1.x + nx * p1.w, p1.y + ny * p1.w);
          bc.lineTo(p1.x - nx * p1.w, p1.y - ny * p1.w);
          bc.closePath();
          bc.fill();

          bc.strokeStyle = 'rgba(62, 36, 18, 0.42)';
          bc.lineWidth = 1.1;
          bc.beginPath();
          bc.moveTo(p1.x - nx * p1.w, p1.y - ny * p1.w);
          bc.quadraticCurveTo((p0.x + p1.x) * 0.5, p1.y + 2, p1.x + nx * p1.w, p1.y + ny * p1.w);
          bc.stroke();
        }

        const backAngles = flip === 1
          ? [-2.55, -1.85, -0.95, 0.28]
          : [Math.PI + 2.55, Math.PI + 1.85, Math.PI + 0.95, Math.PI - 0.28];
        backAngles.forEach((a) => drawPalmFrond(bc, topX, topY, a, 96, 28, true));

        [[-7, 5], [6, 6], [0, 12]].forEach(([cx, cy]) => {
          const cg = bc.createRadialGradient(topX + cx - 2, topY + cy - 2, 1, topX + cx, topY + cy, 8);
          cg.addColorStop(0, '#9c6631');
          cg.addColorStop(0.6, '#633712');
          cg.addColorStop(1, '#361b05');
          bc.fillStyle = cg;
          bc.beginPath();
          bc.arc(topX + cx, topY + cy, 7.5, 0, Math.PI * 2);
          bc.fill();
        });

        const frontAngles = flip === 1
          ? [-2.85, -2.18, -1.4, -0.55, 0.08]
          : [Math.PI + 2.85, Math.PI + 2.18, Math.PI + 1.4, Math.PI + 0.55, Math.PI - 0.08];
        frontAngles.forEach((a, idx) => drawPalmFrond(bc, topX, topY, a, idx === 3 ? 112 : 102, 32, false));
      };
      drawPalmTree(10, 388, 56, 174, 1);
      drawPalmTree(530, 388, 486, 172, -1);

      // ビーチデッキチェア
      const drawBeachChair = (x, y, stripeCol, darkStripeCol, tilt, seed) => {
        bc.save();
        bc.translate(x, y);
        bc.rotate(tilt);

        bc.fillStyle = 'rgba(95, 62, 25, 0.24)';
        traceRoundedRect(bc, -39, -52, 84, 120, 12);
        bc.fill();

        fillWoodGrain(bc, -40, -58, 80, 116, {
          vertical: true,
          baseColors: ['#c98a50', '#b3743c', '#965c29'],
          seed,
          knots: 1,
        });
        bc.lineWidth = 2;
        bc.strokeStyle = '#6e4019';
        traceRoundedRect(bc, -40, -58, 80, 116, 8);
        bc.stroke();

        bc.save();
        traceRoundedRect(bc, -31, -47, 62, 94, 4);
        bc.clip();
        bc.fillStyle = '#fbf6ec';
        bc.fillRect(-31, -47, 62, 94);

        for (let sx = -29; sx < 31; sx += 15) {
          const sg = bc.createLinearGradient(sx, 0, sx + 8, 0);
          sg.addColorStop(0, stripeCol);
          sg.addColorStop(1, darkStripeCol);
          bc.fillStyle = sg;
          bc.fillRect(sx, -47, 8, 94);
        }

        bc.strokeStyle = 'rgba(120, 95, 70, 0.08)';
        bc.lineWidth = 1;
        for (let wy = -46; wy < 47; wy += 3) {
          bc.beginPath();
          bc.moveTo(-31, wy);
          bc.lineTo(31, wy);
          bc.stroke();
        }

        const sagGrad = bc.createLinearGradient(0, -47, 0, 47);
        sagGrad.addColorStop(0, 'rgba(70, 40, 15, 0.25)');
        sagGrad.addColorStop(0.22, 'rgba(255, 255, 255, 0.12)');
        sagGrad.addColorStop(0.75, 'rgba(60, 35, 10, 0.14)');
        sagGrad.addColorStop(1, 'rgba(50, 28, 8, 0.28)');
        bc.fillStyle = sagGrad;
        bc.fillRect(-31, -47, 62, 94);
        bc.restore();

        [-51, 45].forEach((by) => {
          const bg = bc.createLinearGradient(0, by, 0, by + 7);
          bg.addColorStop(0, '#dba26a');
          bg.addColorStop(1, '#99602d');
          bc.fillStyle = bg;
          traceRoundedRect(bc, -38, by, 76, 7, 3);
          bc.fill();
          bc.fillStyle = '#f3d078';
          bc.beginPath();
          bc.arc(-33, by + 3.5, 1.8, 0, Math.PI * 2);
          bc.arc(33, by + 3.5, 1.8, 0, Math.PI * 2);
          bc.fill();
        });
        bc.restore();
      };
      drawBeachChair(16, 456, '#e26246', '#c2462d', -0.24, 201);
      drawBeachChair(524, 456, '#3b97d3', '#2374ab', 0.24, 302);

      // 中央パラソル支柱
      fillWoodGrain(bc, 258, 95, 24, 195, {
        vertical: true,
        baseColors: ['#7d491e', '#bd7e43', '#5c3312'],
        seed: 555,
        knots: 1,
      });
      const poleCyl = bc.createLinearGradient(258, 0, 282, 0);
      poleCyl.addColorStop(0, 'rgba(35, 16, 4, 0.45)');
      poleCyl.addColorStop(0.32, 'rgba(255, 232, 198, 0.28)');
      poleCyl.addColorStop(0.65, 'rgba(180, 115, 58, 0.05)');
      poleCyl.addColorStop(1, 'rgba(28, 12, 2, 0.55)');
      bc.fillStyle = poleCyl;
      bc.fillRect(258, 95, 24, 195);

      const brassG = bc.createLinearGradient(257, 0, 283, 0);
      brassG.addColorStop(0, '#8c6216');
      brassG.addColorStop(0.4, '#ffe699');
      brassG.addColorStop(0.7, '#d4a137');
      brassG.addColorStop(1, '#6e4b0c');
      bc.fillStyle = brassG;
      traceRoundedRect(bc, 257, 152, 26, 8, 2);
      bc.fill();

      return cvs;
    }

    function buildCanopyLayer() {
      const { cvs, context: cc } = createScaledCanvas(VIEWPORT.width, 175);
      const canopyBottom = 144;
      const segments = 9;
      const segW = VIEWPORT.width / segments;

      const traceScallopEdge = (yOffset = 0) => {
        for (let i = 0; i < segments; i++) {
          const x1 = i * segW;
          const x2 = x1 + segW;
          if (i === 0) cc.moveTo(x1, canopyBottom + yOffset);
          cc.quadraticCurveTo((x1 + x2) * 0.5, canopyBottom + 18 + yOffset, x2, canopyBottom + yOffset);
        }
      };

      cc.save();
      cc.shadowColor = 'rgba(40, 25, 10, 0.32)';
      cc.shadowBlur = 14;
      cc.shadowOffsetY = 6;
      cc.fillStyle = 'rgba(80, 55, 30, 0.2)';
      cc.beginPath();
      cc.moveTo(0, 0);
      cc.lineTo(0, canopyBottom);
      traceScallopEdge(0);
      cc.lineTo(VIEWPORT.width, 0);
      cc.closePath();
      cc.fill();
      cc.restore();

      for (let i = 0; i < segments; i++) {
        const x1 = i * segW;
        const x2 = x1 + segW;
        const isLight = i % 2 === 0;

        cc.save();
        cc.beginPath();
        cc.moveTo(VIEWPORT.centerX, -55);
        cc.lineTo(x1, canopyBottom);
        cc.quadraticCurveTo((x1 + x2) * 0.5, canopyBottom + 18, x2, canopyBottom);
        cc.closePath();
        cc.clip();

        const pg = cc.createLinearGradient(x1, 0, x2, canopyBottom);
        if (isLight) {
          pg.addColorStop(0, '#fffcf5');
          pg.addColorStop(0.55, '#f6ede0');
          pg.addColorStop(1, '#e5d6c1');
        } else {
          pg.addColorStop(0, '#ead8bf');
          pg.addColorStop(0.55, '#dac4a6');
          pg.addColorStop(1, '#c3aa89');
        }
        cc.fillStyle = pg;
        cc.fillRect(x1 - 4, -55, segW + 8, canopyBottom + 85);

        const midG = cc.createLinearGradient(x1, 0, x2, 0);
        midG.addColorStop(0, 'rgba(90, 62, 35, 0.14)');
        midG.addColorStop(0.45, 'rgba(255, 255, 255, 0.22)');
        midG.addColorStop(1, 'rgba(75, 50, 26, 0.18)');
        cc.fillStyle = midG;
        cc.fillRect(x1, 0, segW, canopyBottom + 25);

        cc.strokeStyle = 'rgba(120, 90, 58, 0.06)';
        cc.lineWidth = 1;
        for (let wy = 4; wy < canopyBottom + 20; wy += 4) {
          cc.beginPath();
          cc.moveTo(x1, wy);
          cc.lineTo(x2, wy);
          cc.stroke();
        }
        cc.restore();

        if (i > 0) {
          cc.strokeStyle = 'rgba(110, 78, 46, 0.35)';
          cc.lineWidth = 1.8;
          cc.beginPath();
          cc.moveTo(VIEWPORT.centerX, -55);
          cc.lineTo(x1, canopyBottom);
          cc.stroke();

          cc.strokeStyle = 'rgba(255, 252, 244, 0.5)';
          cc.lineWidth = 1;
          cc.beginPath();
          cc.moveTo(VIEWPORT.centerX, -55);
          cc.lineTo(x1 + 1.5, canopyBottom);
          cc.stroke();
        }
      }

      cc.strokeStyle = '#c8b092';
      cc.lineWidth = 4.2;
      cc.beginPath();
      traceScallopEdge(0);
      cc.stroke();

      cc.strokeStyle = 'rgba(255, 252, 245, 0.78)';
      cc.lineWidth = 1.5;
      cc.setLineDash([5, 4]);
      cc.beginPath();
      traceScallopEdge(-4);
      cc.stroke();
      cc.setLineDash([]);

      return cvs;
    }

    function buildTableLayer() {
      const { cvs, context: tc } = createScaledCanvas(VIEWPORT.width, VIEWPORT.height);
      const pad = TABLE_BOUNDS.framePad;
      const outerL = TABLE_BOUNDS.left - pad;
      const outerR = TABLE_BOUNDS.right + pad;
      const outerT = TABLE_BOUNDS.top - pad;
      const outerB = TABLE_BOUNDS.bottom + pad;
      const outerW = outerR - outerL;
      const outerH = outerB - outerT;
      const innerW = TABLE_BOUNDS.right - TABLE_BOUNDS.left;
      const innerH = TABLE_BOUNDS.bottom - TABLE_BOUNDS.top;

      const tblShadow = tc.createRadialGradient(VIEWPORT.centerX, outerB + 45, 40, VIEWPORT.centerX, outerB + 45, 265);
      tblShadow.addColorStop(0, 'rgba(68, 38, 12, 0.42)');
      tblShadow.addColorStop(0.7, 'rgba(85, 48, 16, 0.2)');
      tblShadow.addColorStop(1, 'rgba(85, 48, 16, 0)');
      tc.fillStyle = tblShadow;
      tc.fillRect(10, outerB - 10, 520, 150);

      [[outerL + 18, 38, 801], [outerR - 56, 38, 802]].forEach(([lx, lw, s]) => {
        tc.save();
        traceRoundedRect(tc, lx, outerB - 8, lw, 132, 8);
        tc.clip();
        fillWoodGrain(tc, lx, outerB - 8, lw, 132, {
          vertical: true,
          baseColors: ['#70421c', '#9c6232', '#5e3514'],
          seed: s,
          knots: 1,
        });
        const legSh = tc.createLinearGradient(0, outerB + 14, 0, outerB + 48);
        legSh.addColorStop(0, 'rgba(25, 10, 0, 0.55)');
        legSh.addColorStop(1, 'rgba(25, 10, 0, 0)');
        tc.fillStyle = legSh;
        tc.fillRect(lx, outerB + 14, lw, 38);
        tc.restore();
      });

      tc.save();
      traceRoundedRect(tc, outerL + 3, outerB - 10, outerW - 6, 38, 12);
      tc.clip();
      fillWoodGrain(tc, outerL + 3, outerB - 10, outerW - 6, 38, {
        vertical: false,
        baseColors: ['#c2874e', '#a36a35', '#78491e'],
        seed: 805,
        knots: 2,
      });
      tc.restore();
      tc.strokeStyle = '#633a16';
      tc.lineWidth = 2;
      traceRoundedRect(tc, outerL + 3, outerB - 10, outerW - 6, 38, 12);
      tc.stroke();

      tc.fillStyle = 'rgba(52, 26, 8, 0.28)';
      traceRoundedRect(tc, outerL - 4, outerT + 8, outerW + 8, outerH + 10, 20);
      tc.fill();

      tc.save();
      traceRoundedRect(tc, outerL, outerT, outerW, outerH, 18);
      tc.clip();

      fillWoodGrain(tc, outerL, outerT, outerW, pad + 4, {
        vertical: false,
        baseColors: ['#f0cb9b', '#dfb079', '#c9965b'],
        seed: 910,
        knots: 1,
      });
      fillWoodGrain(tc, outerL, TABLE_BOUNDS.bottom - 4, outerW, pad + 4, {
        vertical: false,
        baseColors: ['#e6bc88', '#d19e66', '#b58047'],
        seed: 911,
        knots: 1,
      });

      tc.save();
      tc.beginPath();
      tc.moveTo(outerL, outerT);
      tc.lineTo(TABLE_BOUNDS.left, TABLE_BOUNDS.top);
      tc.lineTo(TABLE_BOUNDS.left, TABLE_BOUNDS.bottom);
      tc.lineTo(outerL, outerB);
      tc.closePath();
      tc.clip();
      fillWoodGrain(tc, outerL, outerT, pad + 4, outerH, {
        vertical: true,
        baseColors: ['#ecc594', '#d8a66e', '#c28d53'],
        seed: 912,
        knots: 2,
      });
      tc.restore();

      tc.save();
      tc.beginPath();
      tc.moveTo(outerR, outerT);
      tc.lineTo(TABLE_BOUNDS.right, TABLE_BOUNDS.top);
      tc.lineTo(TABLE_BOUNDS.right, TABLE_BOUNDS.bottom);
      tc.lineTo(outerR, outerB);
      tc.closePath();
      tc.clip();
      fillWoodGrain(tc, TABLE_BOUNDS.right - 4, outerT, pad + 4, outerH, {
        vertical: true,
        baseColors: ['#e8bf8c', '#d19e65', '#b88349'],
        seed: 913,
        knots: 2,
      });
      tc.restore();

      tc.strokeStyle = 'rgba(105, 58, 20, 0.42)';
      tc.lineWidth = 1.5;
      [
        [outerL, outerT, TABLE_BOUNDS.left, TABLE_BOUNDS.top],
        [outerR, outerT, TABLE_BOUNDS.right, TABLE_BOUNDS.top],
        [outerL, outerB, TABLE_BOUNDS.left, TABLE_BOUNDS.bottom],
        [outerR, outerB, TABLE_BOUNDS.right, TABLE_BOUNDS.bottom],
      ].forEach(([x1, y1, x2, y2]) => {
        tc.beginPath();
        tc.moveTo(x1, y1);
        tc.lineTo(x2, y2);
        tc.stroke();
      });

      tc.strokeStyle = 'rgba(255, 246, 228, 0.65)';
      tc.lineWidth = 3;
      traceRoundedRect(tc, outerL + 1.5, outerT + 1.5, outerW - 3, outerH - 3, 17);
      tc.stroke();
      tc.restore();

      tc.lineWidth = 2.6;
      tc.strokeStyle = '#855324';
      traceRoundedRect(tc, outerL, outerT, outerW, outerH, 18);
      tc.stroke();

      // 6枚の無垢材プランク天板
      tc.save();
      traceRoundedRect(tc, TABLE_BOUNDS.left, TABLE_BOUNDS.top, innerW, innerH, 9);
      tc.clip();

      const planks = 6;
      const plankW = innerW / planks;
      const plankPalettes = [
        ['#e9bf8a', '#dfa268', '#ebbf88'],
        ['#f0c999', '#e5b67e', '#ecc18d'],
        ['#e6ba84', '#dbab72', '#e4b882'],
        ['#eec696', '#e3b37b', '#ebc08b'],
        ['#e7bc86', '#dcac74', '#e5b983'],
        ['#efc796', '#e2b27a', '#eac08d'],
      ];

      for (let i = 0; i < planks; i++) {
        const px = TABLE_BOUNDS.left + i * plankW;
        fillWoodGrain(tc, px, TABLE_BOUNDS.top, plankW + 0.5, innerH, {
          vertical: true,
          baseColors: plankPalettes[i % plankPalettes.length],
          seed: 1050 + i * 37,
          knots: i % 2 === 0 ? 2 : 1,
        });

        const sheen = tc.createLinearGradient(px, 0, px + plankW, 0);
        sheen.addColorStop(0, 'rgba(95, 52, 16, 0.08)');
        sheen.addColorStop(0.2, 'rgba(255, 245, 225, 0.12)');
        sheen.addColorStop(0.85, 'rgba(255, 240, 215, 0.04)');
        sheen.addColorStop(1, 'rgba(85, 45, 12, 0.12)');
        tc.fillStyle = sheen;
        tc.fillRect(px, TABLE_BOUNDS.top, plankW, innerH);

        if (i > 0) {
          tc.strokeStyle = 'rgba(92, 48, 15, 0.45)';
          tc.lineWidth = 2.0;
          tc.beginPath();
          tc.moveTo(px, TABLE_BOUNDS.top);
          tc.lineTo(px, TABLE_BOUNDS.bottom);
          tc.stroke();

          tc.strokeStyle = 'rgba(255, 242, 220, 0.42)';
          tc.lineWidth = 1.2;
          tc.beginPath();
          tc.moveTo(px + 1.8, TABLE_BOUNDS.top);
          tc.lineTo(px + 1.8, TABLE_BOUNDS.bottom);
          tc.stroke();
        }
      }

      const tableLight = tc.createLinearGradient(0, TABLE_BOUNDS.top, 0, TABLE_BOUNDS.bottom);
      tableLight.addColorStop(0, 'rgba(75, 40, 12, 0.18)');
      tableLight.addColorStop(0.28, 'rgba(255, 245, 220, 0.06)');
      tableLight.addColorStop(0.75, 'rgba(255, 248, 232, 0.12)');
      tableLight.addColorStop(1, 'rgba(110, 62, 20, 0.08)');
      tc.fillStyle = tableLight;
      tc.fillRect(TABLE_BOUNDS.left, TABLE_BOUNDS.top, innerW, innerH);

      const topInSh = tc.createLinearGradient(0, TABLE_BOUNDS.top, 0, TABLE_BOUNDS.top + 16);
      topInSh.addColorStop(0, 'rgba(62, 30, 6, 0.38)');
      topInSh.addColorStop(1, 'rgba(62, 30, 6, 0)');
      tc.fillStyle = topInSh;
      tc.fillRect(TABLE_BOUNDS.left, TABLE_BOUNDS.top, innerW, 16);

      const leftInSh = tc.createLinearGradient(TABLE_BOUNDS.left, 0, TABLE_BOUNDS.left + 12, 0);
      leftInSh.addColorStop(0, 'rgba(62, 30, 6, 0.26)');
      leftInSh.addColorStop(1, 'rgba(62, 30, 6, 0)');
      tc.fillStyle = leftInSh;
      tc.fillRect(TABLE_BOUNDS.left, TABLE_BOUNDS.top, 12, innerH);

      const rightInSh = tc.createLinearGradient(TABLE_BOUNDS.right - 12, 0, TABLE_BOUNDS.right, 0);
      rightInSh.addColorStop(0, 'rgba(62, 30, 6, 0)');
      rightInSh.addColorStop(1, 'rgba(62, 30, 6, 0.26)');
      tc.fillStyle = rightInSh;
      tc.fillRect(TABLE_BOUNDS.right - 12, TABLE_BOUNDS.top, 12, innerH);

      tc.strokeStyle = 'rgba(95, 52, 18, 0.5)';
      tc.lineWidth = 2;
      traceRoundedRect(tc, TABLE_BOUNDS.left, TABLE_BOUNDS.top, innerW, innerH, 9);
      tc.stroke();
      tc.restore();

      return cvs;
    }

    function buildEvolutionBoardLayer() {
      const { cvs, context: ec } = createScaledCanvas(VIEWPORT.width, 140);
      const { x: bx, width: bw, height: bh, y, cacheOffsetY } = UI_LAYOUT.evolutionBoard;
      const localY = y - cacheOffsetY;

      ec.fillStyle = 'rgba(42, 20, 4, 0.38)';
      traceRoundedRect(ec, bx - 1, localY + 6, bw + 2, bh + 2, 14);
      ec.fill();

      ec.save();
      traceRoundedRect(ec, bx, localY, bw, bh, 14);
      ec.clip();
      fillWoodGrain(ec, bx, localY, bw, bh, {
        vertical: false,
        baseColors: ['#e8be88', '#d4a168', '#b88248'],
        seed: 1414,
        knots: 2,
      });
      ec.strokeStyle = 'rgba(255, 244, 222, 0.55)';
      ec.lineWidth = 3;
      traceRoundedRect(ec, bx + 1.5, localY + 1.5, bw - 3, bh - 3, 13);
      ec.stroke();
      ec.restore();

      ec.strokeStyle = '#784a1e';
      ec.lineWidth = 2.6;
      traceRoundedRect(ec, bx, localY, bw, bh, 14);
      ec.stroke();

      [bx + 36, bx + bw - 36].forEach((rx) => {
        const rg = ec.createRadialGradient(rx - 1.5, localY + 5.5, 1, rx, localY + 7, 7);
        rg.addColorStop(0, '#fff2b2');
        rg.addColorStop(0.6, '#c9932c');
        rg.addColorStop(1, '#664308');
        ec.fillStyle = rg;
        ec.beginPath();
        ec.arc(rx, localY + 7, 6.8, 0, Math.PI * 2);
        ec.fill();

        ec.fillStyle = '#4a2c11';
        ec.beginPath();
        ec.arc(rx, localY + 7, 3.6, 0, Math.PI * 2);
        ec.fill();

        for (let seg = 0; seg < 6; seg++) {
          const ry = localY - 20 + seg * 4.5;
          ec.fillStyle = seg % 2 === 0 ? '#e3ba86' : '#c7975e';
          ec.strokeStyle = '#7d5226';
          ec.lineWidth = 1.1;
          ec.beginPath();
          ec.ellipse(rx, ry, 3.4, 2.6, 0.45, 0, Math.PI * 2);
          ec.fill();
          ec.stroke();
        }
      });

      return cvs;
    }

    return Object.freeze({
      buildAll() {
        if (layers) return;
        layers = Object.freeze({
          beach: buildBeachLayer(),
          canopy: buildCanopyLayer(),
          table: buildTableLayer(),
          evoBoard: buildEvolutionBoardLayer(),
        });
      },
      getLayers() {
        if (!layers) this.buildAll();
        return layers;
      },
    });
  }

  // ==========================================

  api.createEnvironmentAtlas = createEnvironmentAtlas;
})(window.TropicalIceMerge);
