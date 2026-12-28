(function (api) {
  'use strict';
  const { Math2D, VIEWPORT, TABLE_BOUNDS, UI_LAYOUT, PHYSICS_CONFIG, ICE_SPECS, DIFFICULTY_SPECS, getDifficultySpec, getIceSpec, traceRoundedRect, computeAimRay, clampShooterX, clearPointerInput, resetSession, launchShooterIce } = api;

  // 7. プレゼンテーション層：Canvasシーンレンダラー（SRP：描画専任・状態不変）
  // ==========================================
  function drawCoinIcon(c, cx, cy, r) {
    const grad = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    grad.addColorStop(0, '#fff3a1');
    grad.addColorStop(0.55, '#ffc928');
    grad.addColorStop(1, '#d9820b');
    c.fillStyle = grad;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = Math.max(1.5, r * 0.14);
    c.strokeStyle = '#9c5400';
    c.stroke();

    c.strokeStyle = 'rgba(255, 248, 200, 0.85)';
    c.lineWidth = Math.max(1.2, r * 0.12);
    c.beginPath();
    c.arc(cx, cy, r * 0.66, 0, Math.PI * 2);
    c.stroke();

    c.fillStyle = '#e08b00';
    c.beginPath();
    for (let i = 0; i < 5; i++) {
      const a1 = (i * 2 * Math.PI) / 5 - Math.PI / 2;
      const a2 = a1 + Math.PI / 5;
      c.lineTo(cx + Math.cos(a1) * r * 0.42, cy + Math.sin(a1) * r * 0.42);
      c.lineTo(cx + Math.cos(a2) * r * 0.18, cy + Math.sin(a2) * r * 0.18);
    }
    c.closePath();
    c.fill();
  }

  function createSceneRenderer(ctx, iceAtlas, envAtlas) {
    function renderBeachAndWaves(elapsedTime) {
      const env = envAtlas.getLayers();
      ctx.drawImage(env.beach, 0, 0, VIEWPORT.width, VIEWPORT.height);

      ctx.save();
      for (let i = 0; i < 22; i++) {
        const sx = 35 + ((i * 73) % 470);
        const sy = 253 + ((i * 29) % 48);
        const twinkle = Math.sin(elapsedTime * (2.6 + (i % 4) * 0.7) + i * 1.9);
        if (twinkle > 0.15) {
          const alpha = (twinkle - 0.15) * 0.85;
          const w = 4 + twinkle * 8;
          ctx.fillStyle = `rgba(255, 255, 240, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(sx, sy, w, 1.1, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const waveCycle = Math.sin(elapsedTime * 1.45);
      const waveCycle2 = Math.sin(elapsedTime * 1.45 - 1.2);
      const shoreY = 314 + waveCycle * 4.5;
      const secondWaveY = 298 + waveCycle2 * 3.0;

      const wetAlpha = 0.18 + (1 - (waveCycle + 1) * 0.5) * 0.18;
      const wetGrad = ctx.createLinearGradient(0, 308, 0, 327);
      wetGrad.addColorStop(0, `rgba(145, 235, 245, ${wetAlpha.toFixed(3)})`);
      wetGrad.addColorStop(1, 'rgba(195, 155, 100, 0)');
      ctx.fillStyle = wetGrad;
      ctx.fillRect(0, 308, VIEWPORT.width, 20);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      for (let x = 0; x <= VIEWPORT.width; x += 18) {
        const wy = secondWaveY + Math.sin(x * 0.035 + elapsedTime * 1.8) * 1.8;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();

      const surfGrad = ctx.createLinearGradient(0, shoreY - 12, 0, shoreY + 3);
      surfGrad.addColorStop(0, 'rgba(114, 239, 221, 0)');
      surfGrad.addColorStop(0.65, 'rgba(180, 250, 242, 0.55)');
      surfGrad.addColorStop(1, 'rgba(255, 255, 255, 0.9)');
      ctx.fillStyle = surfGrad;
      ctx.beginPath();
      ctx.moveTo(0, shoreY - 12);
      for (let x = 0; x <= VIEWPORT.width; x += 16) {
        ctx.lineTo(x, shoreY + Math.sin(x * 0.026 + elapsedTime * 1.2) * 2.6);
      }
      ctx.lineTo(VIEWPORT.width, shoreY - 12);
      ctx.closePath();
      ctx.fill();

      ctx.shadowColor = 'rgba(0, 110, 140, 0.22)';
      ctx.shadowBlur = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = 0; x <= VIEWPORT.width; x += 12) {
        const wy = shoreY + Math.sin(x * 0.026 + elapsedTime * 1.2) * 2.6 + Math.cos(x * 0.09) * 0.8;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
      ctx.restore();

      ctx.drawImage(env.canopy, 0, 0, VIEWPORT.width, 175);
    }

    function renderTable(session) {
      const env = envAtlas.getLayers();
      ctx.drawImage(env.table, 0, 0, VIEWPORT.width, VIEWPORT.height);

      const innerW = TABLE_BOUNDS.right - TABLE_BOUNDS.left;
      const innerH = TABLE_BOUNDS.bottom - TABLE_BOUNDS.top;

      ctx.save();
      traceRoundedRect(ctx, TABLE_BOUNDS.left, TABLE_BOUNDS.top, innerW, innerH, 9);
      ctx.clip();

      if (session.dangerActive) {
        const pulse = 0.16 + 0.14 * Math.sin(session.elapsedTime * 16);
        ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
        ctx.fillRect(TABLE_BOUNDS.left, TABLE_BOUNDS.lineY, innerW, TABLE_BOUNDS.bottom - TABLE_BOUNDS.lineY);
      }

      const isBlinkRed = session.dangerActive && Math.floor(session.elapsedTime * 10) % 2 === 0;
      ctx.shadowColor = 'rgba(75, 40, 10, 0.28)';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1.5;
      ctx.strokeStyle = isBlinkRed ? '#ef4444' : 'rgba(255, 255, 255, 0.93)';
      ctx.lineWidth = isBlinkRed ? 5.5 : 4.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([14, 14]);
      ctx.beginPath();
      ctx.moveTo(TABLE_BOUNDS.left + 12, TABLE_BOUNDS.lineY);
      ctx.lineTo(TABLE_BOUNDS.right - 12, TABLE_BOUNDS.lineY);
      ctx.stroke();
      ctx.restore();
    }

    function renderTopHud(session) {
      // 左上スコアバッジ
      ctx.save();
      const bounceScale = 1 + Math.sin(session.scoreBounce * Math.PI) * 0.14;
      ctx.translate(UI_LAYOUT.scoreBadge.x, UI_LAYOUT.scoreBadge.y);
      ctx.scale(bounceScale, bounceScale);

      ctx.fillStyle = '#fff9eb';
      ctx.strokeStyle = '#5c7c2f';
      ctx.lineWidth = 3.5;
      traceRoundedRect(ctx, -64, -22, 142, 44, 22);
      ctx.fill();
      ctx.stroke();

      drawCoinIcon(ctx, -50, 0, 22);

      ctx.fillStyle = '#6b2d0c';
      ctx.font = '900 22px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(session.displayScore.toLocaleString(), 22, 1);

      // 現在の難易度ミニバッジ
      const diffSpec = getDifficultySpec(session.difficultyId);
      ctx.fillStyle = diffSpec.badgeBg;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      traceRoundedRect(ctx, -38, 20, 92, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 10px "M PLUS Rounded 1c", sans-serif';
      ctx.fillText(diffSpec.badgeText, 8, 29.5);
      ctx.restore();

      // 中央注文伝票
      ctx.save();
      ctx.translate(UI_LAYOUT.orderTicket.x, UI_LAYOUT.orderTicket.y);
      ctx.scale(session.order.cardFlipScale, 1);

      if (session.order.checkTimer > 0) {
        const glowAlpha = Math.min(1, session.order.checkTimer) * 0.55;
        ctx.fillStyle = `rgba(255, 240, 102, ${glowAlpha})`;
        traceRoundedRect(ctx, -66, -82, 132, 162, 14);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.fillRect(-55, -70, 114, 144);

      ctx.fillStyle = '#f8f9fa';
      ctx.strokeStyle = '#d0d5dd';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-57, -73, 114, 144);
      ctx.strokeRect(-57, -73, 114, 144);

      ctx.fillStyle = '#facc15';
      ctx.fillRect(-7, -81, 14, 15);

      ctx.fillStyle = '#5a1e1e';
      ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('テイクアウト', 0, -52);

      ctx.strokeStyle = '#c94a4a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-48, -42);
      ctx.lineTo(48, -42);
      ctx.stroke();

      ctx.fillStyle = '#666';
      ctx.font = '700 7.5px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`Order No.${session.orderSerial}`, -47, -33);
      ctx.textAlign = 'right';
      ctx.fillText(`Lv.${session.order.targetLevel}`, 47, -33);

      iceAtlas.draw(ctx, session.order.targetLevel, 0, 6, 30, 1, false);

      ctx.strokeStyle = '#bbb';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-48, 46);
      ctx.lineTo(48, 46);
      ctx.stroke();

      ctx.fillStyle = '#444';
      ctx.font = '800 10.5px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('合計', -46, 61);

      drawCoinIcon(ctx, 4, 57, 7.5);
      ctx.fillStyle = '#1f2937';
      ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(session.order.reward), 48, 62);

      if (session.order.phase === 'completed' && session.order.checkTimer > 0) {
        const pop = Math.min(1.2, (0.72 - session.order.checkTimer) * 5.0);
        const sc = pop > 1 ? 1 + (1.2 - pop) * 0.5 : Math.max(0.25, pop);
        ctx.save();
        ctx.translate(22, 22);
        ctx.scale(sc, sc);
        ctx.fillStyle = '#22c55e';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(-2, 7);
        ctx.lineTo(9, -6);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 右上「次へ」プレビュー
      ctx.save();
      const { x: nextX, y: nextY } = UI_LAYOUT.nextPreview;
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath();
      ctx.arc(nextX, nextY + 4, 48, 0, Math.PI * 2);
      ctx.fill();

      const ringGrad = ctx.createRadialGradient(nextX - 10, nextY - 12, 8, nextX, nextY, 48);
      ringGrad.addColorStop(0, '#ffffff');
      ringGrad.addColorStop(1, '#f3eed9');
      ctx.fillStyle = ringGrad;
      ctx.strokeStyle = '#627d3b';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(nextX, nextY, 47, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      iceAtlas.draw(ctx, session.nextLevel, nextX, nextY + 3, 22, 1, true);

      ctx.font = '900 20px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText('次へ', nextX, nextY + 64);
      ctx.fillStyle = '#5c3317';
      ctx.fillText('次へ', nextX, nextY + 64);
      ctx.restore();
    }

    function renderEvolutionBoard(session) {
      const env = envAtlas.getLayers();
      const { x: bx, y: by, width: bw, cacheOffsetY } = UI_LAYOUT.evolutionBoard;

      ctx.save();
      ctx.drawImage(env.evoBoard, 0, cacheOffsetY, VIEWPORT.width, 140);

      const caption = 'シンカ表（左から右へ成長 → 注文のアイスを作ろう！）';
      ctx.font = '800 10px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 245, 225, 0.45)';
      ctx.fillText(caption, bx + bw / 2, by + 15);
      ctx.fillStyle = 'rgba(82, 40, 10, 0.86)';
      ctx.fillText(caption, bx + bw / 2, by + 14);

      const slotW = (bw - 20) / ICE_SPECS.length;
      for (let i = 0; i < ICE_SPECS.length; i++) {
        const lv = i + 1;
        const cx = bx + 10 + slotW * (i + 0.5);
        const cy = by + 48;

        if (lv === session.order.targetLevel) {
          const pulse = 1 + 0.08 * Math.sin(session.elapsedTime * 7);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(pulse, pulse);
          ctx.fillStyle = 'rgba(255, 246, 165, 0.9)';
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 2.5;
          traceRoundedRect(ctx, -19, -24, 38, 46, 9);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.moveTo(0, -25);
          ctx.lineTo(-6, -33);
          ctx.lineTo(6, -33);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        iceAtlas.draw(ctx, lv, cx, cy + 2, 11.5 + i * 0.55, 1, true);
      }
      ctx.restore();
    }

    function renderAimGuide(session) {
      if (!session.shooter.ready || session.isGameOver) return;

      const { x: sx, y: sy } = session.shooter;
      if (session.pointer.isDown && session.pointer.canceled) {
        ctx.save();
        ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
        traceRoundedRect(ctx, sx - 78, sy - 58, 156, 28, 14);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 12px "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ここで離すとキャンセル', sx, sy - 44);
        ctx.restore();
        return;
      }

      const ray = computeAimRay(session.shooter, session.ices);

      ctx.save();
      ctx.shadowColor = 'rgba(255, 255, 255, 0.75)';
      ctx.shadowBlur = 8;

      const lineGrad = ctx.createLinearGradient(sx, sy, ray.endX, ray.endY);
      lineGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      lineGrad.addColorStop(0.82, 'rgba(255, 255, 255, 0.88)');
      lineGrad.addColorStop(1, 'rgba(255, 255, 255, 0.65)');
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ray.startX, ray.startY);
      ctx.lineTo(ray.endX, ray.endY);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = ray.isSameLevelTarget ? 'rgba(74, 222, 128, 0.95)' : 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = ray.isSameLevelTarget ? 3.5 : 2.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(ray.endX, ray.endY, ray.radius * 0.88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = ray.isSameLevelTarget ? '#4ade80' : '#ffffff';
      ctx.beginPath();
      ctx.arc(ray.endX, ray.endY, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function renderEntitiesAndEffects(session) {
      for (const sw of session.shockwaves) {
        ctx.save();
        ctx.strokeStyle = sw.color;
        ctx.globalAlpha = Math.max(0, sw.alpha);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      renderAimGuide(session);

      const sortedIces = [...session.ices].sort((a, b) => a.y - b.y);
      const dangerLimitSec = getDifficultySpec(session.difficultyId).dangerLimitSec;
      for (const ice of sortedIces) {
        iceAtlas.draw(ctx, ice.level, ice.x, ice.y, ice.r, ice.scale, true);

        if (ice.dangerTimer > 0.04) {
          const ratio = Math.min(1, ice.dangerTimer / dangerLimitSec);
          ctx.save();
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(ice.x, ice.y, ice.r + 6, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 5.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(ice.x, ice.y, ice.r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          ctx.stroke();

          ctx.fillStyle = '#ef4444';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3;
          ctx.font = '900 18px "M PLUS Rounded 1c", sans-serif';
          ctx.textAlign = 'center';
          ctx.strokeText('!', ice.x, ice.y - ice.r - 10);
          ctx.fillText('!', ice.x, ice.y - ice.r - 10);
          ctx.restore();
        }
      }

      if (session.shooter.ready && !session.isGameOver) {
        const spec = getIceSpec(session.shooter.level);
        iceAtlas.draw(
          ctx,
          session.shooter.level,
          session.shooter.x,
          session.shooter.y,
          spec.radius,
          session.shooter.spawnScale,
          true
        );
      }

      if (session.showTutorial && session.shooter.ready) {
        const offsetY = Math.sin(session.elapsedTime * 4) * 4;
        ctx.save();
        ctx.translate(VIEWPORT.centerX, TABLE_BOUNDS.spawnY + 50 + offsetY);
        ctx.fillStyle = 'rgba(55, 30, 10, 0.76)';
        traceRoundedRect(ctx, -158, -16, 316, 32, 16);
        ctx.fill();
        ctx.fillStyle = '#fffbeb';
        ctx.font = '800 12.5px "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('左右に動かして指を離すだけで奥までスライド！', 0, 1);
        ctx.restore();
      }

      for (const p of session.particles) {
        const alpha = Math2D.clamp(p.life / p.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.star) {
          ctx.translate(p.x, p.y);
          ctx.beginPath();
          for (let s = 0; s < 4; s++) {
            const a1 = (s * Math.PI) / 2;
            const a2 = a1 + Math.PI / 4;
            ctx.lineTo(Math.cos(a1) * p.size * 1.3, Math.sin(a1) * p.size * 1.3);
            ctx.lineTo(Math.cos(a2) * p.size * 0.45, Math.sin(a2) * p.size * 0.45);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      for (const d of session.deliveringIces) {
        const t = Math2D.clamp(d.t, 0, 1);
        const pt = Math2D.quadBezierPoint(d.startX, d.startY, d.ctrlX, d.ctrlY, d.targetX, d.targetY, t);
        const animScale = t < 0.35
          ? 1 + (t / 0.35) * 0.25
          : Math.max(0.42, 1.25 - ((t - 0.35) / 0.65) * 0.8);

        ctx.save();
        ctx.fillStyle = `rgba(254, 240, 138, ${0.65 * (1 - t * 0.4)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, d.r * animScale * 1.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        iceAtlas.draw(ctx, d.level, pt.x, pt.y, d.r, animScale, false);
      }

      for (const coin of session.flyingCoins) {
        if (coin.delay > 0) continue;
        const pt = Math2D.quadBezierPoint(
          coin.startX, coin.startY,
          coin.ctrlX, coin.ctrlY,
          coin.targetX, coin.targetY,
          Math.min(1, coin.t)
        );
        drawCoinIcon(ctx, pt.x, pt.y, 13);
      }

      for (const ft of session.floatingTexts) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
        ctx.font = '900 22px "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 5;
        ctx.strokeStyle = ft.stroke;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }
    }

    return Object.freeze({
      renderFrame(canvasEl, session) {
        if (canvasEl.width <= 0 || canvasEl.height <= 0) return;
        ctx.save();
        ctx.scale(canvasEl.width / VIEWPORT.width, canvasEl.height / VIEWPORT.height);

        renderBeachAndWaves(session.elapsedTime);
        renderTable(session);
        renderTopHud(session);
        renderEvolutionBoard(session);
        renderEntitiesAndEffects(session);

        ctx.restore();
      },
    });
  }

  // ==========================================
  // 8. UI・入力コントローラー層（DOM / ポインター結線とアプリ起動）
  // ==========================================
  function createModalView(iceAtlas) {
    const startModal = document.getElementById('startModal');
    const titleIceCanvas = document.getElementById('titleIceCanvas');
    const startOverallBest = document.getElementById('startOverallBest');
    const startSelectedBest = document.getElementById('startSelectedBest');
    const levelButtons = Array.from(document.querySelectorAll('#levelSelectList .level-option'));

    const confirmModal = document.getElementById('confirmModal');
    const gameOverModal = document.getElementById('gameOverModal');
    const resultDifficultyBadge = document.getElementById('resultDifficultyBadge');
    const bestIceName = document.getElementById('bestIceName');
    const resultOrders = document.getElementById('resultOrders');
    const resultScore = document.getElementById('resultScore');
    const resultHighScore = document.getElementById('resultHighScore');
    const resultIceCanvas = document.getElementById('resultIceCanvas');
    const soundOnIcon = document.getElementById('soundOnIcon');
    const soundOffIcon = document.getElementById('soundOffIcon');

    let titleIconRendered = false;

    function ensureTitleIconRendered() {
      if (titleIconRendered || !titleIceCanvas) return;
      const tCtx = titleIceCanvas.getContext('2d');
      tCtx.clearRect(0, 0, titleIceCanvas.width, titleIceCanvas.height);
      iceAtlas.draw(tCtx, 10, 38, 42, 27, 1, true);
      titleIconRendered = true;
    }

    return Object.freeze({
      hideAllModals() {
        startModal.classList.remove('active');
        gameOverModal.classList.remove('active');
        confirmModal.classList.remove('active');
      },
      showStartScreen(selectedDifficultyId, scoreRepo) {
        ensureTitleIconRendered();
        gameOverModal.classList.remove('active');
        confirmModal.classList.remove('active');
        this.syncStartScreen(selectedDifficultyId, scoreRepo);
        startModal.classList.add('active');
      },
      syncStartScreen(selectedDifficultyId, scoreRepo) {
        const spec = getDifficultySpec(selectedDifficultyId);
        startOverallBest.textContent = scoreRepo.getOverallBestScore().toLocaleString();
        startSelectedBest.textContent = `${spec.badgeText}: ${scoreRepo.getBestScore(spec.id).toLocaleString()}`;

        Object.keys(DIFFICULTY_SPECS).forEach((id) => {
          const el = document.getElementById(`bestScore-${id}`);
          if (el) el.textContent = scoreRepo.getBestScore(id).toLocaleString();
        });

        levelButtons.forEach((btn) => {
          btn.classList.toggle('selected', btn.dataset.difficulty === spec.id);
        });
      },
      showRestartConfirm() {
        confirmModal.classList.add('active');
      },
      hideRestartConfirm() {
        confirmModal.classList.remove('active');
      },
      syncSoundIcon(isEnabled) {
        soundOnIcon.style.display = isEnabled ? 'block' : 'none';
        soundOffIcon.style.display = isEnabled ? 'none' : 'block';
      },
      showGameOver(session, levelBestScore) {
        const bestSpec = getIceSpec(session.maxLevelReached);
        const diffSpec = getDifficultySpec(session.difficultyId);
        resultDifficultyBadge.textContent = diffSpec.badgeText;
        resultDifficultyBadge.style.backgroundColor = diffSpec.badgeBg;

        bestIceName.textContent = `Lv.${bestSpec.level} ${bestSpec.name}`;
        resultOrders.textContent = String(session.ordersCompleted);
        resultScore.textContent = session.score.toLocaleString();
        resultHighScore.textContent = levelBestScore.toLocaleString();

        const rCtx = resultIceCanvas.getContext('2d');
        rCtx.clearRect(0, 0, resultIceCanvas.width, resultIceCanvas.height);
        iceAtlas.draw(rCtx, bestSpec.level, 38, 42, 26, 1, true);

        setTimeout(() => {
          if (session.isGameOver && !session.isTitleScreen) {
            gameOverModal.classList.add('active');
          }
        }, 350);
      },
    });
  }

  function clientToLogicalPoint(canvasEl, clientX, clientY) {
    const rect = canvasEl.getBoundingClientRect();
    const w = rect.width > 1 ? rect.width : VIEWPORT.width;
    const h = rect.height > 1 ? rect.height : VIEWPORT.height;
    return {
      x: Math2D.finiteOr(((clientX - rect.left) / w) * VIEWPORT.width, VIEWPORT.centerX),
      y: Math2D.finiteOr(((clientY - rect.top) / h) * VIEWPORT.height, TABLE_BOUNDS.spawnY),
    };
  }

  function bindInputControllers({
    canvasEl,
    session,
    audio,
    scoreRepo,
    modalView,
    onStartSelectedLevel,
    onRestartSameLevel,
    onReturnToTitle,
  }) {
    function onPointerDown(e) {
      audio.unlock();
      if (session.isGameOver || session.isTitleScreen) return;

      const pt = clientToLogicalPoint(canvasEl, e.clientX, e.clientY);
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
    }

    function onPointerMove(e) {
      if (!session.pointer.isDown) return;
      if (session.pointer.id !== null && e.pointerId !== undefined && e.pointerId !== session.pointer.id) return;

      if (e.pointerType === 'mouse' && e.buttons === 0) {
        clearPointerInput(session);
        session.shooter.aimAngle = -Math.PI / 2;
        return;
      }

      const pt = clientToLogicalPoint(canvasEl, e.clientX, e.clientY);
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
        if (!Number.isFinite(ang) || Math.abs(ang - (-Math.PI / 2)) < 0.08) {
          ang = -Math.PI / 2;
        }
        session.shooter.aimAngle = Math2D.clamp(
          ang,
          -Math.PI / 2 - PHYSICS_CONFIG.aimMaxTiltRad,
          -Math.PI / 2 + PHYSICS_CONFIG.aimMaxTiltRad
        );
      }

      if (dy < -65 && pt.y < TABLE_BOUNDS.lineY - 12) {
        const fireAngle = session.shooter.aimAngle;
        clearPointerInput(session);
        launchShooterIce(session, fireAngle, audio);
      }
    }

    function onPointerUp(e) {
      if (!session.pointer.isDown) return;
      if (session.pointer.id !== null && e.pointerId !== undefined && e.pointerId !== session.pointer.id) return;

      const wasCanceled = session.pointer.canceled;
      const fireAngle = session.shooter.aimAngle;
      clearPointerInput(session);

      if (!session.shooter.ready || session.isGameOver) return;
      if (wasCanceled) {
        session.shooter.aimAngle = -Math.PI / 2;
        return;
      }
      launchShooterIce(session, fireAngle, audio);
    }

    function onPointerCancel() {
      clearPointerInput(session);
      session.shooter.aimAngle = -Math.PI / 2;
    }

    canvasEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onPointerCancel);

    document.getElementById('soundBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      audio.toggleEnabled();
      modalView.syncSoundIcon(audio.isEnabled());
    });

    document.getElementById('restartTopBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      if (session.isTitleScreen) return;
      if (session.isGameOver) {
        onRestartSameLevel();
      } else {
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

    document.getElementById('startGameBtn').addEventListener('click', () => {
      audio.unlock();
      onStartSelectedLevel(session.difficultyId);
    });

    document.getElementById('cancelRestartBtn').addEventListener('click', () => {
      modalView.hideRestartConfirm();
    });

    document.getElementById('confirmRestartBtn').addEventListener('click', onRestartSameLevel);
    document.getElementById('playAgainBtn').addEventListener('click', onRestartSameLevel);
    document.getElementById('toTitleFromConfirmBtn').addEventListener('click', onReturnToTitle);
    document.getElementById('toTitleFromGameOverBtn').addEventListener('click', onReturnToTitle);
  }

  // ==========================================

  api.createSceneRenderer = createSceneRenderer;
  api.createModalView = createModalView;
  api.bindInputControllers = bindInputControllers;
})(window.TropicalIceMerge);
