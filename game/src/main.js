// Hoshizora Curling — Starlight Bonspiel.
// A complete curling match in one canvas: real draw weight, curl, sweeping,
// takeouts, guards, the free-guard zone, hammer, ends and scoring, against an
// AI skip that plans its shots by simulating them. Original characters, art
// and sounds; no assets and no network requests.
import { HACK_X, STONE_R, HOUSE_R, RINGS, SHEET_HALF_W, HOG_LINE_X, BACK_LINE_X,
         makeStone, stepStones, anyMoving, simulateShot, drawWeight, scoreEnd,
         shotStone, speed } from './physics.js';
import * as A from './audio.js';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
// World -> screen: tee at (826, 402), 46 px per metre.
const SCALE = 50, OX = 855, OY = 398;
const sx = x => OX + x * SCALE;
const sy = y => OY + y * SCALE;

const TEAMS = [
  { name: 'SAKURA', skip: 'Yuna', color: '#ff4d7e', dark: '#c21847', hair: '#ff8fab', jacket: '#ff5c8a' },
  { name: 'AURORA', skip: 'Sera', color: '#19c2b8', dark: '#0a7d78', hair: '#7fe7dc', jacket: '#128f96' },
];
const DIFFS = [
  { name: 'Rookie', aimErr: 0.010, powErr: 0.16, cands: 14 },
  { name: 'Club', aimErr: 0.005, powErr: 0.085, cands: 34 },
  { name: 'Champion', aimErr: 0.0022, powErr: 0.04, cands: 70 },
];

const G = {
  state: 'menu', time: 0, mode: 'match', diff: 1, endsTotal: 4,
  stones: [], end: 1, thrown: [0, 0], hammer: 1, turn: 0,
  score: [0, 0], endScores: [], message: '', messageT: 0,
  aimAngle: 0, power: drawWeight(0), spin: 1, charging: false, chargeDir: 1,
  active: null, sweeping: false, sweepHeat: 0, brushTrail: [], particles: [],
  snapshot: null, shotInfo: null, aiTimer: 0, aiPlan: null,
  practice: { left: 10, points: 0, target: { x: 0, y: 0 } },
  shake: 0, flash: 0, commentary: 'Welcome to the Starlight Bonspiel!',
  buttons: [], mouse: { x: 640, y: 360, down: false, vx: 0 },
  keys: {}, result: null, stats: { takeouts: 0, draws: 0, best: 99 },
  venue: 0, paused: false,
};
const VENUES = [
  { name: 'Starlight Arena', bg1: '#101b3d', bg2: '#27356e', ice: '#eaf4ff', ice2: '#cfe6fb' },
  { name: 'Sakura Dome', bg1: '#2b1430', bg2: '#5b2a52', ice: '#fff0f4', ice2: '#ffd9e4' },
  { name: 'Aurora Rink', bg1: '#04252b', bg2: '#0b4a44', ice: '#e8fff8', ice2: '#c4f2e2' },
];

// Deterministic pebble texture + crowd so frames are stable.
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const pebbles = [], crowd = [], stars = [];
{ const r = rng(12345);
  for (let i = 0; i < 900; i++) pebbles.push({ x: -17.4 + r() * 21, y: (r() * 2 - 1) * SHEET_HALF_W, a: 0.05 + r() * 0.12 });
  for (let i = 0; i < 240; i++) crowd.push({ x: r() * W, y: 70 + r() * 72, c: ['#ffd166', '#ff8fab', '#7fe7dc', '#cdb4ff', '#f4f6ff'][i % 5], p: r() * 6.28 });
  for (let i = 0; i < 130; i++) stars.push({ x: r() * W, y: r() * 200, r: 0.6 + r() * 1.6, p: r() * 6.28 });
}

function say(msg, hold) { G.message = msg; G.messageT = hold || 3.2; }
function comment(msg) { G.commentary = msg; }

function newMatch() {
  G.mode = 'match'; G.end = 1; G.score = [0, 0]; G.endScores = [];
  G.hammer = 1; G.result = null; G.stats = { takeouts: 0, draws: 0, best: 99 };
  startEnd();
}
function startEnd() {
  G.stones = []; G.thrown = [0, 0]; G.active = null;
  G.turn = 1 - G.hammer; // hammer throws last
  G.state = 'aim'; resetAim();
  say(`END ${G.end} — ${TEAMS[G.hammer].name} has the hammer 🔨`, 3);
  comment(G.turn === 0 ? 'Yuna to open the end. A centre guard sets the table!'
                       : 'Sera opens. Watch where she puts the first guard.');
  maybeAI();
}
function newPractice() {
  G.mode = 'practice'; G.stones = []; G.practice = { left: 10, points: 0, target: { x: 0, y: 0 } };
  G.turn = 0; G.state = 'aim'; resetAim();
  say('DRAW PRACTICE — land on the star!', 3);
  comment('Ten stones. Closer to the star, more points. Sweep to stretch it!');
}
function resetAim() {
  G.aimAngle = 0; G.spin = 1;
  const t = G.mode === 'practice' ? G.practice.target.x : 0;
  G.power = drawWeight(t);
  G.charging = false;
}

function stonesLeft(team) { return 8 - G.thrown[team]; }
function currentTeam() { return G.turn; }

// ---------- shot execution ----------
function deliver(team, angle, power, spin) {
  G.snapshot = G.stones.map(s => ({ ...s }));
  const s = makeStone(team, HACK_X, 0);
  s.id = G.stones.length + 1;
  s.vx = Math.cos(angle) * power; s.vy = Math.sin(angle) * power;
  s.spin = spin; s.moving = true;
  G.stones.push(s);
  G.active = s;
  G.thrown[team]++;
  G.shotInfo = { team, hitSomething: false, t: 0, sweptTime: 0 };
  G.state = 'sliding';
  G.brushTrail = [];
  A.release();
  comment(team === 0 ? 'Yuna delivers… sweepers ready!' : 'Sera slides out — smooth as glass.');
}

function finishShot() {
  const s = G.active, info = G.shotInfo;
  A.setRumble(0);
  // Hog-line violation: never fully crossed and hit nothing.
  if (s && !s.removed && !info.hitSomething && s.x + STONE_R < HOG_LINE_X) {
    s.removed = true;
    say('HOG LINE! Stone removed.', 2.6); A.sadTrombone();
    comment('Oh no — it never crossed the hog line.');
  }
  // Free-guard zone: first five stones of the end, opponent guards are safe.
  const totalThrown = G.thrown[0] + G.thrown[1];
  if (G.mode === 'match' && totalThrown <= 5 && G.snapshot) {
    const violated = G.snapshot.some(old => {
      if (old.team === info.team || old.removed) return false;
      const inFGZ = old.x > HOG_LINE_X && old.x < -HOUSE_R && Math.abs(old.y) < HOUSE_R;
      if (!inFGZ) return false;
      const now = G.stones.find(n => n.id === old.id);
      return !now || now.removed;
    });
    if (violated) {
      G.stones = G.snapshot.map(o => ({ ...o }));
      say('FREE-GUARD ZONE! Guard restored, shooter removed.', 3.4);
      comment('The five-rock rule bites! Guards are untouchable early.');
      A.sadTrombone();
    }
  }
  const shot = shotStone(G.stones);
  if (shot) G.stats.best = Math.min(G.stats.best, Math.hypot(shot.x, shot.y));
  G.active = null; G.sweeping = false;
  if (G.mode === 'practice') return finishPractice(s);
  if (G.thrown[0] >= 8 && G.thrown[1] >= 8) return finishEnd();
  G.turn = 1 - G.turn;
  G.state = 'aim'; resetAim();
  const sc = scoreEnd(G.stones);
  comment(sc.team === -1 ? 'House is empty — the next draw is free real estate.'
    : `${TEAMS[sc.team].name} sitting ${sc.points}. ${TEAMS[G.turn].skip} to play, ${stonesLeft(G.turn)} stones left.`);
  maybeAI();
}

function finishPractice(s) {
  G.practice.left--;
  const d = s && !s.removed ? Math.hypot(s.x - G.practice.target.x, s.y - G.practice.target.y) : 9;
  const pts = d < 0.18 ? 10 : d < 0.45 ? 7 : d < 0.8 ? 5 : d < 1.25 ? 3 : d < 1.9 ? 1 : 0;
  G.practice.points += pts;
  say(pts >= 7 ? `🎯 ${pts} POINTS — ${d.toFixed(2)} m from the star!` : pts > 0 ? `${pts} points (${d.toFixed(2)} m)` : 'No points — sweep harder!', 2.6);
  if (pts >= 5) { A.scoreChime(3); burst(sx(s.x), sy(s.y), '#ffd166', 26); }
  if (G.practice.left <= 0) {
    G.state = 'matchEnd';
    G.result = { practice: true, points: G.practice.points };
    A.cheer(true);
    return;
  }
  const r = Math.random;
  G.practice.target = { x: (r() * 2 - 1) * 1.1, y: (r() * 2 - 1) * 1.1 };
  G.stones = G.stones.filter(st => !st.removed).slice(-3);
  G.state = 'aim'; resetAim();
}

function finishEnd() {
  const sc = scoreEnd(G.stones);
  G.endScores.push(sc.team === -1 ? [0, 0] : (sc.team === 0 ? [sc.points, 0] : [0, sc.points]));
  if (sc.team >= 0) {
    G.score[sc.team] += sc.points;
    say(`${TEAMS[sc.team].name} SCORES ${sc.points}!`, 3.6);
    A.scoreChime(sc.points); A.cheer(sc.points >= 3);
    if (sc.points >= 3) burst(OX, OY, TEAMS[sc.team].color, 60);
    comment(sc.points >= 3 ? 'A crooked number! The crowd is on its feet!'
      : `${TEAMS[sc.team].skip} takes ${sc.points}. Hammer changes hands.`);
    G.hammer = 1 - sc.team;
  } else {
    say('BLANK END — hammer stays.', 3.2);
    comment('Blanked! The hammer team keeps last rock.');
  }
  const done = G.end >= G.endsTotal;
  if (done && G.score[0] !== G.score[1]) {
    G.state = 'matchEnd';
    G.result = { winner: G.score[0] > G.score[1] ? 0 : 1 };
    A.cheer(true);
    return;
  }
  if (done) { G.endsTotal++; say('TIED! Extra end!', 3.4); }
  G.state = 'endSummary';
  G.aiTimer = 3.4;
}

// ---------- AI skip: plan by simulation, judge by position value ----------
function positionValue(stones, team) {
  const sc = scoreEnd(stones);
  let v = 0;
  if (sc.team === team) v += 2.2 + sc.points * 1.5;
  else if (sc.team === 1 - team) v -= 2.2 + sc.points * 1.5;
  for (const s of stones) {
    if (s.removed) continue;
    const d = Math.hypot(s.x, s.y);
    const mine = s.team === team ? 1 : -1;
    if (d <= HOUSE_R + STONE_R) v += mine * (1.1 - d * 0.45);
    else if (s.x > HOG_LINE_X && s.x < -HOUSE_R && Math.abs(s.y) < 1.0) v += mine * 0.42; // guard
  }
  return v;
}

function planAI() {
  const diff = DIFFS[G.diff], team = 1;
  const base = drawWeight(0);
  const cands = [];
  const add = (angle, power, spin, kind) => cands.push({ angle, power, spin, kind });
  // Draws to button / top four / back four, both turns.
  for (const tx of [-0.9, -0.4, 0, 0.45, 0.95]) for (const ty of [-0.7, 0, 0.7])
    for (const spin of [1, -1]) add(Math.atan2(ty - spin * 0.55, tx - HACK_X), drawWeight(tx) * 1.0, spin, 'draw');
  // Guards.
  for (const gx of [-3.4, -2.7]) for (const gy of [-0.5, 0, 0.5])
    add(Math.atan2(gy - 0.3, gx - HACK_X), drawWeight(gx), 1, 'guard');
  // Takeouts / raises on every opposing stone in or near the house.
  for (const s of G.stones) {
    if (s.removed || s.team === team) continue;
    if (Math.hypot(s.x, s.y) > HOUSE_R + 0.9) continue;
    const ang = Math.atan2(s.y, s.x - HACK_X);
    for (const w of [1.28, 1.45, 1.65]) for (const off of [-0.006, 0, 0.006])
      add(ang + off, base * w, off === 0 ? 0.4 : 1, 'takeout');
  }
  let best = null, bestV = -1e9;
  // Fisher–Yates (a random sort comparator is biased), then judge only as
  // many candidates as this difficulty allows — Rookie really is shallower.
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  const shuffled = cands.slice(0, diff.cands);
  for (const c of shuffled) {
    const sim = simulateShot(G.stones, { team, angle: c.angle, power: c.power, spin: c.spin });
    let v = positionValue(sim.stones, team);
    if (c.kind === 'takeout') v += 0.15;
    if (v > bestV) { bestV = v; best = c; }
  }
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  best.angle += gauss() * diff.aimErr;
  best.power += gauss() * diff.powErr;
  return best;
}

function maybeAI() {
  if (G.mode === 'match' && G.state === 'aim' && G.turn === 1) {
    G.state = 'aiThink';
    G.aiTimer = 1.1 + Math.random() * 0.7;
    G.aiPlan = null;
  }
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, v = 40 + Math.random() * 190;
    G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
      life: 0.9 + Math.random() * 0.8, color, r: 2 + Math.random() * 3.5 });
  }
}

// ---------- drawing ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = `${weight || 700} ${size}px "Trebuchet MS", Verdana, sans-serif`;
  ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawArena() {
  const v = VENUES[G.venue];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, v.bg1); g.addColorStop(0.55, v.bg2); g.addColorStop(1, v.bg1);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (const s of stars) {
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(G.time * 1.3 + s.p));
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Crowd banks top and bottom.
  for (const c of crowd) {
    const bob = Math.sin(G.time * 3 + c.p) * 2;
    ctx.fillStyle = c.c; ctx.beginPath(); ctx.arc(c.x, c.y + bob, 3.4, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,190,0.9)';
    ctx.beginPath(); ctx.arc(c.x, c.y - 6 + bob, 3.1, 0, 6.29); ctx.fill();
  }
  // Banners.
  const banners = ['★ HOSHIZORA ★', 'CURLING', 'BONSPIEL', '★ SWEEP! ★'];
  banners.forEach((b, i) => {
    const x = 150 + i * 300;
    ctx.fillStyle = i % 2 ? '#ff4d7e' : '#19c2b8';
    rr(x - 105, 158, 210, 34, 8); ctx.fill();
    text(b, x, 176, 21, '#ffffff');
  });
}

function drawSheet() {
  const v = VENUES[G.venue];
  const x0 = sx(-17.6), x1 = sx(3.1), y0 = sy(-SHEET_HALF_W), y1 = sy(SHEET_HALF_W);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 34; ctx.shadowOffsetY = 12;
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, v.ice); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, v.ice2);
  ctx.fillStyle = g; rr(x0, y0, x1 - x0, y1 - y0, 26); ctx.fill();
  ctx.restore();
  ctx.save(); rr(x0, y0, x1 - x0, y1 - y0, 26); ctx.clip();
  for (const p of pebbles) {
    ctx.fillStyle = `rgba(120,170,220,${p.a})`;
    ctx.fillRect(sx(p.x), sy(p.y), 2.2, 2.2);
  }
  // Centre line + sidelines.
  ctx.strokeStyle = 'rgba(40,90,160,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x0, OY); ctx.lineTo(x1, OY); ctx.stroke();
  ctx.strokeStyle = 'rgba(40,90,160,0.5)';
  ctx.strokeRect(x0 + 4, y0 + 4, x1 - x0 - 8, y1 - y0 - 8);
  // Hog line (red), tee line, back line.
  const line = (wx, color, wdt) => {
    ctx.strokeStyle = color; ctx.lineWidth = wdt;
    ctx.beginPath(); ctx.moveTo(sx(wx), y0 + 4); ctx.lineTo(sx(wx), y1 - 4); ctx.stroke();
  };
  line(HOG_LINE_X, '#e63950', 7);
  line(BACK_LINE_X, 'rgba(40,90,160,0.65)', 4);
  text('HOG LINE', sx(HOG_LINE_X), y0 + 18, 13, '#c21847');
  // House rings: blue, white, red, white button — bold for the screenshot.
  const ringCols = ['#1d6fe0', '#ffffff', '#e63950', '#ffffff'];
  RINGS.forEach((r, i) => {
    ctx.fillStyle = ringCols[i];
    ctx.beginPath(); ctx.arc(OX, OY, r * SCALE, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(20,40,90,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  });
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(OX, OY, 5, 0, 6.29); ctx.fill();
  // Hack.
  ctx.fillStyle = '#33415e';
  rr(sx(HACK_X) - 16, OY - 26, 10, 52, 4); ctx.fill();
  rr(sx(HACK_X) - 16, OY - 30, 26, 9, 4); ctx.fill();
  rr(sx(HACK_X) - 16, OY + 21, 26, 9, 4); ctx.fill();
  ctx.restore();
  if (G.mode === 'practice') {
    const t = G.practice.target, pulse = 1 + Math.sin(G.time * 5) * 0.15;
    ctx.save(); ctx.translate(sx(t.x), sy(t.y)); ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ffb703'; ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 11 : 26;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
}

function drawStone(s) {
  const x = sx(s.x), y = sy(s.y), r = STONE_R * SCALE * 1.9; // slightly heroic
  const team = TEAMS[s.team];
  ctx.fillStyle = 'rgba(20,40,80,0.30)';
  ctx.beginPath(); ctx.ellipse(x + 3, y + r * 0.72, r * 0.95, r * 0.34, 0, 0, 6.29); ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r);
  g.addColorStop(0, '#f2f5f9'); g.addColorStop(0.55, '#aeb9c6'); g.addColorStop(1, '#5d6b7d');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#39465a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#8494a8'; ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, 6.29); ctx.fill();
  // Handle in team colour, rotating with the stone's spin.
  ctx.save(); ctx.translate(x, y); ctx.rotate(s.angle);
  ctx.fillStyle = team.color;
  rr(-r * 0.62, -r * 0.20, r * 1.24, r * 0.40, r * 0.2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  rr(-r * 0.62, -r * 0.20, r * 1.24, r * 0.15, r * 0.08); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#2c3648'; ctx.beginPath(); ctx.arc(x, y, r * 0.16, 0, 6.29); ctx.fill();
}

// Chibi anime curler: hair, face, team jacket, broom. `sweep` animates the brush.
function drawCurler(x, y, team, scale, sweep, flip, label) {
  const t = TEAMS[team];
  ctx.save(); ctx.translate(x, y); ctx.scale((flip ? -1 : 1) * scale, scale);
  const bob = Math.sin(G.time * 4 + x) * 1.6;
  ctx.translate(0, bob);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0, 52, 26, 7, 0, 0, 6.29); ctx.fill();
  // Legs + shoes.
  ctx.fillStyle = '#26304a';
  rr(-15, 26, 12, 26, 5); ctx.fill(); rr(4, 26, 12, 26, 5); ctx.fill();
  ctx.fillStyle = '#ffffff'; rr(-17, 48, 16, 7, 3); ctx.fill(); rr(3, 48, 16, 7, 3); ctx.fill();
  // Jacket.
  ctx.fillStyle = t.jacket; rr(-21, -16, 42, 46, 13); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; rr(-21, 8, 42, 7, 3); ctx.fill();
  ctx.fillStyle = t.dark; rr(-3, -16, 6, 46, 3); ctx.fill();
  // Arm + broom (sweeping swings it).
  const swing = sweep ? Math.sin(G.time * 22) * 0.55 : 0.12;
  ctx.save(); ctx.translate(16, -6); ctx.rotate(0.65 + swing);
  ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(30, 52); ctx.stroke();
  ctx.fillStyle = t.color; rr(16, 48, 30, 13, 5); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = t.jacket; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(15, -8); ctx.lineTo(30, 12 + swing * 14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-15, -8); ctx.lineTo(-27, 14); ctx.stroke();
  // Head, hair, face.
  ctx.fillStyle = '#ffe3cf'; ctx.beginPath(); ctx.arc(0, -38, 21, 0, 6.29); ctx.fill();
  ctx.fillStyle = t.hair;
  ctx.beginPath(); ctx.arc(0, -44, 22.5, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  rr(-24, -52, 10, 34, 5); ctx.fill(); rr(14, -52, 10, 34, 5); ctx.fill();
  ctx.beginPath(); ctx.arc(-14, -58, 8, 0, 6.29); ctx.arc(14, -58, 8, 0, 6.29); ctx.fill(); // twin buns
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(-14, -58, 3.4, 0, 6.29); ctx.arc(14, -58, 3.4, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#26304a';
  ctx.beginPath(); ctx.arc(-7.5, -37, 2.6, 0, 6.29); ctx.arc(7.5, -37, 2.6, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(255,120,150,0.55)';
  ctx.beginPath(); ctx.arc(-13, -31, 4, 0, 6.29); ctx.arc(13, -31, 4, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#b3543f'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, -31, 4.5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  ctx.restore();
  if (label) text(label, x, y + 66 * scale, 15, '#ffffff');
}

function drawBrushTrail() {
  for (const p of G.brushTrail) {
    ctx.globalAlpha = Math.max(0, p.life) * 0.5;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 26, 9, p.a, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawAimPreview() {
  if (G.state !== 'aim' || G.turn !== 0) return;
  const sim = simulateShot(G.stones, { team: 0, angle: G.aimAngle, power: G.power, spin: G.spin });
  ctx.fillStyle = 'rgba(255,209,102,0.95)';
  sim.path.forEach((p, i) => {
    if (i % 2) return;
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 3.4, 0, 6.29); ctx.fill();
  });
  // Ghost of where it stops.
  ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.arc(sx(sim.stone.x), sy(sim.stone.y), STONE_R * SCALE * 1.9, 0, 6.29); ctx.stroke();
  ctx.setLineDash([]);
  const d = Math.hypot(sim.stone.x, sim.stone.y);
  // A stone that stops short of the hog line (and hits nothing) is removed,
  // so warn about that instead of calling it a guard.
  const shortOfHog = !sim.stone.removed && sim.stone.x + STONE_R < HOG_LINE_X;
  text(sim.stone.removed ? 'THROUGH THE HOUSE!' :
       shortOfHog ? '⚠ SHORT OF HOG LINE — removed!' :
       d < 0.3 ? '🎯 BUTTON WEIGHT' :
       d <= HOUSE_R ? `stops ${d.toFixed(2)} m from tee` : 'guard weight',
       sx(sim.stone.x), sy(sim.stone.y) - 34, 16, shortOfHog ? '#c21847' : '#7a4d00');
  // Delivering stone at the hack + skip pointing the broom.
  drawStone({ team: 0, x: HACK_X, y: 0, angle: G.time * 0.4 });
  drawCurler(sx(HACK_X) + 34, OY - 112, 0, 0.95, false, false, 'Yuna');
}

function drawSweepers() {
  if (G.state !== 'sliding' || !G.active) return;
  const s = G.active, team = s.team;
  const sweepingNow = team === 0 ? G.sweeping : G.aiSweeping;
  const ahead = 0.85;
  const sp = Math.max(0.001, speed(s));
  const ux = s.vx / sp, uy = s.vy / sp;
  const bx = sx(s.x + ux * ahead), by = sy(s.y + uy * ahead);
  drawCurler(bx + 34, by - 66, team, 0.92, sweepingNow, false, '');
  drawCurler(bx + 34, by + 66, team, 0.92, sweepingNow, false, '');
  if (sweepingNow) {
    text('SWEEP! SWEEP!', bx, by - 142, 24, '#ffd166');
    if (Math.random() < 0.7) G.brushTrail.push({ x: bx + (Math.random() * 30 - 15), y: by + (Math.random() * 44 - 22), a: Math.atan2(uy, ux), life: 0.85 });
  } else if (team === 0 && sp > 0.4) {
    text('HOLD mouse / SPACE to sweep!', bx, by - 128, 19, '#ffffff');
  }
}

function button(x, y, w, h, label, action, opts) {
  opts = opts || {};
  const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  ctx.fillStyle = opts.color || (hover ? '#ffd166' : 'rgba(16,27,61,0.88)');
  rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = opts.selected ? '#ffd166' : 'rgba(255,255,255,0.5)';
  ctx.lineWidth = opts.selected ? 4 : 2; rr(x, y, w, h, 12); ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 20, opts.textColor || (hover && !opts.color ? '#26304a' : '#ffffff'));
  G.buttons.push({ x, y, w, h, action });
}

function drawHUD() {
  // Top score bar: end, hammer, score — always on screen (rules ask for it).
  ctx.fillStyle = 'rgba(10,16,40,0.88)'; rr(240, 8, 800, 52, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; rr(240, 8, 800, 52, 14); ctx.stroke();
  if (G.mode === 'practice') {
    text(`🎯 DRAW PRACTICE   stones left ${G.practice.left}   points ${G.practice.points}`, 640, 35, 24, '#ffffff');
  } else {
    text(TEAMS[0].name, 360, 28, 23, TEAMS[0].color);
    text(String(G.score[0]), 452, 35, 34, '#ffffff');
    text(`END ${Math.min(G.end, G.endsTotal)} / ${G.endsTotal}`, 640, 35, 24, '#ffd166');
    text(String(G.score[1]), 828, 35, 34, '#ffffff');
    text(TEAMS[1].name, 922, 28, 23, TEAMS[1].color);
    text('🔨', G.hammer === 0 ? 300 : 982, 35, 24, '#ffffff');
    // Stones remaining as pips.
    for (let t = 0; t < 2; t++) for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i < stonesLeft(t) ? TEAMS[t].color : 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(t === 0 ? 306 + i * 15 : 868 + i * 15, 49, 5, 0, 6.29); ctx.fill();
    }
  }
  // Per-end score strip.
  if (G.mode === 'match' && G.endScores.length) {
    ctx.fillStyle = 'rgba(10,16,40,0.75)'; rr(1052, 8, 220, 30 + G.endScores.length * 21, 10); ctx.fill();
    text('ENDS', 1162, 24, 14, '#ffd166');
    G.endScores.forEach((e, i) => {
      text(`${i + 1}`, 1080, 46 + i * 21, 15, '#aeb9c6');
      text(String(e[0]), 1136, 46 + i * 21, 16, TEAMS[0].color);
      text(String(e[1]), 1196, 46 + i * 21, 16, TEAMS[1].color);
    });
  }
  // Commentary bubble.
  ctx.fillStyle = 'rgba(255,255,255,0.94)'; rr(330, 636, 620, 40, 18); ctx.fill();
  text('🎙 ' + G.commentary, 640, 657, 17, '#26304a');
  // Message banner.
  if (G.messageT > 0) {
    ctx.globalAlpha = Math.min(1, G.messageT);
    ctx.fillStyle = 'rgba(255,209,102,0.96)'; rr(340, 206, 600, 54, 16); ctx.fill();
    text(G.message, 640, 234, 27, '#5a3a00');
    ctx.globalAlpha = 1;
  }
  // Aim controls panel.
  if (G.state === 'aim' && G.turn === 0) {
    ctx.fillStyle = 'rgba(10,16,40,0.88)'; rr(24, 532, 560, 96, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; rr(24, 532, 560, 96, 16); ctx.stroke();
    const pct = Math.round((G.power - 2.4) / (7.4 - 2.4) * 100);
    text('WEIGHT', 96, 560, 17, '#ffd166');
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(150, 548, 300, 24, 10); ctx.fill();
    const grad = ctx.createLinearGradient(150, 0, 450, 0);
    grad.addColorStop(0, '#19c2b8'); grad.addColorStop(0.55, '#ffd166'); grad.addColorStop(1, '#e63950');
    ctx.fillStyle = grad; rr(150, 548, Math.max(14, pct * 3), 24, 10); ctx.fill();
    // Draw-weight marker.
    const drawPct = (drawWeight(0) - 2.4) / 5 * 300;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(150 + drawPct - 2, 542, 4, 36);
    text('draw', 150 + drawPct, 588, 13, '#ffffff');
    text(`${pct}%`, 500, 560, 22, '#ffffff');
    text(`TURN ${G.spin > 0 ? '↩ in-turn' : G.spin < 0 ? '↪ out-turn' : '— straight'} (Q/E) · hold & release`, 48, 608, 16, '#ffffff', 'left');
    button(452, 586, 116, 38, 'DELIVER', () => deliver(0, G.aimAngle, G.power, G.spin),
           { color: '#ff4d7e', size: 19 });
  }
  if (G.state === 'aiThink') text(`${TEAMS[1].skip} is reading the ice…`, 640, 590, 22, '#7fe7dc');
  button(1160, 636, 96, 40, A.isMuted() ? '🔇' : '🔊', () => A.setMuted(!A.isMuted()), { size: 20 });
  button(24, 636, 110, 40, 'MENU', () => { G.state = 'menu'; }, { size: 17 });
}

function drawMenu() {
  drawArena(); drawSheet();
  // Exhibition stones in the house for the cover look.
  const demo = [
    { team: 0, x: -0.18, y: 0.22, angle: 0.7 }, { team: 1, x: 0.42, y: -0.5, angle: 2.1 },
    { team: 0, x: -1.15, y: -0.35, angle: 1.2 }, { team: 1, x: -2.6, y: 0.15, angle: 0.2 },
    { team: 0, x: 0.85, y: 0.75, angle: 2.8 },
  ];
  demo.forEach(drawStone);
  drawCurler(150, 470, 0, 1.5, true, false, 'Yuna · SAKURA');
  drawCurler(1130, 470, 1, 1.5, true, true, 'Sera · AURORA');
  ctx.fillStyle = 'rgba(8,12,34,0.93)'; rr(290, 96, 700, 470, 26); ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; rr(290, 96, 700, 470, 26); ctx.stroke();
  text('★ HOSHIZORA CURLING ★', 640, 152, 52, '#ffd166');
  text('S T A R L I G H T   B O N S P I E L', 640, 196, 22, '#7fe7dc');
  text('Draw to the button. Guard the house. Sweep it home!', 640, 232, 19, '#ffffff');
  DIFFS.forEach((d, i) =>
    button(400 + i * 165, 262, 150, 46, d.name, () => { G.diff = i; A.uiClick(); },
           { selected: G.diff === i, size: 19 }));
  [2, 4, 6, 8].forEach((n, i) =>
    button(430 + i * 112, 322, 98, 42, `${n} ends`, () => { G.endsTotal = n; A.uiClick(); },
           { selected: G.endsTotal === n, size: 18 }));
  button(440, 382, 400, 62, '🥌  PLAY MATCH vs SERA', () => { A.initAudio(); newMatch(); },
         { color: '#ff4d7e', size: 26 });
  button(440, 458, 400, 52, '🎯  DRAW PRACTICE', () => { A.initAudio(); newPractice(); },
         { color: '#128f96', size: 22 });
  button(490, 522, 300, 36, `Venue: ${VENUES[G.venue].name}`, () => { G.venue = (G.venue + 1) % VENUES.length; A.uiClick(); }, { size: 16 });
  text('Mouse aim · hold & release = weight · Q/E turn · hold to sweep', 640, 596, 16, '#cdb4ff');
}

function drawMatchEnd() {
  ctx.fillStyle = 'rgba(8,12,34,0.94)'; rr(300, 130, 680, 440, 26); ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; rr(300, 130, 680, 440, 26); ctx.stroke();
  if (G.result && G.result.practice) {
    text('🎯 PRACTICE COMPLETE', 640, 200, 40, '#ffd166');
    text(`${G.result.points} points`, 640, 268, 54, '#ffffff');
    text(G.result.points >= 60 ? 'Skip material! The button fears you.' :
         G.result.points >= 35 ? 'Solid draw weight — club level!' : 'Keep sweeping, keep drawing!', 640, 326, 20, '#7fe7dc');
    drawCurler(640, 420, 0, 1.4, true, false, 'Yuna');
  } else {
    const w = G.result ? G.result.winner : 0;
    text(w === 0 ? '🏆 SAKURA WINS!' : 'AURORA WINS', 640, 196, 48, TEAMS[w].color);
    text(`${G.score[0]} — ${G.score[1]}`, 640, 262, 60, '#ffffff');
    text(w === 0 ? 'Yuna lifts the Starlight Cup under the lights!' : 'Sera takes it — run it back, skip!', 640, 320, 20, '#ffffff');
    drawCurler(520, 430, 0, 1.45, w === 0, false, 'Yuna');
    drawCurler(760, 430, 1, 1.45, w === 1, true, 'Sera');
    if (w === 0 && Math.random() < 0.25) burst(400 + Math.random() * 480, 180, ['#ffd166', '#ff4d7e', '#7fe7dc'][Math.floor(Math.random() * 3)], 8);
  }
  button(440, 500, 400, 54, 'PLAY AGAIN', () => { G.state = 'menu'; }, { color: '#ff4d7e', size: 24 });
}

function render() {
  G.buttons = [];
  ctx.save();
  if (G.shake > 0.01) ctx.translate((Math.random() - 0.5) * G.shake * 14, (Math.random() - 0.5) * G.shake * 10);
  if (G.state === 'menu') { drawMenu(); ctx.restore(); drawParticles(); return; }
  drawArena(); drawSheet(); drawBrushTrail();
  drawAimPreview();
  // Skips at the house end calling the shot.
  drawCurler(1062, OY - 104, 0, 0.85, false, true, '');
  drawCurler(1062, OY + 104, 1, 0.85, false, true, '');
  for (const s of G.stones) if (!s.removed) drawStone(s);
  drawSweepers();
  ctx.restore();
  drawParticles();
  drawHUD();
  if (G.state === 'matchEnd') drawMatchEnd();
}

function drawParticles() {
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------- update ----------
function update(dt) {
  G.time += dt;
  G.messageT = Math.max(0, G.messageT - dt);
  G.shake = Math.max(0, G.shake - dt * 2.4);
  for (const p of G.brushTrail) p.life -= dt * 0.9;
  G.brushTrail = G.brushTrail.filter(p => p.life > 0);
  for (const p of G.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.life -= dt;
  }
  G.particles = G.particles.filter(p => p.life > 0);
  A.musicTick(dt, G.state !== 'menu');

  if (G.state === 'aim' && G.turn === 0) {
    if (G.keys['arrowleft'] || G.keys['a']) G.aimAngle -= dt * 0.05;
    if (G.keys['arrowright'] || G.keys['d']) G.aimAngle += dt * 0.05;
    if (G.keys['w'] || G.keys['arrowup']) G.power = Math.min(7.4, G.power + dt * 1.6);
    if (G.keys['s'] || G.keys['arrowdown']) G.power = Math.max(2.4, G.power - dt * 1.6);
    if (G.charging) {
      G.power += G.chargeDir * dt * 3.4;
      if (G.power >= 7.4) { G.power = 7.4; G.chargeDir = -1; }
      if (G.power <= 2.4) { G.power = 2.4; G.chargeDir = 1; }
      if (Math.random() < 0.3) A.chargeTick((G.power - 2.4) / 5);
    }
    G.aimAngle = Math.max(-0.16, Math.min(0.16, G.aimAngle));
  }

  if (G.state === 'aiThink') {
    G.aiTimer -= dt;
    if (!G.aiPlan) G.aiPlan = planAI();
    if (G.aiTimer <= 0) {
      const p = G.aiPlan; G.aiPlan = null;
      deliver(1, p.angle, p.power, p.spin);
    }
  }

  if (G.state === 'sliding') {
    const info = G.shotInfo; info.t += dt;
    // AI sweeping: work the ice while the stone is still travelling toward
    // the house, ease off once it is close or nearly stopped. (No per-frame
    // simulation here — that cost a full shot sim every frame for nothing,
    // and a random per-frame toggle made the friction flicker.)
    if (G.active && G.active.team === 1) {
      G.aiSweeping = speed(G.active) > 0.6 && G.active.x < -2;
    }
    const sweeping = G.active && G.active.team === 0 ? G.sweeping : G.aiSweeping;
    if (sweeping) { info.sweptTime += dt; if (Math.random() < dt * 7) A.swish(); }
    const events = stepStones(G.stones, dt, !!sweeping, G.active);
    for (const e of events) {
      if (e.type === 'hit') {
        info.hitSomething = true;
        A.clack(e.strength);
        G.shake = Math.min(0.7, e.strength * 0.22);
        burst(sx(e.b.x), sy(e.b.y), '#cfe6fb', Math.floor(4 + e.strength * 6));
        if (e.strength > 1.6) comment('💥 CRACK! Granite on granite!');
        if (G.active && e.b.team !== G.active.team && e.strength > 1.2) G.stats.takeouts++;
      }
    }
    if (G.active) A.setRumble(speed(G.active) * 0.09);
    if (!anyMoving(G.stones)) finishShot();
  }

  if (G.state === 'endSummary') {
    G.aiTimer -= dt;
    if (G.aiTimer <= 0) { G.end++; startEnd(); }
  }
}

// ---------- input ----------
function canvasPos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
cv.addEventListener('mousemove', e => {
  const p = canvasPos(e);
  G.mouse.vx = p.x - G.mouse.x;
  G.mouse.x = p.x; G.mouse.y = p.y;
  if (G.state === 'aim' && G.turn === 0 && !G.charging) {
    const wx = (p.x - OX) / SCALE, wy = (p.y - OY) / SCALE;
    if (wx > HACK_X + 2) G.aimAngle = Math.atan2(wy, wx - HACK_X);
  }
  if (G.state === 'sliding' && G.mouse.down) G.sweeping = true;
});
cv.addEventListener('mousedown', e => {
  A.initAudio();
  const p = canvasPos(e); G.mouse.x = p.x; G.mouse.y = p.y; G.mouse.down = true;
  for (const b of G.buttons) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { b.action(); return; }
  }
  if (G.state === 'aim' && G.turn === 0) { G.charging = true; G.chargeDir = 1; G.power = 2.6; }
  if (G.state === 'sliding') G.sweeping = true;
});
window.addEventListener('mouseup', () => {
  G.mouse.down = false;
  if (G.state === 'aim' && G.turn === 0 && G.charging) {
    G.charging = false;
    deliver(0, G.aimAngle, G.power, G.spin);
  }
  G.sweeping = false;
});
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); G.keys[k] = true;
  A.initAudio();
  if (k === 'q') G.spin = 1;
  if (k === 'e') G.spin = -1;
  if (k === 'r') G.spin = 0;
  if (k === 'm') A.setMuted(!A.isMuted());
  if (k === ' ' && G.state === 'aim' && G.turn === 0 && !G.charging) {
    G.charging = true; G.chargeDir = 1; G.power = 2.6; e.preventDefault();
  }
  if (k === ' ' && G.state === 'sliding') { G.sweeping = true; e.preventDefault(); }
  if (k === 'enter' && G.state === 'menu') newMatch();
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); G.keys[k] = false;
  if (k === ' ' && G.state === 'aim' && G.turn === 0 && G.charging) {
    G.charging = false; deliver(0, G.aimAngle, G.power, G.spin);
  }
  if (k === ' ') G.sweeping = false;
});
document.addEventListener('visibilitychange', () => { G.keys = {}; G.sweeping = false; });

// ---------- screenshot staging (?shot=cover|slide|house|final) ----------
function stageShot(name) {
  G.venue = name === 'final' ? 2 : name === 'house' ? 1 : 0;
  if (name === 'cover') { G.state = 'menu'; return; }
  G.mode = 'match'; G.end = name === 'final' ? 4 : 3; G.endsTotal = 4;
  G.score = name === 'final' ? [5, 4] : [3, 2];
  G.endScores = [[2, 0], [0, 2], [1, 0]].slice(0, G.end - 1);
  G.hammer = 0; G.thrown = [6, 6];
  const put = (team, x, y, angle) => { const s = makeStone(team, x, y); s.angle = angle; s.id = G.stones.length + 1; G.stones.push(s); };
  G.stones = [];
  put(0, -0.22, 0.28, 0.6); put(1, 0.55, -0.62, 2.2); put(0, -1.05, -0.5, 1.4);
  put(1, -2.75, 0.12, 0.3); put(0, 0.95, 0.8, 2.9); put(1, -0.7, 1.05, 1.9);
  if (name === 'slide') {
    G.thrown = [6, 7]; G.turn = 0;
    const s = makeStone(0, -4.6, 0.35); s.vx = 2.5; s.vy = 0.12; s.spin = 1; s.moving = true; s.id = 99;
    G.stones.push(s); G.active = s; G.sweeping = true;
    G.shotInfo = { team: 0, hitSomething: false, t: 3, sweptTime: 2 };
    G.state = 'sliding';
    for (let i = 0; i < 26; i++) G.brushTrail.push({ x: sx(-4.6 + i * 0.14), y: sy(0.35) + (i % 3 - 1) * 16, a: 0, life: 0.9 - i * 0.02 });
    say('LAST ROCK — sweep it home!', 99);
    comment('Yuna\'s draw is curling toward the button — SWEEP!');
  } else if (name === 'house') {
    G.turn = 0; G.state = 'aim'; resetAim();
    say('END 3 — SAKURA sitting 1', 99);
    comment('Guard out front, shot stone buried. Freeze or takeout?');
  } else if (name === 'final') {
    G.thrown = [8, 8]; G.state = 'matchEnd'; G.result = { winner: 0 };
    G.score = [6, 4]; G.endScores = [[2, 0], [0, 2], [1, 0], [3, 2]];
    comment('Champions! What a bonspiel!');
  }
}

const params = new URLSearchParams(location.search);
if (params.get('shot')) stageShot(params.get('shot'));

// Test hooks for headless verification (not used in normal play).
window.__curling = { G, newMatch, newPractice, deliver, planAI, stageShot };

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!params.get('shot')) update(dt);
  else { G.time += dt; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
