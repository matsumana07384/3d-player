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

  // 1. ドメイン定数・レイアウト仕様（マジックナンバー排除）
  // ==========================================
  const VIEWPORT = Object.freeze({
    width: 540,
    height: 960,
    centerX: 270,
  });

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
    dangerLimitSec: 1.35,
    reloadDelaySec: 0.42,
    maxReloadWaitSec: 0.55,
    aimMaxTiltRad: 0.54,
    maxIceLevel: 10,
    maxLevelMergeBonus: 6000,
  });

  // OCP: 難易度（3レベル）の宣言的設定テーブル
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
  // 2. 汎用数学・Canvas補助ユーティリティ（DRY & 純粋Query）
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
  // 3. インフラ層：ハイスコア永続化＆Web Audio効果音（DIP & CQS）
  // ==========================================
  function createHighScoreRepository(storageKeyPrefix) {
    const scoresByLevel = { easy: 0, normal: 0, hard: 0 };

    try {
      const legacyBest = parseInt(localStorage.getItem(storageKeyPrefix) || '0', 10) || 0;
      const rawJson = localStorage.getItem(`${storageKeyPrefix}_by_level`);
      if (rawJson) {
        const parsed = JSON.parse(rawJson);
        Object.keys(scoresByLevel).forEach((id) => {
          scoresByLevel[id] = Math.max(0, parseInt(parsed?.[id] || '0', 10) || 0);
        });
      }
      if (legacyBest > scoresByLevel.normal) {
        scoresByLevel.normal = legacyBest;
      }
    } catch (_) {}

    return Object.freeze({
      // Query: 指定レベルのベストスコアを返す（状態変更なし）
      getBestScore(difficultyId = DEFAULT_DIFFICULTY_ID) {
        const spec = getDifficultySpec(difficultyId);
        return scoresByLevel[spec.id] || 0;
      },
      // Query: 全レベル通算の最高ベストスコアを返す（状態変更なし）
      getOverallBestScore() {
        return Math.max(scoresByLevel.easy, scoresByLevel.normal, scoresByLevel.hard);
      },
      // Command: 指定レベルのベストスコアを更新・保存する（戻り値なし）
      recordScore(difficultyId, candidateScore) {
        const spec = getDifficultySpec(difficultyId);
        const current = scoresByLevel[spec.id] || 0;
        if (candidateScore <= current) return;
        scoresByLevel[spec.id] = candidateScore;
        try {
          localStorage.setItem(`${storageKeyPrefix}_by_level`, JSON.stringify(scoresByLevel));
          localStorage.setItem(storageKeyPrefix, String(Math.max(scoresByLevel.easy, scoresByLevel.normal, scoresByLevel.hard)));
        } catch (_) {}
      },
    });
  }

  function createSoundPlayer() {
    let audioCtx = null;
    let enabled = true;
    let lastClinkTime = 0;
    let lastWarnTime = 0;

    // DRY: オシレーター＋エンベロープ発音の共通ヘルパー
    function scheduleTone({ type, startFreq, endFreq = null, startTime, attack = 0, duration, peakGain }) {
      if (!enabled || !audioCtx) return;
      try {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(startFreq, startTime);
        if (endFreq !== null) {
          osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration * 0.85);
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
      // Query: サウンド有効状態の取得（CQS遵守）
      isEnabled() {
        return enabled;
      },
      // Command: 音声コンテキストの初期化・復帰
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
      // Command: ON/OFF切替（CQS遵守：値を返さない）
      toggleEnabled() {
        enabled = !enabled;
      },
      playSlide() {
        if (!enabled || !audioCtx) return;
        scheduleTone({
          type: 'sine',
          startFreq: 260,
          endFreq: 610,
          startTime: audioCtx.currentTime,
          attack: 0.02,
          duration: 0.15,
          peakGain: 0.14,
        });
      },
      playClink(intensity = 0.5) {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        if (now - lastClinkTime < 0.045) return;
        lastClinkTime = now;

        const safeIntensity = Math2D.finiteOr(intensity, 0.4);
        const peakGain = Math2D.clamp(safeIntensity * 0.15, 0.025, 0.16);
        const baseFreq = 760 + Math.random() * 260;
        scheduleTone({
          type: 'triangle',
          startFreq: baseFreq,
          endFreq: baseFreq * 1.32,
          startTime: now,
          duration: 0.065,
          peakGain,
        });
      },
      playMerge(newLevel) {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const base = 370 + newLevel * 38;
        const chord = [base, base * 1.25, base * 1.5];
        chord.forEach((freq, idx) => {
          scheduleTone({
            type: idx === 2 ? 'triangle' : 'sine',
            startFreq: freq,
            endFreq: freq * 1.08,
            startTime: now + idx * 0.045,
            attack: 0.015,
            duration: 0.16,
            peakGain: 0.16,
          });
        });
      },
      playOrderComplete(combo = 1) {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const pitchBoost = Math.min(1.35, 1 + (combo - 1) * 0.08);
        const melody = [587.33, 783.99, 987.77, 1174.66, 1567.98];
        melody.forEach((note, idx) => {
          scheduleTone({
            type: 'triangle',
            startFreq: note * pitchBoost,
            startTime: now + idx * 0.06,
            attack: 0.015,
            duration: 0.28,
            peakGain: 0.2,
          });
        });
      },
      playDangerTick() {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        if (now - lastWarnTime < 0.28) return;
        lastWarnTime = now;
        scheduleTone({
          type: 'sawtooth',
          startFreq: 520,
          endFreq: 420,
          startTime: now,
          duration: 0.13,
          peakGain: 0.08,
        });
      },
      playGameOver() {
        if (!enabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        [440, 392, 349.23, 293.66].forEach((freq, idx) => {
          scheduleTone({
            type: 'sine',
            startFreq: freq,
            startTime: now + idx * 0.14,
            duration: 0.28,
            peakGain: 0.18,
          });
        });
      },
    });
  }

  // ==========================================

  const api = window.TropicalIceMerge = {};
  api.Math2D = Math2D; api.VIEWPORT = VIEWPORT; api.TABLE_BOUNDS = TABLE_BOUNDS; api.UI_LAYOUT = UI_LAYOUT; api.PHYSICS_CONFIG = PHYSICS_CONFIG; api.DIFFICULTY_SPECS = DIFFICULTY_SPECS; api.DEFAULT_DIFFICULTY_ID = DEFAULT_DIFFICULTY_ID; api.getDifficultySpec = getDifficultySpec; api.ICE_SPECS = ICE_SPECS; api.getIceSpec = getIceSpec; api.traceRoundedRect = traceRoundedRect; api.createHighScoreRepository = createHighScoreRepository; api.createSoundPlayer = createSoundPlayer;

  const modulePaths = ['./ice-art.js', './ice-recipes.js', './environment.js', './physics.js', './ui.js'];
  function loadScript(path) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = path;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Failed to load ' + path));
      document.head.appendChild(script);
    });
  }
  async function startApplication() {
    const moduleVersion = 'high-detail-split-1';
    for (const modulePath of modulePaths) await loadScript(modulePath + '?v=' + moduleVersion);
  const canvasEl = document.getElementById('gameCanvas');
  const ctx = canvasEl.getContext('2d');

  const scoreRepo = createHighScoreRepository('tropical_ice_merge_highscore');
  const audio = createSoundPlayer();
  const iceAtlas = api.createIceSpriteAtlas();
  const envAtlas = api.createEnvironmentAtlas();
  const renderer = api.createSceneRenderer(ctx, iceAtlas, envAtlas);
  const modalView = api.createModalView(iceAtlas);
  const session = api.createInitialSessionState();

  function resizeCanvas() {
    const shell = document.getElementById('game-shell');
    const rect = shell.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvasEl.width = Math.round(rect.width * dpr);
    canvasEl.height = Math.round(rect.height * dpr);
  }

  function handleGameOver() {
    audio.playGameOver();
    scoreRepo.recordScore(session.difficultyId, session.score);
    modalView.showGameOver(session, scoreRepo.getBestScore(session.difficultyId));
  }

  function startGameWithDifficulty(difficultyId) {
    api.resetSession(session, difficultyId);
    session.isTitleScreen = false;
    modalView.hideAllModals();
  }

  function restartCurrentDifficulty() {
    startGameWithDifficulty(session.difficultyId);
  }

  function openTitleScreen() {
    api.resetSession(session, session.difficultyId);
    session.isTitleScreen = true;
    modalView.showStartScreen(session.difficultyId, scoreRepo);
  }

  window.addEventListener('resize', resizeCanvas);
  api.bindInputControllers({
    canvasEl,
    session,
    audio,
    scoreRepo,
    modalView,
    onStartSelectedLevel: startGameWithDifficulty,
    onRestartSameLevel: restartCurrentDifficulty,
    onReturnToTitle: openTitleScreen,
  });

  let lastTimestamp = 0;
  function gameLoop(timestamp) {
    try {
      if (!lastTimestamp) lastTimestamp = timestamp;
      const rawDt = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;
      const dt = Number.isFinite(rawDt) ? Math2D.clamp(rawDt, 0.001, 0.05) : 0.016;

      if (!session.isGameOver && !session.isTitleScreen) {
        api.stepPhysics(session, dt, audio, handleGameOver);
      }
      api.stepEffectsAndOrders(session, dt, audio, scoreRepo);
      renderer.renderFrame(canvasEl, session);
    } catch (err) {
      console.error('Game loop recovered from error:', err);
    }
    requestAnimationFrame(gameLoop);
  }

  const bootstrap = () => {
    iceAtlas.buildAll();
    envAtlas.buildAll();
    resizeCanvas();
    openTitleScreen();
    requestAnimationFrame(gameLoop);
  };
  bootstrap();
  }
  const boot = () => startApplication().catch((error) => console.error('Tropical Ice Merge failed to start:', error));
  if (document.readyState === 'loading') window.addEventListener('load', boot, { once: true });
  else boot();
})();
