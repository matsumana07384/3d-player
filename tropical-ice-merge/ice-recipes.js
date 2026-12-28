(function (api) {
  'use strict';
  const { ICE_SPECS, Math2D, getIceSpec, IceArtKit, SPRITE_BASE_RADIUS, SPRITE_CANVAS_SIZE, SPRITE_CENTER_OFFSET_Y } = api;

  const ICE_RENDER_RECIPES = Object.freeze({
    1(c, s) {
      IceArtKit.mintLeaf(c, 22, -46, 36, -0.5);
      IceArtKit.scoop(c, 0, -18, 63, s.hiCol, s.mainColor, s.midCol, s.deepCol, 101);
      IceArtKit.glossyCherry(c, -16, -66, 15, 1, 26);
      IceArtKit.glassVessel(c, { wTop: 76, wBot: 50, yTop: 6, hCup: 54, tint: s.glassTint, innerColor: '#56cfe1', sauceColor: '#0096c7' });
    },
    2(c, s) {
      IceArtKit.citrusSlice(c, -45, -42, 32, '#f59f00', '#ffe033');
      IceArtKit.scoop(c, 5, -20, 60, s.hiCol, s.mainColor, s.midCol, s.deepCol, 202);
      IceArtKit.glassVessel(c, { wTop: 68, wBot: 43, yTop: 0, hCup: 74, tint: s.glassTint, innerColor: '#fff066', sauceColor: '#e89f00' });
    },
    3(c, s) {
      IceArtKit.citrusSlice(c, -46, -42, 32, '#1e8238', '#9ef038');
      IceArtKit.wafer(c, 36, -48, 26, 44, 0.38);
      IceArtKit.scoop(c, 2, -18, 61, s.hiCol, s.mainColor, s.midCol, s.deepCol, 303);
      IceArtKit.glassVessel(c, { wTop: 70, wBot: 43, yTop: 2, hCup: 73, tint: s.glassTint, innerColor: '#9ef05a', sauceColor: '#2d9900' });
    },
    4(c, s) {
      IceArtKit.scoop(c, -26, -25, 48, s.hiCol, s.mainColor, s.midCol, s.deepCol, 404);
      IceArtKit.scoop(c, 25, -20, 46, '#fae8ff', '#d896ff', '#9d4edd', '#3c096c', 405);
      IceArtKit.glossyCherry(c, 0, -58, 15, 1, 28);
      IceArtKit.glassVessel(c, { wTop: 80, wBot: 40, yTop: 0, hCup: 52, tint: s.glassTint, innerColor: '#c77dff', sauceColor: '#4a1082', hasStem: true });
    },
    5(c, s) {
      IceArtKit.citrusSlice(c, -45, -42, 34, '#f76707', '#ffa922');
      IceArtKit.scoop(c, -19, -25, 47, s.hiCol, s.mainColor, s.midCol, s.deepCol, 505);
      IceArtKit.scoop(c, 25, -21, 45, '#fff6cc', '#ffc93c', '#eb7d0e', '#943500', 506);
      IceArtKit.waffleCone(c, { cx: 0, yTop: -2, wTop: 70, wBot: 30, hCone: 92, dripColor: '#ffd166', dripDeepColor: '#d96b00' });
    },
    6(c, s) {
      IceArtKit.strawberry(c, 34, -72, 22, 0.34);
      IceArtKit.softServeSwirl(c, 0, 8, 90, 110, { hi: '#fff0f6', main: '#ff8fab', mid: '#e04876', deep: '#800f33' }, { sprinkles: true });
      IceArtKit.glassVessel(c, { wTop: 86, wBot: 42, yTop: 6, hCup: 50, tint: s.glassTint, innerColor: '#ff8fab', sauceColor: '#b80d40', hasStem: true });
    },
    7(c, s) {
      IceArtKit.chocolateSquare(c, -44, -62, 32, 48, -0.52);
      IceArtKit.softServeSwirl(c, 4, 4, 84, 106, { hi: '#e6b89c', main: '#9c5227', mid: '#632c0d', deep: '#2b0f03' }, { curlDir: -1, sprinkles: true });
      IceArtKit.waffleCone(c, { cx: 0, yTop: 6, wTop: 80, wBot: 38, hCone: 76, dripColor: '#4a200a', dripDeepColor: '#210b02' });
    },
    8(c, s) {
      IceArtKit.citrusSlice(c, -48, -40, 30, '#f59f00', '#ffe033');
      IceArtKit.softServeSwirl(c, 0, 4, 88, 112, { hi: '#ffffff', main: '#dcf3ff', mid: '#6ec4ff', deep: '#0b5cab' }, { sprinkles: true });
      IceArtKit.glossyCherry(c, -2, -98, 15, 1, 30);
      IceArtKit.glassVessel(c, { wTop: 88, wBot: 42, yTop: 6, hCup: 52, tint: s.glassTint, innerColor: '#5ec2ff', sauceColor: '#006ba6', hasStem: true });
    },
    9(c, s) {
      IceArtKit.strawberry(c, 36, -74, 22, 0.32);
      IceArtKit.softServeSwirl(c, 0, 6, 92, 114, { hi: '#fff5f7', main: '#ffa6be', mid: '#e84a78', deep: '#8a0e35' }, { sprinkles: true });
      IceArtKit.glassVessel(c, { wTop: 90, wBot: 46, yTop: 8, hCup: 50, tint: s.glassTint, innerColor: '#ff94ae', sauceColor: '#a81038', hasStem: true });
    },
    10() {
      IceArtKit.chocolateSquare(c, -56, -68, 32, 48, -0.58);
      IceArtKit.strawberry(c, 52, -76, 22, 0.36);
      IceArtKit.softServeSwirl(c, -36, 4, 74, 102, { hi: '#e8bca0', main: '#9e5428', mid: '#632c0d', deep: '#290e02' }, { curlDir: -1, tilt: -0.14 });
      IceArtKit.softServeSwirl(c, 36, 4, 74, 102, { hi: '#fff0f5', main: '#ff94b2', mid: '#e04876', deep: '#820f34' }, { curlDir: 1, tilt: 0.14 });
      IceArtKit.softServeSwirl(c, 0, 8, 84, 114, { hi: '#ffffff', main: '#fff9eb', mid: '#e3d5c1', deep: '#9c8368' }, { sprinkles: true });
      IceArtKit.waffleCone(c, { cx: 0, yTop: 8, wTop: 52, wBot: 16, hCone: 80, dripColor: '#fff6eb', dripDeepColor: '#c99b84' });
      IceArtKit.glossyCherry(c, -1, -98, 15, 1, 32);
    },
  });

  function createIceSpriteAtlas() {
    const cache = new Map();
    let nextLevelToBuild = 1;
    let isBuilding = false;

    function renderLevelOffscreen(level) {
      const off = document.createElement('canvas');
      off.width = SPRITE_CANVAS_SIZE;
      off.height = SPRITE_CANVAS_SIZE;
      const c = off.getContext('2d');
      const spec = getIceSpec(level);
      const recipe = ICE_RENDER_RECIPES[spec.level] || ICE_RENDER_RECIPES[10];

      c.save();
      c.translate(SPRITE_CANVAS_SIZE / 2, SPRITE_CANVAS_SIZE / 2 + SPRITE_CENTER_OFFSET_Y);
      recipe(c, spec);
      c.restore();
      return off;
    }

    function ensureLevelCached(level) {
      const spec = getIceSpec(level);
      if (cache.has(spec.level)) return cache.get(spec.level);
      try {
        const sprite = renderLevelOffscreen(spec.level);
        cache.set(spec.level, sprite);
        return sprite;
      } catch (_) {
        cache.set(spec.level, null);
        return null;
      }
    }

    function buildNextChunk() {
      if (!isBuilding) return;
      const batchEnd = Math.min(ICE_SPECS.length, nextLevelToBuild);
      while (nextLevelToBuild <= batchEnd) {
        ensureLevelCached(nextLevelToBuild);
        nextLevelToBuild += 1;
      }
      if (nextLevelToBuild <= ICE_SPECS.length) {
        requestAnimationFrame(buildNextChunk);
      } else {
        isBuilding = false;
      }
    }

    return Object.freeze({
      buildAll() {
        // 起動直後に全種類を生成せず、最初に使う範囲だけ準備して残りを分割する。
        for (let level = 1; level <= 3; level++) ensureLevelCached(level);
        nextLevelToBuild = 4;
        if (!isBuilding && nextLevelToBuild <= ICE_SPECS.length) {
          isBuilding = true;
          requestAnimationFrame(buildNextChunk);
        }
      },
      draw(targetCtx, level, cx, cy, radius, scale = 1, withShadow = true) {
        const spec = getIceSpec(level);
        const sprite = ensureLevelCached(spec.level);

        targetCtx.save();
        targetCtx.translate(cx, cy);
        targetCtx.scale(scale, scale);

        if (withShadow) {
          targetCtx.fillStyle = 'rgba(62, 28, 6, 0.24)';
          targetCtx.beginPath();
          targetCtx.ellipse(2, radius * 0.66, radius * 0.94, radius * 0.42, 0, 0, Math.PI * 2);
          targetCtx.fill();
        }

        if (sprite) {
          const ratio = radius / SPRITE_BASE_RADIUS;
          const drawSize = SPRITE_CANVAS_SIZE * ratio;
          const offsetY = -SPRITE_CENTER_OFFSET_Y * ratio;
          targetCtx.drawImage(sprite, -drawSize / 2, -drawSize / 2 + offsetY, drawSize, drawSize);
        } else {
          // フォールバック基本図形（アトラス生成失敗時でも起動・描画を止めない）
          targetCtx.fillStyle = spec.mainColor;
          targetCtx.beginPath();
          targetCtx.arc(0, 0, radius, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.strokeStyle = '#ffffff';
          targetCtx.lineWidth = 3;
          targetCtx.stroke();
        }
        targetCtx.restore();
      },
    });
  }


  api.createIceSpriteAtlas = createIceSpriteAtlas;
})(window.TropicalIceMerge);
