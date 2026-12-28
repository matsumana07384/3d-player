(function (api) {
  'use strict';
  const { ICE_SPECS, Math2D, getIceSpec, IceArtKit, SPRITE_BASE_RADIUS, SPRITE_CANVAS_SIZE, SPRITE_CENTER_OFFSET_Y } = api;

  const ICE_RENDER_RECIPES = Object.freeze({
    1(c, spec) {
      IceArtKit.mintLeaf(c, 22, -46, 36, -0.5);
      IceArtKit.scoop(c, 0, -18, 63, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 1);
      IceArtKit.glossyCherry(c, -16, -68, 16, 1, 28);
      IceArtKit.glassVessel(c, {
        wTop: 78, wBot: 52, yTop: 6, hCup: 54,
        tint: spec.glassTint, innerColor: '#56cfe1', sauceColor: '#0096c7',
        hasStem: false, fluted: true,
      });
    },
    2(c, spec) {
      IceArtKit.citrusSlice(c, -45, -42, 36, '#f59f00', '#ffe033', '#ffffbf', -0.4);
      IceArtKit.mintLeaf(c, 20, -56, 38, -0.45);
      IceArtKit.scoop(c, 5, -20, 60, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 2);
      IceArtKit.glassVessel(c, {
        wTop: 68, wBot: 43, yTop: 0, hCup: 74,
        tint: spec.glassTint, innerColor: '#fff066', sauceColor: '#e89f00',
        hasStem: false, fluted: true,
      });
    },
    3(c, spec) {
      IceArtKit.citrusSlice(c, -46, -42, 35, '#1e8238', '#9ef038', '#eaffb0', -0.35);
      IceArtKit.wafer(c, 36, -48, 26, 44, 0.38);
      IceArtKit.mintLeaf(c, -8, -56, 42, -1.2);
      IceArtKit.scoop(c, 2, -18, 61, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 3);
      IceArtKit.mintLeaf(c, 24, -10, 34, 0.15);
      IceArtKit.glassVessel(c, {
        wTop: 70, wBot: 43, yTop: 2, hCup: 73,
        tint: spec.glassTint, innerColor: '#9ef05a', sauceColor: '#2d9900',
        hasStem: false, fluted: true,
      });
    },
    4(c, spec) {
      IceArtKit.mintLeaf(c, -30, -54, 40, -2.2);
      IceArtKit.scoop(c, -26, -25, 48, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 4);
      IceArtKit.scoop(c, 25, -20, 46, '#fae8ff', '#d896ff', '#9d4edd', '#3c096c', 5);
      IceArtKit.glossyCherry(c, 0, -60, 16, 1, 30);
      IceArtKit.blueberry(c, 42, -4, 14);
      IceArtKit.blueberry(c, 21, -1, 13);
      IceArtKit.glassVessel(c, {
        wTop: 82, wBot: 42, yTop: 0, hCup: 52,
        tint: spec.glassTint, innerColor: '#c77dff', sauceColor: '#4a1082',
        hasStem: true, stemH: 25, footW: 44, fluted: true,
      });
    },
    5(c, spec) {
      IceArtKit.citrusSlice(c, -45, -42, 37, '#f76707', '#ffa922', '#fff3bf', -0.45);
      IceArtKit.mintLeaf(c, 16, -64, 44, -0.75);
      IceArtKit.mintLeaf(c, 28, -50, 36, -0.15);
      IceArtKit.scoop(c, -19, -25, 47, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 6);
      IceArtKit.scoop(c, 25, -21, 45, '#fff6cc', '#ffc93c', '#eb7d0e', '#943500', 7);
      IceArtKit.waffleCone(c, {
        cx: 0, yTop: -2, wTop: 70, wBot: 30, hCone: 96,
        dripColor: '#ffd166', dripDeepColor: '#d96b00',
      });
    },
    6(c, spec) {
      IceArtKit.mintLeaf(c, -44, -26, 44, -2.5);
      IceArtKit.strawberry(c, 34, -74, 24, 0.34);
      IceArtKit.softServeSwirl(c, 0, 8, 92, 114, {
        hi: '#fff0f6', main: '#ff8fab', mid: '#e04876', deep: '#800f33',
      }, { curlDir: 1, coils: 3.5, sprinkles: true });
      IceArtKit.scoop(c, -38, -10, 41, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 8);
      IceArtKit.scoop(c, 38, -10, 41, '#fff5f8', '#ffa8c2', '#e04876', '#8a1238', 9);
      IceArtKit.raspberry(c, 46, 2, 15);
      IceArtKit.glassVessel(c, {
        wTop: 88, wBot: 44, yTop: 6, hCup: 50,
        tint: spec.glassTint, innerColor: '#ff8fab', sauceColor: '#b80d40',
        hasStem: true, stemH: 24, footW: 46, fluted: true,
      });
    },
    7(c, spec) {
      // チョコミント・デラックス（刻印チョコバー＋ピコラロール＋3Dチョコソフト＋気泡ミント球）
      IceArtKit.chocolateSquare(c, -44, -64, 34, 52, -0.52);
      IceArtKit.rolledCookieStick(c, -56, -28, 15, 68, -0.68);
      IceArtKit.mintLeaf(c, 30, -56, 46, -0.55);
      IceArtKit.softServeSwirl(c, 4, 4, 86, 108, {
        hi: '#e6b89c', main: '#9c5227', mid: '#632c0d', deep: '#2b0f03',
      }, { curlDir: -1, coils: 3.4, sprinkles: true });
      IceArtKit.scoop(c, -34, -8, 44, '#d8fff5', '#68e8c8', '#22ad8c', '#0a5c48', 10);
      IceArtKit.scoop(c, 35, -8, 44, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 11);
      IceArtKit.mintLeaf(c, -50, 6, 38, -2.75);
      IceArtKit.waffleCone(c, {
        cx: 0, yTop: 6, wTop: 82, wBot: 40, hCone: 78,
        dripColor: '#4a200a', dripDeepColor: '#210b02',
      });
    },
    8(c, spec) {
      IceArtKit.citrusSlice(c, -50, -40, 32, '#f59f00', '#ffe033', '#ffffc2', -0.5);
      IceArtKit.wafer(c, 48, -42, 26, 46, 0.42);
      IceArtKit.softServeSwirl(c, 0, 4, 90, 114, {
        hi: '#ffffff', main: '#dcf3ff', mid: '#6ec4ff', deep: '#0b5cab',
      }, { curlDir: 1, coils: 3.6, sprinkles: true });
      IceArtKit.scoop(c, -37, -10, 44, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 12);
      IceArtKit.scoop(c, 37, -10, 44, '#e3f8ff', '#6ed3ff', '#168aad', '#083d66', 13);
      IceArtKit.glossyCherry(c, -2, -104, 16, 1, 34);
      IceArtKit.glassVessel(c, {
        wTop: 90, wBot: 44, yTop: 6, hCup: 54,
        tint: spec.glassTint, innerColor: '#5ec2ff', sauceColor: '#006ba6',
        hasStem: true, stemH: 25, footW: 48, scallopedRim: true, fluted: true,
      });
    },
    9(c, spec) {
      IceArtKit.mintLeaf(c, -48, -42, 46, -2.35);
      IceArtKit.strawberry(c, 36, -78, 24, 0.32);
      IceArtKit.softServeSwirl(c, 0, 6, 94, 116, {
        hi: '#fff5f7', main: '#ffa6be', mid: '#e84a78', deep: '#8a0e35',
      }, { curlDir: 1, coils: 3.6, sprinkles: true });
      IceArtKit.scoop(c, -39, -10, 45, spec.hiCol, spec.mainColor, spec.midCol, spec.deepCol, 14);
      IceArtKit.scoop(c, 39, -10, 45, '#fff2e6', '#ffad87', '#e85d3f', '#8c1d11', 15);
      IceArtKit.bananaSlice(c, -44, 4, 18, -0.25);
      IceArtKit.strawberry(c, 24, 2, 21, 0.16);
      IceArtKit.glossyCherry(c, -18, -74, 16, -1, 32);
      IceArtKit.glassVessel(c, {
        wTop: 92, wBot: 48, yTop: 8, hCup: 52,
        tint: spec.glassTint, innerColor: '#ff94ae', sauceColor: '#a81038',
        hasStem: true, stemH: 24, footW: 48, fluted: true,
      });
    },
    10(c) {
      // ロイヤルショコラ・トリプルソフトパフェ（参照画像の3本ソフト＋気泡アイス球＋ワッフルコーン＆フルーツ盛り）
      IceArtKit.chocolateSquare(c, -56, -72, 34, 52, -0.58);
      IceArtKit.rolledCookieStick(c, -68, -32, 15, 72, -0.72);
      IceArtKit.citrusSlice(c, 58, 2, 34, '#ea580c', '#fb923c', '#ffedd5', 0.35);
      IceArtKit.strawberry(c, 52, -82, 23, 0.36);
      IceArtKit.mintLeaf(c, 56, -42, 38, 0.25);
      IceArtKit.mintLeaf(c, -58, -2, 46, -2.55);

      // 左右の3Dチョコソフト＆ストロベリーソフト
      IceArtKit.softServeSwirl(c, -36, 4, 76, 106, {
        hi: '#e8bca0', main: '#9e5428', mid: '#632c0d', deep: '#290e02',
      }, { curlDir: -1, coils: 3.4, sprinkles: true, tilt: -0.14 });

      IceArtKit.softServeSwirl(c, 36, 4, 76, 104, {
        hi: '#fff0f5', main: '#ff94b2', mid: '#e04876', deep: '#820f34',
      }, { curlDir: 1, coils: 3.4, sprinkles: true, tilt: 0.14 });

      // 中央の王道バニラ3Dソフトクリーム
      IceArtKit.softServeSwirl(c, 0, 8, 86, 118, {
        hi: '#ffffff', main: '#fff9eb', mid: '#e3d5c1', deep: '#9c8368',
      }, { curlDir: 1, coils: 3.7, sprinkles: true });

      // 裾を彩るリアル気泡ミントアイス＆ストロベリーアイス球
      IceArtKit.scoop(c, -44, 14, 38, '#dcfff8', '#6ee7d2', '#22a892', '#0a5448', 16);
      IceArtKit.scoop(c, 44, 14, 38, '#dcfff8', '#6ee7d2', '#22a892', '#0a5448', 17);
      IceArtKit.scoop(c, -22, 22, 37, '#ffe8ef', '#ff8da8', '#d93864', '#7a0d2b', 18);

      // 中央ワッフルコーン＆とろけるメルトクリーム垂れ
      IceArtKit.waffleCone(c, {
        cx: 0, yTop: 8, wTop: 52, wBot: 16, hCone: 82,
        dripColor: '#fff6eb', dripDeepColor: '#c99b84',
      });

      // 艶チェリー＆完熟イチゴ＆フレッシュミントの豪華ガーニッシュ
      IceArtKit.glossyCherry(c, -1, -104, 16, 1, 38);
      IceArtKit.glossyCherry(c, 19, -56, 15, 1, 34);
      IceArtKit.mintLeaf(c, 16, 36, 40, -0.7);
      IceArtKit.strawberry(c, 26, 48, 22, 0.22);
      IceArtKit.glossyCherry(c, -8, 56, 16, 1, 30);
      IceArtKit.glossyCherry(c, -38, 48, 15, -1, 28);
    },
  });

  function createIceSpriteAtlas() {
    const cache = new Map();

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

    return Object.freeze({
      buildAll() {
        if (cache.size === ICE_SPECS.length) return;
        for (let lv = 1; lv <= ICE_SPECS.length; lv++) {
          cache.set(lv, renderLevelOffscreen(lv));
        }
      },
      draw(targetCtx, level, cx, cy, radius, scale = 1, withShadow = true) {
        if (cache.size < ICE_SPECS.length) this.buildAll();
        const spec = getIceSpec(level);
        const sprite = cache.get(spec.level);

        targetCtx.save();
        targetCtx.translate(cx, cy);
        targetCtx.scale(scale, scale);

        if (withShadow) {
          const shGrad = targetCtx.createRadialGradient(2, radius * 0.66, radius * 0.08, 3, radius * 0.68, radius * 0.96);
          shGrad.addColorStop(0, 'rgba(62, 28, 6, 0.42)');
          shGrad.addColorStop(0.55, 'rgba(78, 38, 10, 0.22)');
          shGrad.addColorStop(1, 'rgba(78, 38, 10, 0)');
          targetCtx.fillStyle = shGrad;
          targetCtx.beginPath();
          targetCtx.ellipse(2, radius * 0.66, radius * 0.96, radius * 0.46, 0, 0, Math.PI * 2);
          targetCtx.fill();
        }

        const ratio = radius / SPRITE_BASE_RADIUS;
        const drawSize = SPRITE_CANVAS_SIZE * ratio;
        const offsetY = -SPRITE_CENTER_OFFSET_Y * ratio;
        targetCtx.drawImage(sprite, -drawSize / 2, -drawSize / 2 + offsetY, drawSize, drawSize);
        targetCtx.restore();
      },
    });
  }


  api.createIceSpriteAtlas = createIceSpriteAtlas;
})(window.TropicalIceMerge);
