(function (api) {
  'use strict';
  const { Math2D, VIEWPORT, TABLE_BOUNDS, UI_LAYOUT, PHYSICS_CONFIG, ICE_SPECS, DEFAULT_DIFFICULTY_ID, getDifficultySpec, getIceSpec } = api;

  // 5. ドメイン層：純粋Query関数群（CQS：副作用ゼロ）
  // ==========================================
  function createInitialSessionState() {
    return {
      difficultyId: DEFAULT_DIFFICULTY_ID,
      isTitleScreen: true,
      score: 0,
      displayScore: 0,
      scoreBounce: 0,
      ordersCompleted: 0,
      orderSerial: 1288,
      maxLevelReached: 1,
      order: {
        targetLevel: 4,
        reward: getIceSpec(4).reward,
        phase: 'waiting', // 'waiting' | 'delivering' | 'completed'
        checkTimer: 0,
        cardFlipScale: 1,
        comboCount: 0,
      },
      shooter: {
        level: 2,
        x: (TABLE_BOUNDS.left + TABLE_BOUNDS.right) / 2,
        y: TABLE_BOUNDS.spawnY,
        aimAngle: -Math.PI / 2,
        ready: true,
        reloadTimer: 0,
        maxReloadWait: 0,
        spawnScale: 1,
      },
      nextLevel: 1,
      ices: [],
      nextEntityId: 1,
      particles: [],
      floatingTexts: [],
      flyingCoins: [],
      shockwaves: [],
      deliveringIces: [],
      pointer: {
        isDown: false,
        id: null,
        startX: 0,
        startY: 0,
        currX: 0,
        currY: 0,
        canceled: false,
      },
      showTutorial: true,
      dangerActive: false,
      isGameOver: false,
      elapsedTime: 0,
    };
  }

  function createIceEntity(id, x, y, level, isNewlyLaunched) {
    const spec = getIceSpec(level);
    const defaultX = (TABLE_BOUNDS.left + TABLE_BOUNDS.right) * 0.5;
    return {
      id,
      level: spec.level,
      x: Math2D.finiteOr(x, defaultX),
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
    const minX = TABLE_BOUNDS.left + radius + 8;
    const maxX = TABLE_BOUNDS.right - radius - 8;
    const safeX = Math2D.finiteOr(x, (TABLE_BOUNDS.left + TABLE_BOUNDS.right) * 0.5);
    return Math2D.clamp(safeX, minX, maxX);
  }

  function pickRandomShooterLevel() {
    const roll = Math.random();
    if (roll < 0.36) return 1;
    if (roll < 0.68) return 2;
    if (roll < 0.90) return 3;
    return 4;
  }

  function computeOrderReward(level, difficultyId) {
    const baseReward = getIceSpec(level).reward;
    const mult = getDifficultySpec(difficultyId).rewardMultiplier;
    return Math.round((baseReward * mult) / 10) * 10;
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
    } else if (ordersCompleted < 10 || score < 6000) {
      minLv = Math.min(diff.maxOrderCap - 1, diff.minOrderFloor + 1);
      maxLv = Math.min(diff.maxOrderCap, Math.max(diff.firstOrderLevel + 2, boardMax + 1));
    } else {
      minLv = Math.min(diff.maxOrderCap - 1, diff.minOrderFloor + 1);
      maxLv = Math.min(diff.maxOrderCap, Math.max(diff.firstOrderLevel + 3, boardMax + 1));
    }

    minLv = Math2D.clamp(minLv, 3, diff.maxOrderCap);
    maxLv = Math2D.clamp(maxLv, minLv, diff.maxOrderCap);

    let candidate = minLv + Math.floor(Math.random() * (maxLv - minLv + 1));
    if (candidate === previousTargetLevel && maxLv > minLv) {
      candidate = minLv + Math.floor(Math.random() * (maxLv - minLv + 1));
    }
    return Math2D.clamp(candidate, 3, PHYSICS_CONFIG.maxIceLevel);
  }

  function isIceEligibleForOrder(ice) {
    if (ice.mergedFlag) return false;
    const speed = Math.hypot(ice.vx, ice.vy);
    return ice.hasEnteredField || !ice.launchingGrace || speed < 120;
  }

  function findMatchingTableIceIndex(ices, targetLevel) {
    let chosenIdx = -1;
    let minY = Infinity;
    for (let i = 0; i < ices.length; i++) {
      const ice = ices[i];
      if (ice.level === targetLevel && isIceEligibleForOrder(ice) && ice.y < minY) {
        minY = ice.y;
        chosenIdx = i;
      }
    }
    return chosenIdx;
  }

  function isBoardCalm(ices) {
    for (let i = 0; i < ices.length; i++) {
      const ice = ices[i];
      if (!ice.hasEnteredField || Math.hypot(ice.vx, ice.vy) > 160) {
        return false;
      }
    }
    return true;
  }

  function computeAimRay(shooter, ices) {
    const sx = shooter.x;
    const sy = shooter.y;
    const cos = Math.cos(shooter.aimAngle);
    const sin = Math.sin(shooter.aimAngle);
    const r = getIceSpec(shooter.level).radius;

    let hitDist = 600;
    let hitTargetIce = null;

    if (sin < -0.001) {
      const dTop = (TABLE_BOUNDS.top + r - sy) / sin;
      if (dTop > 0 && dTop < hitDist) hitDist = dTop;
    }
    if (cos < -0.001) {
      const dLeft = (TABLE_BOUNDS.left + r - sx) / cos;
      if (dLeft > 0 && dLeft < hitDist) hitDist = dLeft;
    } else if (cos > 0.001) {
      const dRight = (TABLE_BOUNDS.right - r - sx) / cos;
      if (dRight > 0 && dRight < hitDist) hitDist = dRight;
    }

    for (let i = 0; i < ices.length; i++) {
      const ice = ices[i];
      const combinedR = ice.r + r * 0.96;
      const ocX = sx - ice.x;
      const ocY = sy - ice.y;
      const b = ocX * cos + ocY * sin;
      const cVal = ocX * ocX + ocY * ocY - combinedR * combinedR;
      const disc = b * b - cVal;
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

  // ==========================================
  // 6. ドメイン層：状態更新Command関数群（CQS：状態変更のみ・戻り値なし）
  // ==========================================
  function sanitizeIceEntity(ice) {
    ice.x = Math2D.finiteOr(ice.x, (TABLE_BOUNDS.left + TABLE_BOUNDS.right) * 0.5);
    ice.y = Math2D.finiteOr(ice.y, (TABLE_BOUNDS.top + TABLE_BOUNDS.lineY) * 0.5);
    ice.vx = Math2D.finiteOr(ice.vx, 0);
    ice.vy = Math2D.finiteOr(ice.vy, 0);
    if (!Number.isFinite(ice.scale) || ice.scale <= 0) ice.scale = 1;
    ice.scaleVel = Math2D.finiteOr(ice.scaleVel, 0);
  }

  function addTableIce(session, ice) {
    session.ices.push(ice);
    if (ice.level > session.maxLevelReached) {
      session.maxLevelReached = ice.level;
    }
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
    session.shooter.x = (TABLE_BOUNDS.left + TABLE_BOUNDS.right) / 2;
    session.shooter.y = TABLE_BOUNDS.spawnY;
    session.shooter.aimAngle = -Math.PI / 2;
    session.shooter.ready = true;
    session.shooter.reloadTimer = 0;
    session.shooter.maxReloadWait = 0;
    session.shooter.spawnScale = 1;
    session.nextLevel = 1;

    diff.initialIces.forEach((item) => {
      addTableIce(session, createIceEntity(session.nextEntityId++, item.x, item.y, item.level, false));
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
    session.shockwaves.push({
      x,
      y,
      r: spec.radius * 0.5,
      maxR: spec.radius * 1.95,
      alpha: 0.9,
      color: spec.hiCol,
    });

    const count = 12 + spec.level * 2;
    const palette = ['#ffffff', '#fff3a1', spec.mainColor, spec.hiCol];
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 90 + Math.random() * 190;
      session.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 4 + Math.random() * 5.5,
        color: palette[i % palette.length],
        star: i % 3 === 0,
        life: 0.42 + Math.random() * 0.25,
        maxLife: 0.67,
      });
    }
  }

  function spawnCoinBurst(session, fromX, fromY, totalReward) {
    const coinCount = Math2D.clamp(Math.round(totalReward / 150), 4, 10);
    const baseChunk = Math.floor(totalReward / coinCount);
    const remainder = totalReward - baseChunk * coinCount;
    const { x: badgeX, coinTargetX, coinTargetY } = UI_LAYOUT.scoreBadge;

    for (let i = 0; i < coinCount; i++) {
      const rewardChunk = baseChunk + (i === coinCount - 1 ? remainder : 0);
      const spreadX = (Math.random() - 0.5) * 140;
      const spreadY = -40 - Math.random() * 80;
      session.flyingCoins.push({
        startX: fromX,
        startY: fromY,
        ctrlX: (fromX + badgeX) * 0.5 + spreadX,
        ctrlY: Math.min(fromY, 180) + spreadY,
        targetX: coinTargetX,
        targetY: coinTargetY,
        t: 0,
        duration: 0.48 + Math.random() * 0.16,
        delay: i * 0.04,
        rewardChunk,
      });
    }
  }

  function recordOrderCompletion(session, audio, fromX, fromY, baseReward, isTicketDelivery) {
    session.ordersCompleted += 1;
    const combo = isTicketDelivery ? session.order.comboCount : 1;
    const comboBonus = combo > 1 ? Math.round(baseReward * 0.25 * (combo - 1)) : 0;
    const totalReward = baseReward + comboBonus;

    audio.playOrderComplete(combo);
    spawnMergeVisuals(session, fromX, fromY, session.order.targetLevel);
    spawnCoinBurst(session, fromX, fromY, totalReward);

    const text = combo > 1
      ? `連続テイクアウト×${combo}！ +${totalReward}`
      : `提供完了！ +${totalReward}`;

    session.floatingTexts.push({
      x: VIEWPORT.centerX,
      y: 235,
      text,
      color: combo > 1 ? '#fef08a' : '#ffffff',
      stroke: combo > 1 ? '#c2410c' : '#15803d',
      life: 1.15,
      maxLife: 1.15,
    });

    if (isTicketDelivery) {
      session.order.phase = 'completed';
      session.order.checkTimer = 0.62;
    }
  }

  function advanceToNextOrder(session) {
    const nextLevel = calculateNextOrderLevel(
      session.ordersCompleted,
      session.score,
      session.ices,
      session.order.targetLevel,
      session.difficultyId
    );
    session.order.targetLevel = nextLevel;
    session.order.reward = computeOrderReward(nextLevel, session.difficultyId);
    session.order.phase = 'waiting';
    session.order.checkTimer = 0;
    session.order.cardFlipScale = 0.18;
    session.orderSerial += 1;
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

    session.floatingTexts.push({
      x: picked.x,
      y: picked.y - 12,
      text: session.order.comboCount > 1 ? '連続お渡し！' : 'テイクアウト！',
      color: '#fffbeb',
      stroke: '#0284c7',
      life: 0.85,
      maxLife: 0.85,
    });

    const { x: ticketX, deliveryTargetY } = UI_LAYOUT.orderTicket;
    session.deliveringIces.push({
      level: picked.level,
      startX: picked.x,
      startY: picked.y,
      ctrlX: (picked.x + ticketX) * 0.5 + (picked.x < ticketX ? -45 : 45),
      ctrlY: Math.min(picked.y, 260) - 55,
      targetX: ticketX,
      targetY: deliveryTargetY,
      r: picked.r,
      t: 0,
      duration: 0.48,
      reward: session.order.reward,
    });
  }

  function launchShooterIce(session, angle, audio) {
    if (!session.shooter.ready || session.isGameOver) return;

    const safeAngle = Math2D.finiteOr(angle, -Math.PI / 2);
    const entity = createIceEntity(
      session.nextEntityId++,
      session.shooter.x,
      session.shooter.y,
      session.shooter.level,
      true
    );
    entity.vx = Math.cos(safeAngle) * PHYSICS_CONFIG.launchSpeed;
    entity.vy = Math.sin(safeAngle) * PHYSICS_CONFIG.launchSpeed;
    addTableIce(session, entity);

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

  function stepSingleIceMotion(ice, subDt, friction, audio) {
    sanitizeIceEntity(ice);
    ice.x += ice.vx * subDt;
    ice.y += ice.vy * subDt;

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
      if (ice.vx < 0) {
        audio.playClink(Math.abs(ice.vx) / 800);
        ice.vx = -ice.vx * PHYSICS_CONFIG.sideWallBounce;
      }
    } else if (ice.x + ice.r > TABLE_BOUNDS.right) {
      ice.x = TABLE_BOUNDS.right - ice.r;
      if (ice.vx > 0) {
        audio.playClink(Math.abs(ice.vx) / 800);
        ice.vx = -ice.vx * PHYSICS_CONFIG.sideWallBounce;
      }
    }

    if (ice.y - ice.r < TABLE_BOUNDS.top) {
      ice.y = TABLE_BOUNDS.top + ice.r;
      if (ice.vy < 0) {
        audio.playClink(Math.abs(ice.vy) / 850);
        ice.vy = -ice.vy * PHYSICS_CONFIG.topWallBounce;
        ice.vx *= PHYSICS_CONFIG.topWallSideDamping;
        if (Math.abs(ice.vy) < 35) ice.vy = 0;
      }
    }

    if (ice.y + ice.r > TABLE_BOUNDS.bottom) {
      ice.y = TABLE_BOUNDS.bottom - ice.r;
      if (ice.vy > 0) {
        ice.vy = -ice.vy * PHYSICS_CONFIG.bottomWallBounce;
      }
    }
  }

  function resolvePairCollisionsAndCollectMerges(ices, audio) {
    const mergePairs = [];
    const count = ices.length;

    for (let i = 0; i < count; i++) {
      const a = ices[i];
      if (a.mergedFlag) continue;

      for (let j = i + 1; j < count; j++) {
        const b = ices[j];
        if (b.mergedFlag) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        const minDist = a.r + b.r;
        if (distSq >= minDist * minDist) continue;

        if (a.level === b.level) {
          a.mergedFlag = true;
          b.mergedFlag = true;
          mergePairs.push([a, b]);
          break;
        }

        const dist = Math.sqrt(distSq);
        let nx = 0;
        let ny = -1;
        if (dist >= 0.0001) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          const fallbackAngle = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
          nx = Math.cos(fallbackAngle);
          ny = Math.sin(fallbackAngle);
        }

        const overlap = minDist - dist;
        const totalMass = Math.max(0.01, a.mass + b.mass);
        a.x -= nx * overlap * (b.mass / totalMass);
        a.y -= ny * overlap * (b.mass / totalMass);
        b.x += nx * overlap * (a.mass / totalMass);
        b.y += ny * overlap * (a.mass / totalMass);

        a.hasEnteredField = true;
        b.hasEnteredField = true;

        const velAlongNormal = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (velAlongNormal < 0) {
          const invMassSum = (1 / Math.max(0.1, a.mass)) + (1 / Math.max(0.1, b.mass));
          const impulse = -(1 + PHYSICS_CONFIG.iceRestitution) * velAlongNormal / invMassSum;
          a.vx -= (impulse * nx) / a.mass;
          a.vy -= (impulse * ny) / a.mass;
          b.vx += (impulse * nx) / b.mass;
          b.vy += (impulse * ny) / b.mass;
          audio.playClink(Math.abs(velAlongNormal) / 650);
        }
      }
    }

    return mergePairs;
  }

  function applyCollectedMerges(session, mergePairs, audio) {
    if (mergePairs.length === 0) return;

    session.ices = session.ices.filter((ice) => !ice.mergedFlag);

    for (let m = 0; m < mergePairs.length; m++) {
      const [a, b] = mergePairs[m];
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;

      if (a.level < PHYSICS_CONFIG.maxIceLevel) {
        const nextLv = a.level + 1;
        const spec = getIceSpec(nextLv);
        const clampedX = Math2D.clamp(mx, TABLE_BOUNDS.left + spec.radius, TABLE_BOUNDS.right - spec.radius);
        const clampedY = Math2D.clamp(my, TABLE_BOUNDS.top + spec.radius, TABLE_BOUNDS.bottom - spec.radius);

        const mergedIce = createIceEntity(session.nextEntityId++, clampedX, clampedY, nextLv, false);
        mergedIce.hasEnteredField = true;
        mergedIce.vx = (a.vx + b.vx) * 0.32;
        mergedIce.vy = (a.vy + b.vy) * 0.32;
        mergedIce.scale = 0.45;
        mergedIce.scaleVel = 6.5;
        addTableIce(session, mergedIce);

        audio.playMerge(nextLv);
        spawnMergeVisuals(session, clampedX, clampedY, nextLv);

        for (let i = 0; i < session.ices.length; i++) {
          const other = session.ices[i];
          if (other.id === mergedIce.id) continue;
          const odx = other.x - clampedX;
          const ody = other.y - clampedY;
          const dist = Math.hypot(odx, ody);
          const pushRange = spec.radius * 2.2 + other.r;
          if (dist >= 0.0001 && dist < pushRange) {
            const force = (1 - dist / pushRange) * 135;
            other.vx += (odx / dist) * force;
            other.vy += (ody / dist) * force;
          }
        }
      } else {
        const bonus = PHYSICS_CONFIG.maxLevelMergeBonus;
        spawnMergeVisuals(session, mx, my, PHYSICS_CONFIG.maxIceLevel);
        session.floatingTexts.push({
          x: mx,
          y: my,
          text: `ロイヤル完食！ +${bonus}`,
          color: '#fffbeb',
          stroke: '#e11d48',
          life: 1.5,
          maxLife: 1.5,
        });
        recordOrderCompletion(session, audio, mx, my, bonus, false);
      }
    }
  }

  function stepDangerAndSprings(session, dt, audio, onGameOver) {
    let anyDanger = false;
    const dangerLimitSec = getDifficultySpec(session.difficultyId).dangerLimitSec;

    for (let i = 0; i < session.ices.length; i++) {
      const ice = session.ices[i];
      sanitizeIceEntity(ice);

      if (ice.scale !== 1 || Math.abs(ice.scaleVel) > 0.01) {
        const force = (1 - ice.scale) * 48;
        ice.scaleVel = (ice.scaleVel + force * dt) * Math.pow(0.06, dt);
        ice.scale += ice.scaleVel * dt;
        if (Math.abs(1 - ice.scale) < 0.008 && Math.abs(ice.scaleVel) < 0.05) {
          ice.scale = 1;
          ice.scaleVel = 0;
        }
      }

      if (ice.launchingGrace) {
        ice.graceTimer -= dt;
        if (ice.y + ice.r < TABLE_BOUNDS.lineY - 2) {
          ice.hasEnteredField = true;
          ice.launchingGrace = false;
        } else if (ice.vy >= -25 || ice.graceTimer <= 0) {
          ice.launchingGrace = false;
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
    if (anyDanger && !session.isGameOver) {
      audio.playDangerTick();
    }
  }

  function stepPhysics(session, dt, audio, onGameOver) {
    if (!session.shooter.ready && !session.isGameOver) {
      session.shooter.reloadTimer -= dt;
      session.shooter.maxReloadWait -= dt;
      const calmReady = isBoardCalm(session.ices) && session.shooter.reloadTimer < 0.22;
      if (session.shooter.reloadTimer <= 0 || session.shooter.maxReloadWait <= 0 || calmReady) {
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
        stepSingleIceMotion(session.ices[i], subDt, friction, audio);
      }
      const mergePairs = resolvePairCollisionsAndCollectMerges(session.ices, audio);
      applyCollectedMerges(session, mergePairs, audio);
    }

    consumeMatchingOrderIce(session, audio);
    stepDangerAndSprings(session, dt, audio, onGameOver);
  }

  function stepEffectsAndOrders(session, dt, audio, scoreRepo) {
    session.elapsedTime += dt;

    for (let i = session.deliveringIces.length - 1; i >= 0; i--) {
      const d = session.deliveringIces[i];
      d.t += dt / d.duration;

      if (Math.random() < 0.75) {
        const pt = Math2D.quadBezierPoint(d.startX, d.startY, d.ctrlX, d.ctrlY, d.targetX, d.targetY, Math.min(1, d.t));
        session.particles.push({
          x: pt.x + (Math.random() - 0.5) * 18,
          y: pt.y + (Math.random() - 0.5) * 18,
          vx: (Math.random() - 0.5) * 40,
          vy: 20 + Math.random() * 40,
          size: 4 + Math.random() * 4,
          color: Math.random() < 0.5 ? '#fde047' : '#ffffff',
          star: true,
          life: 0.32,
          maxLife: 0.32,
        });
      }

      if (d.t >= 1) {
        session.deliveringIces.splice(i, 1);
        recordOrderCompletion(session, audio, d.targetX, d.targetY, d.reward, true);
      }
    }

    if (session.order.phase === 'completed') {
      session.order.checkTimer -= dt;
      if (session.order.checkTimer <= 0) {
        advanceToNextOrder(session);
      }
    }

    if (session.order.cardFlipScale < 1) {
      session.order.cardFlipScale = Math.min(1, session.order.cardFlipScale + dt * 5.5);
    }

    if (session.displayScore < session.score) {
      const diff = session.score - session.displayScore;
      session.displayScore = Math.min(session.score, session.displayScore + Math.max(1, Math.ceil(diff * Math.min(1, dt * 14))));
    }
    if (session.scoreBounce > 0) {
      session.scoreBounce = Math.max(0, session.scoreBounce - dt * 4.5);
    }

    for (let i = session.particles.length - 1; i >= 0; i--) {
      const p = session.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        session.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.pow(0.15, dt);
      p.vx *= damp;
      p.vy *= damp;
    }

    for (let i = session.shockwaves.length - 1; i >= 0; i--) {
      const sw = session.shockwaves[i];
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 12);
      sw.alpha -= dt * 2.4;
      if (sw.alpha <= 0) session.shockwaves.splice(i, 1);
    }

    for (let i = session.flyingCoins.length - 1; i >= 0; i--) {
      const coin = session.flyingCoins[i];
      if (coin.delay > 0) {
        coin.delay -= dt;
        continue;
      }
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
  api.clampShooterX = clampShooterX;
  api.computeAimRay = computeAimRay;
  api.clearPointerInput = clearPointerInput;
  api.launchShooterIce = launchShooterIce;
  api.resetSession = resetSession;
  api.stepPhysics = stepPhysics;
  api.stepEffectsAndOrders = stepEffectsAndOrders;
})(window.TropicalIceMerge);
