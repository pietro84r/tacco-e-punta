import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, advance, encode, decode, newer } from '../docs/state.js';
import { WIN } from '../docs/physics.js';

const link = g => new URLSearchParams(encode(g));

test('una partita intera sopravvive al passaggio nei link', () => {
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let g = newGame('Anna & Co', 'Bruno #1'), longest = 0;
  for (let k = 0; k < 1500; k++) {
    if (g.over) g = newGame('A', 'B', g.i + 1);
    const a = rnd() * 6.283, v = 5900 * rnd() + 50;
    g = advance(g, { p: g.turn * 11 + Math.floor(rnd() * 11), vx: Math.round(Math.cos(a) * v), vy: Math.round(Math.sin(a) * v) });
    const s = link(g).toString();
    longest = Math.max(longest, s.length);
    assert.deepEqual(decode(new URLSearchParams(s)), g);
  }
  assert.ok(longest < 300, `link di ${longest} caratteri`);
});

test('link alterati o incompleti vengono rifiutati', () => {
  const g = advance(newGame('A', 'B'), { p: 9, vx: 0, vy: -3000 });
  const bad = (k, v) => { const q = link(g); q.set(k, v); return decode(q); };
  assert.equal(bad('f', 'abc'), null);
  assert.equal(bad('f', 'z'.repeat(138)), null);
  assert.equal(bad('m', '9.0.-9999'), null);
  assert.equal(bad('m', '22.0.10'), null);
  assert.equal(bad('m', ''), null);
  assert.equal(bad('k', `${WIN}.0`), null);
  assert.equal(bad('n', '-1'), null);
  assert.equal(decode(new URLSearchParams('')), null);
});

test('vince la versione più recente', () => {
  const a = newGame('A', 'B', 5), b = advance(a, { p: 9, vx: 0, vy: -10 }), c = newGame('A', 'B', 6);
  assert.equal(newer(a, b), b); assert.equal(newer(b, a), b); assert.equal(newer(b, c), c); assert.equal(newer(null, a), a);
});
