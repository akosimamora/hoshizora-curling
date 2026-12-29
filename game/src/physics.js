// Hoshizora Curling — pure stone physics, shared by the game and the Node tests.
// World units are metres. The tee (centre of the house) is (0, 0); stones are
// delivered from the hack at x = HACK_X towards +x. The sheet is compressed
// versus a real 45 m sheet so a draw takes about eight seconds, not twenty-five,
// but the relationships are the real ones: ice friction bleeds speed linearly,
// rotation curls the stone sideways (more as it slows), sweeping warms the ice
// so the stone runs farther and straighter, and equal-mass stones exchange
// velocity along the line of centres on impact.

export const HACK_X = -16;
export const TEE = { x: 0, y: 0 };
export const STONE_R = 0.145;
export const HOUSE_R = 1.83;          // 12-foot ring
export const RINGS = [1.83, 1.22, 0.61, 0.15];
export const SHEET_HALF_W = 2.375;    // 4.75 m wide sheet
export const BACK_LINE_X = 1.83;
export const HOG_LINE_X = -6.4;       // must cross fully or the stone is removed
export const FRICTION = 0.55;         // m/s^2 of ice deceleration, unswept
export const SWEEP_FRICTION = 0.36;   // swept ice: stone runs ~50% farther
export const CURL_K = 0.055;          // lateral accel per unit spin at low speed
export const RESTITUTION = 0.96;
export const STOP_SPEED = 0.035;

export function makeStone(team, x, y) {
  return { team, x, y, vx: 0, vy: 0, spin: 0, angle: Math.random() * 6.28,
           moving: false, removed: false, id: 0 };
}

export function speed(s) { return Math.hypot(s.vx, s.vy); }

// Advance every stone by dt seconds. `sweeping` is true while the delivering
// team's sweepers are working the ice in front of the moving stone; it only
// helps the stone that was just delivered (`sweepTarget`).
export function stepStones(stones, dt, sweeping, sweepTarget) {
  const events = [];
  const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / sub;
  for (let n = 0; n < sub; n++) {
    for (const s of stones) {
      if (s.removed || !s.moving) continue;
      const sp = speed(s);
      if (sp <= 0) { s.moving = false; continue; }
      const swept = sweeping && s === sweepTarget;
      const fric = swept ? SWEEP_FRICTION : FRICTION;
      // Curl: lateral acceleration perpendicular to travel, growing as the
      // stone slows (the classic late curl). Sweeping straightens it.
      const curl = s.spin * CURL_K * (1.6 / (0.55 + sp)) * (swept ? 0.45 : 1);
      const px = -s.vy / sp, py = s.vx / sp; // left-hand perpendicular
      s.vx += px * curl * h;
      s.vy += py * curl * h;
      const nsp = Math.max(0, sp - fric * h);
      if (nsp <= STOP_SPEED && sp <= STOP_SPEED + fric * h) {
        s.vx = 0; s.vy = 0; s.moving = false;
        events.push({ type: 'stop', stone: s });
      } else {
        const k = nsp / sp;
        s.vx *= k; s.vy *= k;
      }
      s.x += s.vx * h;
      s.y += s.vy * h;
      s.angle += s.spin * h * 1.4;
      // Out of play: completely past the back line (back edge beyond it,
      // centre x > 1.975), or completely off the side of the sheet.
      if (s.x - STONE_R > BACK_LINE_X || Math.abs(s.y) > SHEET_HALF_W + STONE_R) {
        s.removed = true; s.moving = false; s.vx = 0; s.vy = 0;
        events.push({ type: 'out', stone: s });
      }
    }
    // Collisions: equal masses, impulse along the line of centres.
    for (let i = 0; i < stones.length; i++) {
      const a = stones[i];
      if (a.removed) continue;
      for (let j = i + 1; j < stones.length; j++) {
        const b = stones[j];
        if (b.removed) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy, min = STONE_R * 2;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const along = rvx * nx + rvy * ny;
        if (along < 0) {
          const imp = -(1 + RESTITUTION) * along / 2;
          a.vx -= imp * nx; a.vy -= imp * ny;
          b.vx += imp * nx; b.vy += imp * ny;
          // A glancing hit hands some rotation over.
          const tang = rvx * -ny + rvy * nx;
          b.spin += a.spin * 0.25 + tang * 0.35;
          a.spin *= 0.55;
          a.moving = speed(a) > STOP_SPEED;
          b.moving = speed(b) > STOP_SPEED;
          events.push({ type: 'hit', a, b, strength: Math.abs(along) });
        }
      }
    }
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some(s => !s.removed && s.moving);
}

// Simulate a delivery without touching the real stones; used for the aim
// preview and by the AI to pick a weight. Returns the resting position of
// the delivered stone and the path it took.
export function simulateShot(stones, shot, sweepPlan) {
  const ghost = stones.filter(s => !s.removed).map(s => ({ ...s, moving: false, vx: 0, vy: 0 }));
  const me = makeStone(shot.team, HACK_X, 0);
  me.vx = Math.cos(shot.angle) * shot.power;
  me.vy = Math.sin(shot.angle) * shot.power;
  me.spin = shot.spin;
  me.moving = true;
  ghost.push(me);
  const path = [{ x: me.x, y: me.y }];
  let t = 0;
  while (anyMoving(ghost) && t < 30) {
    const sweeping = sweepPlan ? sweepPlan(t, me) : false;
    stepStones(ghost, 1 / 60, sweeping, me);
    t += 1 / 60;
    if (path.length === 0 || Math.hypot(me.x - path[path.length - 1].x, me.y - path[path.length - 1].y) > 0.35) {
      path.push({ x: me.x, y: me.y });
    }
  }
  return { stone: me, stones: ghost, path, time: t };
}

// Weight (release speed) for a plain draw that stops at targetX on the centre
// line, unswept. The AI and the power meter both anchor on this.
export function drawWeight(targetX) {
  return Math.sqrt(2 * FRICTION * Math.max(0.1, targetX - HACK_X));
}

// Scoring: the team with the stone closest to the tee scores one per stone
// closer than the opponent's best. Only stones touching the house count.
export function scoreEnd(stones) {
  const live = stones.filter(s => !s.removed)
    .map(s => ({ team: s.team, d: Math.hypot(s.x - TEE.x, s.y - TEE.y) }))
    .filter(s => s.d <= HOUSE_R + STONE_R)
    .sort((a, b) => a.d - b.d);
  if (!live.length) return { team: -1, points: 0, ranked: live };
  const winner = live[0].team;
  let points = 0;
  for (const s of live) {
    if (s.team !== winner) break;
    points++;
  }
  return { team: winner, points, ranked: live };
}

// Free-guard zone: between the hog line and the tee line, outside the house,
// across the full width of the sheet. A stone touching the house is in the
// house, not a guard; a stone past the tee line is not protected either.
export function inFreeGuardZone(s) {
  return s.x > HOG_LINE_X && s.x < TEE.x &&
         Math.hypot(s.x - TEE.x, s.y - TEE.y) > HOUSE_R + STONE_R;
}

export function shotStone(stones) {
  let best = null, bd = 1e9;
  for (const s of stones) {
    if (s.removed) continue;
    const d = Math.hypot(s.x, s.y);
    if (d <= HOUSE_R + STONE_R && d < bd) { bd = d; best = s; }
  }
  return best;
}
