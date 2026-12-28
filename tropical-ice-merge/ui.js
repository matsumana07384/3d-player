(function (api) {
  'use strict';
  const { Math2D, VIEWPORT, TABLE_BOUNDS, UI_LAYOUT, PHYSICS_CONFIG, ICE_SPECS, DIFFICULTY_SPECS, getDifficultySpec, getIceSpec, traceRoundedRect, computeAimRay, clampShooterX, clearPointerInput, resetSession, launchShooterIce } = api;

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

  api.createSceneRenderer = createSceneRenderer;
  api.createModalView = createModalView;
  api.bindInputControllers = bindInputControllers;
})(window.TropicalIceMerge);
