// La partita intera sta in un link: posizioni a inizio turno + i colpi del turno.
// Posizioni attuali, punteggio, turno e colpi rimasti si ricalcolano, quindi non si possono falsificare a parte.
// Regole: v 1 e 2 = versioni precedenti (le partite iniziate allora finiscono così), v 3 = azioni e portiere automatico,
// v 4 = come 3, ma la palla che tocca un avversario non è persa; v 5 = per segnare la palla deve essere tutta nella zona tiro.
// Una partita 3 o 4 passa alla 5 con l'azione successiva.
import { kickoff, play, play3, penalty, isKeeper, inZone, validMove, teamOf, allowance, FORMATIONS, BALL, W, H, WIN } from './physics.js';

export const FLICKS = 6, SAME = 3, GUARDS = 2;  // colpi per azione, di fila con la stessa pedina, mosse difensive
export const HALF = 10, FULL = 20, EXTRA = 22;  // azioni (delle due squadre insieme) a fine tempo, partita, supplementare
export const SHOTS = 3;                         // tiri finali a testa per ogni giro
export const SKIP = { p: BALL, vx: 0, vy: 0 };  // rinuncia alle mosse difensive

export const COLORS = [
  { name: 'Rosso', hex: '#d7263d', ink: '#fff', dot: '🔴' },
  { name: 'Blu', hex: '#1f5fd1', ink: '#fff', dot: '🔵' },
  { name: 'Giallo', hex: '#f5c518', ink: '#222', dot: '🟡' },
  { name: 'Bianco', hex: '#f4f4f4', ink: '#222', dot: '⚪' },
  { name: 'Nero', hex: '#23262b', ink: '#fff', dot: '⚫' },
  { name: 'Arancione', hex: '#f07b1a', ink: '#222', dot: '🟠' },
  { name: 'Viola', hex: '#7b3fb5', ink: '#fff', dot: '🟣' },
];
const TOO_CLOSE = ['0-5', '2-5', '1-6'];  // rosso/arancione, giallo/arancione, blu/viola
export const clash = (a, b) => a === b || TOO_CLOSE.includes(`${Math.min(a, b)}-${Math.max(a, b)}`);

const cleanName = (s, d) => (String(s || '').trim() || d).slice(0, 20);
const cleanNames = (a, b) => [cleanName(a, 'Squadra 1'), cleanName(b, 'Squadra 2')];
const pairOf = (side, mine, other) => (side === 0 ? [mine, other] : [other, mine]);

// Chi sfida (start) sceglie formazione e colore; poi sceglie l'altro; poi batte chi ha sfidato.
export function newGame({ names, start = 0, form = 0, color = 0, skill = [3, 3], tally = [0, 0, 0, 0], i = Date.now(), v = 5 }) {
  return derive({
    i, n: 0, v, a: 0, pens: [0, 0], keep: pairOf(start, skill, null), names: cleanNames(...names), start, forms: pairOf(start, form, null), cols: pairOf(start, color, null),
    tally, base: [0, 0], moves: [],
  });
}

export function choose(g, form, color, skill = [3, 3]) {
  const set = (pair, v) => pairOf(g.start, pair[g.start], v);
  return derive({ ...core(g), n: g.n + 1, forms: set(g.forms, form), cols: set(g.cols, color), keep: set(g.keep, skill) });
}

export function advance(g, { p, vx, vy }) {
  const move = { p, vx: vx || 0, vy: vy || 0 }; // || 0: niente "-0"
  return derive({
    ...core(g), n: g.n + 1, v: g.v >= 3 && g.ended ? 5 : Math.max(g.v, 2),
    ...(g.ended ? { from: g.pos, base: g.score, a: g.act, pens: g.shoot, moves: [move] } : { moves: [...g.moves, move] }),
  });
}

const core = ({ i, n, names, start, forms, cols, tally, from, base, moves, v, a, pens, keep }) =>
  ({ i, n, names, start, forms, cols, tally, from, base, moves, v, a, pens, keep });

// Ricava tutto il resto. null se la sequenza di colpi non rispetta le regole.
function derive(c) {
  const more = { act: c.a, shoot: c.pens, winner: -1, phase: 'attack', free: 0, tired: -1 };
  if (!c.moves.length) {
    const pick = c.forms.includes(null), from = kickoff(c.start, c.forms), turn = pick ? 1 - c.start : c.start;
    return { ...c, ...more, free: c.v >= 3 ? 1 : 0, from, pick, pos: from, score: c.base, turn, left: pick ? 0 : c.v >= 3 ? FLICKS : allowance(turn, from), ended: true, steps: [], result: null, by: -1, over: false };
  }
  if (c.v >= 3) return derive3(c);
  const by = teamOf(c.moves[0].p), steps = [];
  let pos = c.from, score = c.base, turn = by, left = allowance(by, pos), ended = false, result = null;
  for (const move of c.moves) {
    if (ended || !validMove(move, by)) return null;
    const r = play(pos, move, score, c.forms, c.v === 1 ? 300 : undefined);
    steps.push({ from: pos, move, result: r.result });
    ({ pos, score, result } = r);
    if (result === 'ok' && c.v !== 1) {
      left = Math.min(left - 1, allowance(by, pos) - steps.length);
      ended = left <= 0;
      turn = ended ? r.turn : by;
    } else { ended = true; turn = r.turn; }
  }
  if (ended) left = allowance(turn, pos);
  const over = score.some(s => s >= WIN);
  return { ...c, ...more, winner: over ? lead(score) : -1, pick: false, pos, score, turn, left, ended, steps, result, by, over };
}

const lead = ([x, y]) => (x > y ? 0 : y > x ? 1 : -1);

// Un'azione: si attacca finché si tiene la palla, poi chi l'ha persa fa le mosse difensive.
// Le squadre si alternano sempre: c.a conta le azioni, quella pari è di chi ha battuto l'inizio.
function derive3(c) {
  const by = c.a % 2 === 0 ? c.start : 1 - c.start, other = 1 - by, steps = [];
  let pos = c.from, score = c.base, shoot = c.pens, phase = c.a >= EXTRA ? 'pen' : 'attack', result = null, last = null;
  let left = phase === 'pen' ? SHOTS : FLICKS, free = 1, run = { p: -1, n: 0 };
  const tired = () => (run.n >= SAME ? run.p : -1);
  for (const move of c.moves) {
    if (phase === 'end') return null;
    if (phase === 'guard' && move.p === BALL) {
      if (move.vx || move.vy) return null;
      steps.push({ from: pos, move, result: last = 'skip' });
      phase = 'end';
      continue;
    }
    if (!validMove(move, by) || isKeeper(move.p) || (phase === 'attack' && move.p === tired()) || (phase === 'pen' && move.p % 11 !== 9)) return null;
    const opt = { keep: c.keep, mode: phase === 'attack' ? 'play' : phase, free: c.v >= 4, whole: c.v >= 5 }, r = play3(pos, move, opt);
    last = r.result;
    left--;
    if (phase === 'pen') {
      steps.push({ from: pos, move, opt, result: last });
      if (last === 'in') shoot = pairOf(by, shoot[by] + 1, shoot[other]);
      result = last;
      if (left) pos = penalty(by, (c.a - EXTRA) >> 1, SHOTS - left); else phase = 'end';
      continue;
    }
    pos = r.pos;
    if (phase === 'guard') { if (!left) phase = 'end'; }
    else if ((last === 'miss' || last === 'area') && free) {
      free = 0; last = last === 'miss' ? 'free' : last;
      if (!left) { result = 'limit'; phase = 'lost'; }
    } else if (last === 'ok') {
      run = r.mate ? { p: -1, n: 0 } : { p: move.p, n: run.p === move.p ? run.n + 1 : 1 };
      if (!left) { result = 'limit'; phase = 'lost'; }
    } else {
      result = last;
      phase = last === 'goal' || last === 'own' ? 'end' : 'lost';
      if (phase === 'end') { const t = last === 'goal' ? by : other; score = pairOf(t, score[t] + 1, score[1 - t]); }
    }
    steps.push({ from: steps.length ? steps.at(-1).to : c.from, move, opt, result: last, to: pos });
    if (phase === 'lost') {              // niente difesa se il gioco sta per ripartire da capo
      phase = [HALF, FULL, EXTRA].includes(c.a + 1) ? 'end' : 'guard';
      left = GUARDS;
    }
  }
  const ended = phase === 'end', act = c.a + (ended ? 1 : 0);
  let winner = -1;
  if (ended) {
    if (act <= FULL && score.some(s => s >= WIN)) winner = lead(score);
    else if (act === FULL || act === EXTRA) winner = lead(score);
    else if (act > EXTRA && act % 2 === 0) winner = lead(shoot);
  }
  if (ended && winner < 0) {
    if (act >= EXTRA) pos = penalty(other, (act - EXTRA) >> 1, 0);
    else if (result === 'goal' || result === 'own' || act === HALF || act === FULL) pos = kickoff(other, c.forms);
    phase = act >= EXTRA ? 'pen' : 'attack';
    left = act >= EXTRA ? SHOTS : FLICKS;
    free = 1;
  }
  return {
    ...c, pick: false, pos, score, shoot, act, by, turn: ended ? other : by, left, free: phase === 'attack' ? free : 0,
    tired: ended || phase !== 'attack' ? -1 : tired(), phase, ended, steps, result, last, winner, over: winner >= 0,
  };
}

// Da dove si trova la palla, il gol di chi è di turno vale?
export const canScore = g => inZone(g.turn, g.pos[BALL][1], g.v >= 5);

// Le pedine che chi è di turno può muovere.
export const canMove = (g, p) => teamOf(p) === g.turn &&
  (g.v < 3 || (!isKeeper(p) && p !== g.tired && (g.phase !== 'pen' || p % 11 === 9)));

// A che punto è la partita.
// act = azione da descrivere (quella da giocare, o quella che si sta rivedendo).
export function moment(g, act = g.act) {
  if (g.v < 3 || g.pick) return null;
  if (g.over && act === g.act) return { period: 'PARTITA FINITA' };
  if (act >= EXTRA) return { period: 'TIRI FINALI' };
  if (act >= FULL) return { period: 'SUPPLEMENTARI' };
  return { period: `${act < HALF ? 1 : 2}° TEMPO`, n: ((act % HALF) >> 1) + 1, of: HALF / 2 };
}
export const momentText = g => { const m = moment(g); return !m ? '' : m.n ? `${m.period} · AZIONE ${m.n}/${m.of}` : m.period; };

// Storico tra i due: [vittorie 1, vittorie 2, gol 1, gol 2], compresa la partita appena finita.
export function record(g) {
  if (!g.over) return g.tally;
  const [a, b] = g.score, t = g.tally;
  return [t[0] + (g.winner === 0), t[1] + (g.winner === 1), t[2] + a, t[3] + b];
}

// Coordinate in decimi, spostate di 20 unità (la palla può fermarsi sulla linea), 3 cifre in base 36.
const pack = v => Math.round((v + 20) * 10).toString(36).padStart(3, '0');

const pack3 = m => m.p.toString(36) + [m.vx, m.vy].map(v => (v + 6000).toString(36).padStart(3, '0')).join('');

export function encode(g) {
  const o = {
    // Le regole nuove usano "p" per le posizioni: una copia vecchia del gioco rifiuta il link invece di leggerlo male.
    i: g.i.toString(36), n: g.n, a: g.names[0], b: g.names[1], [g.v >= 3 ? 'p' : 'f']: g.from.flat().map(pack).join(''), k: g.base.join('.'),
    o: g.forms.map(x => x ?? 'x').join('.'), e: g.cols.map(x => x ?? 'x').join('.'), z: g.start, y: g.tally.join('.'),
  };
  if (g.moves.length) o.m = g.v >= 3 ? g.moves.map(pack3).join('') : g.moves.map(m => [m.p, m.vx, m.vy].join('.')).join('_');
  if (g.v > 1) o.r = g.v;                // versione delle regole
  if (g.v >= 3) {
    o.q = g.keep.map(k => (k ? k.join('') : 'xx')).join('');
    if (g.a) o.x = g.a;
    if (g.a > EXTRA) o.j = g.pens.join('.');
  }
  return o;
}

export function decode(q) {              // q: URLSearchParams. null se il link non è valido
  const ints = (k, d) => (q.get(k) ?? d).split('.').map(x => (/^\d{1,6}$/.test(x) ? Number(x) : null));
  const v = { 2: 2, 3: 3, 4: 4, 5: 5 }[q.get('r')] || 1;
  const f = q.get(v >= 3 ? 'p' : 'f') || '';
  if (!/^[0-9a-z]{138}$/.test(f)) return null;
  const at = f.match(/.{3}/g).map(x => (parseInt(x, 36) - 200) / 10);
  const from = Array.from({ length: BALL + 1 }, (_, j) => [at[2 * j], at[2 * j + 1]]);
  if (from.some(([x, y]) => x < 0 || x > W || y < -20 || y > H + 20)) return null;
  const i = parseInt(q.get('i'), 36), n = Number(q.get('n')), base = ints('k', ''), start = Number(q.get('z') || 0);
  if (!Number.isSafeInteger(i) || !Number.isInteger(n) || n < 0 || (start !== 0 && start !== 1)) return null;
  if (base.length !== 2 || base.some(s => s === null || s >= WIN + (v >= 3 ? 1 : 0))) return null;
  const forms = ints('o', '0.0'), cols = ints('e', '0.1'), tally = ints('y', '0.0.0.0');
  if (forms.length !== 2 || cols.length !== 2 || tally.length !== 4 || tally.includes(null)) return null;
  if (forms.some(x => x !== null && !FORMATIONS[x]) || cols.some(x => x !== null && !COLORS[x])) return null;
  if (forms[start] === null || cols[start] === null || (forms[1 - start] === null) !== (cols[1 - start] === null)) return null;
  if (cols[0] !== null && cols[1] !== null && clash(...cols)) return null;
  let moves = [], a = 0, pens = [0, 0], keep = [[3, 3], [3, 3]];
  const m = q.get('m') || '', num = x => parseInt(x, 36);
  if (v >= 3) {
    if (!/^([0-9a-m][0-9a-z]{6}){0,8}$/.test(m)) return null;
    moves = (m.match(/.{7}/g) || []).map(t => ({ p: num(t[0]), vx: num(t.slice(1, 4)) - 6000, vy: num(t.slice(4)) - 6000 }));
    const k = /^([1-5]{2}|xx)([1-5]{2}|xx)$/.exec(q.get('q') || '');
    if (!k || !/^\d{1,3}$/.test(q.get('x') || '0')) return null;
    keep = [k[1], k[2]].map(x => (x === 'xx' ? null : [...x].map(Number)));
    if (keep.some((x, t) => (x === null) !== (forms[t] === null))) return null;
    a = Number(q.get('x') || 0); pens = ints('j', '0.0');
    if (pens.length !== 2 || pens.includes(null) || (!moves.length && a)) return null;
    if (a < FULL && base.some(x => x >= WIN)) return null;
  } else {
    if (forms.includes(null)) keep = keep.map((x, t) => (forms[t] === null ? null : x));
    moves = m.split('_').filter(Boolean).map(t => {
      const [p, vx, vy] = t.split('.').map(Number);
      return { p, vx, vy };
    });
  }
  if (moves.length > [0, 1, 3, 8, 8, 8][v] || moves.length > n || (moves.length && forms.includes(null))) return null;
  if (!moves.length && n > 1) return null;
  if (moves.length && !validMove(moves[0], teamOf(moves[0].p))) return null;
  return derive({ i, n, names: cleanNames(q.get('a'), q.get('b')), start, forms, cols, tally, from, base, moves, v, a, pens, keep });
}

// La più recente tra due versioni della partita.
export const newer = (x, y) => (!x ? y : !y ? x : y.i > x.i || (y.i === x.i && y.n > x.n) ? y : x);
