import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, choose, advance, encode, decode, newer, record, clash, COLORS, canMove, canScore, momentText, SKIP } from '../docs/state.js';
import { WIN, BALL, FORMATIONS, kickoff, radius, allowance, play3, penalty, W, H } from '../docs/physics.js';

const link = g => new URLSearchParams(encode(g));
const fresh = (o = {}) => choose(newGame({ names: ['Anna', 'Bruno'], v: 2, ...o }), 1, 1); // regole precedenti
const fresh3 = (o = {}) => fresh({ v: 5, ...o });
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
    g = choose(g, 4, 0, [5, 1]);
    assert.equal(g.pick, false); assert.equal(g.turn, start); assert.equal(g.left, 6); assert.deepEqual(g.keep[1 - start], [5, 1]);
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
  assert.deepEqual(record({ over: true, winner: 0, score: [3, 1], tally: [1, 2, 5, 7] }), [2, 2, 8, 8]);
  assert.deepEqual(record({ over: false, score: [2, 1], tally: [1, 2, 5, 7] }), [1, 2, 5, 7]);
  assert.ok(clash(1, 1) && clash(5, 0) && clash(0, 5) && !clash(0, 1));
  for (let a = 0; a < COLORS.length; a++) assert.ok(COLORS.filter((_, b) => !clash(a, b)).length >= 4);
});

test('vince la versione più recente', () => {
  const a = fresh({ i: 5 }), b = advance(a, { p: 9, vx: 0, vy: -10 }), c = fresh({ i: 6 });
  assert.equal(newer(a, b), b); assert.equal(newer(b, a), b); assert.equal(newer(b, c), c); assert.equal(newer(null, a), a);
});

// ---------- regole ad azioni ----------
// Azione numero a con la palla in (x, y) e tutti ai lati, viste dalla squadra 0.
const act = (a, x, y, score = [0, 0], shoot = [0, 0]) => {
  const g = fresh3(), turn = a % 2, pos = kickoff(0).map((p, i) => (i % 11 === 0 ? p : [i < 11 ? 30 : 650, 150 + (i % 11) * 60]));
  pos[BALL] = [x, y];
  return { ...g, pos, score, act: a, shoot, turn, ended: true };
};
const put = (g, o) => { const pos = g.pos.map(p => [...p]); for (const k in o) pos[k] = o[k]; return { ...g, pos }; };
const hit = (g, p, power) => { // colpo di p dritto verso la palla
  const [x, y] = g.pos[p], [bx, by] = g.pos[BALL], d = Math.hypot(bx - x, by - y);
  return advance(g, { p, vx: Math.round((bx - x) / d * power), vy: Math.round((by - y) / d * power) });
};
const same = g => { assert.deepEqual(decode(link(g)), g); return g; };

test('si continua finché si tiene la palla, massimo 3 volte di fila con la stessa pedina', () => {
  let g = put(act(0, 340, 850), { 9: [340, 885] });
  for (let k = 1; k <= 3; k++) { g = same(hit(g, 9, 350 + 1000 * Math.sqrt(0.06 * Math.hypot(g.pos[9][0] - g.pos[BALL][0], g.pos[9][1] - g.pos[BALL][1])))); assert.equal(g.last, 'ok'); assert.equal(g.turn, 0); assert.equal(g.left, 6 - k); }
  assert.equal(g.tired, 9); assert.ok(!canMove(g, 9) && canMove(g, 8) && !canMove(g, 0) && !canMove(g, 20));
  assert.equal(decode((() => { const q = link(g); q.set('m', q.get('m') + q.get('m').slice(0, 7)); return q; })()), null);
});

test('prima palla mancata: mossa libera; seconda: azione finita e due mosse difensive', () => {
  let g = same(advance(act(0, 340, 500), { p: 1, vx: 300, vy: 0 }));
  assert.equal(g.last, 'free'); assert.equal(g.free, 0); assert.equal(g.turn, 0);
  g = same(advance(g, { p: 1, vx: 300, vy: 0 }));
  assert.equal(g.result, 'miss'); assert.equal(g.phase, 'guard'); assert.equal(g.left, 2); assert.equal(g.turn, 0); assert.ok(!g.ended);
  const one = same(advance(g, { p: 2, vx: 300, vy: 0 }));
  assert.equal(one.last, 'guard'); assert.equal(one.left, 1);
  const two = same(advance(one, { p: 2, vx: 300, vy: 0 }));
  assert.ok(two.ended); assert.equal(two.turn, 1); assert.equal(two.act, 1); assert.equal(two.left, 6);
  const skip = same(advance(g, SKIP));
  assert.ok(skip.ended); assert.equal(skip.turn, 1); assert.deepEqual(skip.pos, g.pos);
  assert.equal(same(advance(two, { p: 12, vx: -300, vy: 0 })).by, 1);
});

test('regole 3 (azione già iniziata): palla su avversario fermo persa; difesa che tocca qualcosa: annullata', () => {
  const start = put(act(0, 340, 600), { 9: [340, 640], 15: [340, 520] });
  const now = same(hit(start, 9, 2500));  // regole attuali: si continua
  assert.equal(now.last, 'ok'); assert.equal(now.phase, 'attack'); assert.equal(now.left, 5); assert.equal(now.v, 5);
  const q = link(now); q.set('r', '3');
  let g = decode(q);
  assert.equal(same(advance(advance(g, SKIP), { p: 12, vx: 0, vy: 200 })).v, 5); // l'azione dopo usa le regole nuove
  assert.equal(g.result, 'lost'); assert.equal(g.phase, 'guard');
  const before = g.pos;
  g = same(hit(g, 9, 3000));
  assert.equal(g.last, 'void'); assert.equal(g.v, 3); assert.deepEqual(g.pos, before); assert.equal(g.left, 1);
});

test('fallo, tiro da lontano, area vietata', () => {
  let g = same(advance(put(act(0, 30, 500), { 9: [340, 700], 15: [340, 600] }), { p: 9, vx: 0, vy: -4000 }));
  assert.equal(g.result, 'foul'); assert.equal(g.phase, 'guard');
  g = same(hit(put(act(0, 260, 450), { 9: [260, 500] }), 9, 6000));
  assert.equal(g.result, 'far'); assert.deepEqual(g.score, [0, 0]);
  g = same(advance(put(act(0, 340, 300), { 5: [250, 860] }), { p: 5, vx: 0, vy: 2500 }));
  assert.equal(g.last, 'area'); assert.deepEqual(g.pos[5], [250, 860]); assert.equal(g.free, 0);
});

test('6 colpi al massimo per azione', () => {
  // 1 libera + 3 tocchi + 2 tocchi di un'altra pedina
  let h = put(act(0, 340, 900), { 9: [340, 932], 8: [372, 700] });
  h = advance(h, { p: 1, vx: 200, vy: 0 });
  for (let k = 0; k < 3; k++) h = hit(h, 9, 1500);
  while (!h.ended && h.phase === 'attack') h = hit(h, h.tired === 8 ? 9 : 8, 1500);
  assert.ok(['limit', 'miss', 'lost'].includes(h.result)); assert.ok(h.steps.length <= 6); same(h);
});

test('gol, tempi, supplementare, tiri finali', () => {
  const goal = (a, score, shoot) => hit(put(act(a, 260, a % 2 ? H - 150 : 150, score, shoot), { [a % 2 * 11 + 9]: [262, a % 2 ? H - 200 : 200] }), a % 2 * 11 + 9, 5900);
  let g = same(goal(0, [0, 0]));
  assert.equal(g.result, 'goal'); assert.ok(g.ended); assert.deepEqual(g.pos, kickoff(1, g.forms)); assert.deepEqual(g.score, [1, 0]);
  g = same(goal(4, [2, 0])); assert.ok(g.over); assert.equal(g.winner, 0); assert.equal(momentText(g), 'PARTITA FINITA');
  const miss = (a, score) => { const p = a % 2 * 11 + 1, m = { p, vx: 0, vy: 200 }; return advance(advance(act(a, 340, 500, score), m), m); };
  g = same(miss(9, [1, 0])); assert.ok(g.ended && !g.over); assert.deepEqual(g.pos, kickoff(0, g.forms)); assert.equal(momentText(g), '2° TEMPO · AZIONE 1/5');
  g = same(miss(19, [1, 0])); assert.equal(g.winner, 0); assert.ok(g.over);
  g = same(miss(19, [2, 2])); assert.ok(!g.over); assert.equal(momentText(g), 'SUPPLEMENTARI');
  g = same(goal(20, [2, 2])); assert.ok(!g.over); assert.deepEqual(g.score, [3, 2]);
  g = same(miss(21, [3, 2])); assert.equal(g.winner, 0);
  g = same(miss(21, [1, 1])); assert.equal(g.phase, 'pen'); assert.equal(g.left, 3); assert.deepEqual(g.pos, penalty(0, 0, 0)); assert.ok(canMove(g, 9) && !canMove(g, 8));
  let k = g; for (let n = 0; n < 3; n++) k = same(advance(k, { p: 9, vx: 0, vy: -5900 }));
  assert.ok(k.ended); assert.equal(k.turn, 1); assert.equal(k.act, 23); assert.equal(k.steps.length, 3);
  assert.ok(k.shoot[0] < 3, 'il tiro centrale viene parato');
  const ahead = { ...k, shoot: [1, 0] };
  let z = ahead; for (let n = 0; n < 3; n++) z = same(advance(z, { p: 20, vx: 0, vy: 1 }));
  assert.ok(z.over); assert.equal(z.winner, 0); assert.deepEqual(record(z).slice(0, 2), [1, 0]);
  z = { ...k, shoot: [0, 0] }; for (let n = 0; n < 3; n++) z = same(advance(z, { p: 20, vx: 0, vy: 1 }));
  assert.ok(!z.over); assert.equal(z.act, 24); assert.equal(z.turn, 0);
});

test('portiere: centro parato, angolo no, più capacità = più parate, sempre lo stesso esito', () => {
  const shot = (tx, skill, f = 1) => {
    const pos = penalty(0, 0, 0), [bx, by] = pos[BALL], d = Math.hypot(tx - bx, by);
    pos[9] = [bx - (tx - bx) / d * 50, by + by / d * 50];
    return play3(pos, { p: 9, vx: Math.round((tx - bx) / d * 5990 * f), vy: Math.round(-by / d * 5990 * f) }, { keep: [skill, skill], mode: 'pen' }).result;
  };
  for (const s of [1, 3, 5]) { assert.equal(shot(340, [s, s]), 'out'); assert.equal(shot(256, [s, s]), 'in'); }
  const goals = s => { let n = 0; for (let x = 250; x <= 430; x += 3) for (const f of [0.6, 0.8, 1]) n += shot(x, [s, s], f) === 'in'; return n; };
  const all = [1, 2, 3, 4, 5].map(goals);
  console.log('gol per capacità', all);
  for (let k = 1; k < 5; k++) assert.ok(all[k] <= all[k - 1]);
  assert.ok(all[4] > 0.35 * all[0]);
});

test('partite casuali: finiscono sempre, i link restano corti e fedeli', () => {
  let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let longest = 0, turns = [], pens = 0; const seen = {};
  for (let m = 0; m < 12; m++) {
    let g = fresh3({ names: ['Anna & Co', 'Bruno #1'], start: m % 2 }), n = 0;
    while (!g.over) {
      const legal = Array.from({ length: 22 }, (_, i) => i).filter(i => canMove(g, i));
      if (g.phase === 'guard' && rnd() < 0.3) g = advance(g, SKIP);
      else {
        const [bx, by] = g.pos[BALL], p = legal.sort((i, j) => Math.hypot(g.pos[i][0] - bx, g.pos[i][1] - by) - Math.hypot(g.pos[j][0] - bx, g.pos[j][1] - by))[Math.floor(rnd() * Math.min(3, legal.length))];
        const a = Math.atan2(by - g.pos[p][1], bx - g.pos[p][0]) + (rnd() - 0.5) * 0.5, v = 800 + 5100 * rnd();
        g = advance(g, { p, vx: Math.round(Math.cos(a) * v), vy: Math.round(Math.sin(a) * v) });
      }
      assert.ok(g); seen[g.last] = (seen[g.last] || 0) + 1;
      const s = link(g).toString(); longest = Math.max(longest, s.length);
      assert.deepEqual(decode(new URLSearchParams(s)), g);
      if (g.ended) n++;
      assert.ok(n < 200);
      for (let i = 0; i < 23; i++) for (let j = i + 1; j < 23; j++) assert.ok(Math.hypot(g.pos[i][0] - g.pos[j][0], g.pos[i][1] - g.pos[j][1]) > radius(i) + radius(j) - 3, `sovrapposti ${i}-${j}`);
      g.pos.forEach(([x, y]) => assert.ok(x > 0 && x < W && y > -12 && y < H + 12));
    }
    turns.push(n); if (g.act > 22) pens++;
  }
  console.log('azioni per partita', Math.min(...turns), '-', Math.max(...turns), 'ai tiri finali', pens, 'link', longest, seen);
  assert.ok(longest < 400);
});

test('se la palla si muove per un mio colpo, il colpo non è mai "mancato"', () => {
  let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let pos = kickoff(0), missed = 0;
  for (let k = 0; k < 6000; k++) {
    if (k % 60 === 0) pos = kickoff(k % 2);
    const t = k % 2, [bx, by] = pos[BALL], dist = i => Math.hypot(pos[i][0] - bx, pos[i][1] - by);
    const p = Array.from({ length: 10 }, (_, i) => t * 11 + i + 1).sort((a, b) => dist(a) - dist(b))[k % 3];
    const a = Math.atan2(by - pos[p][1], bx - pos[p][0]) + (rnd() - 0.5) * (k % 4 < 2 ? 0.5 : 3), v = 300 + 5000 * rnd();
    const r = play3(pos, { p, vx: Math.round(Math.cos(a) * v), vy: Math.round(Math.sin(a) * v) }, { keep: [[3, 3], [3, 3]], mode: 'play', free: true });
    if (r.result === 'miss') { missed++; assert.ok(Math.hypot(r.pos[BALL][0] - bx, r.pos[BALL][1] - by) < 0.08, `colpo ${k}`); }
    assert.notEqual(r.result, 'lost');
    pos = r.pos;
  }
  assert.ok(missed > 100);
});

test('zona tiro: conta la palla, tutta dentro; la pedina può partire da lontano', () => {
  for (const [t, y, ok] of [[0, 239, true], [0, 241, false], [0, 260, false], [1, 761, true], [1, 759, false]]) {
    const p = t * 11 + 9, far = t ? y - 300 : y + 300;          // pedina a 300 unità dalla palla
    const g = put(act(t, 262, y), { [p]: [262, far] });
    assert.equal(canScore(g), ok, `palla a ${y}`);
    const r = same(hit(g, p, 5990));
    assert.equal(r.result, ok ? 'goal' : 'far', `palla a ${y}`);
    if (!ok) { assert.deepEqual(r.score, [0, 0]); assert.deepEqual(r.pos, g.pos); }
  }
  // un gol già segnato con le regole 4 resta valido
  const line = hit(put(act(0, 262, 245), { 9: [262, 300] }), 9, 5990), q = link(line);
  assert.equal(line.result, 'far'); q.set('r', '4'); assert.equal(decode(q).result, 'goal');
});
