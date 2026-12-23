import test from 'node:test';
import assert from 'node:assert/strict';
import { kickoff, play, validMove, radius, BALL, W, H } from '../docs/physics.js';

const far = () => { // tutti in fila lontano dalla palla
  const p = kickoff(0);
  for (let i = 0; i < 11; i++) { p[i] = [30, 150 + i * 60]; p[i + 11] = [W - 30, 150 + i * 60]; }
  return p;
};

test('il calcio d\'inizio non ha sovrapposizioni ed è simmetrico', () => {
  for (const t of [0, 1]) {
    const p = kickoff(t);
    for (let i = 0; i < 23; i++) for (let j = i + 1; j < 23; j++)
      assert.ok(Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) >= radius(i) + radius(j), `${i}-${j}`);
  }
});

test('gol valido dalla zona di tiro, annullato da lontano', () => {
  const p = far();
  p[BALL] = [340, 250]; p[9] = [340, 300];
  let r = play(p, { p: 9, vx: 0, vy: -6000 }, [0, 0]);
  assert.equal(r.result, 'goal'); assert.deepEqual(r.score, [1, 0]); assert.equal(r.turn, 1);
  p[BALL] = [340, 400]; p[9] = [340, 450];
  r = play(p, { p: 9, vx: 0, vy: -6000 }, [0, 0]);
  assert.equal(r.result, 'far'); assert.deepEqual(r.pos, p); assert.deepEqual(r.score, [0, 0]);
});

test('autogol', () => {
  const p = far();
  p[BALL] = [340, 900]; p[9] = [340, 850];
  const r = play(p, { p: 9, vx: 0, vy: 6000 }, [0, 0]);
  assert.equal(r.result, 'own'); assert.deepEqual(r.score, [0, 1]); assert.equal(r.turn, 0);
});

test('fallo se tocchi l\'avversario prima della palla', () => {
  const p = far();
  p[9] = [340, 700]; p[20] = [340, 600];
  const r = play(p, { p: 9, vx: 0, vy: -5000 }, [0, 0]);
  assert.equal(r.result, 'foul'); assert.deepEqual(r.pos, p); assert.equal(r.turn, 1);
});

test('mosse non valide', () => {
  assert.ok(!validMove({ p: 12, vx: 1, vy: 1 }, 0));
  assert.ok(!validMove({ p: 1, vx: 6000, vy: 6000 }, 0));
  assert.ok(!validMove({ p: 1, vx: 0.5, vy: 1 }, 0));
  assert.ok(!validMove(null, 0));
  assert.ok(validMove({ p: 1, vx: 100, vy: -100 }, 0));
});

test('4000 colpi casuali: tutto resta in campo e si ferma', () => {
  let seed = 1; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let pos = kickoff(0), turn = 0, score = [0, 0], max = 0; const seen = {};
  for (let k = 0; k < 4000; k++) {
    const a = rnd() * 6.283, v = 5900 * rnd() + 50;
    const m = { p: turn * 11 + Math.floor(rnd() * 11), vx: Math.round(Math.cos(a) * v), vy: Math.round(Math.sin(a) * v) };
    const t0 = performance.now();
    const r = play(pos, m, score);
    if (k > 200) max = Math.max(max, performance.now() - t0);
    assert.deepEqual(play(pos, m, score), r);
    seen[r.result] = (seen[r.result] || 0) + 1;
    r.pos.forEach(([x, y], i) => assert.ok(x >= 5 && x <= W - 5 && y >= -11 && y <= H + 11, `corpo ${i}: ${x},${y}`));
    ({ pos, turn, score } = r);
  }
  console.log(seen, 'ms massimi per colpo', max.toFixed(1));
});
