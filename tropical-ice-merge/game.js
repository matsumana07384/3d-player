/**
 * トロピカル・アイスマージ（完全版・耐障害性強化）
 * KISS / YAGNI / DRY / SOLID / CQS に基づき、オフスクリーン描画キャッシュと
 * 例外耐性のあるゲームループ・安全ストレージ・DOMガードを統合。
 */
(() => {
  'use strict';

  if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, radii) {
      const r = typeof radii === 'number' ? radii : (Array.isArray(radii) ? radii[0] : 0);
      this.moveTo(x + r, y);
      this.lineTo(x + w - r, y);
      this.quadraticCurveTo(x + w, y, x + w, y + r);
      this.lineTo(x + w, y + h - r);
      this.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      this.lineTo(x + r, y + h);
      this.quadraticCurveTo(x, y + h, x, y + h - r);
      this.lineTo(x, y + r);
      this.quadraticCurveTo(x, y, x + r, y);
      this.closePath();
    };
  }

  // ==========================================
  // 1. ドメイン定数・難易度テーブル
  // ==========================================
  const VIEWPORT = Object.freeze({ width: 540, height: 960, centerX: 270 });

  const TABLE_BOUNDS = Object.freeze({
    left: 62,
    right: 478,
    top: 282,
    bottom: 804,
    lineY: 668,
    spawnY: 736,
    framePad: 17,
  });

  const UI_LAYOUT = Object.freeze({
    playableTopY: 120,
    cancelZoneY: 848,
    scoreBadge: Object.freeze({ x: 98, y: 74, coinTargetX: 72, coinTargetY: 74 }),
    orderTicket: Object.freeze({ x: 270, y: 186, deliveryTargetY: 192 }),
    nextPreview: Object.freeze({ x: 446, y: 122 }),
    evolutionBoard: Object.freeze({ x: 54, y: 852, width: 432, height: 78, cacheOffsetY: 820 }),
  });

  const PHYSICS_CONFIG = Object.freeze({
    launchSpeed: 1150,
    substeps: 4,
    slideFrictionBase: 0.115,
    stopSpeedThreshold: 15,
    sideWallBounce: 0.56,
    topWallBounce: 0.05,
    topWallSideDamping: 0.55,
    bottomWallBounce: 0.3,
    iceRestitution: 0.65,
    reloadDelaySec: 0.42,
    maxReloadWaitSec: 0.55,
    aimMaxTiltRad: 0.54,
    maxIceLevel: 10,
    maxLevelMergeBonus: 6000,
  });

  const DIFFICULTY_SPECS = Object.freeze({
    easy: Object.freeze({
      id: 'easy',
      badgeText: 'LV.1 かんたん',
      badgeBg: '#10b981',
      rewardMultiplier: 1.0,
      dangerLimitSec: 1.65,
      firstOrderLevel: 3,
      minOrderFloor: 3,
      maxOrderCap: 7,
      initialIces: Object.freeze([
        Object.freeze({ x: 195, y: 370, level: 1 }),
        Object.freeze({ x: 345, y: 370, level: 2 }),
      ]),
    }),
    normal: Object.freeze({
      id: 'normal',
      badgeText: 'LV.2 ふつう',
      badgeBg: '#f59e0b',
      rewardMultiplier: 1.25,
      dangerLimitSec: 1.35,
      firstOrderLevel: 4,
      minOrderFloor: 3,
      maxOrderCap: 10,
      initialIces: Object.freeze([
        Object.freeze({ x: 175, y: 390, level: 2 }),
        Object.freeze({ x: 365, y: 390, level: 1 }),
        Object.freeze({ x: 270, y: 345, level: 3 }),
      ]),
    }),
    hard: Object.freeze({
      id: 'hard',
      badgeText: 'LV.3 むずかしい',
      badgeBg: '#f43f5e',
      rewardMultiplier: 1.6,
      dangerLimitSec: 1.08,
      firstOrderLevel: 5,
      minOrderFloor: 4,
      maxOrderCap: 10,
      initialIces: Object.freeze([
        Object.freeze({ x: 135, y: 345, level: 3 }),
        Object.freeze({ x: 270, y: 340, level: 4 }),
        Object.freeze({ x: 405, y: 345, level: 2 }),
        Object.freeze({ x: 185, y: 430, level: 1 }),
        Object.freeze({ x: 355, y: 430, level: 3 }),
      ]),
    }),
  });

  const DEFAULT_DIFFICULTY_ID = 'normal';

  function getDifficultySpec(difficultyId) {
    return DIFFICULTY_SPECS[difficultyId] || DIFFICULTY_SPECS[DEFAULT_DIFFICULTY_ID];
  }

  const ICE_SPECS = Object.freeze([
    Object.freeze({ level: 1,  name: 'ソーダミニカップ',       radius: 22, mass: 1.0,  reward: 120,  hiCol: '#c4f5ff', mainColor: '#48cae4', midCol: '#0096c7', deepCol: '#023e8a', glassTint: '#bceeff' }),
    Object.freeze({ level: 2,  name: 'レモンシャーベット',     radius: 26, mass: 1.25, reward: 180,  hiCol: '#ffffd8', mainColor: '#fff05a', midCol: '#f5cb14', deepCol: '#c48a00', glassTint: '#eef9ff' }),
    Object.freeze({ level: 3,  name: 'メロンライムカップ',     radius: 31, mass: 1.55, reward: 260,  hiCol: '#e9ffdb', mainColor: '#9ef05a', midCol: '#57cc33', deepCol: '#247a14', glassTint: '#e6fff0' }),
    Object.freeze({ level: 4,  name: 'グレープサンデー',       radius: 36, mass: 1.9,  reward: 400,  hiCol: '#f3d9ff', mainColor: '#c77dff', midCol: '#8e3be0', deepCol: '#480ca8', glassTint: '#efe3ff' }),
    Object.freeze({ level: 5,  name: 'マンゴーパフェグラス',   radius: 41, mass: 2.3,  reward: 600,  hiCol: '#fff0c2', mainColor: '#ffb72b', midCol: '#f4790b', deepCol: '#a83c00', glassTint: '#fff3e0' }),
    Object.freeze({ level: 6,  name: 'ストロベリーサンデー',   radius: 47, mass: 2.8,  reward: 900,  hiCol: '#ffe5ee', mainColor: '#ff8fab', midCol: '#e84a78', deepCol: '#99153e', glassTint: '#ffe8f0' }),
    Object.freeze({ level: 7,  name: 'チョコミントパフェ',     radius: 53, mass: 3.4,  reward: 1300, hiCol: '#dcfff4', mainColor: '#72efca', midCol: '#2bc499', deepCol: '#0d7055', glassTint: '#defcf9' }),
    Object.freeze({ level: 8,  name: 'ブルーハワイデラックス', radius: 60, mass: 4.1,  reward: 1900, hiCol: '#dff4ff', mainColor: '#5ec2ff', midCol: '#1682e8', deepCol: '#093b8c', glassTint: '#e0f2ff' }),
    Object.freeze({ level: 9,  name: 'ピーチベリーパフェ',     radius: 68, mass: 4.9,  reward: 2800, hiCol: '#ffe8ef', mainColor: '#ff94ae', midCol: '#eb3b6a', deepCol: '#8f0e34', glassTint: '#ffebf1' }),
    Object.freeze({ level: 10, name: 'ロイヤルショコラパフェ', radius: 77, mass: 5.9,  reward: 4500, hiCol: '#fffdf0', mainColor: '#fff1b8', midCol: '#e6c068', deepCol: '#9c6e21', glassTint: '#fff5e6' }),
  ]);

  // ==========================================
  // 2. 汎用数学・Canvas補助ユーティリティ
  // ==========================================
  const Math2D = Object.freeze({
    clamp(value, min, max) {
      return Math.max(min, Math.min(max, value));
    },
    finiteOr(value, fallback) {
      return Number.isFinite(value) ? value : fallback;
    },
    quadBezier(p0, p1, p2, t) {
      const inv = 1 - t;
      return inv * inv * p0 + 2 * inv * t * p1 + t * t * p2;
    },
    quadBezierPoint(x0, y0, cx, cy, x1, y1, t) {
      return {
        x: Math2D.quadBezier(x0, cx, x1, t),
        y: Math2D.quadBezier(y0, cy, y1, t),
      };
    },
    createSeededRandom(seed) {
      let s = seed % 2147483647;
      if (s <= 0) s += 2147483646;
      return () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    },
  });

  function getIceSpec(level) {
    const safeIndex = Math2D.clamp((level | 0) - 1, 0, ICE_SPECS.length - 1);
    return ICE_SPECS[safeIndex];
  }

  function traceRoundedRect(c, x, y, w, h, r) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
  }

  // ==========================================
  // 3. 安全なストレージ＆Web Audio効果音（メモリフォールバック内蔵）
  // ==========================================
  function createHighScoreRepository(storageKeyPrefix) {
    const scoresByLevel = { easy: 0, normal: 0, hard: 0 };
    let memoryFallback = '';

    function safeReadStorage(key) {
      try {
        return window.localStorage ? window.localStorage.getItem(key) : null;
      } catch (_) {
        return null;
      }
    }

    function safeWriteStorage(key, value) {
      try {
        if (window.localStorage) window.localStorage.setItem(key, value);
      } catch (_) {
        memoryFallback = value;
      }
    }

    const legacyBest = parseInt(safeReadStorage(storageKeyPrefix) || memoryFallback || '0', 10) || 0;
    const rawJson = safeReadStorage(`${storageKeyPrefix}_by_level`);
    if (rawJson) {
      try {
        const parsed = JSON.parse(rawJson);
        Object.keys(scoresByLevel).forEach((id) => {
          scoresByLevel[id] = Math.max(0, parseInt(parsed?.[id] || '0', 10) || 0);
        });
      } catch (_) {}
    }
    if (legacyBest > scoresByLevel.normal) {
      scoresByLevel.normal = legacyBest;
    }

    return Object.freeze({
      getBestScore(difficultyId = DEFAULT_DIFFICULTY_ID) {
        const spec = getDifficultySpec(difficultyId);
        return scoresByLevel[spec.id] || 0;
      },
      getOverallBestScore() {
        return Math.max(scoresByLevel.easy, scoresByLevel.normal, scoresByLevel.hard);
      },
      recordScore(difficultyId, candidateScore) {
        const spec = getDifficultySpec(difficultyId);
        const safeScore = Math2D.finiteOr(candidateScore, 0);
        const current = scoresByLevel[spec.id] || 0;
        if (safeScore <= current) return;
        scoresByLevel[spec.id] = safeScore;
        const overall = Math.max(scoresByLevel.easy, scoresByLevel.normal, scoresByLevel.hard);
        safeWriteStorage(`${storageKeyPrefix}_by_level`, JSON.stringify(scoresByLevel));
        safeWriteStorage(storageKeyPrefix, String(overall));
      },
    });
  }

  function createSoundPlayer() {
    let audioCtx = null;
    let enabled = true;
    let lastClinkTime = 0;
    let lastWarnTime = 0;

    function scheduleTone({ type, startFreq, endFreq = null, startTime, attack = 0, duration, peakGain }) {
      if (!enabled || !audioCtx) return;
      try {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(startFreq, startTime);
        if (endFreq !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration * 0.85);
        }

        if (attack > 0) {
          gain.gain.setValueAtTime(0.001, startTime);
          gain.gain.linearRampToValueAtTime(peakGain, startTime + attack);
        } else {
          gain.gain.setValueAtTime(peakGain, startTime);
        }
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

        osc.connect(gain).connect(audioCtx.destination);
        osc.start(startTime);
        osc.stop(startTime + duration + 0.015);
      } catch (_) {}
    }

    return Object.freeze({
      isEnabled() {
        return enabled;
      },
      unlock() {
        try {
          if (!audioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) audioCtx = new AudioCtx();
          }
          if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
        } catch (_) {}
      },
      toggleEnabled() {
        enabled = !enabled;
      },
      playSlide() {
        if (!enabled || !audioCtx) return;
        scheduleTone({ type: 'sine', startFreq: 260, endFreq: 610, startTime: audioCtx.currentTime, attack: 0.02, duration: 0.15, peakGain: 0.14 });
      },
      playClink(intensity = 0.5) {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        if (now - lastClinkTime < 0.045) return;
        lastClinkTime = now;
        const peakGain = Math2D.clamp(Math2D.finiteOr(intensity, 0.4) * 0.15, 0.025, 0.16);
        const baseFreq = 760 + Math.random() * 260;
        scheduleTone({ type: 'triangle', startFreq: baseFreq, endFreq: baseFreq * 1.32, startTime: now, duration: 0.065, peakGain });
      },
      playMerge(newLevel) {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const base = 370 + newLevel * 38;
        [base, base * 1.25, base * 1.5].forEach((freq, idx) => {
          scheduleTone({ type: idx === 2 ? 'triangle' : 'sine', startFreq: freq, endFreq: freq * 1.08, startTime: now + idx * 0.045, attack: 0.015, duration: 0.16, peakGain: 0.16 });
        });
      },
      playOrderComplete(combo = 1) {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const pitchBoost = Math.min(1.35, 1 + (combo - 1) * 0.08);
        [587.33, 783.99, 987.77, 1174.66, 1567.98].forEach((note, idx) => {
          scheduleTone({ type: 'triangle', startFreq: note * pitchBoost, startTime: now + idx * 0.06, attack: 0.015, duration: 0.28, peakGain: 0.2 });
        });
      },
      playDangerTick() {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        if (now - lastWarnTime < 0.28) return;
        lastWarnTime = now;
        scheduleTone({ type: 'sawtooth', startFreq: 520, endFreq: 420, startTime: now, duration: 0.13, peakGain: 0.08 });
      },
      playGameOver() {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        [440, 392, 349.23, 293.66].forEach((freq, idx) => {
          scheduleTone({ type: 'sine', startFreq: freq, startTime: now + idx * 0.14, duration: 0.28, peakGain: 0.18 });
        });
      },
    });
  }

  // ==========================================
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

      c.putImageData(image, cx - size / 2, cy - size / 2);
      c.save();
      c.fillStyle = 'rgba(255,255,255,0.62)';
      c.beginPath();
      c.ellipse(cx - radius * 0.36, cy - radius * 0.4, radius * 0.25, radius * 0.13, -0.55, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    return Object.freeze({ renderScoop });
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

      const tiers = Math.max(3, Math.round(coils));
      for (let i = tiers - 1; i >= 0; i--) {
        const t = i / tiers;
        const y = height * 0.36 - t * height * 0.76;
        const rx = width * (0.48 - t * 0.34);
        const ry = height * 0.145;
        const ox = curlDir * t * width * 0.12;

        const g = c.createLinearGradient(ox - rx, y - ry, ox + rx, y + ry);
        g.addColorStop(0, paletteHex.hi);
        g.addColorStop(0.45, paletteHex.main);
        g.addColorStop(0.82, paletteHex.mid);
        g.addColorStop(1, paletteHex.deep);
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(ox, y, rx, ry, curlDir * 0.12, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 1.6;
        c.strokeStyle = 'rgba(70, 30, 10, 0.22)';
        c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.42)';
        c.lineWidth = 2.2;
        c.beginPath();
        c.ellipse(ox - rx * 0.1, y - ry * 0.28, rx * 0.62, ry * 0.28, curlDir * 0.12, Math.PI * 1.05, Math.PI * 1.72);
        c.stroke();
      }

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
  // 5. ドメイン状態・純粋Query・Command更新
  // ==========================================
  function createInitialSessionState() {
    return {
      difficultyId: DEFAULT_DIFFICULTY_ID,
      isTitleScreen: true,
      isPaused: false,
      score: 0,
      displayScore: 0,
      scoreBounce: 0,
      ordersCompleted: 0,
      orderSerial: 1288,
      maxLevelReached: 1,
      order: { targetLevel: 4, reward: getIceSpec(4).reward, phase: 'waiting', checkTimer: 0, cardFlipScale: 1, comboCount: 0 },
      shooter: { level: 2, x: VIEWPORT.centerX, y: TABLE_BOUNDS.spawnY, aimAngle: -Math.PI / 2, ready: true, reloadTimer: 0, maxReloadWait: 0, spawnScale: 1 },
      nextLevel: 1,
      ices: [],
      nextEntityId: 1,
      particles: [],
      floatingTexts: [],
      flyingCoins: [],
      shockwaves: [],
      deliveringIces: [],
      pointer: { isDown: false, id: null, startX: 0, startY: 0, currX: 0, currY: 0, canceled: false },
      showTutorial: true,
      dangerActive: false,
      isGameOver: false,
      elapsedTime: 0,
    };
  }

  function createIceEntity(id, x, y, level, isNewlyLaunched) {
    const spec = getIceSpec(level);
    return {
      id,
      level: spec.level,
      x: Math2D.finiteOr(x, VIEWPORT.centerX),
      y: Math2D.finiteOr(y, TABLE_BOUNDS.spawnY),
      vx: 0,
      vy: 0,
      r: spec.radius,
      mass: spec.mass,
      scale: isNewlyLaunched ? 1 : 0.35,
      scaleVel: 0,
      hasEnteredField: !isNewlyLaunched,
      launchingGrace: isNewlyLaunched,
      graceTimer: isNewlyLaunched ? 0.55 : 0,
      dangerTimer: 0,
      mergedFlag: false,
    };
  }

  function clampShooterX(x, level) {
    const radius = getIceSpec(level).radius;
    return Math2D.clamp(Math2D.finiteOr(x, VIEWPORT.centerX), TABLE_BOUNDS.left + radius + 8, TABLE_BOUNDS.right - radius - 8);
  }

  function pickRandomShooterLevel() {
    const roll = Math.random();
    if (roll < 0.36) return 1;
    if (roll < 0.68) return 2;
    if (roll < 0.90) return 3;
    return 4;
  }

  function computeOrderReward(level, difficultyId) {
    const mult = getDifficultySpec(difficultyId).rewardMultiplier;
    return Math.round((getIceSpec(level).reward * mult) / 10) * 10;
  }

  function calculateNextOrderLevel(ordersCompleted, score, ices, previousTargetLevel, difficultyId) {
    const diff = getDifficultySpec(difficultyId);
    let boardMax = 2;
    for (let i = 0; i < ices.length; i++) {
      if (ices[i].level > boardMax) boardMax = ices[i].level;
    }
    let minLv = diff.minOrderFloor;
    let maxLv = Math.min(diff.maxOrderCap, diff.firstOrderLevel + 1);
    if (ordersCompleted < 2) {
      maxLv = Math.min(diff.maxOrderCap, Math.max(minLv + 1, diff.firstOrderLevel));
    } else if (ordersCompleted < 5 || score < 2000) {
      maxLv = Math.min(diff.maxOrderCap, Math.max(diff.firstOrderLevel + 1, boardMax + 1));
    } else {
      minLv = Math.min(diff.maxOrderCap - 1, diff.minOrderFloor + 1);
      maxLv = Math.min(diff.maxOrderCap, Math.max(diff.firstOrderLevel + 2, boardMax + 1));
    }
    minLv = Math2D.clamp(minLv, 3, diff.maxOrderCap);
    maxLv = Math2D.clamp(maxLv, minLv, diff.maxOrderCap);
    let candidate = minLv + Math.floor(Math.random() * (maxLv - minLv + 1));
    if (candidate === previousTargetLevel && maxLv > minLv) {
      candidate = minLv + Math.floor(Math.random() * (maxLv - minLv + 1));
    }
    return Math2D.clamp(candidate, 3, PHYSICS_CONFIG.maxIceLevel);
  }

  function findMatchingTableIceIndex(ices, targetLevel) {
    let chosenIdx = -1;
    let minY = Infinity;
    for (let i = 0; i < ices.length; i++) {
      const ice = ices[i];
      const eligible = !ice.mergedFlag && (!ice.launchingGrace || ice.hasEnteredField || Math.hypot(ice.vx, ice.vy) < 120);
      if (ice.level === targetLevel && eligible && ice.y < minY) {
        minY = ice.y;
        chosenIdx = i;
      }
    }
    return chosenIdx;
  }

  function computeAimRay(shooter, ices) {
    const sx = shooter.x;
    const sy = shooter.y;
    const cos = Math.cos(shooter.aimAngle);
    const sin = Math.sin(shooter.aimAngle);
    const r = getIceSpec(shooter.level).radius;
    let hitDist = 600;
    let hitTargetIce = null;

    if (sin < -0.001) hitDist = Math.min(hitDist, (TABLE_BOUNDS.top + r - sy) / sin);
    if (cos < -0.001) hitDist = Math.min(hitDist, (TABLE_BOUNDS.left + r - sx) / cos);
    else if (cos > 0.001) hitDist = Math.min(hitDist, (TABLE_BOUNDS.right - r - sx) / cos);

    for (let i = 0; i < ices.length; i++) {
      const ice = ices[i];
      const combinedR = ice.r + r * 0.96;
      const ocX = sx - ice.x;
      const ocY = sy - ice.y;
      const b = ocX * cos + ocY * sin;
      const disc = b * b - (ocX * ocX + ocY * ocY - combinedR * combinedR);
      if (disc >= 0) {
        const tHit = -b - Math.sqrt(disc);
        if (tHit > 0 && tHit < hitDist) {
          hitDist = tHit;
          hitTargetIce = ice;
        }
      }
    }
    return {
      startX: sx,
      startY: sy - r * 0.25,
      endX: sx + cos * hitDist,
      endY: sy + sin * hitDist,
      radius: r,
      isSameLevelTarget: Boolean(hitTargetIce && hitTargetIce.level === shooter.level),
    };
  }

  function clearPointerInput(session) {
    session.pointer.isDown = false;
    session.pointer.id = null;
    session.pointer.canceled = false;
  }

  function resetSession(session, difficultyId = session.difficultyId) {
    const diff = getDifficultySpec(difficultyId);
    session.difficultyId = diff.id;
    session.score = 0;
    session.displayScore = 0;
    session.scoreBounce = 0;
    session.ordersCompleted = 0;
    session.orderSerial = 1288;
    session.maxLevelReached = 1;
    session.ices = [];
    session.particles = [];
    session.floatingTexts = [];
    session.flyingCoins = [];
    session.shockwaves = [];
    session.deliveringIces = [];
    session.isGameOver = false;
    session.dangerActive = false;
    session.showTutorial = true;
    clearPointerInput(session);

    session.shooter.level = 2;
    session.shooter.x = VIEWPORT.centerX;
    session.shooter.y = TABLE_BOUNDS.spawnY;
    session.shooter.aimAngle = -Math.PI / 2;
    session.shooter.ready = true;
    session.shooter.reloadTimer = 0;
    session.shooter.maxReloadWait = 0;
    session.shooter.spawnScale = 1;
    session.nextLevel = 1;

    diff.initialIces.forEach((item) => {
      const ice = createIceEntity(session.nextEntityId++, item.x, item.y, item.level, false);
      session.ices.push(ice);
      if (ice.level > session.maxLevelReached) session.maxLevelReached = ice.level;
    });

    session.order.targetLevel = diff.firstOrderLevel;
    session.order.reward = computeOrderReward(diff.firstOrderLevel, diff.id);
    session.order.phase = 'waiting';
    session.order.checkTimer = 0;
    session.order.cardFlipScale = 1;
    session.order.comboCount = 0;
  }

  function spawnMergeVisuals(session, x, y, level) {
    const spec = getIceSpec(level);
    session.shockwaves.push({ x, y, r: spec.radius * 0.5, maxR: spec.radius * 1.95, alpha: 0.9, color: spec.hiCol });
    const count = 6 + Math.min(spec.level, 6);
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 90 + Math.random() * 180;
      session.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 4 + Math.random() * 5,
        color: i % 2 === 0 ? '#ffffff' : spec.hiCol,
        star: i % 3 === 0,
        life: 0.45,
        maxLife: 0.45,
      });
    }
  }

  function spawnCoinBurst(session, fromX, fromY, totalReward) {
    const coinCount = Math2D.clamp(Math.round(totalReward / 220), 3, 6);
    const baseChunk = Math.floor(totalReward / coinCount);
    const remainder = totalReward - baseChunk * coinCount;
    const { x: badgeX, coinTargetX, coinTargetY } = UI_LAYOUT.scoreBadge;

    for (let i = 0; i < coinCount; i++) {
      session.flyingCoins.push({
        startX: fromX, startY: fromY,
        ctrlX: (fromX + badgeX) * 0.5 + (Math.random() - 0.5) * 140,
        ctrlY: Math.min(fromY, 180) - 40 - Math.random() * 80,
        targetX: coinTargetX, targetY: coinTargetY,
        t: 0, duration: 0.5, delay: i * 0.04,
        rewardChunk: baseChunk + (i === coinCount - 1 ? remainder : 0),
      });
    }
  }

  function recordOrderCompletion(session, audio, fromX, fromY, baseReward, isTicketDelivery) {
    session.ordersCompleted += 1;
    const combo = isTicketDelivery ? session.order.comboCount : 1;
    const totalReward = baseReward + (combo > 1 ? Math.round(baseReward * 0.25 * (combo - 1)) : 0);
    audio.playOrderComplete(combo);
    spawnMergeVisuals(session, fromX, fromY, session.order.targetLevel);
    spawnCoinBurst(session, fromX, fromY, totalReward);
    session.floatingTexts.push({
      x: VIEWPORT.centerX, y: 235,
      text: combo > 1 ? `連続テイクアウト×${combo}！ +${totalReward}` : `提供完了！ +${totalReward}`,
      color: combo > 1 ? '#fef08a' : '#ffffff',
      stroke: combo > 1 ? '#c2410c' : '#15803d',
      life: 1.15, maxLife: 1.15,
    });
    if (isTicketDelivery) {
      session.order.phase = 'completed';
      session.order.checkTimer = 0.62;
    }
  }

  function consumeMatchingOrderIce(session, audio) {
    if (session.isGameOver || session.order.phase !== 'waiting') return;
    const matchIdx = findMatchingTableIceIndex(session.ices, session.order.targetLevel);
    if (matchIdx === -1) {
      session.order.comboCount = 0;
      return;
    }
    const picked = session.ices.splice(matchIdx, 1)[0];
    session.order.phase = 'delivering';
    session.order.comboCount += 1;
    spawnMergeVisuals(session, picked.x, picked.y, picked.level);
    audio.playMerge(Math.min(PHYSICS_CONFIG.maxIceLevel, picked.level + 1));

    const { x: ticketX, deliveryTargetY } = UI_LAYOUT.orderTicket;
    session.deliveringIces.push({
      level: picked.level,
      startX: picked.x, startY: picked.y,
      ctrlX: (picked.x + ticketX) * 0.5 + (picked.x < ticketX ? -45 : 45),
      ctrlY: Math.min(picked.y, 260) - 55,
      targetX: ticketX, targetY: deliveryTargetY,
      r: picked.r, t: 0, duration: 0.48,
      reward: session.order.reward,
    });
  }

  function launchShooterIce(session, angle, audio) {
    if (!session.shooter.ready || session.isGameOver) return;
    const safeAngle = Math2D.finiteOr(angle, -Math.PI / 2);
    const entity = createIceEntity(session.nextEntityId++, session.shooter.x, session.shooter.y, session.shooter.level, true);
    entity.vx = Math.cos(safeAngle) * PHYSICS_CONFIG.launchSpeed;
    entity.vy = Math.sin(safeAngle) * PHYSICS_CONFIG.launchSpeed;
    session.ices.push(entity);
    if (entity.level > session.maxLevelReached) session.maxLevelReached = entity.level;

    audio.playSlide();
    session.shooter.ready = false;
    session.shooter.reloadTimer = PHYSICS_CONFIG.reloadDelaySec;
    session.shooter.maxReloadWait = PHYSICS_CONFIG.maxReloadWaitSec;
    session.shooter.aimAngle = -Math.PI / 2;
    session.showTutorial = false;
  }

  function reloadShooterIce(session) {
    session.shooter.ready = true;
    session.shooter.reloadTimer = 0;
    session.shooter.maxReloadWait = 0;
    session.shooter.level = session.nextLevel;
    session.shooter.x = clampShooterX(session.shooter.x, session.shooter.level);
    session.shooter.y = TABLE_BOUNDS.spawnY;
    session.shooter.aimAngle = -Math.PI / 2;
    session.shooter.spawnScale = 0.28;
    session.nextLevel = pickRandomShooterLevel();
    if (session.pointer.isDown && !session.pointer.canceled) {
      session.shooter.x = clampShooterX(session.pointer.currX, session.shooter.level);
    }
  }

  function stepPhysics(session, dt, audio, onGameOver) {
    if (!session.shooter.ready && !session.isGameOver) {
      session.shooter.reloadTimer -= dt;
      session.shooter.maxReloadWait -= dt;
      if (session.shooter.reloadTimer <= 0 || session.shooter.maxReloadWait <= 0) {
        reloadShooterIce(session);
      }
    }
    if (session.shooter.spawnScale < 1) {
      session.shooter.spawnScale = Math.min(1, session.shooter.spawnScale + dt * 6.5);
    }

    const subDt = dt / PHYSICS_CONFIG.substeps;
    const friction = Math.pow(PHYSICS_CONFIG.slideFrictionBase, subDt);

    for (let step = 0; step < PHYSICS_CONFIG.substeps; step++) {
      for (let i = 0; i < session.ices.length; i++) {
        const ice = session.ices[i];
        ice.x = Math2D.finiteOr(ice.x, VIEWPORT.centerX) + ice.vx * subDt;
        ice.y = Math2D.finiteOr(ice.y, TABLE_BOUNDS.spawnY) + ice.vy * subDt;
        ice.vx *= friction;
        ice.vy *= friction;
        if (Math.hypot(ice.vx, ice.vy) < PHYSICS_CONFIG.stopSpeedThreshold) {
          ice.vx = 0;
          ice.vy = 0;
        }
        if (!ice.hasEnteredField && ice.y + ice.r < TABLE_BOUNDS.lineY - 2) {
          ice.hasEnteredField = true;
          ice.launchingGrace = false;
        }
        if (ice.x - ice.r < TABLE_BOUNDS.left) {
          ice.x = TABLE_BOUNDS.left + ice.r;
          if (ice.vx < 0) { audio.playClink(Math.abs(ice.vx) / 800); ice.vx = -ice.vx * PHYSICS_CONFIG.sideWallBounce; }
        } else if (ice.x + ice.r > TABLE_BOUNDS.right) {
          ice.x = TABLE_BOUNDS.right - ice.r;
          if (ice.vx > 0) { audio.playClink(Math.abs(ice.vx) / 800); ice.vx = -ice.vx * PHYSICS_CONFIG.sideWallBounce; }
        }
        if (ice.y - ice.r < TABLE_BOUNDS.top) {
          ice.y = TABLE_BOUNDS.top + ice.r;
          if (ice.vy < 0) {
            audio.playClink(Math.abs(ice.vy) / 850);
            ice.vy = -ice.vy * PHYSICS_CONFIG.topWallBounce;
            ice.vx *= PHYSICS_CONFIG.topWallSideDamping;
          }
        } else if (ice.y + ice.r > TABLE_BOUNDS.bottom) {
          ice.y = TABLE_BOUNDS.bottom - ice.r;
          if (ice.vy > 0) ice.vy = -ice.vy * PHYSICS_CONFIG.bottomWallBounce;
        }
      }

      const mergePairs = [];
      for (let i = 0; i < session.ices.length; i++) {
        const a = session.ices[i];
        if (a.mergedFlag) continue;
        for (let j = i + 1; j < session.ices.length; j++) {
          const b = session.ices[j];
          if (b.mergedFlag) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r;
          if (dx * dx + dy * dy >= minDist * minDist) continue;
          if (a.level === b.level) {
            a.mergedFlag = true;
            b.mergedFlag = true;
            mergePairs.push([a, b]);
            break;
          }
          const dist = Math.hypot(dx, dy) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          const totalMass = a.mass + b.mass;
          a.x -= nx * overlap * (b.mass / totalMass);
          a.y -= ny * overlap * (b.mass / totalMass);
          b.x += nx * overlap * (a.mass / totalMass);
          b.y += ny * overlap * (a.mass / totalMass);
          const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (vn < 0) {
            const imp = -(1 + PHYSICS_CONFIG.iceRestitution) * vn / (1 / a.mass + 1 / b.mass);
            a.vx -= (imp * nx) / a.mass;
            a.vy -= (imp * ny) / a.mass;
            b.vx += (imp * nx) / b.mass;
            b.vy += (imp * ny) / b.mass;
          }
        }
      }

      if (mergePairs.length > 0) {
        session.ices = session.ices.filter((ice) => !ice.mergedFlag);
        for (const [a, b] of mergePairs) {
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          if (a.level < PHYSICS_CONFIG.maxIceLevel) {
            const nextLv = a.level + 1;
            const spec = getIceSpec(nextLv);
            const merged = createIceEntity(
              session.nextEntityId++,
              Math2D.clamp(mx, TABLE_BOUNDS.left + spec.radius, TABLE_BOUNDS.right - spec.radius),
              Math2D.clamp(my, TABLE_BOUNDS.top + spec.radius, TABLE_BOUNDS.bottom - spec.radius),
              nextLv,
              false
            );
            merged.hasEnteredField = true;
            merged.scale = 0.45;
            merged.scaleVel = 6.5;
            session.ices.push(merged);
            if (merged.level > session.maxLevelReached) session.maxLevelReached = merged.level;
            audio.playMerge(nextLv);
            spawnMergeVisuals(session, merged.x, merged.y, nextLv);
          } else {
            recordOrderCompletion(session, audio, mx, my, PHYSICS_CONFIG.maxLevelMergeBonus, false);
          }
        }
      }
    }

    consumeMatchingOrderIce(session, audio);

    let anyDanger = false;
    const dangerLimitSec = getDifficultySpec(session.difficultyId).dangerLimitSec;
    for (let i = 0; i < session.ices.length; i++) {
      const ice = session.ices[i];
      if (ice.scale !== 1 || Math.abs(ice.scaleVel) > 0.01) {
        ice.scaleVel = (ice.scaleVel + (1 - ice.scale) * 48 * dt) * Math.pow(0.06, dt);
        ice.scale += ice.scaleVel * dt;
        if (Math.abs(1 - ice.scale) < 0.008) { ice.scale = 1; ice.scaleVel = 0; }
      }
      if (ice.launchingGrace) {
        ice.graceTimer -= dt;
        if (ice.y + ice.r < TABLE_BOUNDS.lineY - 2 || ice.vy >= -25 || ice.graceTimer <= 0) {
          ice.launchingGrace = false;
          ice.hasEnteredField = true;
        }
      }
      if (!ice.launchingGrace && ice.y + ice.r > TABLE_BOUNDS.lineY + 2) {
        ice.dangerTimer += dt;
        anyDanger = true;
        if (ice.dangerTimer >= dangerLimitSec && !session.isGameOver) {
          session.isGameOver = true;
          onGameOver();
        }
      } else {
        ice.dangerTimer = Math.max(0, ice.dangerTimer - dt * 3);
      }
    }
    session.dangerActive = anyDanger;
    if (anyDanger && !session.isGameOver) audio.playDangerTick();
  }

  function stepEffectsAndOrders(session, dt, audio, scoreRepo) {
    session.elapsedTime += dt;
    for (let i = session.deliveringIces.length - 1; i >= 0; i--) {
      const d = session.deliveringIces[i];
      d.t += dt / d.duration;
      if (d.t >= 1) {
        session.deliveringIces.splice(i, 1);
        recordOrderCompletion(session, audio, d.targetX, d.targetY, d.reward, true);
      }
    }
    if (session.order.phase === 'completed') {
      session.order.checkTimer -= dt;
      if (session.order.checkTimer <= 0) {
        const nextLevel = calculateNextOrderLevel(session.ordersCompleted, session.score, session.ices, session.order.targetLevel, session.difficultyId);
        session.order.targetLevel = nextLevel;
        session.order.reward = computeOrderReward(nextLevel, session.difficultyId);
        session.order.phase = 'waiting';
        session.order.checkTimer = 0;
        session.order.cardFlipScale = 0.2;
        session.orderSerial += 1;
      }
    }
    if (session.order.cardFlipScale < 1) session.order.cardFlipScale = Math.min(1, session.order.cardFlipScale + dt * 5.5);
    if (session.displayScore < session.score) {
      session.displayScore = Math.min(session.score, session.displayScore + Math.max(1, Math.ceil((session.score - session.displayScore) * Math.min(1, dt * 14))));
    }
    if (session.scoreBounce > 0) session.scoreBounce = Math.max(0, session.scoreBounce - dt * 4.5);

    for (let i = session.particles.length - 1; i >= 0; i--) {
      const p = session.particles[i];
      p.life -= dt;
      if (p.life <= 0) { session.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = session.shockwaves.length - 1; i >= 0; i--) {
      const sw = session.shockwaves[i];
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 12);
      sw.alpha -= dt * 2.4;
      if (sw.alpha <= 0) session.shockwaves.splice(i, 1);
    }
    for (let i = session.flyingCoins.length - 1; i >= 0; i--) {
      const coin = session.flyingCoins[i];
      if (coin.delay > 0) { coin.delay -= dt; continue; }
      coin.t += dt / coin.duration;
      if (coin.t >= 1) {
        session.score += coin.rewardChunk;
        session.scoreBounce = 1;
        scoreRepo.recordScore(session.difficultyId, session.score);
        session.flyingCoins.splice(i, 1);
      }
    }
    for (let i = session.floatingTexts.length - 1; i >= 0; i--) {
      const ft = session.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 36 * dt;
      if (ft.life <= 0) session.floatingTexts.splice(i, 1);
    }
  }

  // ==========================================
  // 6. Canvas描画レンダラー
  // ==========================================
  function drawCoinIcon(c, cx, cy, r) {
    c.fillStyle = '#ffc928';
    c.strokeStyle = '#9c5400';
    c.lineWidth = Math.max(1.5, r * 0.14);
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  function createSceneRenderer(ctx, iceAtlas, envAtlas) {
    return Object.freeze({
      renderFrame(canvasEl, session) {
        if (!canvasEl || canvasEl.width <= 0 || canvasEl.height <= 0) return;
        ctx.save();
        ctx.scale(canvasEl.width / VIEWPORT.width, canvasEl.height / VIEWPORT.height);

        const env = envAtlas.getLayers();
        if (env) {
          ctx.drawImage(env.beach, 0, 0, VIEWPORT.width, VIEWPORT.height);
          const shoreY = 314;
          ctx.strokeStyle = 'rgba(255,255,255,0.88)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          for (let x = 0; x <= VIEWPORT.width; x += 24) {
            const wy = shoreY + Math.sin(x * 0.026) * 2.2;
            if (x === 0) ctx.moveTo(x, wy);
            else ctx.lineTo(x, wy);
          }
          ctx.stroke();
          ctx.drawImage(env.canopy, 0, 0, VIEWPORT.width, 175);
          ctx.drawImage(env.table, 0, 0, VIEWPORT.width, VIEWPORT.height);
          ctx.drawImage(env.evoBoard, 0, UI_LAYOUT.evolutionBoard.cacheOffsetY, VIEWPORT.width, 140);
        }

        // 手前ライン
        const isBlinkRed = session.dangerActive && Math.floor(session.elapsedTime * 10) % 2 === 0;
        ctx.strokeStyle = isBlinkRed ? '#ef4444' : 'rgba(255, 255, 255, 0.93)';
        ctx.lineWidth = isBlinkRed ? 5.5 : 4.5;
        ctx.setLineDash([14, 14]);
        ctx.beginPath();
        ctx.moveTo(TABLE_BOUNDS.left + 12, TABLE_BOUNDS.lineY);
        ctx.lineTo(TABLE_BOUNDS.right - 12, TABLE_BOUNDS.lineY);
        ctx.stroke();
        ctx.setLineDash([]);

        // スコアバッジ
        const diffSpec = getDifficultySpec(session.difficultyId);
        ctx.fillStyle = '#fff9eb';
        ctx.strokeStyle = '#5c7c2f';
        ctx.lineWidth = 3.5;
        traceRoundedRect(ctx, UI_LAYOUT.scoreBadge.x - 64, UI_LAYOUT.scoreBadge.y - 22, 142, 44, 22);
        ctx.fill();
        ctx.stroke();
        drawCoinIcon(ctx, UI_LAYOUT.scoreBadge.x - 50, UI_LAYOUT.scoreBadge.y, 20);
        ctx.fillStyle = '#6b2d0c';
        ctx.font = '900 22px "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(session.displayScore.toLocaleString(), UI_LAYOUT.scoreBadge.x + 22, UI_LAYOUT.scoreBadge.y + 1);

        ctx.fillStyle = diffSpec.badgeBg;
        traceRoundedRect(ctx, UI_LAYOUT.scoreBadge.x - 38, UI_LAYOUT.scoreBadge.y + 20, 92, 18, 9);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 10px "M PLUS Rounded 1c", sans-serif';
        ctx.fillText(diffSpec.badgeText, UI_LAYOUT.scoreBadge.x + 8, UI_LAYOUT.scoreBadge.y + 29.5);

        // 注文伝票
        ctx.save();
        ctx.translate(UI_LAYOUT.orderTicket.x, UI_LAYOUT.orderTicket.y);
        ctx.scale(session.order.cardFlipScale, 1);
        ctx.fillStyle = '#f8f9fa';
        ctx.strokeStyle = '#d0d5dd';
        ctx.lineWidth = 2;
        ctx.fillRect(-57, -73, 114, 144);
        ctx.strokeRect(-57, -73, 114, 144);
        ctx.fillStyle = '#5a1e1e';
        ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
        ctx.fillText('テイクアウト', 0, -52);
        iceAtlas.draw(ctx, session.order.targetLevel, 0, 6, 30, 1, false);
        ctx.fillStyle = '#1f2937';
        ctx.font = '900 14px "M PLUS Rounded 1c", sans-serif';
        ctx.fillText(`合計 ${session.order.reward}`, 0, 59);
        if (session.order.phase === 'completed') {
          ctx.fillStyle = '#22c55e';
          ctx.beginPath();
          ctx.arc(24, 24, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(17, 24);
          ctx.lineTo(22, 30);
          ctx.lineTo(32, 18);
          ctx.stroke();
        }
        ctx.restore();

        // 次へプレビュー
        const { x: nextX, y: nextY } = UI_LAYOUT.nextPreview;
        ctx.fillStyle = '#fff9eb';
        ctx.strokeStyle = '#627d3b';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(nextX, nextY, 45, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        iceAtlas.draw(ctx, session.nextLevel, nextX, nextY + 2, 22, 1, true);
        ctx.fillStyle = '#5c3317';
        ctx.font = '900 18px "M PLUS Rounded 1c", sans-serif';
        ctx.fillText('次へ', nextX, nextY + 62);

        // シンカ表アイコン
        const displayLevels = [1, 3, 5, 7, 9, 10];
        const slotW = (UI_LAYOUT.evolutionBoard.width - 20) / displayLevels.length;
        for (let i = 0; i < displayLevels.length; i++) {
          const lv = displayLevels[i];
          const cx = UI_LAYOUT.evolutionBoard.x + 10 + slotW * (i + 0.5);
          const cy = UI_LAYOUT.evolutionBoard.y + 48;
          if (lv === session.order.targetLevel) {
            ctx.fillStyle = 'rgba(255, 246, 165, 0.9)';
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 2.5;
            traceRoundedRect(ctx, cx - 18, cy - 24, 36, 46, 8);
            ctx.fill();
            ctx.stroke();
          }
          iceAtlas.draw(ctx, lv, cx, cy + 2, 11.5 + i * 0.55, 1, true);
        }

        // 照準線
        if (session.shooter.ready && !session.isGameOver && !session.pointer.canceled) {
          const ray = computeAimRay(session.shooter, session.ices);
          ctx.strokeStyle = 'rgba(255,255,255,0.92)';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(ray.startX, ray.startY);
          ctx.lineTo(ray.endX, ray.endY);
          ctx.stroke();
          ctx.strokeStyle = ray.isSameLevelTarget ? '#4ade80' : '#ffffff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(ray.endX, ray.endY, ray.radius * 0.85, 0, Math.PI * 2);
          ctx.stroke();
        }

        // テーブル上アイス
        const sorted = [...session.ices].sort((a, b) => a.y - b.y);
        const dangerLimit = getDifficultySpec(session.difficultyId).dangerLimitSec;
        for (const ice of sorted) {
          iceAtlas.draw(ctx, ice.level, ice.x, ice.y, ice.r, ice.scale, true);
          if (ice.dangerTimer > 0.04) {
            const ratio = Math.min(1, ice.dangerTimer / dangerLimit);
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(ice.x, ice.y, ice.r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
            ctx.stroke();
          }
        }

        if (session.shooter.ready && !session.isGameOver) {
          const spec = getIceSpec(session.shooter.level);
          iceAtlas.draw(ctx, session.shooter.level, session.shooter.x, session.shooter.y, spec.radius, session.shooter.spawnScale, true);
        }

        for (const d of session.deliveringIces) {
          const pt = Math2D.quadBezierPoint(d.startX, d.startY, d.ctrlX, d.ctrlY, d.targetX, d.targetY, Math2D.clamp(d.t, 0, 1));
          iceAtlas.draw(ctx, d.level, pt.x, pt.y, d.r, 0.85, false);
        }
        for (const coin of session.flyingCoins) {
          if (coin.delay > 0) continue;
          const pt = Math2D.quadBezierPoint(coin.startX, coin.startY, coin.ctrlX, coin.ctrlY, coin.targetX, coin.targetY, Math.min(1, coin.t));
          drawCoinIcon(ctx, pt.x, pt.y, 13);
        }
        for (const p of session.particles) {
          ctx.globalAlpha = Math2D.clamp(p.life / p.maxLife, 0, 1);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        for (const ft of session.floatingTexts) {
          ctx.font = '900 22px "M PLUS Rounded 1c", sans-serif';
          ctx.lineWidth = 5;
          ctx.strokeStyle = ft.stroke;
          ctx.strokeText(ft.text, ft.x, ft.y);
          ctx.fillStyle = ft.color;
          ctx.fillText(ft.text, ft.x, ft.y);
        }

        ctx.restore();
      },
    });
  }

  // ==========================================
  // 7. DOMビュー＆入力結線（nullガード・二重登録防止）
  // ==========================================
  function createModalView(iceAtlas) {
    const startModal = document.getElementById('startModal');
    const helpModal = document.getElementById('helpModal');
    const confirmModal = document.getElementById('confirmModal');
    const gameOverModal = document.getElementById('gameOverModal');
    const titleIceCanvas = document.getElementById('titleIceCanvas');
    const resultIceCanvas = document.getElementById('resultIceCanvas');
    const startOverallBest = document.getElementById('startOverallBest');
    const startSelectedBest = document.getElementById('startSelectedBest');
    const levelButtons = Array.from(document.querySelectorAll('#levelSelectList .level-option'));
    const soundOnIcon = document.getElementById('soundOnIcon');
    const soundOffIcon = document.getElementById('soundOffIcon');
    let titleDrawn = false;

    function toggleModal(el, active) {
      if (!el) return;
      el.classList.toggle('active', active);
    }

    return Object.freeze({
      hideAllModals() {
        toggleModal(startModal, false);
        toggleModal(helpModal, false);
        toggleModal(confirmModal, false);
        toggleModal(gameOverModal, false);
      },
      showStartScreen(selectedDifficultyId, scoreRepo) {
        if (!titleDrawn && titleIceCanvas) {
          const tCtx = titleIceCanvas.getContext('2d');
          if (tCtx) {
            tCtx.clearRect(0, 0, titleIceCanvas.width, titleIceCanvas.height);
            iceAtlas.draw(tCtx, 10, 38, 42, 27, 1, true);
            titleDrawn = true;
          }
        }
        toggleModal(helpModal, false);
        toggleModal(confirmModal, false);
        toggleModal(gameOverModal, false);
        this.syncStartScreen(selectedDifficultyId, scoreRepo);
        toggleModal(startModal, true);
      },
      syncStartScreen(selectedDifficultyId, scoreRepo) {
        const spec = getDifficultySpec(selectedDifficultyId);
        if (startOverallBest) startOverallBest.textContent = scoreRepo.getOverallBestScore().toLocaleString();
        if (startSelectedBest) startSelectedBest.textContent = `${spec.badgeText}: ${scoreRepo.getBestScore(spec.id).toLocaleString()}`;
        Object.keys(DIFFICULTY_SPECS).forEach((id) => {
          const el = document.getElementById(`bestScore-${id}`);
          if (el) el.textContent = scoreRepo.getBestScore(id).toLocaleString();
        });
        levelButtons.forEach((btn) => btn.classList.toggle('selected', btn.dataset.difficulty === spec.id));
      },
      showHelpModal() { toggleModal(helpModal, true); },
      hideHelpModal() { toggleModal(helpModal, false); },
      isHelpOpen() { return Boolean(helpModal && helpModal.classList.contains('active')); },
      showRestartConfirm() { toggleModal(confirmModal, true); },
      hideRestartConfirm() { toggleModal(confirmModal, false); },
      isConfirmOpen() { return Boolean(confirmModal && confirmModal.classList.contains('active')); },
      syncSoundIcon(isEnabled) {
        if (soundOnIcon) soundOnIcon.style.display = isEnabled ? 'block' : 'none';
        if (soundOffIcon) soundOffIcon.style.display = isEnabled ? 'none' : 'block';
      },
      showGameOver(session, levelBestScore) {
        const bestSpec = getIceSpec(session.maxLevelReached);
        const diffSpec = getDifficultySpec(session.difficultyId);
        const badge = document.getElementById('resultDifficultyBadge');
        const iceName = document.getElementById('bestIceName');
        const orders = document.getElementById('resultOrders');
        const scoreEl = document.getElementById('resultScore');
        const highEl = document.getElementById('resultHighScore');
        if (badge) { badge.textContent = diffSpec.badgeText; badge.style.backgroundColor = diffSpec.badgeBg; }
        if (iceName) iceName.textContent = `Lv.${bestSpec.level} ${bestSpec.name}`;
        if (orders) orders.textContent = String(session.ordersCompleted);
        if (scoreEl) scoreEl.textContent = session.score.toLocaleString();
        if (highEl) highEl.textContent = levelBestScore.toLocaleString();
        if (resultIceCanvas) {
          const rCtx = resultIceCanvas.getContext('2d');
          if (rCtx) {
            rCtx.clearRect(0, 0, resultIceCanvas.width, resultIceCanvas.height);
            iceAtlas.draw(rCtx, bestSpec.level, 38, 42, 26, 1, true);
          }
        }
        toggleModal(gameOverModal, true);
      },
    });
  }

  function bindOn(id, eventName, handler) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(eventName, handler);
  }

  function bindInputControllers({ canvasEl, session, audio, scoreRepo, modalView, onStartSelectedLevel, onRestartSameLevel, onReturnToTitle }) {
    function toLogicalPoint(clientX, clientY) {
      const rect = canvasEl.getBoundingClientRect();
      const w = rect.width > 1 ? rect.width : VIEWPORT.width;
      const h = rect.height > 1 ? rect.height : VIEWPORT.height;
      return {
        x: Math2D.finiteOr(((clientX - rect.left) / w) * VIEWPORT.width, VIEWPORT.centerX),
        y: Math2D.finiteOr(((clientY - rect.top) / h) * VIEWPORT.height, TABLE_BOUNDS.spawnY),
      };
    }

    canvasEl.addEventListener('pointerdown', (e) => {
      audio.unlock();
      if (session.isGameOver || session.isTitleScreen || session.isPaused) return;
      const pt = toLogicalPoint(e.clientX, e.clientY);
      if (pt.y < UI_LAYOUT.playableTopY || pt.y > UI_LAYOUT.cancelZoneY) return;
      session.pointer.isDown = true;
      session.pointer.id = e.pointerId;
      session.pointer.startX = pt.x;
      session.pointer.startY = pt.y;
      session.pointer.currX = pt.x;
      session.pointer.currY = pt.y;
      session.pointer.canceled = false;
      if (session.shooter.ready) {
        session.shooter.x = clampShooterX(pt.x, session.shooter.level);
        session.shooter.aimAngle = -Math.PI / 2;
      }
    });

    canvasEl.addEventListener('pointermove', (e) => {
      if (!session.pointer.isDown) return;
      if (session.pointer.id !== null && e.pointerId !== undefined && e.pointerId !== session.pointer.id) return;
      const pt = toLogicalPoint(e.clientX, e.clientY);
      session.pointer.currX = pt.x;
      session.pointer.currY = pt.y;
      session.pointer.canceled = pt.y > UI_LAYOUT.cancelZoneY;
      if (!session.shooter.ready || session.isGameOver || session.pointer.canceled) return;
      const dx = pt.x - session.pointer.startX;
      const dy = pt.y - session.pointer.startY;
      if (dy > -28) {
        session.shooter.x = clampShooterX(pt.x, session.shooter.level);
        session.shooter.aimAngle = -Math.PI / 2;
      } else {
        let ang = Math.atan2(dy, dx);
        if (!Number.isFinite(ang) || Math.abs(ang - (-Math.PI / 2)) < 0.08) ang = -Math.PI / 2;
        session.shooter.aimAngle = Math2D.clamp(ang, -Math.PI / 2 - PHYSICS_CONFIG.aimMaxTiltRad, -Math.PI / 2 + PHYSICS_CONFIG.aimMaxTiltRad);
      }
    });

    function finishPointer() {
      if (!session.pointer.isDown) return;
      const shouldLaunch = !session.pointer.canceled && session.shooter.ready && !session.isGameOver && !session.isPaused;
      const aimAngle = session.shooter.aimAngle;
      clearPointerInput(session);
      session.shooter.aimAngle = -Math.PI / 2;
      if (shouldLaunch) launchShooterIce(session, aimAngle, audio);
    }

    canvasEl.addEventListener('pointerup', finishPointer);
    canvasEl.addEventListener('pointercancel', () => { clearPointerInput(session); session.shooter.aimAngle = -Math.PI / 2; });

    function openHelpAndPause() {
      clearPointerInput(session);
      if (!session.isTitleScreen && !session.isGameOver) session.isPaused = true;
      modalView.showHelpModal();
    }

    function closeHelpAndResume() {
      modalView.hideHelpModal();
      if (!modalView.isConfirmOpen() && !session.isTitleScreen && !session.isGameOver) session.isPaused = false;
    }

    bindOn('helpBtn', 'click', (e) => { e.stopPropagation(); audio.unlock(); openHelpAndPause(); });
    bindOn('openHelpFromStartBtn', 'click', (e) => { e.stopPropagation(); audio.unlock(); openHelpAndPause(); });
    bindOn('openHelpFromConfirmBtn', 'click', (e) => { e.stopPropagation(); audio.unlock(); modalView.hideRestartConfirm(); openHelpAndPause(); });
    bindOn('closeHelpBtn', 'click', (e) => { e.stopPropagation(); closeHelpAndResume(); });

    bindOn('soundBtn', 'click', (e) => {
      e.stopPropagation();
      audio.unlock();
      audio.toggleEnabled();
      modalView.syncSoundIcon(audio.isEnabled());
    });

    bindOn('restartTopBtn', 'click', (e) => {
      e.stopPropagation();
      audio.unlock();
      if (session.isTitleScreen) return;
      if (session.isGameOver) {
        onRestartSameLevel();
      } else {
        clearPointerInput(session);
        session.isPaused = true;
        modalView.showRestartConfirm();
      }
    });

    document.querySelectorAll('#levelSelectList .level-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        const chosenId = getDifficultySpec(btn.dataset.difficulty).id;
        resetSession(session, chosenId);
        session.isTitleScreen = true;
        modalView.syncStartScreen(chosenId, scoreRepo);
      });
    });

    bindOn('startGameBtn', 'click', () => { audio.unlock(); onStartSelectedLevel(session.difficultyId); });
    bindOn('cancelRestartBtn', 'click', () => {
      modalView.hideRestartConfirm();
      if (!modalView.isHelpOpen() && !session.isGameOver) session.isPaused = false;
    });
    bindOn('quitToTitleBtn', 'click', () => { scoreRepo.recordScore(session.difficultyId, session.score); onReturnToTitle(); });
    bindOn('confirmRestartBtn', 'click', onRestartSameLevel);
    bindOn('playAgainBtn', 'click', onRestartSameLevel);
    bindOn('toTitleFromGameOverBtn', 'click', onReturnToTitle);

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (modalView.isHelpOpen()) closeHelpAndResume();
      else if (modalView.isConfirmOpen()) {
        modalView.hideRestartConfirm();
        if (!session.isGameOver) session.isPaused = false;
      } else if (!session.isTitleScreen && !session.isGameOver) {
        clearPointerInput(session);
        session.isPaused = true;
        modalView.showRestartConfirm();
      }
    });
  }

  // ==========================================
  // 8. 合成ルート＆耐障害ループ起動
  // ==========================================
  const canvasEl = document.getElementById('gameCanvas');
  const ctx = canvasEl ? canvasEl.getContext('2d') : null;
  if (!canvasEl || !ctx) return;

  const scoreRepo = createHighScoreRepository('tropical_ice_merge_highscore');
  const audio = createSoundPlayer();
  const iceAtlas = createIceSpriteAtlas();
  const envAtlas = createEnvironmentAtlas();
  const renderer = createSceneRenderer(ctx, iceAtlas, envAtlas);
  const modalView = createModalView(iceAtlas);
  const session = createInitialSessionState();

  function resizeCanvas() {
    const shell = document.getElementById('game-shell');
    const rect = shell ? shell.getBoundingClientRect() : { width: VIEWPORT.width, height: VIEWPORT.height };
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvasEl.width = Math.max(1, Math.round(rect.width * dpr));
    canvasEl.height = Math.max(1, Math.round(rect.height * dpr));
  }

  function handleGameOver() {
    audio.playGameOver();
    scoreRepo.recordScore(session.difficultyId, session.score);
    modalView.showGameOver(session, scoreRepo.getBestScore(session.difficultyId));
  }

  function startGameWithDifficulty(difficultyId) {
    resetSession(session, difficultyId);
    session.isTitleScreen = false;
    session.isPaused = false;
    modalView.hideAllModals();
  }

  function openTitleScreen() {
    resetSession(session, session.difficultyId);
    session.isTitleScreen = true;
    session.isPaused = false;
    modalView.showStartScreen(session.difficultyId, scoreRepo);
  }

  window.addEventListener('resize', resizeCanvas);
  bindInputControllers({
    canvasEl, session, audio, scoreRepo, modalView,
    onStartSelectedLevel: startGameWithDifficulty,
    onRestartSameLevel: () => startGameWithDifficulty(session.difficultyId),
    onReturnToTitle: openTitleScreen,
  });

  let lastTimestamp = 0;
  function gameLoop(timestamp) {
    try {
      if (!lastTimestamp) lastTimestamp = timestamp;
      const rawDt = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;
      const dt = Number.isFinite(rawDt) ? Math2D.clamp(rawDt, 0.001, 0.05) : 0.016;

      if (!session.isGameOver && !session.isTitleScreen && !session.isPaused) {
        stepPhysics(session, dt, audio, handleGameOver);
        stepEffectsAndOrders(session, dt, audio, scoreRepo);
      }
      renderer.renderFrame(canvasEl, session);
    } catch (err) {
      console.error('Game loop recovered:', err);
    }
    requestAnimationFrame(gameLoop);
  }

  function bootstrap() {
    resizeCanvas();
    iceAtlas.buildAll();
    envAtlas.buildAll();
    openTitleScreen();
    requestAnimationFrame(gameLoop);
  }

  if (document.readyState === 'complete') bootstrap();
  else window.addEventListener('load', bootstrap, { once: true });
})();
