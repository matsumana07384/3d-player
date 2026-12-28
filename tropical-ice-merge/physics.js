(function (api) {
  'use strict';
  const { Math2D, VIEWPORT, TABLE_BOUNDS, UI_LAYOUT, PHYSICS_CONFIG, ICE_SPECS, DEFAULT_DIFFICULTY_ID, getDifficultySpec, getIceSpec } = api;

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

  api.createInitialSessionState = createInitialSessionState;
  api.computeAimRay = computeAimRay;
  api.clampShooterX = clampShooterX;
  api.clearPointerInput = clearPointerInput;
  api.launchShooterIce = launchShooterIce;
  api.resetSession = resetSession;
  api.stepPhysics = stepPhysics;
  api.stepEffectsAndOrders = stepEffectsAndOrders;
})(window.TropicalIceMerge);
