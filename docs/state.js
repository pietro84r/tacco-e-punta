// La partita intera sta in un link: posizioni prima dell'ultimo colpo + il colpo.
// Posizioni attuali, punteggio e turno si ricalcolano, quindi non si possono falsificare a parte.
import { kickoff, play, validMove, teamOf, BALL, W, H, WIN } from './physics.js';

const cleanName = (s, d) => (String(s || '').trim() || d).slice(0, 20);

export function newGame(a, b, i = Date.now()) {
  return derive({ i, n: 0, names: [cleanName(a, 'Rossi'), cleanName(b, 'Blu')], from: kickoff(0), base: [0, 0], move: null });
}

export function advance(g, move) {
  return derive({ i: g.i, n: g.n + 1, names: g.names, from: g.pos, base: g.score, move: { p: move.p, vx: move.vx || 0, vy: move.vy || 0 } }); // || 0: niente "-0"
}

function derive(g) {
  const r = g.move
    ? play(g.from, g.move, g.base)
    : { pos: g.from, score: g.base, turn: 0, result: null };
  return { ...g, ...r, by: g.move ? teamOf(g.move.p) : -1, over: r.score.some(s => s >= WIN) };
}

// Coordinate in decimi, spostate di 20 unità (la palla può fermarsi sulla linea), 3 cifre in base 36.
const pack = v => Math.round((v + 20) * 10).toString(36).padStart(3, '0');

export function encode(g) {
  const o = { i: g.i.toString(36), n: g.n, a: g.names[0], b: g.names[1], f: g.from.flat().map(pack).join(''), k: g.base.join('.') };
  if (g.move) o.m = [g.move.p, g.move.vx, g.move.vy].join('.');
  return o;
}

export function decode(q) {              // q: URLSearchParams. null se il link non è valido
  const f = q.get('f') || '';
  if (!/^[0-9a-z]{138}$/.test(f)) return null;
  const v = f.match(/.{3}/g).map(x => (parseInt(x, 36) - 200) / 10);
  const from = Array.from({ length: BALL + 1 }, (_, j) => [v[2 * j], v[2 * j + 1]]);
  if (from.some(([x, y]) => x < 0 || x > W || y < -20 || y > H + 20)) return null;
  const i = parseInt(q.get('i'), 36), n = Number(q.get('n')), base = (q.get('k') || '').split('.').map(Number);
  if (!Number.isSafeInteger(i) || !Number.isInteger(n) || n < 0) return null;
  if (base.length !== 2 || base.some(s => !Number.isInteger(s) || s < 0 || s >= WIN)) return null;
  let move = null;
  if (n > 0) {
    const [p, vx, vy] = (q.get('m') || '').split('.').map(Number);
    move = { p, vx, vy };
    if (!validMove(move, teamOf(p))) return null;
  }
  return derive({ i, n, names: [cleanName(q.get('a'), 'Rossi'), cleanName(q.get('b'), 'Blu')], from, base, move });
}

// La più recente tra due versioni della partita.
export const newer = (x, y) => (!x ? y : !y ? x : y.i > x.i || (y.i === x.i && y.n > x.n) ? y : x);
