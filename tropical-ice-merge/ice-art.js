(function (api) {
  'use strict';
  const { Math2D } = api;

  // 4. 高速オフスクリーンCanvas アトラス（起動時数十msで完了・フォールバック内蔵）
  // ==========================================
  const SPRITE_BASE_RADIUS = 100;
  const SPRITE_CANVAS_SIZE = 380;
  const SPRITE_CENTER_OFFSET_Y = 24;

  // 高精細アイス用の軽量プロシージャル質感。乱数テーブルは共有し、
  // スプライト生成のたびにノイズを作り直さない。
  const ProceduralNoise2D = (() => {
    const size = 64;
    const mask = size - 1;
    const values = new Float32Array(size * size);
    const random = Math2D.createSeededRandom(20261229);
    for (let i = 0; i < values.length; i++) values[i] = random();

    function sample(x, y) {
      const x0 = Math.floor(x) & mask;
      const y0 = Math.floor(y) & mask;
      const x1 = (x0 + 1) & mask;
      const y1 = (y0 + 1) & mask;
      const tx = x - Math.floor(x);
      const ty = y - Math.floor(y);
      const smoothX = tx * tx * (3 - 2 * tx);
      const smoothY = ty * ty * (3 - 2 * ty);
      const a = values[y0 * size + x0];
      const b = values[y0 * size + x1];
      const c = values[y1 * size + x0];
      const d = values[y1 * size + x1];
      return a + (b - a) * smoothX + (c - a) * smoothY + (a - b - c + d) * smoothX * smoothY;
    }

    function fbm(x, y) {
      return sample(x, y) * 0.58 + sample(x * 2.1 + 7, y * 2.1 + 11) * 0.28 + sample(x * 4.2 + 17, y * 4.2 + 3) * 0.14;
    }

    return Object.freeze({ sample, fbm });
  })();

  const ShaderSurface = (() => {
    function hexToRgb(hex) {
      const value = parseInt(hex.replace('#', ''), 16);
      return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }

    function shade(normalX, normalY, normalZ, palette, roughness) {
      const length = Math.hypot(normalX, normalY, normalZ) || 1;
      const nx = normalX / length;
      const ny = normalY / length;
      const nz = normalZ / length;
      const diffuse = Math2D.clamp(nx * -0.42 + ny * -0.56 + nz * 0.74, 0, 1);
      const rim = Math.pow(1 - Math.max(0, nz), 2.2) * 0.28;
      const highlight = Math.pow(Math.max(0, nx * -0.24 + ny * -0.32 + nz * 0.91), roughness) * 0.28;
      const light = Math2D.clamp(diffuse * 0.72 + rim + highlight, 0, 1);
      const channels = [0, 1, 2].map((index) => {
        const dark = palette[3][index];
        const mid = palette[2][index];
        const main = palette[1][index];
        const hi = palette[0][index];
        if (light < 0.38) return dark + (mid - dark) * (light / 0.38);
        if (light < 0.78) return mid + (main - mid) * ((light - 0.38) / 0.4);
        return main + (hi - main) * ((light - 0.78) / 0.22);
      });
      return channels;
    }

    function renderScoop(c, cx, cy, radius, colors, seed) {
      const palette = colors.map(hexToRgb);
      const size = Math.ceil(radius * 2.28);
      const image = c.createImageData(size, size);
      const data = image.data;
      const center = size * 0.5;

      for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
          const u = (px + 0.5 - center) / (radius * 1.08);
          const v = (py + 0.5 - center) / (radius * 1.08);
          const distance = Math.hypot(u, v);
          if (distance > 1.04) continue;
          const noise = ProceduralNoise2D.fbm(u * 5.2 + seed, v * 5.2 + seed * 0.7);
          const pores = ProceduralNoise2D.sample(u * 18 + seed, v * 18 - seed);
          const relief = Math.sin(v * 18 + noise * 4) * 0.08 + (noise - 0.5) * 0.18;
          const z = Math.sqrt(Math.max(0.04, 1 - Math.min(0.96, distance * distance)));
          const rgb = shade(u - relief, v - relief * 0.6, z, palette, 18);
          const alpha = Math2D.clamp((1.03 - distance) * 20, 0, 1);
          const index = (py * size + px) * 4;
          const poreShade = pores < 0.28 ? 0.82 : 1;
          data[index] = rgb[0] * poreShade;
          data[index + 1] = rgb[1] * poreShade;
          data[index + 2] = rgb[2] * poreShade;
          data[index + 3] = alpha * 255;
        }
      }

      const surface = document.createElement('canvas');
      surface.width = size;
      surface.height = size;
      surface.getContext('2d').putImageData(image, 0, 0);
      c.drawImage(surface, cx - size / 2, cy - size / 2);
      c.save();
      c.fillStyle = 'rgba(255,255,255,0.62)';
      c.beginPath();
      c.ellipse(cx - radius * 0.36, cy - radius * 0.4, radius * 0.25, radius * 0.13, -0.55, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    function renderSwirl(c, width, height, colors, opts = {}) {
      const { curlDir = 1, coils = 3.5 } = opts;
      const palette = colors.map(hexToRgb);
      const w = Math.ceil(width * 1.28);
      const h = Math.ceil(height * 1.12);
      const image = c.createImageData(w, h);
      const data = image.data;

      function field(u, v) {
        const t = (0.86 - v) / 1.76;
        if (t < -0.08 || t > 1.03) return null;
        const tc = Math2D.clamp(t, 0, 1);
        const tipCurl = tc > 0.72 ? Math.pow((tc - 0.72) / 0.28, 2) * 0.22 * curlDir : 0;
        const centerX = Math.sin(tc * Math.PI * 1.55) * 0.045 * curlDir + tipCurl;
        const phase = tc * coils - (u - centerX) * 0.38 * curlDir;
        const frac = phase - Math.floor(phase);
        const pillow = Math.sin(frac * Math.PI);
        const taper = Math.pow(Math.max(0, 1 - tc), 0.76) * 0.8 + 0.014;
        const halfW = taper * (0.76 + 0.28 * pillow);
        const localX = (u - centerX) / Math.max(0.018, halfW);
        if (Math.abs(localX) > 1.08) return null;
        const ridge = 1 - Math.pow(Math.abs(Math.sin(localX * 5.2 + tc * 9.5 * curlDir)), 0.7);
        const z = Math.sqrt(Math.max(0.03, 1 - Math.min(0.97, localX * localX)));
        return { t, localX, pillow, ridge, z, heightVal: z * 0.58 + pillow * 0.24 + ridge * 0.16 };
      }

      const halfW = w * 0.5;
      const halfH = h * 0.5;
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          const u = (px + 0.5 - halfW) / halfW;
          const v = (py + 0.5 - halfH) / halfH;
          const f = field(u, v);
          if (!f) continue;
          const edge = Math2D.clamp((1 - Math.abs(f.localX)) * 18, 0, 1);
          const top = Math2D.clamp((1.01 - f.t) * 28, 0, 1);
          const bottom = Math2D.clamp((0.82 + 0.1 * f.z - v) * 22, 0, 1);
          const alpha = Math.min(edge, top, bottom);
          if (alpha <= 0) continue;

          const eps = 0.014;
          const fx = field(u + eps, v);
          const fy = field(u, v + eps);
          const hx = fx ? fx.heightVal : f.heightVal * 0.85;
          const hy = fy ? fy.heightVal : f.heightVal * 0.85;
          const nx = -((hx - f.heightVal) / eps) * 0.42 + f.localX * 0.52;
          const ny = -((hy - f.heightVal) / eps) * 0.42 - 0.12;
          const rgb = shade(nx, ny, f.z * 0.88 + 0.16, palette, 42);
          const index = (py * w + px) * 4;
          data[index] = rgb[0];
          data[index + 1] = rgb[1];
          data[index + 2] = rgb[2];
          data[index + 3] = alpha * 255;
        }
      }
      const surface = document.createElement('canvas');
      surface.width = w;
      surface.height = h;
      surface.getContext('2d').putImageData(image, 0, 0);
      c.drawImage(surface, -halfW, -halfH);
    }

    return Object.freeze({ renderScoop, renderSwirl });
  })();

  const IceArtKit = Object.freeze({
    scoop(c, sx, sy, sr, hiCol, mainCol, midCol, deepCol, seed = 1) {
      c.save();
      c.fillStyle = 'rgba(38, 14, 4, 0.24)';
      c.beginPath();
      c.ellipse(sx + sr * 0.04, sy + sr * 0.72, sr * 0.96, sr * 0.36, 0, 0, Math.PI * 2);
      c.fill();

      // ピクセル単位の陰影で、単純なグラデーションより立体的なアイス球にする。
      ShaderSurface.renderScoop(c, sx, sy, sr, [hiCol, mainCol, midCol, deepCol], seed);
      c.restore();
    },

    softServeSwirl(c, cx, bottomY, width, height, paletteHex, opts = {}) {
      const { curlDir = 1, coils = 3.5, sprinkles = false, tilt = 0 } = opts;
      c.save();
      c.translate(cx, bottomY - height * 0.48);
      if (tilt !== 0) c.rotate(tilt);
      ShaderSurface.renderSwirl(c, width, height, [paletteHex.hi, paletteHex.main, paletteHex.mid, paletteHex.deep], { curlDir, coils });

      // 頂点カール
      c.fillStyle = paletteHex.hi;
      c.beginPath();
      c.moveTo(curlDir * width * 0.14, -height * 0.56);
      c.quadraticCurveTo(curlDir * width * 0.36, -height * 0.42, curlDir * width * 0.08, -height * 0.33);
      c.closePath();
      c.fill();

      if (sprinkles) {
        const cols = ['#e11d48', '#2dd4bf', '#f59e0b', '#ffffff'];
        for (let i = 0; i < 10; i++) {
          const sx = Math.sin(i * 2.3) * width * 0.26;
          const sy = -height * 0.32 + i * (height * 0.065);
          c.fillStyle = cols[i % cols.length];
          c.beginPath();
          c.arc(sx, sy, 3.2, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    },

    waffleCone(c, opts) {
      const { cx = 0, yTop = 2, wTop = 76, wBot = 24, hCone = 88, dripColor = '#fff8eb', dripDeepColor = '#d9b99b' } = opts;
      c.save();
      const g = c.createLinearGradient(cx - wTop, yTop, cx + wTop, yTop + hCone);
      g.addColorStop(0, '#ffe4a8');
      g.addColorStop(0.45, '#e59f49');
      g.addColorStop(0.85, '#b8681e');
      g.addColorStop(1, '#592705');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(cx - wTop, yTop);
      c.lineTo(cx + wTop, yTop);
      c.lineTo(cx + wBot, yTop + hCone);
      c.quadraticCurveTo(cx, yTop + hCone + 10, cx - wBot, yTop + hCone);
      c.closePath();
      c.fill();

      c.save();
      c.clip();
      c.strokeStyle = 'rgba(89, 39, 5, 0.38)';
      c.lineWidth = 2;
      for (let d = -hCone; d < wTop * 2 + hCone; d += 14) {
        c.beginPath();
        c.moveTo(cx - wTop + d, yTop);
        c.lineTo(cx - wTop + d - hCone * 0.7, yTop + hCone + 10);
        c.moveTo(cx - wTop + d, yTop + hCone + 10);
        c.lineTo(cx - wTop + d - hCone * 0.7, yTop);
        c.stroke();
      }
      c.restore();

      if (dripColor) {
        const dg = c.createLinearGradient(cx, yTop, cx, yTop + 26);
        dg.addColorStop(0, dripColor);
        dg.addColorStop(1, dripDeepColor);
        c.fillStyle = dg;
        c.beginPath();
        c.moveTo(cx - wTop, yTop);
        for (let i = -3; i <= 3; i++) {
          const px = cx + (i / 3) * wTop;
          const drop = (Math.abs(i) % 2 === 1 ? 22 : 10);
          c.quadraticCurveTo(px - wTop * 0.1, yTop + drop, px, yTop + 5);
        }
        c.lineTo(cx + wTop, yTop);
        c.closePath();
        c.fill();
      }
      c.restore();
    },

    glossyCherry(c, cx, cy, cr, stemSide = 1, stemLen = 36) {
      c.save();
      const g = c.createRadialGradient(cx - cr * 0.35, cy - cr * 0.35, 1, cx, cy, cr);
      g.addColorStop(0, '#ff8fa3');
      g.addColorStop(0.45, '#d90429');
      g.addColorStop(1, '#4a000d');
      c.fillStyle = g;
      c.beginPath();
      c.arc(cx, cy, cr, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = 'rgba(255,255,255,0.82)';
      c.beginPath();
      c.ellipse(cx - cr * 0.35, cy - cr * 0.34, cr * 0.22, cr * 0.12, -0.5, 0, Math.PI * 2);
      c.fill();

      c.strokeStyle = '#558b2f';
      c.lineWidth = Math.max(2, cr * 0.13);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(cx, cy - cr * 0.75);
      c.quadraticCurveTo(cx + stemSide * stemLen * 0.3, cy - cr - stemLen * 0.7, cx + stemSide * stemLen * 0.75, cy - cr - stemLen * 0.65);
      c.stroke();
      c.restore();
    },

    chocolateSquare(c, cx, cy, w, h, angle = -0.5) {
      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      const g = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      g.addColorStop(0, '#784428');
      g.addColorStop(0.5, '#4a2310');
      g.addColorStop(1, '#220d04');
      c.fillStyle = g;
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 4);
      c.fill();
      c.strokeStyle = 'rgba(255,220,190,0.35)';
      c.lineWidth = 1.5;
      traceRoundedRect(c, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 2);
      c.stroke();
      c.restore();
    },

    glassVessel(c, opts) {
      const { wTop, wBot, yTop, hCup, tint = '#dff4ff', innerColor = null, sauceColor = null, hasStem = false, stemH = 24, footW = 46 } = opts;
      c.save();
      if (hasStem) {
        const footY = yTop + hCup + stemH;
        c.fillStyle = tint;
        c.beginPath();
        c.ellipse(0, footY + 4, footW, 14, 0, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = 'rgba(65, 95, 130, 0.65)';
        c.lineWidth = 2.2;
        c.stroke();

        c.fillStyle = 'rgba(210, 238, 255, 0.85)';
        c.beginPath();
        c.moveTo(-14, yTop + hCup - 2);
        c.lineTo(-17, footY + 2);
        c.lineTo(17, footY + 2);
        c.lineTo(14, yTop + hCup - 2);
        c.closePath();
        c.fill();
        c.stroke();
      } else {
        c.fillStyle = tint;
        c.beginPath();
        c.ellipse(0, yTop + hCup + 4, wBot * 0.9, 13, 0, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = 'rgba(65, 95, 130, 0.65)';
        c.lineWidth = 2.2;
        c.stroke();
      }

      const g = c.createLinearGradient(-wTop, yTop, wTop, yTop + hCup);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.5, innerColor || tint);
      g.addColorStop(1, sauceColor || 'rgba(110,160,205,0.85)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(-wTop, yTop);
      c.lineTo(wTop, yTop);
      c.lineTo(wBot, yTop + hCup);
      c.quadraticCurveTo(0, yTop + hCup + 14, -wBot, yTop + hCup);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(55, 92, 130, 0.68)';
      c.lineWidth = 2.6;
      c.stroke();

      c.strokeStyle = 'rgba(255,255,255,0.82)';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(-wTop * 0.72, yTop + 6);
      c.lineTo(-wBot * 0.65, yTop + hCup - 6);
      c.stroke();
      c.restore();
    },

    citrusSlice(c, cx, cy, r, peelCol, fleshCol) {
      c.save();
      c.fillStyle = peelCol;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = fleshCol;
      c.beginPath();
      c.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },

    mintLeaf(c, lx, ly, len, angle) {
      c.save();
      c.translate(lx, ly);
      c.rotate(angle);
      c.fillStyle = '#47bf35';
      c.beginPath();
      c.ellipse(len * 0.5, 0, len * 0.5, len * 0.24, 0, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#155e18';
      c.lineWidth = 1.4;
      c.stroke();
      c.restore();
    },

    strawberry(c, bx, by, br, angle = 0) {
      c.save();
      c.translate(bx, by);
      c.rotate(angle);
      c.fillStyle = '#e60f36';
      c.beginPath();
      c.moveTo(0, br);
      c.quadraticCurveTo(-br * 1.1, -br * 0.2, -br * 0.65, -br * 0.85);
      c.quadraticCurveTo(0, -br * 0.65, br * 0.65, -br * 0.85);
      c.quadraticCurveTo(br * 1.1, -br * 0.2, 0, br);
      c.fill();
      c.fillStyle = '#38b000';
      c.beginPath();
      c.ellipse(0, -br * 0.82, br * 0.55, br * 0.22, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },

    wafer(c, wx, wy, w, h, angle) {
      c.save();
      c.translate(wx, wy);
      c.rotate(angle);
      c.fillStyle = '#e0a253';
      traceRoundedRect(c, -w / 2, -h / 2, w, h, 4);
      c.fill();
      c.strokeStyle = '#6e3c0b';
      c.lineWidth = 1.8;
      c.stroke();
      c.restore();
    },
  });


  api.SPRITE_BASE_RADIUS = SPRITE_BASE_RADIUS;
  api.SPRITE_CANVAS_SIZE = SPRITE_CANVAS_SIZE;
  api.SPRITE_CENTER_OFFSET_Y = SPRITE_CENTER_OFFSET_Y;
  api.IceArtKit = IceArtKit;
})(window.TropicalIceMerge);
