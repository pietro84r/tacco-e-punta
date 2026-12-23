// Fisica e regole.
// Usa solo + - * / e Math.sqrt: il risultato è identico su ogni dispositivo,
// quindi basta trasmettere il colpo e chi lo riceve ne ricalcola l'esito.

export const W = 680, H = 1000;            // campo
export const GOAL_L = 240, GOAL_R = 440;   // pali
export const CORNER = 70;                  // angoli smussati: la palla non si incastra
export const ZONE = 250;                   // linea dei 3/4: da qui in avanti il tiro è valido
export const BALL = 22;                    // indice della palla (0-10 squadra 0, 11-21 squadra 1)
export const MAX_V = 6000;                 // forza massima (millesimi di unità per passo)
export const WIN = 3;                      // gol per vincere
const MAX_STEPS = 3000;

export const teamOf = i => (i === BALL ? -1 : i < 11 ? 0 : 1);
export const radius = i => (i === BALL ? 10 : i % 11 === 0 ? 26 : 20);
const invMass = i => (i === BALL ? 1 / 0.3 : 1);
const friction = i => (i === BALL ? 0.0225 : 0.03);

// Formazioni: i 10 giocatori di movimento, viste dalla squadra 0 che difende in basso (y = H).
// Il nono della lista è la punta che batte il calcio d'inizio.
const row = (y, ...xs) => xs.map(x => [x, y]);
export const FORMATIONS = [
  ['4-3-3', [...row(820, 110, 263, 417, 570), [160, 690], [340, 720], [520, 690], [170, 570], [340, 600], [510, 570]]],
  ['4-4-2', [...row(820, 110, 263, 417, 570), ...row(700, 110, 263, 417, 570), ...row(590, 250, 430)]],
  ['3-5-2', [...row(830, 170, 340, 510), ...row(700, 80, 210, 340, 470, 600), ...row(590, 250, 430)]],
  ['5-3-2', [...row(820, 80, 210, 340, 470, 600), ...row(700, 160, 340, 520), ...row(590, 250, 430)]],
  ['4-2-3-1', [...row(820, 110, 263, 417, 570), ...row(740, 240, 440), ...row(650, 130, 550), [340, 595], [340, 665]]],
  ['3-4-3', [...row(830, 170, 340, 510), ...row(700, 110, 263, 417, 570), [170, 580], [340, 600], [510, 580]]],
];

// Schieramento a inizio partita e dopo ogni gol; forms = formazione di ciascuna squadra.
export function kickoff(team, forms = [0, 0]) {
  const side = t => [[340, 970], ...FORMATIONS[forms[t] ?? 0][1]].map(([x, y], i) => {
    if (i === 9 && t === team) [x, y] = [340, 540]; // chi batte è vicino alla palla
    return t === 0 ? [x, y] : [W - x, H - y];
  });
  return [...side(0), ...side(1), [W / 2, H / 2]];
}

// Colpi concessi: 3 con la palla nella propria metà campo, 2 fino ai 3/4, 1 oltre.
export function allowance(team, pos) {
  const y = team === 0 ? pos[BALL][1] : H - pos[BALL][1];
  return y >= H / 2 ? 3 : y > ZONE ? 2 : 1;
}

export function validMove(m, turn) {
  return !!m && Number.isInteger(m.p) && m.p >= 0 && m.p < BALL && teamOf(m.p) === turn &&
    Number.isInteger(m.vx) && Number.isInteger(m.vy) &&
    m.vx * m.vx + m.vy * m.vy > 0 && m.vx * m.vx + m.vy * m.vy <= MAX_V * MAX_V;
}

export function createSim(pos, move) {
  const b = pos.map(([x, y], i) => ({
    x, y, vx: 0, vy: 0, r: radius(i), im: invMass(i), f: friction(i),
  }));
  b[move.p].vx = move.vx / 1000;
  b[move.p].vy = move.vy / 1000;
  return { b, team: teamOf(move.p), startY: b[BALL].y, touched: false, foul: false, goal: -1, steps: 0, done: false };
}

function bounce(o, nx, ny, e) {            // (nx, ny) punta verso l'interno
  const vn = o.vx * nx + o.vy * ny;
  if (vn < 0) { o.vx -= (1 + e) * vn * nx; o.vy -= (1 + e) * vn * ny; }
}

function walls(o, isBall) {
  const e = isBall ? 0.7 : 0.5, r = o.r;
  if (isBall && o.x > GOAL_L && o.x < GOAL_R) {
    for (const px of [GOAL_L, GOAL_R]) for (const py of [0, H]) {
      const dx = o.x - px, dy = o.y - py, d2 = dx * dx + dy * dy;
      if (d2 < r * r && d2 > 0) {
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        o.x = px + nx * r; o.y = py + ny * r;
        bounce(o, nx, ny, e);
      }
    }
    return;
  }
  const cx = o.x < CORNER ? CORNER : o.x > W - CORNER ? W - CORNER : -1;
  const cy = o.y < CORNER ? CORNER : o.y > H - CORNER ? H - CORNER : -1;
  if (cx >= 0 && cy >= 0) {
    const dx = cx - o.x, dy = cy - o.y, d = Math.sqrt(dx * dx + dy * dy), lim = CORNER - r;
    if (d > lim) {
      const nx = dx / d, ny = dy / d;
      o.x = cx - nx * lim; o.y = cy - ny * lim;
      bounce(o, nx, ny, e);
    }
    return;
  }
  if (o.x < r) { o.x = r; bounce(o, 1, 0, e); }
  else if (o.x > W - r) { o.x = W - r; bounce(o, -1, 0, e); }
  if (o.y < r) { o.y = r; bounce(o, 0, 1, e); }
  else if (o.y > H - r) { o.y = H - r; bounce(o, 0, -1, e); }
}

export function step(s) {
  if (s.done) return;
  const b = s.b;
  for (let i = 0; i <= BALL; i++) {
    const o = b[i], sp2 = o.vx * o.vx + o.vy * o.vy;
    if (sp2 === 0) continue;
    const sp = Math.sqrt(sp2);
    if (sp <= o.f) { o.vx = 0; o.vy = 0; continue; }
    const k = (sp - o.f) / sp;
    o.vx *= k; o.vy *= k; o.x += o.vx; o.y += o.vy;
  }
  for (let i = 0; i <= BALL; i++) for (let j = i + 1; j <= BALL; j++) {
    const p = b[i], q = b[j];
    if (p.vx === 0 && p.vy === 0 && q.vx === 0 && q.vy === 0) continue;
    const dx = q.x - p.x, dy = q.y - p.y, R = p.r + q.r, d2 = dx * dx + dy * dy;
    if (d2 >= R * R || d2 === 0) continue;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, im = p.im + q.im, over = (R - d) / im;
    p.x -= nx * over * p.im; p.y -= ny * over * p.im;
    q.x += nx * over * q.im; q.y += ny * over * q.im;
    const vn = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
    if (vn < 0) {
      const J = -(1 + 0.8) * vn / im;
      p.vx -= J * p.im * nx; p.vy -= J * p.im * ny;
      q.vx += J * q.im * nx; q.vy += J * q.im * ny;
      if (j === BALL) s.touched = true;
      else if (!s.touched && teamOf(i) !== teamOf(j)) s.foul = true;
    }
  }
  let moving = false;
  for (let i = 0; i <= BALL; i++) {
    walls(b[i], i === BALL);
    if (b[i].vx !== 0 || b[i].vy !== 0) moving = true;
  }
  const ball = b[BALL];
  if (ball.y < -ball.r) s.goal = 0;        // segna la squadra 0
  else if (ball.y > H + ball.r) s.goal = 1;
  s.steps++;
  if (!moving || s.foul || s.goal >= 0 || s.steps >= MAX_STEPS) s.done = true;
}

const round = v => Math.round(v * 10) / 10; // decimi: entrano in un link

// Esito a bocce ferme: nuove posizioni, chi ha segnato, a chi tocca.
export function outcome(s, from, score, forms, zone = ZONE) {
  const next = 1 - s.team;
  if (s.foul) return { result: 'foul', pos: from, score, turn: next };
  if (s.goal >= 0) {
    const inZone = s.team === 0 ? s.startY <= zone : s.startY >= H - zone;
    if (s.goal === s.team && !inZone) return { result: 'far', pos: from, score, turn: next };
    const sc = [...score];
    sc[s.goal]++;
    return { result: s.goal === s.team ? 'goal' : 'own', pos: kickoff(1 - s.goal, forms), score: sc, turn: 1 - s.goal };
  }
  return { result: 'ok', pos: s.b.map(o => [round(o.x), round(o.y)]), score, turn: next };
}

export function play(pos, move, score, forms, zone) {
  const s = createSim(pos, move);
  while (!s.done) step(s);
  return outcome(s, pos, score, forms, zone);
}
