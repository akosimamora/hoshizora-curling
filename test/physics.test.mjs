// Node logic tests for Hoshizora Curling physics + scoring.
// Run: node test/physics.test.mjs
import { makeStone, simulateShot, drawWeight, scoreEnd, HACK_X, HOUSE_R, STONE_R,
         inFreeGuardZone }
  from '../game/src/physics.js';
import { DIFFS, planAIShot, aiSweepPlan, sweptDrawWeight } from '../game/src/ai.js';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra ?? ''); }
}

// 1. Draw weight stops near the tee.
{
  const sim = simulateShot([], { team: 0, angle: 0, power: drawWeight(0), spin: 0 });
  check('draw weight reaches tee', Math.abs(sim.stone.x) < 0.35, sim.stone.x);
}
// 2. In-turn curls left (+y is down-screen; spin +1 curls toward -y late).
{
  const a = simulateShot([], { team: 0, angle: 0, power: drawWeight(0), spin: 1 });
  const b = simulateShot([], { team: 0, angle: 0, power: drawWeight(0), spin: -1 });
  check('spin curls opposite ways', a.stone.y * b.stone.y < 0 && Math.abs(a.stone.y) > 0.25,
        `${a.stone.y} ${b.stone.y}`);
}
// 3. Sweeping carries the stone farther and straighter.
{
  const plain = simulateShot([], { team: 0, angle: 0, power: drawWeight(0) * 0.94, spin: 1 });
  const swept = simulateShot([], { team: 0, angle: 0, power: drawWeight(0) * 0.94, spin: 1 },
                             () => true);
  check('sweeping extends the stone', swept.stone.x > plain.stone.x + 0.8,
        `${plain.stone.x} -> ${swept.stone.x}`);
  check('sweeping straightens curl', Math.abs(swept.stone.y) < Math.abs(plain.stone.y));
}
// 4. Takeout: heavy stone removes a house stone and stays in play area.
{
  const target = makeStone(1, 0, 0);
  const sim = simulateShot([target], { team: 0, angle: 0, power: drawWeight(0) * 1.5, spin: 0 });
  const t = sim.stones.find(s => s.team === 1);
  check('takeout drives target out of house',
        t.removed || Math.hypot(t.x, t.y) > HOUSE_R, `${t.x},${t.y} removed=${t.removed}`);
}
// 5. Scoring: closest team counts until opponent's best.
{
  const stones = [makeStone(0, 0.2, 0), makeStone(0, -0.5, 0.3),
                  makeStone(1, 0.9, 0), makeStone(0, 1.4, 0)];
  const sc = scoreEnd(stones);
  check('score counts 2', sc.team === 0 && sc.points === 2, JSON.stringify(sc));
  const blank = scoreEnd([makeStone(0, -3, 0), makeStone(1, 2.5, 0)]);
  check('blank end when house empty', blank.team === -1 && blank.points === 0);
}
// 6. Guard weight stops in front of the house, past the hog line.
{
  const sim = simulateShot([], { team: 0, angle: 0, power: drawWeight(-2.8), spin: 0 });
  check('guard stops short of house', sim.stone.x < -HOUSE_R && sim.stone.x > -4.5, sim.stone.x);
}
// 7. Full simulated end: 16 alternating AI-style draws finish, someone scores or blanks.
{
  let stones = [];
  for (let i = 0; i < 16; i++) {
    const team = i % 2;
    const sim = simulateShot(stones, {
      team, angle: (Math.random() - 0.5) * 0.02,
      power: drawWeight(0) * (0.97 + Math.random() * 0.1), spin: i % 3 ? 1 : -1,
    });
    stones = sim.stones;
  }
  const live = stones.filter(s => !s.removed);
  check('16-stone end resolves', live.length >= 4 && live.length <= 16, live.length);
  const sc = scoreEnd(stones);
  check('end score is sane', sc.points >= 0 && sc.points <= 8);
}
// 8. Hack position sanity.
check('hack behind hog line', HACK_X < -6.4);

// 9. Back line: removed only once completely past it (centre x > 1.975).
{
  const stays = simulateShot([], { team: 0, angle: 0, power: drawWeight(1.95), spin: 0 });
  check('stone stopping at x=1.95 stays (not fully past back line)',
        !stays.stone.removed && stays.stone.x > 1.83, stays.stone.x);
  const gone = simulateShot([], { team: 0, angle: 0, power: drawWeight(2.1), spin: 0 });
  check('stone crossing fully past back line is removed', gone.stone.removed, gone.stone.x);
}

// 10. Free-guard zone geometry: hog line to tee line, outside the house,
// full sheet width (corner guards and guards beside the house count).
{
  const fgz = (x, y) => inFreeGuardZone(makeStone(0, x, y));
  check('centre guard in FGZ', fgz(-2.7, 0));
  check('corner guard in FGZ', fgz(-2.7, 2.0) && fgz(-2.7, -2.0));
  check('guard beside house, before tee line, in FGZ', fgz(-0.5, 2.0));
  check('house stone not in FGZ', !fgz(-1.0, 0) && !fgz(-1.9, 0));
  check('past tee line not in FGZ', !fgz(0.5, 2.0));
  check('before hog line not in FGZ', !fgz(-7, 0));
}

// 11. Swept draw weight: under the AI sweeping rule it stops at the tee.
{
  const sim = simulateShot([], { team: 1, angle: 0, power: sweptDrawWeight(0), spin: 0 },
                           aiSweepPlan);
  check('swept draw weight stops at tee', Math.abs(sim.stone.x) < 0.1, sim.stone.x);
}

// 12. REGRESSION (audit 29 Dec): AI plan and execution sweep identically, so
// an AI draw into an empty house lands in the house instead of being swept
// through it (was 0/300 in-house, 300/300 removed, at every difficulty).
for (const diff of DIFFS) {
  let inHouse = 0; const n = 120;
  for (let i = 0; i < n; i++) {
    const p = planAIShot([], diff, 0);
    const sim = simulateShot([], { team: 1, angle: p.angle, power: p.power, spin: p.spin },
                             aiSweepPlan);
    if (!sim.stone.removed &&
        Math.hypot(sim.stone.x, sim.stone.y) <= HOUSE_R + STONE_R) inHouse++;
  }
  check(`AI ${diff.name} draw lands in empty house (${inHouse}/${n})`, inHouse >= n * 0.9);
}

// 13. REGRESSION (audit 29 Dec): against a centre guard inside the five-rock
// window the AI draws around it instead of sweeping a takeout through it
// (was 198/300 Club and ~270/300 Champion guards removed = FGZ fouls).
for (const diff of DIFFS) {
  let guardRemoved = 0; const n = 120;
  for (let i = 0; i < n; i++) {
    const guard = makeStone(0, -2.7, 0); guard.id = 1;
    const p = planAIShot([guard], diff, 1);
    const sim = simulateShot([guard],
      { team: 1, angle: p.angle, power: p.power, spin: p.spin }, aiSweepPlan);
    if (sim.stones.find(s => s.team === 0).removed) guardRemoved++;
  }
  check(`AI ${diff.name} does not remove FGZ guard (${guardRemoved}/${n} removed)`,
        guardRemoved === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
