// Hoshizora Curling — AI skip planning, pure (no DOM) so Node tests can
// regression-test it. The AI plans by simulating candidate shots; crucially
// the simulation uses the SAME sweeping rule the execution uses, so a planned
// draw is not swept through the house when it is actually delivered.
import { HACK_X, STONE_R, HOUSE_R, HOG_LINE_X, FRICTION, SWEEP_FRICTION,
         simulateShot, scoreEnd, inFreeGuardZone, speed } from './physics.js';

export const DIFFS = [
  { name: 'Rookie', aimErr: 0.010, powErr: 0.16, cands: 14 },
  { name: 'Club', aimErr: 0.005, powErr: 0.085, cands: 34 },
  { name: 'Champion', aimErr: 0.0022, powErr: 0.04, cands: 70 },
];

// The one sweeping rule for AI stones, shared by planning and execution:
// sweepers work while the stone is still travelling toward the house, and
// ease off once it is close (x >= -2) or nearly stopped.
export function aiSweepingFor(stone) {
  return !!stone && speed(stone) > 0.6 && stone.x < -2;
}
export const aiSweepPlan = (t, stone) => aiSweepingFor(stone);

// Release speed for a draw that stops at targetX under the AI sweeping rule
// above (swept ice until x = -2 / speed 0.6, plain ice after that). Anchoring
// candidates on the unswept drawWeight instead was the bug: every planned
// draw arrived with far too much weight once the sweepers got on it.
export function sweptDrawWeight(targetX) {
  if (targetX >= -2) {
    return Math.sqrt(2 * SWEEP_FRICTION * (-2 - HACK_X) +
                     2 * FRICTION * (targetX + 2));
  }
  // Guard weight: sweeping stops when speed falls to 0.6, a short unswept
  // run-out (0.6^2 / 2*FRICTION) before the target.
  const runOut = 0.36 / (2 * FRICTION);
  return Math.sqrt(0.36 + 2 * SWEEP_FRICTION * (targetX - runOut - HACK_X));
}

export function positionValue(stones, team) {
  const sc = scoreEnd(stones);
  let v = 0;
  if (sc.team === team) v += 2.2 + sc.points * 1.5;
  else if (sc.team === 1 - team) v -= 2.2 + sc.points * 1.5;
  for (const s of stones) {
    if (s.removed) continue;
    const d = Math.hypot(s.x, s.y);
    const mine = s.team === team ? 1 : -1;
    if (d <= HOUSE_R + STONE_R) v += mine * (1.1 - d * 0.45);
    else if (s.x > HOG_LINE_X && s.x < -HOUSE_R && Math.abs(s.y) < 1.0) v += mine * 0.42; // centre guard
  }
  return v;
}

// Plan one AI shot (team 1). `thrownTotal` is stones already thrown this end
// by both teams; while this shot is among the first five, removing an
// opponent free guard is a foul (guard restored, shooter removed), so those
// candidates are judged as the disaster they are instead of as takeouts.
export function planAIShot(stones, diff, thrownTotal) {
  const team = 1;
  const base = sweptDrawWeight(0);
  const cands = [];
  const add = (angle, power, spin, kind) => cands.push({ angle, power, spin, kind });
  // Draws to button / top four / back four, both turns. Swept ice curls
  // about 0.32 m, so aim off by that, not by the unswept curl.
  for (const tx of [-0.9, -0.4, 0, 0.45, 0.95]) for (const ty of [-0.7, 0, 0.7])
    for (const spin of [1, -1])
      add(Math.atan2(ty - spin * 0.32, tx - HACK_X), sweptDrawWeight(tx), spin, 'draw');
  // Guards.
  for (const gx of [-3.4, -2.7]) for (const gy of [-0.5, 0, 0.5])
    add(Math.atan2(gy - 0.3, gx - HACK_X), sweptDrawWeight(gx), 1, 'guard');
  // Takeouts / raises on every opposing stone in or near the house.
  for (const s of stones) {
    if (s.removed || s.team === team) continue;
    if (Math.hypot(s.x, s.y) > HOUSE_R + 0.9) continue;
    const ang = Math.atan2(s.y, s.x - HACK_X);
    for (const w of [1.08, 1.22, 1.4, 1.6]) for (const off of [-0.006, 0, 0.006])
      add(ang + off, base * w, off === 0 ? 0.4 : 1, 'takeout');
  }
  const fgzLive = thrownTotal + 1 <= 5;
  const live = stones.filter(s => !s.removed); // simulateShot keeps this order
  let best = null, bestV = -1e9;
  // Fisher–Yates (a random sort comparator is biased), then judge only as
  // many candidates as this difficulty allows — Rookie really is shallower.
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  for (const c of cands.slice(0, diff.cands)) {
    const sim = simulateShot(stones,
      { team, angle: c.angle, power: c.power, spin: c.spin }, aiSweepPlan);
    let v = positionValue(sim.stones, team);
    if (c.kind === 'takeout') v += 0.15;
    if (fgzLive && live.some((old, i) =>
          old.team !== team && inFreeGuardZone(old) && sim.stones[i].removed)) {
      v -= 50; // five-rock rule: guard restored, shooter removed — never worth it
    }
    // A shooter that never fully crosses the hog line is removed too.
    if (!sim.stone.removed && sim.stone.x - STONE_R <= HOG_LINE_X) v -= 50;
    if (v > bestV) { bestV = v; best = c; }
  }
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  best.angle += gauss() * diff.aimErr;
  best.power += gauss() * diff.powErr;
  return best;
}
