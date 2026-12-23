import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, choose, advance, encode, decode, newer, record, clash, COLORS } from '../docs/state.js';
import { WIN, BALL, FORMATIONS, kickoff, radius, allowance } from '../docs/physics.js';

const link = g => new URLSearchParams(encode(g));
const fresh = (o = {}) => choose(newGame({ names: ['Anna', 'Bruno'], ...o }), 1, 1);
// Partita con la palla all'altezza y e tutti ai lati, pronta per un nuovo turno.
const at = (y, turn = 0) => {
  const g = fresh(), pos = kickoff(0).map((_, i) => (i === BALL ? [340, y] : [i < 11 ? 30 : 650, 150 + (i % 11) * 60]));
  return { ...g, pos, turn, left: allowance(turn, pos), ended: true };
};
const nudge = { p: 1, vx: 100, vy: 0 };

test('formazioni: nessuna sovrapposizione, tutti nella propria metà', () => {
  for (let a = 0; a < FORMATIONS.length; a++) for (let b = 0; b < FORMATIONS.length; b++) for (const t of [0, 1]) {
    const p = kickoff(t, [a, b]);
    assert.equal(p.length, 23);
    for (let i = 0; i < 23; i++) {
      if (i < 11) assert.ok(p[i][1] > 500 + radius(i)); else if (i < 22) assert.ok(p[i][1] < 500 - radius(i));
      for (let j = i + 1; j < 23; j++) assert.ok(Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) >= radius(i) + radius(j), `${a}/${b}: ${i}-${j}`);
    }
  }
});

test('sfida: sceglie chi sfida, poi l\'altro, poi batte chi ha sfidato', () => {
  for (const start of [0, 1]) {
    let g = newGame({ names: ['A', 'B'], start, form: 2, color: 3 });
    assert.ok(g.pick); assert.equal(g.turn, 1 - start);
    assert.deepEqual(decode(link(g)), g);
    g = choose(g, 4, 0);
    assert.equal(g.pick, false); assert.equal(g.turn, start); assert.equal(g.left, 3);
    assert.equal(g.forms[start], 2); assert.equal(g.cols[1 - start], 0);
    assert.deepEqual(decode(link(g)), g);
  }
});

test('3 colpi nella propria metà, 2 fino ai 3/4, 1 oltre, anche senza toccare la palla', () => {
  for (const [y, turn, shots] of [[700, 0, 3], [500, 0, 3], [400, 0, 2], [251, 0, 2], [250, 0, 1], [100, 0, 1], [300, 1, 3], [600, 1, 2], [800, 1, 1]]) {
    let g = at(y, turn);
    for (let k = shots; k > 0; k--) {
      assert.equal(g.left, k, `palla a ${y}`); assert.equal(g.turn, turn);
      g = advance(g, { ...nudge, p: 1 + 11 * turn, vx: turn ? -100 : 100 });
      assert.deepEqual(decode(link(g)), g);
    }
    assert.equal(g.turn, 1 - turn); assert.ok(g.ended); assert.equal(g.steps.length, shots);
  }
});

test('la palla che avanza riduce i colpi rimasti; tornare indietro non li aumenta', () => {
  const setup = (y, dy) => { const g = at(y); g.pos[9] = [340, y - Math.sign(dy) * 40]; return advance(g, { p: 9, vx: 0, vy: dy }); };
  const mid = setup(560, -2200);
  assert.ok(mid.pos[BALL][1] < 500 && mid.pos[BALL][1] > 250, `palla a ${mid.pos[BALL][1]}`);
  assert.equal(mid.left, 1); assert.equal(mid.turn, 0);
  const far = setup(560, -3300);
  assert.ok(far.pos[BALL][1] <= 250 && far.result === 'ok', `palla a ${far.pos[BALL][1]}`);
  assert.equal(far.turn, 1); assert.ok(far.ended);
  const back = setup(450, 2500);
  assert.ok(back.pos[BALL][1] > 500); assert.equal(back.left, 1);
});

test('il fallo chiude il turno e annulla solo quel colpo', () => {
  let g = at(700); g.pos[9] = [340, 600]; g.pos[20] = [340, 500];
  g = advance(g, nudge);
  const before = g.pos;
  g = advance(g, { p: 9, vx: 0, vy: -4000 });
  assert.equal(g.result, 'foul'); assert.equal(g.turn, 1); assert.deepEqual(g.pos, before);
});

test('una lunga serie di partite sopravvive al passaggio nei link', () => {
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let g = fresh({ names: ['Anna & Co', 'Bruno #1'] }), longest = 0;
  for (let k = 0; k < 1500; k++) {
    if (g.over) g = fresh({ i: g.i + 1, tally: record(g) });
    const a = rnd() * 6.283, v = 5900 * rnd() + 50;
    g = advance(g, { p: g.turn * 11 + Math.floor(rnd() * 11), vx: Math.round(Math.cos(a) * v), vy: Math.round(Math.sin(a) * v) });
    const s = link(g).toString();
    longest = Math.max(longest, s.length);
    assert.deepEqual(decode(new URLSearchParams(s)), g);
  }
  assert.ok(longest < 360, `link di ${longest} caratteri`);
});

test('link alterati o incompleti vengono rifiutati', () => {
  const g = advance(fresh(), { p: 9, vx: 0, vy: -3000 });
  const bad = (k, v) => { const q = link(g); q.set(k, v); return decode(q); };
  for (const [k, v] of [['f', 'abc'], ['f', 'z'.repeat(138)], ['m', '9.0.-9999'], ['m', '22.0.10'], ['m', ''.padEnd(3, '_') + 'x'],
    ['m', '1.10.0_12.10.0'], ['m', '1.10.0_1.10.0_1.10.0_1.10.0'], ['k', `${WIN}.0`], ['n', '-1'], ['o', '99.0'], ['e', '1.1'], ['e', '0.5'], ['y', '1.2'], ['z', '7']])
    assert.equal(bad(k, v), null, `${k}=${v}`);
  assert.equal(decode(new URLSearchParams('')), null);
});

test('una partita iniziata con le vecchie regole prosegue con le nuove', () => {
  const q = link(advance(fresh(), nudge));
  for (const k of ['r', 'o', 'e', 'z', 'y']) q.delete(k);
  const g = decode(q);
  assert.equal(g.turn, 1); assert.ok(g.ended); assert.deepEqual(g.cols, [0, 1]);
  assert.deepEqual(decode(link(g)), g);
  const next = advance(g, { p: 12, vx: 100, vy: 0 });
  assert.equal(next.turn, 1); assert.equal(next.left, 2); assert.deepEqual(decode(link(next)), next);
});

test('storico e colori', () => {
  assert.deepEqual(record({ over: true, score: [3, 1], tally: [1, 2, 5, 7] }), [2, 2, 8, 8]);
  assert.deepEqual(record({ over: false, score: [2, 1], tally: [1, 2, 5, 7] }), [1, 2, 5, 7]);
  assert.ok(clash(1, 1) && clash(5, 0) && clash(0, 5) && !clash(0, 1));
  for (let a = 0; a < COLORS.length; a++) assert.ok(COLORS.filter((_, b) => !clash(a, b)).length >= 4);
});

test('vince la versione più recente', () => {
  const a = fresh({ i: 5 }), b = advance(a, { p: 9, vx: 0, vy: -10 }), c = fresh({ i: 6 });
  assert.equal(newer(a, b), b); assert.equal(newer(b, a), b); assert.equal(newer(b, c), c); assert.equal(newer(null, a), a);
});
