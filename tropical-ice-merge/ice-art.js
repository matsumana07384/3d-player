(function (api) {
  'use strict';
  const { Math2D, traceRoundedRect } = api;

  // 4. アセット生成層：アイス10段階＆リアル背景アトラス（SRP & OCP）
  // ==========================================
  const SPRITE_BASE_RADIUS = 100;
  const SPRITE_CANVAS_SIZE = 380;
  const SPRITE_CENTER_OFFSET_Y = 24;

  // 3Dプロシージャル質感用の高速タイルノイズLUT（起動時に1回だけ生成）
  const ProceduralNoise2D = (() => {
    const SIZE = 256;
    const MASK = SIZE - 1;
    const rng = Math2D.createSeededRandom(20261229);
    const table = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < table.length; i++) {
      table[i] = rng();
    }

    function sample(x, y) {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = x - xi;
      const yf = y - yi;
      const u = xf * xf * (3 - 2 * xf);
      const v = yf * yf * (3 - 2 * yf);

      const x0 = xi & MASK;
      const x1 = (xi + 1) & MASK;
      const y0 = (yi & MASK) * SIZE;
      const y1 = ((yi + 1) & MASK) * SIZE;

      const a = table[y0 + x0];
      const b = table[y0 + x1];
      const c = table[y1 + x0];
      const d = table[y1 + x1];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }

    function fbm(x, y) {
      return (
        sample(x, y) * 0.57 +
        sample(x * 2.13 + 11.7, y * 2.13 + 5.3) * 0.29 +
        sample(x * 4.37 + 23.1, y * 4.37 + 17.9) * 0.14
      );
    }

    return Object.freeze({ sample, fbm });
  })();

  // 3Dピクセルシェーダー用ユーティリティ（純粋Query＋共有スクラッチ転写Command）
  const ShaderSurface = (() => {
    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = SPRITE_CANVAS_SIZE;
    scratchCanvas.height = SPRITE_CANVAS_SIZE;
    const scratchCtx = scratchCanvas.getContext('2d');

    function hexToRgb(hex) {
      const clean = hex.replace('#', '');
      const num = parseInt(clean, 16);
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }

    function lerpChannel(a, b, t) {
      return a + (b - a) * t;
    }

    // 3点スタジオ照明＋サブサーフェススキャタリング（SSS）＋スペキュラ計算
    function shadeCreamyLitRgb(nx, ny, nz, palette, ao, specPower, specStrength, rimStrength) {
      const invLen = 1 / (Math.hypot(nx, ny, nz) || 1);
      const ux = nx * invLen;
      const uy = ny * invLen;
      const uz = nz * invLen;

      // 左上メインキーライト + 右下ウォームバウンス + 背面リムライト
      const ndotl = ux * -0.46 + uy * -0.58 + uz * 0.67;
      const wrapDiffuse = Math2D.clamp((ndotl + 0.46) / 1.46, 0, 1);
      const fillBounce = Math.max(0, ux * 0.55 + uy * 0.38 + uz * 0.74) * 0.15;
      const tone = Math2D.clamp(wrapDiffuse * (0.34 + 0.66 * ao) + fillBounce * ao, 0, 1);

      let r;
      let g;
      let b;
      if (tone < 0.36) {
        const k = tone / 0.36;
        r = lerpChannel(palette.deep[0], palette.mid[0], k);
        g = lerpChannel(palette.deep[1], palette.mid[1], k);
        b = lerpChannel(palette.deep[2], palette.mid[2], k);
      } else if (tone < 0.76) {
        const k = (tone - 0.36) / 0.40;
        r = lerpChannel(palette.mid[0], palette.main[0], k);
        g = lerpChannel(palette.mid[1], palette.main[1], k);
        b = lerpChannel(palette.mid[2], palette.main[2], k);
      } else {
        const k = (tone - 0.76) / 0.24;
        r = lerpChannel(palette.main[0], palette.hi[0], k);
        g = lerpChannel(palette.main[1], palette.hi[1], k);
        b = lerpChannel(palette.main[2], palette.hi[2], k);
      }

      // ハーフベクトルによる艶ハイライト
      const ndoth = Math.max(0, ux * -0.252 + uy * -0.318 + uz * 0.914);
      const spec = Math.pow(ndoth, specPower) * specStrength * Math2D.clamp(ao * 1.1, 0.22, 1);
      const broadSheen = Math.pow(ndoth, Math.max(6, specPower * 0.28)) * (specStrength * 0.18) * ao;

      // 輪郭の瑞々しいリムライト
      const rim = Math.pow(1 - Math.max(0, uz), 2.35) * rimStrength * (0.45 + 0.55 * Math.max(0, ux * 0.55 - uy * 0.55));

      const specAdd = (spec + broadSheen) * 255;
      return [
        Math2D.clamp(r + (255 - r) * rim * 0.58 + specAdd, 0, 255),
        Math2D.clamp(g + (255 - g) * rim * 0.58 + specAdd, 0, 255),
        Math2D.clamp(b + (255 - b) * rim * 0.58 + specAdd, 0, 255),
      ];
    }

    function buildPalette(hiHex, mainHex, midHex, deepHex) {
      return {
        hi: hexToRgb(hiHex),
        main: hexToRgb(mainHex),
        mid: hexToRgb(midHex),
        deep: hexToRgb(deepHex),
      };
    }

    function renderPatch(targetCtx, centerX, centerY, width, height, shadePixelFn) {
      const w = Math.max(2, Math.min(SPRITE_CANVAS_SIZE, Math.ceil(width)));
      const h = Math.max(2, Math.min(SPRITE_CANVAS_SIZE, Math.ceil(height)));
      const imgData = scratchCtx.createImageData(w, h);
      const data = imgData.data;
      const halfW = w * 0.5;
      const halfH = h * 0.5;
      const pixelOut = [0, 0, 0, 0];

      for (let py = 0; py < h; py++) {
        const v = (py + 0.5 - halfH) / halfH;
        for (let px = 0; px < w; px++) {
          const u = (px + 0.5 - halfW) / halfW;
          const alpha = shadePixelFn(u, v, pixelOut);
          if (alpha > 0.002) {
            const idx = (py * w + px) * 4;
            data[idx] = pixelOut[0];
            data[idx + 1] = pixelOut[1];
            data[idx + 2] = pixelOut[2];
            data[idx + 3] = Math.round(Math2D.clamp(alpha, 0, 1) * 255);
          }
        }
      }

      scratchCtx.clearRect(0, 0, w, h);
      scratchCtx.putImageData(imgData, 0, 0);
      targetCtx.drawImage(scratchCanvas, 0, 0, w, h, centerX - halfW, centerY - halfH, w, h);
    }

    return Object.freeze({ hexToRgb, lerpChannel, shadeCreamyLitRgb, buildPalette, renderPatch });
  })();

  const IceArtKit = Object.freeze({
    // 1. 気泡・ディッシャーの削り筋・裾クラムまで再現したリアル3Dアイス球
    scoop(c, sx, sy, sr, hiCol, mainCol, midCol, deepCol, seedOffset = 0) {
      c.save();
      c.fillStyle = 'rgba(38, 14, 4, 0.28)';
      c.beginPath();
      c.ellipse(sx + sr * 0.04, sy + sr * 0.74, sr * 0.98, sr * 0.38, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();

      const palette = ShaderSurface.buildPalette(hiCol, mainCol, midCol, deepCol);
      const patchSize = sr * 2.34;

      function sampleScoopRelief(x, y, z) {
        const sxCoord = x + seedOffset * 3.7;
        const syCoord = y + seedOffset * 2.3;
        // ディッシャーで削り出した横方向の繊細な結晶スジ
        const latWave = y * 8.5 + Math.sin(x * 3.1 + seedOffset) * 0.48 + ProceduralNoise2D.fbm(sxCoord * 2.8, syCoord * 2.8) * 1.35;
        const striations = Math.sin(latWave * Math.PI) * 0.16;
        // 表面の細かな凹凸クラム
        const crumb = ProceduralNoise2D.fbm(sxCoord * 9.2 + z * 2.5, syCoord * 10.5 - z * 2.1);
        // リアルなアイスの微細気泡（ポア）
        const poreVal = ProceduralNoise2D.sample(sxCoord * 23.0 + z * 9.0, syCoord * 25.0 - z * 7.0);
        const poreVal2 = ProceduralNoise2D.sample(sxCoord * 14.5 - z * 5.0 + 9.2, syCoord * 16.0 + z * 6.0);
        let pores = 0;
        if (poreVal < 0.35) {
          pores -= Math.pow((0.35 - poreVal) / 0.35, 1.55) * 0.52;
        }
        if (poreVal2 < 0.26) {
          pores -= Math.pow((0.26 - poreVal2) / 0.26, 1.5) * 0.36;
        }
        return {
          h: striations + crumb * 0.42 + pores,
          pores,
          crumb,
        };
      }

      ShaderSurface.renderPatch(c, sx, sy + sr * 0.04, patchSize, patchSize, (u, v, out) => {
        const nx0 = u * 1.15;
        const ny0 = v * 1.15;

        // アイスの裾に溜まるふわっとしたクラムスカート形状
        const skirtZone = Math2D.clamp((ny0 - 0.16) / 0.78, 0, 1);
        const skirtNoise = ProceduralNoise2D.fbm(nx0 * 4.2 + seedOffset * 5.1 + 4.0, ny0 * 4.2 + 2.0);
        const lobeWave = Math.cos(nx0 * 5.4 + seedOffset) * 0.045 * skirtZone;
        const collarBulge = Math.sin(skirtZone * Math.PI) * (0.11 + skirtNoise * 0.11) + lobeWave;
        const microEdge = (ProceduralNoise2D.fbm(nx0 * 8.5 + seedOffset, ny0 * 8.5) - 0.5) * 0.065;

        const rx = 1.0 + collarBulge + microEdge;
        const ry = 0.96 + microEdge * 0.8;
        const bottomCut = ny0 > 0.84 ? (ny0 - 0.84) * 2.4 : 0;
        const dist = Math.hypot(nx0 / rx, (ny0 + bottomCut) / ry);

        const alpha = Math2D.clamp((1.0 - dist) * 24.0, 0, 1);
        if (alpha <= 0) return 0;

        const clampedR2 = Math.min(0.97, (nx0 * nx0) / (rx * rx) + (ny0 * ny0) / (ry * ry));
        const nz0 = Math.sqrt(Math.max(0.03, 1.0 - clampedR2));

        const eps = 0.022;
        const c0 = sampleScoopRelief(nx0, ny0, nz0);
        const cx = sampleScoopRelief(nx0 + eps, ny0, nz0);
        const cy = sampleScoopRelief(nx0, ny0 + eps, nz0);

        const bumpScale = 0.165;
        const nx = nx0 - ((cx.h - c0.h) / eps) * bumpScale;
        const ny = ny0 - ((cy.h - c0.h) / eps) * bumpScale;
        const nz = nz0;

        const ao = Math2D.clamp(1.02 + c0.pores * 0.82 - Math.max(0, 0.46 - c0.crumb) * 0.34 - skirtZone * 0.08, 0.38, 1.06);
        const rgb = ShaderSurface.shadeCreamyLitRgb(nx, ny, nz, palette, ao, 20, 0.24, 0.34);
        out[0] = rgb[0];
        out[1] = rgb[1];
        out[2] = rgb[2];
        return alpha;
      });
    },

    // 2. 星口金のエッジと艶やかな螺旋段を持つ3Dツイストソフトクリーム
    softServeSwirl(c, cx, bottomY, width, height, paletteHex, opts = {}) {
      const {
        curlDir = 1,
        coils = 3.5,
        sprinkles = false,
        tilt = 0,
      } = opts;

      const palette = ShaderSurface.buildPalette(
        paletteHex.hi,
        paletteHex.main,
        paletteHex.mid,
        paletteHex.deep
      );

      c.save();
      c.translate(cx, bottomY - height * 0.48);
      if (tilt !== 0) c.rotate(tilt);

      function evalSwirlField(u, v) {
        const t = (0.86 - v) / 1.76;
        if (t < -0.08 || t > 1.03) return null;

        const tClamped = Math2D.clamp(t, 0, 1);
        const tipCurl = tClamped > 0.72 ? Math.pow((tClamped - 0.72) / 0.28, 2.05) * 0.22 * curlDir : 0;
        const centerX = Math.sin(tClamped * Math.PI * 1.55) * 0.045 * curlDir + tipCurl;

        // 斜めに巻き上がるソフトクリームの段（コイル）
        const coilPhase = tClamped * coils - (u - centerX) * 0.36 * curlDir;
        const coilFrac = coilPhase - Math.floor(coilPhase);
        const tierPillow = Math.sin(coilFrac * Math.PI);

        const coneTaper = Math.pow(Math.max(0, 1.0 - tClamped), 0.76) * 0.80 + 0.014;
        const halfW = coneTaper * (0.76 + 0.27 * tierPillow);
        const lx = (u - centerX) / Math.max(0.018, halfW);
        if (Math.abs(lx) > 1.08) return null;

        const clampedLx = Math2D.clamp(lx, -0.996, 0.996);
        const cz = Math.sqrt(Math.max(0.02, 1.0 - clampedLx * clampedLx));
        const theta = Math.asin(clampedLx);

        // 星型ノズルのシャープな絞りヒダ
        const flutePhase = theta * 3.35 + tClamped * 9.8 * curlDir;
        const fluteRidge = 1.0 - Math.pow(Math.abs(Math.sin(flutePhase)), 0.66);
        const fluteFade = 1.0 - Math.max(0, (tClamped - 0.86) / 0.14) * 0.45;

        const heightVal = cz * 0.58 + tierPillow * 0.25 * cz + fluteRidge * 0.18 * cz * fluteFade;
        const vMax = 0.82 + 0.10 * cz;

        return {
          t,
          lx,
          cz,
          halfW,
          vMax,
          tierPillow,
          fluteRidge,
          heightVal,
        };
      }

      ShaderSurface.renderPatch(c, 0, 0, width * 1.24, height * 1.12, (u, v, out) => {
        const f0 = evalSwirlField(u, v);
        if (!f0) return 0;

        const alphaSide = Math2D.clamp((1.0 - Math.abs(f0.lx)) * (10.0 + 18.0 * f0.halfW), 0, 1);
        const alphaTop = Math2D.clamp((1.01 - f0.t) * 28.0, 0, 1);
        const alphaBot = Math2D.clamp((f0.vMax - v) * 22.0, 0, 1);
        const alpha = Math.min(alphaSide, alphaTop, alphaBot);
        if (alpha <= 0) return 0;

        const eps = 0.014;
        const fx = evalSwirlField(u + eps, v);
        const fy = evalSwirlField(u, v + eps);
        const hx = fx ? fx.heightVal : f0.heightVal * 0.85;
        const hy = fy ? fy.heightVal : f0.heightVal * 0.85;

        const nx = -((hx - f0.heightVal) / eps) * 0.42 + f0.lx * 0.52;
        const ny = -((hy - f0.heightVal) / eps) * 0.42 - 0.12;
        const nz = f0.cz * 0.88 + 0.16;

        const ao = Math2D.clamp((0.68 + 0.34 * f0.tierPillow) * (0.82 + 0.20 * f0.fluteRidge), 0.40, 1.06);
        const rgb = ShaderSurface.shadeCreamyLitRgb(nx, ny, nz, palette, ao, 44, 0.68, 0.30);
        out[0] = rgb[0];
        out[1] = rgb[1];
        out[2] = rgb[2];
        return alpha;
      });

      // トッピングのカラフルなクランチ粒＆フリーズドライ苺粒
      if (sprinkles) {
        const sprinkleSpecs = [
          [-0.22, 0.22, '#e11d48', 3.6], [0.16, 0.18, '#2dd4bf', 3.2], [-0.04, 0.05, '#f59e0b', 3.3],
          [-0.18, -0.10, '#fb7185', 3.4], [0.19, -0.06, '#e11d48', 3.5], [0.03, -0.22, '#14b8a6', 3.0],
          [-0.10, -0.32, '#facc15', 3.0], [0.11, 0.30, '#be123c', 3.6], [-0.26, 0.08, '#fff1f2', 2.8],
        ];
        sprinkleSpecs.forEach(([rx, ry, col, sr]) => {
          const px = rx * width;
          const py = ry * height;
          c.fillStyle = 'rgba(45, 12, 5, 0.32)';
          c.beginPath();
          c.arc(px + 1, py + 1.8, sr, 0, Math.PI * 2);
          c.fill();

          const sg = c.createRadialGradient(px - sr * 0.3, py - sr * 0.3, 0.5, px, py, sr);
          sg.addColorStop(0, '#ffffff');
          sg.addColorStop(0.35, col);
          sg.addColorStop(1, '#4c0519');
          c.fillStyle = sg;
          c.beginPath();
          c.arc(px, py, sr, 0, Math.PI * 2);
          c.fill();
        });
      }

      c.restore();
    },

    // 3. 深い格子エンボス焼き目＆とろけるクリーム垂れ付きの3Dワッフルコーン／ボウル
    waffleCone(c, opts) {
      const {
        cx = 0,
        yTop = 2,
        wTop = 76,
        wBot = 24,
        hCone = 88,
        dripColor = '#fff8eb',
        dripDeepColor = '#d9b99b',
      } = opts;

      const palette = ShaderSurface.buildPalette('#ffe4a8', '#e59f49', '#b8681e', '#592705');
      const maxW = Math.max(wTop, wBot) * 2.16;
      const patchH = hCone + 26;

      function sampleWaffleGrid(lx, yNorm) {
        const theta = Math.asin(Math2D.clamp(lx, -0.995, 0.995));
        const gu = theta * 7.2 + yNorm * 10.5;
        const gv = theta * 7.2 - yNorm * 10.5;
        const ribU = Math.pow(Math.abs(Math.cos(gu)), 3.4);
        const ribV = Math.pow(Math.abs(Math.cos(gv)), 3.4);
        const gridRib = Math.max(ribU, ribV);
        const biscuitCrumb = ProceduralNoise2D.fbm(theta * 9.0 + 3.1, yNorm * 14.0 + 1.7);
        return {
          h: gridRib * 0.78 + biscuitCrumb * 0.22,
          gridRib,
        };
      }

      ShaderSurface.renderPatch(c, cx, yTop + hCone * 0.5, maxW, patchH, (u, v, out) => {
        const py = v * (patchH * 0.5) + hCone * 0.5;
        const yNorm = py / hCone;
        if (yNorm < -0.06 || yNorm > 1.06) return 0;

        const yClamped = Math2D.clamp(yNorm, 0, 1);
        // 上端の丸いロールリム膨らみ
        const rimCollar = yClamped < 0.11 ? Math.sin((yClamped / 0.11) * Math.PI) * 4.5 : 0;
        const halfW = (wTop + (wBot - wTop) * Math.pow(yClamped, 0.92)) + rimCollar;
        const px = u * (maxW * 0.5);
        const lx = px / Math.max(4, halfW);
        if (Math.abs(lx) > 1.05) return 0;

        const cz = Math.sqrt(Math.max(0.02, 1.0 - Math.min(0.995, lx * lx)));
        const botCurve = 1.0 + (cz * 0.06) * (wBot / Math.max(1, wTop));
        const topCurve = -0.03 * cz;

        const alphaSide = Math2D.clamp((1.0 - Math.abs(lx)) * 18.0, 0, 1);
        const alphaTop = Math2D.clamp((yNorm - topCurve) * 26.0, 0, 1);
        const alphaBot = Math2D.clamp((botCurve - yNorm) * 24.0, 0, 1);
        const alpha = Math.min(alphaSide, alphaTop, alphaBot);
        if (alpha <= 0) return 0;

        const isCollar = yClamped < 0.10;
        const eps = 0.018;
        const g0 = sampleWaffleGrid(lx, yClamped);
        const gx = sampleWaffleGrid(Math2D.clamp(lx + eps, -0.99, 0.99), yClamped);
        const gy = sampleWaffleGrid(lx, Math2D.clamp(yClamped + eps, 0, 1));

        const reliefScale = isCollar ? 0.04 : 0.18;
        const nx = lx * 0.85 - ((gx.h - g0.h) / eps) * reliefScale;
        const ny = 0.18 - ((gy.h - g0.h) / eps) * reliefScale + (isCollar ? (yClamped - 0.05) * 6.0 : 0);
        const nz = cz * 0.92;

        const pocketAo = isCollar ? 0.98 : (0.42 + 0.62 * g0.gridRib);
        // 上部のアイスからの落ち影
        const topUnderShadow = yClamped < 0.22 ? 0.76 + (yClamped / 0.22) * 0.24 : 1.0;
        const ao = pocketAo * topUnderShadow;

        const rgb = ShaderSurface.shadeCreamyLitRgb(nx, ny, nz, palette, ao, 18, 0.16, 0.22);
        out[0] = rgb[0];
        out[1] = rgb[1];
        out[2] = rgb[2];
        return alpha;
      });

      // リムからとろりと垂れるメルトグレーズ（参照画像の溶け垂れ表現）
      if (dripColor) {
        c.save();
        c.translate(cx, yTop);

        const traceDripWave = (yOffset) => {
          const rw = wTop + 3;
          c.beginPath();
          c.moveTo(-rw, yOffset);
          c.quadraticCurveTo(-rw * 0.78, 13 + yOffset, -rw * 0.56, 7 + yOffset);
          c.quadraticCurveTo(-rw * 0.36, 26 + yOffset, -rw * 0.18, 8 + yOffset);
          c.quadraticCurveTo(0, 17 + yOffset, rw * 0.22, 9 + yOffset);
          c.quadraticCurveTo(rw * 0.42, 29 + yOffset, rw * 0.58, 8 + yOffset);
          c.quadraticCurveTo(rw * 0.80, 18 + yOffset, rw, yOffset);
          c.quadraticCurveTo(0, -8 + yOffset, -rw, yOffset);
          c.closePath();
        };

        c.fillStyle = 'rgba(55, 22, 4, 0.32)';
        traceDripWave(3.5);
        c.fill();

        const dg = c.createLinearGradient(-wTop, -6, wTop * 0.6, 26);
        dg.addColorStop(0, '#ffffff');
        dg.addColorStop(0.32, dripColor);
        dg.addColorStop(1, dripDeepColor);
        c.fillStyle = dg;
        traceDripWave(0);
        c.fill();

        // 雫のハイライト艶
        c.fillStyle = 'rgba(255, 255, 255, 0.78)';
        [[-wTop * 0.37, 17, 2.6, 5.2], [wTop * 0.42, 19, 2.8, 5.8], [-wTop * 0.02, 10, 4.2, 2.2]].forEach(([hx, hy, rx, ry]) => {
          c.beginPath();
          c.ellipse(hx, hy, rx, ry, -0.15, 0, Math.PI * 2);
          c.fill();
        });
        c.restore();
      }
    },

    // 4. 長い曲線ステムと窓映りハイライトを持つ3D艶チェリー
    glossyCherry(c, cx, cy, cr, stemSide = 1, stemLen = 42) {
      c.save();
      c.fillStyle = 'rgba(35, 5, 10, 0.28)';
      c.beginPath();
      c.ellipse(cx + 2, cy + cr * 0.82, cr * 0.82, cr * 0.34, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();

      const palette = ShaderSurface.buildPalette('#ff758f', '#d90429', '#800016', '#2b0006');
      ShaderSurface.renderPatch(c, cx, cy, cr * 2.25, cr * 2.25, (u, v, out) => {
        const x = u * 1.12;
        const y = v * 1.12;
        // チェリー上部のハート型のくぼみ
        const heartIndent = Math.exp(-x * x * 10.0) * 0.16;
        const dy = y - heartIndent + (y > 0 ? y * 0.06 : 0);
        const rx = 1.0 - Math.max(0, y) * 0.08;
        const dist = Math.hypot(x / rx, dy / 0.96);

        const alpha = Math2D.clamp((1.0 - dist) * 24.0, 0, 1);
        if (alpha <= 0) return 0;

        const nz = Math.sqrt(Math.max(0.03, 1.0 - Math.min(0.98, dist * dist)));
        const dimplePit = Math.exp(-(x * x * 18 + (y + 0.52) * (y + 0.52) * 26));
        const nx = x + x * dimplePit * 0.6;
        const ny = dy + (y + 0.52) * dimplePit * 0.9;
        const ao = 1.0 - dimplePit * 0.55;

        const rgb = ShaderSurface.shadeCreamyLitRgb(nx, ny, nz, palette, ao, 68, 0.95, 0.42);
        out[0] = rgb[0];
        out[1] = rgb[1];
        out[2] = rgb[2];
        return alpha;
      });

      // 窓のようなシャープな二次グロス反射＆しなやかな軸（ステム）
      c.save();
      c.translate(cx, cy);
      c.fillStyle = 'rgba(255, 255, 255, 0.88)';
      c.beginPath();
      c.ellipse(-cr * 0.36, -cr * 0.32, cr * 0.22, cr * 0.11, -0.62, 0, Math.PI * 2);
      c.fill();

      const endX = stemSide * stemLen * 0.78;
      const endY = -cr * 0.6 - stemLen * 0.72;
      const ctrlX = stemSide * stemLen * 0.16;
      const ctrlY = -cr * 0.85 - stemLen * 0.58;

      const stemGrad = c.createLinearGradient(0, -cr * 0.55, endX, endY);
      stemGrad.addColorStop(0, '#590d17');
      stemGrad.addColorStop(0.45, '#8c2d19');
      stemGrad.addColorStop(1, '#558b2f');

      c.strokeStyle = stemGrad;
      c.lineWidth = Math.max(2.0, cr * 0.13);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, -cr * 0.52);
      c.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
      c.stroke();

      c.fillStyle = '#4a7c24';
      c.beginPath();
      c.ellipse(endX, endY, cr * 0.13, cr * 0.09, stemSide * 0.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },

    // 5. 刻印ベベル付きのリアル3Dダークチョコレートバー
    chocolateSquare(c, cx, cy, w, h, angle = -0.52) {
      c.save();
      c.translate(cx, cy);
      c.rotate(angle);

      c.fillStyle = 'rgba(30, 10, 2, 0.32)';
      traceRoundedRect(c, -w / 2 + 3, -h / 2 + 4, w, h, 4);
      c.fill();

      // 外側ベベル立体エッジ
      const outerG = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      outerG.addColorStop(0, '#784428');
      outerG.addColorStop(0.32, '#4a2310');
      outerG.addColorStop(0.75, '#2b1105');
      outerG.addColorStop(1, '#1a0802');
      c.fillStyle = outerG;
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 4);
      c.fill();

      // ハイライト斜面（左・上）
      c.strokeStyle = 'rgba(215, 155, 118, 0.55)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-w / 2 + 3, h / 2 - 3);
      c.lineTo(-w / 2 + 3, -h / 2 + 3);
      c.lineTo(w / 2 - 3, -h / 2 + 3);
      c.stroke();

      // 内側の彫り込みフレーム
      const inset = 5.5;
      const innerG = c.createLinearGradient(-w / 2 + inset, -h / 2 + inset, w / 2 - inset, h / 2 - inset);
      innerG.addColorStop(0, '#361708');
      innerG.addColorStop(0.5, '#542914');
      innerG.addColorStop(1, '#291004');
      c.fillStyle = innerG;
      traceRoundedRect(c, -w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, 2.5);
      c.fill();

      c.strokeStyle = 'rgba(20, 6, 0, 0.7)';
      c.lineWidth = 1.6;
      traceRoundedRect(c, -w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, 2.5);
      c.stroke();

      // チョコ特有の繊細な縦リブ刻印（参照画像左上）
      const ribPad = inset + 3.5;
      for (let rx = -w / 2 + ribPad; rx <= w / 2 - ribPad; rx += 3.4) {
        c.strokeStyle = 'rgba(185, 125, 92, 0.30)';
        c.lineWidth = 1.0;
        c.beginPath();
        c.moveTo(rx, -h / 2 + ribPad);
        c.lineTo(rx, h / 2 - ribPad);
        c.stroke();
      }
      c.restore();
    },

    glassVessel(c, opts) {
      const {
        wTop, wBot, yTop, hCup,
        tint = '#dff4ff',
        innerColor = null,
        sauceColor = null,
        hasStem = false,
        stemH = 26,
        footW = 46,
        scallopedRim = false,
        fluted = true,
      } = opts;

      c.save();

      if (hasStem) {
        const footY = yTop + hCup + stemH;
        const fg = c.createRadialGradient(-footW * 0.25, footY - 4, 3, 0, footY, footW * 1.1);
        fg.addColorStop(0, '#ffffff');
        fg.addColorStop(0.45, tint);
        fg.addColorStop(0.82, 'rgba(130, 175, 215, 0.88)');
        fg.addColorStop(1, 'rgba(70, 105, 145, 0.92)');
        c.fillStyle = fg;
        c.beginPath();
        c.ellipse(0, footY + 4, footW, 16, 0, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 2.5;
        c.strokeStyle = 'rgba(65, 95, 130, 0.65)';
        c.stroke();

        c.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        c.lineWidth = 2.2;
        c.beginPath();
        c.ellipse(0, footY + 2, footW * 0.82, 11, 0, 0.15, Math.PI - 0.15);
        c.stroke();

        const stemTop = yTop + hCup - 4;
        const sg = c.createLinearGradient(-16, stemTop, 16, stemTop);
        sg.addColorStop(0, 'rgba(85, 130, 175, 0.88)');
        sg.addColorStop(0.32, '#ffffff');
        sg.addColorStop(0.65, tint);
        sg.addColorStop(1, 'rgba(65, 105, 145, 0.92)');
        c.fillStyle = sg;
        c.beginPath();
        c.moveTo(-15, stemTop);
        c.quadraticCurveTo(-9, stemTop + stemH * 0.5, -18, footY + 1);
        c.quadraticCurveTo(0, footY + 7, 18, footY + 1);
        c.quadraticCurveTo(9, stemTop + stemH * 0.5, 15, stemTop);
        c.closePath();
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = 'rgba(65, 98, 135, 0.6)';
        c.stroke();

        const knobY = stemTop + stemH * 0.45;
        c.fillStyle = sg;
        c.beginPath();
        c.ellipse(0, knobY, 16, 8, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      } else {
        const baseY = yTop + hCup + 5;
        const bg = c.createLinearGradient(-wBot, baseY - 12, wBot, baseY + 10);
        bg.addColorStop(0, 'rgba(115, 170, 215, 0.88)');
        bg.addColorStop(0.45, '#ffffff');
        bg.addColorStop(1, 'rgba(75, 120, 165, 0.92)');
        c.fillStyle = bg;
        c.beginPath();
        c.ellipse(0, baseY, wBot * 0.94, 15, 0, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 2.4;
        c.strokeStyle = 'rgba(60, 95, 130, 0.65)';
        c.stroke();
      }

      const traceCupPath = (inset = 0) => {
        const wt = wTop - inset;
        const wb = Math.max(12, wBot - inset * 0.85);
        const yt = yTop + inset * 0.3;
        const yb = yTop + hCup - inset * 0.65;
        c.beginPath();
        c.moveTo(-wt, yt);
        c.bezierCurveTo(-wt * 0.96, yt + hCup * 0.52, -wb * 1.18, yb - hCup * 0.12, -wb, yb);
        c.quadraticCurveTo(0, yb + 16, wb, yb);
        c.bezierCurveTo(wb * 1.18, yb - hCup * 0.12, wt * 0.96, yt + hCup * 0.52, wt, yt);
        c.closePath();
      };

      const cupGrad = c.createLinearGradient(-wTop, yTop, wTop, yTop + hCup);
      cupGrad.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
      cupGrad.addColorStop(0.22, tint);
      cupGrad.addColorStop(0.65, 'rgba(185, 222, 248, 0.66)');
      cupGrad.addColorStop(1, 'rgba(95, 145, 192, 0.86)');
      c.fillStyle = cupGrad;
      traceCupPath(0);
      c.fill();

      if (innerColor) {
        c.save();
        traceCupPath(7);
        c.clip();

        const ig = c.createLinearGradient(-wTop * 0.8, yTop, wTop * 0.8, yTop + hCup);
        ig.addColorStop(0, '#ffffff');
        ig.addColorStop(0.28, innerColor);
        ig.addColorStop(1, sauceColor || innerColor);
        c.fillStyle = ig;
        c.fillRect(-wTop, yTop - 5, wTop * 2, hCup + 24);

        if (sauceColor) {
          c.fillStyle = 'rgba(255, 255, 255, 0.78)';
          c.beginPath();
          c.ellipse(0, yTop + hCup * 0.50, wTop * 0.80, 14, 0, 0, Math.PI * 2);
          c.fill();

          c.fillStyle = sauceColor;
          c.beginPath();
          c.moveTo(-wTop, yTop + hCup * 0.64);
          for (let x = -wTop; x <= wTop; x += 22) {
            c.quadraticCurveTo(x + 11, yTop + hCup * 0.84, x + 22, yTop + hCup * 0.64);
          }
          c.lineTo(wTop, yTop + hCup + 20);
          c.lineTo(-wTop, yTop + hCup + 20);
          c.closePath();
          c.fill();
        }
        c.restore();
      }

      c.save();
      traceCupPath(0);
      c.clip();

      if (fluted) {
        [-0.55, -0.2, 0.2, 0.55].forEach((rx, idx) => {
          c.strokeStyle = idx % 2 === 0 ? 'rgba(255,255,255,0.42)' : 'rgba(60,105,150,0.22)';
          c.lineWidth = wTop * 0.12;
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(wTop * rx, yTop + 6);
          c.quadraticCurveTo(wTop * rx * 0.82, yTop + hCup * 0.55, wBot * rx * 0.78, yTop + hCup - 4);
          c.stroke();
        });
      }

      const spec = c.createLinearGradient(-wTop * 0.84, yTop, -wTop * 0.46, yTop);
      spec.addColorStop(0, 'rgba(255,255,255,0.08)');
      spec.addColorStop(0.5, 'rgba(255,255,255,0.88)');
      spec.addColorStop(1, 'rgba(255,255,255,0.05)');
      c.fillStyle = spec;
      c.beginPath();
      c.moveTo(-wTop * 0.82, yTop + 6);
      c.quadraticCurveTo(-wTop * 0.75, yTop + hCup * 0.55, -wBot * 0.72, yTop + hCup - 4);
      c.lineTo(-wBot * 0.5, yTop + hCup - 2);
      c.quadraticCurveTo(-wTop * 0.54, yTop + hCup * 0.55, -wTop * 0.58, yTop + 6);
      c.closePath();
      c.fill();

      c.strokeStyle = 'rgba(255,255,255,0.65)';
      c.lineWidth = 4.5;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(wTop * 0.78, yTop + 10);
      c.quadraticCurveTo(wTop * 0.72, yTop + hCup * 0.55, wBot * 0.68, yTop + hCup - 8);
      c.stroke();
      c.restore();

      traceCupPath(0);
      c.lineWidth = 2.8;
      c.strokeStyle = 'rgba(55, 92, 130, 0.68)';
      c.stroke();

      if (scallopedRim) {
        c.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        c.lineWidth = 5.5;
        c.lineCap = 'round';
        c.beginPath();
        const waves = 6;
        for (let i = 0; i <= waves; i++) {
          const ang = (i / waves) * Math.PI;
          const px = -Math.cos(ang) * wTop;
          const py = yTop + Math.sin(ang) * 18 + (i % 2 === 0 ? -3 : 4);
          if (i === 0) c.moveTo(px, py);
          else c.quadraticCurveTo(px - (wTop / waves) * 0.4, py + 5, px, py);
        }
        c.stroke();
      } else {
        c.strokeStyle = 'rgba(65, 100, 140, 0.50)';
        c.lineWidth = 5.5;
        c.beginPath();
        c.ellipse(0, yTop, wTop, 16, 0, 0.04, Math.PI - 0.04);
        c.stroke();

        c.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        c.lineWidth = 3.5;
        c.beginPath();
        c.ellipse(0, yTop - 1, wTop * 0.98, 15, 0, 0.08, Math.PI - 0.08);
        c.stroke();
      }

      c.restore();
    },

    citrusSlice(c, cx, cy, r, peelCol, fleshCol, pulpHiCol, rot = 0) {
      c.save();
      c.translate(cx, cy);
      c.rotate(rot);

      c.fillStyle = 'rgba(40, 20, 0, 0.25)';
      c.beginPath();
      c.arc(2, 3.5, r, 0, Math.PI * 2);
      c.fill();

      const peelG = c.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.5, 0, 0, r);
      peelG.addColorStop(0, pulpHiCol);
      peelG.addColorStop(0.5, peelCol);
      peelG.addColorStop(1, '#7c2d12');
      c.fillStyle = peelG;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#fffdf7';
      c.beginPath();
      c.arc(0, 0, r * 0.87, 0, Math.PI * 2);
      c.fill();

      const segs = 9;
      for (let i = 0; i < segs; i++) {
        const a1 = (i * Math.PI * 2) / segs + 0.055;
        const a2 = ((i + 1) * Math.PI * 2) / segs - 0.055;
        const mid = (a1 + a2) * 0.5;
        const fg = c.createRadialGradient(-r * 0.15, -r * 0.15, r * 0.06, 0, 0, r * 0.81);
        fg.addColorStop(0, pulpHiCol);
        fg.addColorStop(0.55, fleshCol);
        fg.addColorStop(1, peelCol);
        c.fillStyle = fg;
        c.beginPath();
        c.moveTo(Math.cos(mid) * r * 0.11, Math.sin(mid) * r * 0.11);
        c.arc(0, 0, r * 0.81, a1, a2);
        c.closePath();
        c.fill();

        // 果肉つぶ（さのう）の瑞々しい光沢粒
        c.fillStyle = 'rgba(255, 255, 255, 0.65)';
        c.beginPath();
        c.ellipse(Math.cos(mid) * r * 0.45, Math.sin(mid) * r * 0.45, r * 0.13, r * 0.045, mid, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.ellipse(Math.cos(mid + 0.12) * r * 0.63, Math.sin(mid + 0.12) * r * 0.63, r * 0.09, r * 0.035, mid, 0, Math.PI * 2);
        c.fill();
      }

      c.fillStyle = '#fffdf7';
      c.beginPath();
      c.arc(0, 0, r * 0.11, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },

    // ギザギザ葉縁と葉脈エンボスを持つ立体ミント葉
    mintLeaf(c, lx, ly, len, angle) {
      c.save();
      c.translate(lx, ly);
      c.rotate(angle);

      c.fillStyle = 'rgba(15, 45, 10, 0.25)';
      c.beginPath();
      c.ellipse(len * 0.5, 3, len * 0.48, len * 0.26, 0, 0, Math.PI * 2);
      c.fill();

      const traceSerratedLeaf = () => {
        const teeth = 7;
        c.beginPath();
        c.moveTo(0, 0);
        for (let i = 1; i <= teeth; i++) {
          const t = i / teeth;
          const x = len * t;
          const halfW = Math.sin(Math.pow(t, 0.82) * Math.PI) * len * 0.34;
          const saw = i < teeth ? len * 0.045 : 0;
          c.quadraticCurveTo(x - (len / teeth) * 0.55, -halfW - saw, x, -halfW * 0.9);
        }
        for (let i = teeth; i >= 1; i--) {
          const t = (i - 1) / teeth;
          const xPrev = len * (i / teeth);
          const x = len * t;
          const halfW = Math.sin(Math.pow(t, 0.82) * Math.PI) * len * 0.34;
          const saw = i > 1 ? len * 0.045 : 0;
          c.quadraticCurveTo((xPrev + x) * 0.5, halfW + saw, x, halfW * 0.9);
        }
        c.closePath();
      };

      const upperG = c.createLinearGradient(0, -len * 0.38, len * 0.8, len * 0.35);
      upperG.addColorStop(0, '#a3f77b');
      upperG.addColorStop(0.45, '#47bf35');
      upperG.addColorStop(1, '#186e1d');
      c.fillStyle = upperG;
      traceSerratedLeaf();
      c.fill();

      c.lineWidth = 1.4;
      c.strokeStyle = '#114f16';
      c.stroke();

      // 葉脈間のふっくらした立体ハイライト＆葉脈の陰影
      c.save();
      traceSerratedLeaf();
      c.clip();

      const lowerShade = c.createLinearGradient(0, 0, 0, len * 0.36);
      lowerShade.addColorStop(0, 'rgba(10, 60, 15, 0)');
      lowerShade.addColorStop(1, 'rgba(10, 55, 15, 0.35)');
      c.fillStyle = lowerShade;
      c.fillRect(0, 0, len, len * 0.4);

      [0.18, 0.36, 0.54, 0.72].forEach((t) => {
        const vx = len * t;
        const vw = Math.sin(t * Math.PI) * len * 0.28;
        c.strokeStyle = 'rgba(12, 65, 16, 0.45)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(vx, 0);
        c.quadraticCurveTo(vx + len * 0.08, -vw * 0.55, vx + len * 0.16, -vw);
        c.moveTo(vx, 0);
        c.quadraticCurveTo(vx + len * 0.08, vw * 0.55, vx + len * 0.16, vw);
        c.stroke();

        c.strokeStyle = 'rgba(225, 255, 195, 0.65)';
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(vx + 1.2, -0.5);
        c.quadraticCurveTo(vx + len * 0.09, -vw * 0.55, vx + len * 0.17, -vw);
        c.stroke();
      });
      c.restore();

      c.strokeStyle = '#c9ff9e';
      c.lineWidth = 1.9;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(1, 0);
      c.quadraticCurveTo(len * 0.5, -1.2, len * 0.93, 0);
      c.stroke();
      c.restore();
    },

    // 種のくぼみ（ディンプル）の3D光沢まで再現した完熟イチゴ
    strawberry(c, bx, by, br, angle = 0) {
      c.save();
      c.translate(bx, by);
      c.rotate(angle);

      c.fillStyle = 'rgba(45, 8, 12, 0.28)';
      c.beginPath();
      c.ellipse(2, br * 0.35, br * 0.88, br * 0.82, 0, 0, Math.PI * 2);
      c.fill();

      const palette = ShaderSurface.buildPalette('#ff8fa3', '#e60f36', '#9e001c', '#45000b');
      const seeds = [
        [-0.42, -0.42], [-0.14, -0.46], [0.14, -0.46], [0.42, -0.42],
        [-0.54, -0.14], [-0.26, -0.16], [0.0, -0.18], [0.26, -0.16], [0.54, -0.14],
        [-0.44, 0.16], [-0.16, 0.15], [0.16, 0.15], [0.44, 0.16],
        [-0.28, 0.46], [0.0, 0.48], [0.28, 0.46],
        [-0.12, 0.72], [0.12, 0.72],
      ];

      ShaderSurface.renderPatch(c, 0, br * 0.06, br * 2.24, br * 2.24, (u, v, out) => {
        const x = u * 1.12;
        const y = v * 1.10;
        if (y < -0.88 || y > 1.04) return 0;

        const yNorm = (y + 0.86) / 1.88; // 0(上) -> 1(先端)
        const halfW = Math.sin(Math.pow(Math2D.clamp(yNorm, 0, 1), 0.62) * Math.PI) * 0.96 + 0.04;
        const shoulderIndent = y < -0.58 ? Math.exp(-x * x * 12.0) * 0.09 : 0;
        const lx = x / Math.max(0.05, halfW);
        const dist = Math.max(Math.abs(lx), Math.abs((y - shoulderIndent) / 0.96));

        const radialDist = Math.hypot(lx, (y - 0.06) / 0.96);
        const alpha = Math2D.clamp((1.0 - Math.max(Math.abs(lx), radialDist * 0.98)) * 22.0, 0, 1);
        if (alpha <= 0 || dist > 1.06) return 0;

        const nz = Math.sqrt(Math.max(0.04, 1.0 - Math.min(0.96, lx * lx * 0.78 + y * y * 0.25)));

        // 各タネ周辺のリアルな3Dくぼみ法線変調
        let dnx = 0;
        let dny = 0;
        let pitDepth = 0;
        let isSeedCore = false;
        for (let i = 0; i < seeds.length; i++) {
          const dx = x - seeds[i][0];
          const dy = (y - seeds[i][1]) * 0.82;
          const d2 = dx * dx + dy * dy;
          if (d2 < 0.022) {
            const w = Math.exp(-d2 * 195.0);
            dnx += dx * w * 11.5;
            dny += dy * w * 11.5;
            pitDepth = Math.max(pitDepth, w);
            if (d2 < 0.0022) isSeedCore = true;
          }
        }

        if (isSeedCore) {
          out[0] = 250;
          out[1] = 216;
          out[2] = 105;
          return alpha;
        }

        const nx = lx * 0.85 + dnx;
        const ny = y * 0.45 + dny;
        const ao = Math2D.clamp(1.0 - pitDepth * 0.48, 0.45, 1.0);
        const rgb = ShaderSurface.shadeCreamyLitRgb(nx, ny, nz, palette, ao, 50, 0.76, 0.36);
        out[0] = rgb[0];
        out[1] = rgb[1];
        out[2] = rgb[2];
        return alpha;
      });

      // 立体的なヘタ（ガク）
      const sepalG = c.createLinearGradient(-br * 0.6, -br * 1.05, br * 0.5, -br * 0.55);
      sepalG.addColorStop(0, '#9ef05a');
      sepalG.addColorStop(0.5, '#38b000');
      sepalG.addColorStop(1, '#135c0a');
      c.fillStyle = sepalG;
      c.strokeStyle = '#0f4708';
      c.lineWidth = 1.2;
      c.beginPath();
      for (let i = -2; i <= 2; i++) {
        c.moveTo(0, -br * 0.80);
        c.quadraticCurveTo(i * br * 0.28, -br * 1.18, i * br * 0.52, -br * 0.64);
        c.quadraticCurveTo(i * br * 0.18, -br * 0.70, 0, -br * 0.80);
      }
      c.fill();
      c.stroke();
      c.restore();
    },

    raspberry(c, rx, ry, rr) {
      c.save();
      c.translate(rx, ry);
      const drupes = [
        [-0.45, -0.35], [0, -0.45], [0.45, -0.35],
        [-0.55, 0.08], [-0.18, 0.05], [0.18, 0.05], [0.55, 0.08],
        [-0.32, 0.48], [0.05, 0.52], [0.34, 0.46],
      ];
      drupes.forEach(([dx, dy]) => {
        const px = dx * rr;
        const py = dy * rr;
        const pr = rr * 0.40;
        const dg = c.createRadialGradient(px - pr * 0.32, py - pr * 0.34, 0.8, px, py, pr);
        dg.addColorStop(0, '#ffb3c6');
        dg.addColorStop(0.35, '#e6195d');
        dg.addColorStop(0.8, '#8f0030');
        dg.addColorStop(1, '#4a0016');
        c.fillStyle = dg;
        c.beginPath();
        c.arc(px, py, pr, 0, Math.PI * 2);
        c.fill();

        c.fillStyle = 'rgba(255, 255, 255, 0.72)';
        c.beginPath();
        c.arc(px - pr * 0.28, py - pr * 0.28, pr * 0.18, 0, Math.PI * 2);
        c.fill();
      });
      c.restore();
    },

    blueberry(c, bx, by, br) {
      c.save();
      const bg = c.createRadialGradient(bx - br * 0.34, by - br * 0.36, br * 0.06, bx, by, br);
      bg.addColorStop(0, '#dbe4ff');
      bg.addColorStop(0.28, '#5c43a8');
      bg.addColorStop(0.72, '#23114d');
      bg.addColorStop(1, '#0c041c');
      c.fillStyle = bg;
      c.beginPath();
      c.arc(bx, by, br, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = 'rgba(255,255,255,0.78)';
      c.beginPath();
      c.ellipse(bx - br * 0.34, by - br * 0.34, br * 0.24, br * 0.13, -0.6, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },

    bananaSlice(c, bx, by, br, tilt = 0) {
      c.save();
      c.translate(bx, by);
      c.rotate(tilt);

      c.fillStyle = '#c98a32';
      c.beginPath();
      c.ellipse(2, 4.5, br, br * 0.82, 0, 0, Math.PI * 2);
      c.fill();

      const bg = c.createRadialGradient(-br * 0.24, -br * 0.24, 2, 0, 0, br);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.25, '#fffbe6');
      bg.addColorStop(0.82, '#fae28c');
      bg.addColorStop(1, '#dfa948');
      c.fillStyle = bg;
      c.beginPath();
      c.ellipse(0, 0, br, br * 0.82, 0, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 1.6;
      c.strokeStyle = '#c78e30';
      c.stroke();

      c.strokeStyle = 'rgba(150, 95, 25, 0.55)';
      c.lineWidth = 2;
      c.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 - 0.4;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(Math.cos(a) * br * 0.32, Math.sin(a) * br * 0.26);
        c.stroke();
      }
      c.restore();
    },

    wafer(c, wx, wy, w, h, angle) {
      c.save();
      c.translate(wx, wy);
      c.rotate(angle);

      c.fillStyle = 'rgba(55, 25, 5, 0.26)';
      traceRoundedRect(c, -w / 2 + 2, -h / 2 + 3, w, h, 4);
      c.fill();

      const wg = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      wg.addColorStop(0, '#ffe0a3');
      wg.addColorStop(0.5, '#e0a253');
      wg.addColorStop(1, '#9e5c19');
      c.fillStyle = wg;
      c.strokeStyle = '#6e3c0b';
      c.lineWidth = 2.0;
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 4);
      c.fill();
      c.stroke();

      c.save();
      traceRoundedRect(c, -w / 2 + 2, -h / 2 + 2, w - 4, h - 4, 2);
      c.clip();
      for (let d = -h; d < w + h; d += 8.5) {
        c.strokeStyle = 'rgba(95, 48, 8, 0.62)';
        c.lineWidth = 2.0;
        c.beginPath();
        c.moveTo(-w / 2 + d, -h / 2);
        c.lineTo(-w / 2 + d - h, h / 2);
        c.moveTo(-w / 2 + d, h / 2);
        c.lineTo(-w / 2 + d - h, -h / 2);
        c.stroke();

        c.strokeStyle = 'rgba(255, 240, 205, 0.45)';
        c.lineWidth = 1.0;
        c.beginPath();
        c.moveTo(-w / 2 + d + 1.4, -h / 2);
        c.lineTo(-w / 2 + d - h + 1.4, h / 2);
        c.stroke();
      }
      c.restore();
      c.restore();
    },

    // 螺旋チョコストライプと円筒陰影を持つピコラ風ウエハースロール
    rolledCookieStick(c, sx, sy, w, h, angle) {
      c.save();
      c.translate(sx, sy);
      c.rotate(angle);

      c.fillStyle = 'rgba(40, 18, 4, 0.28)';
      traceRoundedRect(c, -w / 2 + 2.5, -h / 2 + 3, w, h, 3);
      c.fill();

      const cg = c.createLinearGradient(-w / 2, 0, w / 2, 0);
      cg.addColorStop(0, '#8c4f1e');
      cg.addColorStop(0.28, '#ffdfb0');
      cg.addColorStop(0.55, '#eab676');
      cg.addColorStop(0.85, '#b87838');
      cg.addColorStop(1, '#66350e');
      c.fillStyle = cg;
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 3);
      c.fill();

      c.save();
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 3);
      c.clip();
      for (let y = -h / 2 - 10; y < h / 2 + 18; y += 15) {
        const stripeG = c.createLinearGradient(-w / 2, 0, w / 2, 0);
        stripeG.addColorStop(0, '#260e03');
        stripeG.addColorStop(0.35, '#5e2c12');
        stripeG.addColorStop(1, '#1f0a02');
        c.strokeStyle = stripeG;
        c.lineWidth = 5.5;
        c.beginPath();
        c.moveTo(-w, y);
        c.lineTo(w, y - 11);
        c.stroke();
      }
      // 円筒スペキュラ反射
      const cylHi = c.createLinearGradient(-w / 2, 0, w / 2, 0);
      cylHi.addColorStop(0, 'rgba(0,0,0,0.22)');
      cylHi.addColorStop(0.3, 'rgba(255,255,255,0.34)');
      cylHi.addColorStop(0.65, 'rgba(255,255,255,0)');
      cylHi.addColorStop(1, 'rgba(0,0,0,0.32)');
      c.fillStyle = cylHi;
      c.fillRect(-w / 2, -h / 2, w, h);
      c.restore();

      c.strokeStyle = '#542908';
      c.lineWidth = 1.6;
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 3);
      c.stroke();

      c.fillStyle = '#2e1203';
      c.beginPath();
      c.ellipse(0, -h / 2 + 2, w * 0.44, 3.5, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },
  });

  // OCP: 3Dプロシージャル素材を組み合わせた全10段階のハイディテール描画レシピ

  api.SPRITE_BASE_RADIUS = SPRITE_BASE_RADIUS;
  api.SPRITE_CANVAS_SIZE = SPRITE_CANVAS_SIZE;
  api.SPRITE_CENTER_OFFSET_Y = SPRITE_CENTER_OFFSET_Y;
  api.IceArtKit = IceArtKit;
})(window.TropicalIceMerge);
