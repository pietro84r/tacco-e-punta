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

// opt = null: regole precedenti (portiere mosso a mano).
// opt = { keep: capacità dei due portieri [riflessi, area] da 1 a 5, mode: 'play' | 'guard' | 'pen',
// free: true = la palla che tocca un avversario non è persa (solo la parata chiude l'azione),
// whole: true = per segnare la palla deve essere tutta oltre la linea della zona tiro }
export function createSim(pos, move, opt = null) {
  const b = pos.map(([x, y], i) => ({
    x, y, vx: 0, vy: 0, r: radius(i), im: opt && isKeeper(i) ? 0 : invMass(i), f: friction(i),
  }));
  b[move.p].vx = move.vx / 1000;
  b[move.p].vy = move.vy / 1000;
  return { b, opt, p: move.p, alert: [0, 0], lost: false, saved: false, mate: false, team: teamOf(move.p), startY: b[BALL].y, touched: false, foul: false, goal: -1, steps: 0, done: false };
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

// ---------- portiere automatico ----------
export const isKeeper = i => i === 0 || i === 11;
const HOME = [[W / 2, H - 30], [W / 2, 30]];
const DELAY = [0, 21, 19, 17, 15, 13];     // passi prima di partire, per riflessi da 1 a 5 (120 passi = 1 secondo)
const REACH = [0, 16, 19, 22, 25, 28];     // spostamento massimo dal centro, per area da 1 a 5
const DIVE = 2.6, WALK = 1.2;

// Punto in cui la palla passerà davanti al portiere, o null se non è un tiro in porta.
function shotAt(ball, t) {
  const line = HOME[t][1], dy = line - ball.y, dir = t === 0 ? 1 : -1;
  if (ball.vy * dir <= 0 || dy * dir <= 0) return null;
  const k = dy / ball.vy, x = ball.x + ball.vx * k, dx = x - ball.x;
  const end = ball.x + ball.vx * ((t === 0 ? H : 0) - ball.y) / ball.vy;
  if (end < GOAL_L - 15 || end > GOAL_R + 15) return null;
  const v2 = ball.vx * ball.vx + ball.vy * ball.vy;   // deve avere la forza per arrivare
  return v2 < 2 * ball.f * Math.sqrt(dx * dx + dy * dy) ? null : x;
}

// Muove i portieri; true se qualcuno sta ancora tornando al centro.
function keepers(s, still) {
  let busy = false;
  for (const t of [0, 1]) {
    const k = s.b[t * 11], [reflex, area] = s.opt.keep[t], x = shotAt(s.b[BALL], t);
    k.vx = 0;
    if (x !== null) {
      if (++s.alert[t] <= DELAY[reflex]) continue;
      const lim = REACH[area], to = Math.max(W / 2 - lim, Math.min(W / 2 + lim, x));
      k.vx = Math.max(-DIVE, Math.min(DIVE, to - k.x));
      continue;
    }
    s.alert[t] = 0;
    if (!still || k.x === W / 2) continue;
    // A bocce ferme torna al centro, ma si ferma se la strada è occupata.
    const v = Math.max(-WALK, Math.min(WALK, W / 2 - k.x)), nx = k.x + v;
    if (s.b.some((o, i) => i !== t * 11 && (o.x - nx) * (o.x - nx) + (o.y - k.y) * (o.y - k.y) < (o.r + k.r) * (o.r + k.r))) continue;
    k.x = nx;
    busy = true;
  }
  return busy;
}

// Chi ha toccato cosa, prima che l'urto cambi le velocità.
function contact(s, i, j) {
  if (s.opt.mode === 'guard') { s.foul = true; return; }
  if (j === BALL) {
    const o = s.b[i];
    if (teamOf(i) === s.team) { s.touched = true; if (i !== s.p) s.mate = true; }
    else if (isKeeper(i)) s.lost = s.saved = true;
    else if (!s.opt.free && o.vx === 0 && o.vy === 0) s.lost = true;   // solo gli avversari fermi prendono palla
  } else if (!s.touched && teamOf(i) !== teamOf(j)) s.foul = true;
}

export function step(s) {
  if (s.done) return;
  const b = s.b;
  const walking = s.opt && keepers(s, s.steps > 0 && b.every((o, i) => isKeeper(i) || (o.vx === 0 && o.vy === 0)));
  for (let i = 0; i <= BALL; i++) {
    if (s.opt && isKeeper(i)) { b[i].x += b[i].vx; continue; }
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
    // Anche uno sfioramento che sposta appena la palla vale come tocco.
    if (s.opt?.free && j === BALL && s.opt.mode !== 'guard' && teamOf(i) === s.team) s.touched = true;
    const vn = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
    if (vn < 0) {
      if (s.opt) contact(s, i, j);
      const J = -(1 + (im > 3 && p.im === 0 ? 0.35 : 0.8)) * vn / im; // il portiere smorza la palla
      p.vx -= J * p.im * nx; p.vy -= J * p.im * ny;
      q.vx += J * q.im * nx; q.vy += J * q.im * ny;
      if (s.opt) continue;
      if (j === BALL) s.touched = true;
      else if (!s.touched && teamOf(i) !== teamOf(j)) s.foul = true;
    }
  }
  let moving = false;
  for (let i = 0; i <= BALL; i++) {
    if (s.opt && isKeeper(i)) continue;
    walls(b[i], i === BALL);
    if (b[i].vx !== 0 || b[i].vy !== 0) moving = true;
  }
  const ball = b[BALL];
  if (ball.y < -ball.r) s.goal = 0;        // segna la squadra 0
  else if (ball.y > H + ball.r) s.goal = 1;
  s.steps++;
  if ((!moving && !walking && s.steps > 1) || s.foul || s.goal >= 0 || s.steps >= MAX_STEPS) s.done = true;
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

// ---------- regole ispirate al Subbuteo ----------
export const AREA = { l: 200, r: 480, d: 80 }; // area del portiere: vietato fermarci una propria pedina senza giocare la palla
const inArea = (team, [x, y]) => x > AREA.l && x < AREA.r && (team === 0 ? y > H - AREA.d : y < AREA.d);

// La palla è nella zona da cui il gol di team vale?
export const inZone = (team, y, whole) => (team === 0 ? y : H - y) <= ZONE - (whole ? radius(BALL) : 0);

// Esiti: ok, miss (palla non toccata), lost (presa da un avversario), saved, area, foul, far, goal, own;
// in difesa guard o void (annullata); nei tiri finali in o out.
export function play3(pos, move, opt) {
  const s = createSim(pos, move, opt);
  while (!s.done) step(s);
  const back = result => ({ result, pos, mate: false });
  if (opt.mode === 'pen') return back(!s.foul && s.goal === s.team ? 'in' : 'out');
  const guard = opt.mode === 'guard';
  if (s.foul) return back(guard ? 'void' : 'foul');
  if (s.goal === s.team) return back(inZone(s.team, s.startY, opt.whole) ? 'goal' : 'far');
  if (s.goal >= 0) return back('own');
  const next = s.b.map(o => [round(o.x), round(o.y)]);
  if (!s.touched && inArea(s.team, next[move.p]) && !inArea(s.team, pos[move.p])) return back(guard ? 'void' : 'area');
  return { result: guard ? 'guard' : !s.touched ? 'miss' : s.saved ? 'saved' : s.lost ? 'lost' : 'ok', pos: next, mate: s.mate };
}

// Tiri finali: palla e tiratore (il numero 10) in tre punti diversi, più lontani a ogni giro; gli altri a lato.
export function penalty(team, round, k) {
  const y = 190 + Math.min(round, 6) * 25, x = [340, 220, 460][k];
  const pos = Array.from({ length: BALL + 1 }, (_, i) => [i < 11 ? 30 : W - 30, 430 + (i % 11) * 42]);
  const place = ([a, b]) => (team === 0 ? [a, b] : [W - a, H - b]);
  if (team === 1) pos.forEach((p, i) => { pos[i] = [W - p[0], H - p[1]]; });
  pos[0] = [...HOME[0]]; pos[11] = [...HOME[1]];
  pos[team * 11 + 9] = place([x, y + 60]);
  pos[BALL] = place([x, y]);
  return pos;
}
