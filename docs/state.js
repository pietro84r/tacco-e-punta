// La partita intera sta in un link: posizioni a inizio turno + i colpi del turno (da 1 a 3).
// Posizioni attuali, punteggio, turno e colpi rimasti si ricalcolano, quindi non si possono falsificare a parte.
import { kickoff, play, validMove, teamOf, allowance, FORMATIONS, BALL, W, H, WIN } from './physics.js';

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
export function newGame({ names, start = 0, form = 0, color = 0, tally = [0, 0, 0, 0], i = Date.now() }) {
  return derive({
    i, n: 0, names: cleanNames(...names), start, forms: pairOf(start, form, null), cols: pairOf(start, color, null),
    tally, base: [0, 0], moves: [],
  });
}

export function choose(g, form, color) {
  const set = (pair, v) => pairOf(g.start, pair[g.start], v);
  return derive({ ...core(g), n: g.n + 1, forms: set(g.forms, form), cols: set(g.cols, color) });
}

export function advance(g, { p, vx, vy }) {
  const move = { p, vx: vx || 0, vy: vy || 0 }; // || 0: niente "-0"
  return derive({
    ...core(g), n: g.n + 1, old: false,
    ...(g.ended ? { from: g.pos, base: g.score, moves: [move] } : { moves: [...g.moves, move] }),
  });
}

const core = ({ i, n, names, start, forms, cols, tally, from, base, moves, old }) =>
  ({ i, n, names, start, forms, cols, tally, from, base, moves, old });

// Ricava tutto il resto. null se la sequenza di colpi non rispetta le regole.
function derive(c) {
  c = { ...c, old: !!c.old };
  if (!c.moves.length) {
    const pick = c.forms.includes(null), from = kickoff(c.start, c.forms), turn = pick ? 1 - c.start : c.start;
    return { ...c, from, pick, pos: from, score: c.base, turn, left: pick ? 0 : allowance(turn, from), ended: true, steps: [], result: null, by: -1, over: false };
  }
  const by = teamOf(c.moves[0].p), steps = [];
  let pos = c.from, score = c.base, turn = by, left = allowance(by, pos), ended = false, result = null;
  for (const move of c.moves) {
    if (ended || !validMove(move, by)) return null;
    const r = play(pos, move, score, c.forms, c.old ? 300 : undefined);
    steps.push({ from: pos, move, result: r.result });
    ({ pos, score, result } = r);
    if (result === 'ok' && !c.old) {
      left = Math.min(left - 1, allowance(by, pos) - steps.length);
      ended = left <= 0;
      turn = ended ? r.turn : by;
    } else { ended = true; turn = r.turn; }
  }
  if (ended) left = allowance(turn, pos);
  return { ...c, pick: false, pos, score, turn, left, ended, steps, result, by, over: score.some(s => s >= WIN) };
}

// Storico tra i due: [vittorie 1, vittorie 2, gol 1, gol 2], compresa la partita appena finita.
export function record(g) {
  if (!g.over) return g.tally;
  const [a, b] = g.score, t = g.tally;
  return [t[0] + (a > b), t[1] + (b > a), t[2] + a, t[3] + b];
}

// Coordinate in decimi, spostate di 20 unità (la palla può fermarsi sulla linea), 3 cifre in base 36.
const pack = v => Math.round((v + 20) * 10).toString(36).padStart(3, '0');

export function encode(g) {
  const o = {
    i: g.i.toString(36), n: g.n, a: g.names[0], b: g.names[1], f: g.from.flat().map(pack).join(''), k: g.base.join('.'),
    o: g.forms.map(x => x ?? 'x').join('.'), e: g.cols.map(x => x ?? 'x').join('.'), z: g.start, y: g.tally.join('.'),
  };
  if (g.moves.length) o.m = g.moves.map(m => [m.p, m.vx, m.vy].join('.')).join('_');
  if (!g.old) o.r = 2;                   // versione delle regole
  return o;
}

export function decode(q) {              // q: URLSearchParams. null se il link non è valido
  const ints = (k, d) => (q.get(k) ?? d).split('.').map(x => (/^\d{1,6}$/.test(x) ? Number(x) : null));
  const f = q.get('f') || '';
  if (!/^[0-9a-z]{138}$/.test(f)) return null;
  const v = f.match(/.{3}/g).map(x => (parseInt(x, 36) - 200) / 10);
  const from = Array.from({ length: BALL + 1 }, (_, j) => [v[2 * j], v[2 * j + 1]]);
  if (from.some(([x, y]) => x < 0 || x > W || y < -20 || y > H + 20)) return null;
  const i = parseInt(q.get('i'), 36), n = Number(q.get('n')), base = ints('k', ''), start = Number(q.get('z') || 0);
  if (!Number.isSafeInteger(i) || !Number.isInteger(n) || n < 0 || (start !== 0 && start !== 1)) return null;
  if (base.length !== 2 || base.some(s => s === null || s >= WIN)) return null;
  const forms = ints('o', '0.0'), cols = ints('e', '0.1'), tally = ints('y', '0.0.0.0');
  if (forms.length !== 2 || cols.length !== 2 || tally.length !== 4 || tally.includes(null)) return null;
  if (forms.some(x => x !== null && !FORMATIONS[x]) || cols.some(x => x !== null && !COLORS[x])) return null;
  if (forms[start] === null || cols[start] === null || (forms[1 - start] === null) !== (cols[1 - start] === null)) return null;
  if (cols[0] !== null && cols[1] !== null && clash(...cols)) return null;
  const moves = (q.get('m') || '').split('_').filter(Boolean).map(t => {
    const [p, vx, vy] = t.split('.').map(Number);
    return { p, vx, vy };
  });
  const old = q.get('r') !== '2';        // partite iniziate con un colpo a testa
  if (moves.length > (old ? 1 : 3) || moves.length > n || (moves.length && forms.includes(null))) return null;
  if (!moves.length && n > 1) return null;
  if (moves.length && !validMove(moves[0], teamOf(moves[0].p))) return null;
  return derive({ i, n, names: cleanNames(q.get('a'), q.get('b')), start, forms, cols, tally, from, base, moves, old });
}

// La più recente tra due versioni della partita.
export const newer = (x, y) => (!x ? y : !y ? x : y.i > x.i || (y.i === x.i && y.n > x.n) ? y : x);
