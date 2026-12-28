(function (api) {
  'use strict';
  const { Math2D, VIEWPORT, TABLE_BOUNDS, UI_LAYOUT, traceRoundedRect } = api;

  function fillWoodGrain(c, x, y, w, h, opts = {}) {
    const { vertical = true, baseColors = ['#e3b37a', '#d49d62', '#c58b4e'], seed = 101 } = opts;
    const rng = Math2D.createSeededRandom(seed);

    c.save();
    traceRoundedRect(c, x, y, w, h, 0);
    c.clip();

    const g = vertical ? c.createLinearGradient(x, y, x + w, y) : c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, baseColors[0]);
    g.addColorStop(0.5, baseColors[1]);
    g.addColorStop(1, baseColors[2]);
    c.fillStyle = g;
    c.fillRect(x, y, w, h);

    c.strokeStyle = 'rgba(110, 58, 18, 0.14)';
    c.lineWidth = 1.2;
    const count = vertical ? Math.floor(w / 7) : Math.floor(h / 7);
    for (let i = 0; i < count; i++) {
      const p = vertical ? x + (i / count) * w : y + (i / count) * h;
      const shift = (rng() - 0.5) * 6;
      c.beginPath();
      if (vertical) {
        c.moveTo(p, y);
        c.quadraticCurveTo(p + shift, y + h * 0.5, p, y + h);
      } else {
        c.moveTo(x, p);
        c.quadraticCurveTo(x + w * 0.5, p + shift, x + w, p);
      }
      c.stroke();
    }
    c.restore();
  }

  function createEnvironmentAtlas() {
    let layers = null;

    function buildBeachLayer() {
      const cvs = document.createElement('canvas');
      cvs.width = VIEWPORT.width;
      cvs.height = VIEWPORT.height;
      const bc = cvs.getContext('2d');

      const skyGrad = bc.createLinearGradient(0, 0, 0, 260);
      skyGrad.addColorStop(0, '#1e88e5');
      skyGrad.addColorStop(0.5, '#4fc3f7');
      skyGrad.addColorStop(1, '#e3f9ff');
      bc.fillStyle = skyGrad;
      bc.fillRect(0, 0, VIEWPORT.width, 265);

      // 太陽のハローと遠景の雲で、背景を一色のグラデーションから奥行きのある空へ。
      const sunGlow = bc.createRadialGradient(440, 78, 8, 440, 78, 130);
      sunGlow.addColorStop(0, 'rgba(255, 252, 210, 0.95)');
      sunGlow.addColorStop(0.35, 'rgba(255, 235, 140, 0.34)');
      sunGlow.addColorStop(1, 'rgba(255, 235, 140, 0)');
      bc.fillStyle = sunGlow;
      bc.fillRect(300, 0, 240, 210);

      const drawCloud = (x, y, scale) => {
        bc.save();
        bc.translate(x, y);
        bc.scale(scale, scale);
        [[-42, 8, 22], [-18, -5, 31], [16, -10, 35], [46, 4, 24], [0, 10, 28]].forEach(([px, py, r]) => {
          const cloud = bc.createRadialGradient(px - r * 0.25, py - r * 0.35, 2, px, py, r);
          cloud.addColorStop(0, 'rgba(255,255,255,0.96)');
          cloud.addColorStop(0.72, 'rgba(248,253,255,0.84)');
          cloud.addColorStop(1, 'rgba(205,231,247,0.55)');
          bc.fillStyle = cloud;
          bc.beginPath();
          bc.arc(px, py, r, 0, Math.PI * 2);
          bc.fill();
        });
        bc.restore();
      };
      drawCloud(112, 165, 0.9);
      drawCloud(420, 184, 0.72);

      // 遠くの島を海の手前に置き、画面にレイヤー感を出す。
      [[18, 138, 76, 229], [350, 528, 434, 218]].forEach(([left, right, peakX, peakY]) => {
        const island = bc.createLinearGradient(peakX, peakY, peakX, 255);
        island.addColorStop(0, '#5c9ead');
        island.addColorStop(1, '#8ec9b5');
        bc.fillStyle = island;
        bc.beginPath();
        bc.moveTo(left, 250);
        bc.quadraticCurveTo((left + peakX) * 0.5, peakY + 8, peakX, peakY);
        bc.quadraticCurveTo((peakX + right) * 0.5, peakY + 10, right, 250);
        bc.closePath();
        bc.fill();
      });

      const seaGrad = bc.createLinearGradient(0, 248, 0, 322);
      seaGrad.addColorStop(0, '#01579b');
      seaGrad.addColorStop(0.55, '#00b4cc');
      seaGrad.addColorStop(1, '#a8f5e0');
      bc.fillStyle = seaGrad;
      bc.fillRect(0, 248, VIEWPORT.width, 74);

      const sandGrad = bc.createLinearGradient(0, 312, 0, VIEWPORT.height);
      sandGrad.addColorStop(0, '#d6b27c');
      sandGrad.addColorStop(0.14, '#faeccf');
      sandGrad.addColorStop(1, '#dfbe88');
      bc.fillStyle = sandGrad;
      bc.fillRect(0, 312, VIEWPORT.width, VIEWPORT.height - 312);

      // 砂粒は固定乱数で生成して、フレームごとに変化させない。
      const sandRandom = Math2D.createSeededRandom(777);
      for (let i = 0; i < 120; i++) {
        const x = sandRandom() * VIEWPORT.width;
        const y = 320 + sandRandom() * (VIEWPORT.height - 320);
        const size = 0.5 + sandRandom() * 1.2;
        bc.fillStyle = sandRandom() > 0.5 ? 'rgba(255,252,242,0.42)' : 'rgba(168,122,68,0.2)';
        bc.fillRect(x, y, size, size);
      }

      // パラソル支柱
      fillWoodGrain(bc, 258, 95, 24, 195, { vertical: true, baseColors: ['#7d491e', '#bd7e43', '#5c3312'], seed: 555 });
      return cvs;
    }

    function buildCanopyLayer() {
      const cvs = document.createElement('canvas');
      cvs.width = VIEWPORT.width;
      cvs.height = 175;
      const cc = cvs.getContext('2d');
      const canopyBottom = 144;
      const segments = 9;
      const segW = VIEWPORT.width / segments;

      for (let i = 0; i < segments; i++) {
        const x1 = i * segW;
        const x2 = x1 + segW;
        cc.fillStyle = i % 2 === 0 ? '#fffaf0' : '#e6d3b5';
        cc.beginPath();
        cc.moveTo(VIEWPORT.centerX, -40);
        cc.lineTo(x1, canopyBottom);
        cc.quadraticCurveTo((x1 + x2) * 0.5, canopyBottom + 18, x2, canopyBottom);
        cc.closePath();
        cc.fill();
        cc.strokeStyle = 'rgba(110, 78, 46, 0.28)';
        cc.lineWidth = 1.5;
        cc.stroke();
      }
      return cvs;
    }

    function buildTableLayer() {
      const cvs = document.createElement('canvas');
      cvs.width = VIEWPORT.width;
      cvs.height = VIEWPORT.height;
      const tc = cvs.getContext('2d');
      const pad = TABLE_BOUNDS.framePad;
      const outerL = TABLE_BOUNDS.left - pad;
      const outerR = TABLE_BOUNDS.right + pad;
      const outerT = TABLE_BOUNDS.top - pad;
      const outerB = TABLE_BOUNDS.bottom + pad;
      const outerW = outerR - outerL;
      const outerH = outerB - outerT;

      fillWoodGrain(tc, outerL, outerT, outerW, outerH, { vertical: false, baseColors: ['#cfa06b', '#b58047', '#8f5d2a'], seed: 910 });
      tc.strokeStyle = '#784a1e';
      tc.lineWidth = 3;
      traceRoundedRect(tc, outerL, outerT, outerW, outerH, 18);
      tc.stroke();

      const planks = 6;
      const plankW = (TABLE_BOUNDS.right - TABLE_BOUNDS.left) / planks;
      for (let i = 0; i < planks; i++) {
        const px = TABLE_BOUNDS.left + i * plankW;
        fillWoodGrain(tc, px, TABLE_BOUNDS.top, plankW, TABLE_BOUNDS.bottom - TABLE_BOUNDS.top, {
          vertical: true,
          baseColors: i % 2 === 0 ? ['#ecc392', '#dfb078', '#cf9c62'] : ['#f2cca0', '#e5b880', '#d4a369'],
          seed: 1050 + i * 37,
        });
        if (i > 0) {
          tc.strokeStyle = 'rgba(92, 48, 15, 0.42)';
          tc.lineWidth = 2;
          tc.beginPath();
          tc.moveTo(px, TABLE_BOUNDS.top);
          tc.lineTo(px, TABLE_BOUNDS.bottom);
          tc.stroke();
        }
      }
      return cvs;
    }

    function buildEvolutionBoardLayer() {
      const cvs = document.createElement('canvas');
      cvs.width = VIEWPORT.width;
      cvs.height = 140;
      const ec = cvs.getContext('2d');
      const { x: bx, width: bw, height: bh, y, cacheOffsetY } = UI_LAYOUT.evolutionBoard;
      const localY = y - cacheOffsetY;

      fillWoodGrain(ec, bx, localY, bw, bh, { vertical: false, baseColors: ['#e8be88', '#d4a168', '#b88248'], seed: 1414 });
      ec.strokeStyle = '#784a1e';
      ec.lineWidth = 2.6;
      traceRoundedRect(ec, bx, localY, bw, bh, 14);
      ec.stroke();
      return cvs;
    }

    return Object.freeze({
      buildAll() {
        if (layers) return;
        try {
          layers = Object.freeze({
            beach: buildBeachLayer(),
            canopy: buildCanopyLayer(),
            table: buildTableLayer(),
            evoBoard: buildEvolutionBoardLayer(),
          });
        } catch (_) {
          layers = null;
        }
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
