import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeTelegram } from './fake.js';
import { newGame, choose, advance, encode, SKIP } from '../docs/state.js';
import { startGame, publish, fetchGame, readLink, findGroups, call, newRoom, makeLink, hasPrivate, WATCH } from '../docs/telegram.js';

const T = '123456:abcdefghijklmnopqrstuvwxyz';
let tg;
globalThis.location = { origin: 'https://esempio.github.io', pathname: '/gioco/' };
globalThis.fetch = async (url, o) => {
  const [, token, method] = /bot([^/]+)\/(\w+)$/.exec(url);
  assert.ok(o.body instanceof URLSearchParams);
  return { json: async () => tg.handle(token, method, Object.fromEntries(o.body)) };
};
// Regole precedenti, un colpo solo che chiude il turno: palla nell'ultima zona di chi gioca.
const end = (g, p, vx, vy) => {
  const pos = g.pos.map(x => [...x]); pos[22] = [30, g.turn ? 900 : 100];
  return advance({ ...g, pos }, { p, vx, vy });
};
const setup = async (v = 2) => {
  tg = new FakeTelegram();
  const red = newRoom(T, '-100');
  let g = await startGame(red, { names: ['Anna', 'Bruno'], form: 0, color: 0, v });
  g = choose(g, 1, 1); await publish(red, g);
  return { red, g };
};
const lastButtons = () => [...tg.msgs.values()].at(-1).reply_markup.inline_keyboard.flat();
const blueLink = () => lastButtons()[0].url.replace('&s=0&', '&s=1&');

test('scambio di mosse: un tabellone fissato e un solo avviso', async () => {
  const { red, g } = await setup();
  const { room: blue, game } = readLink(blueLink());
  assert.equal(blue.s, 1); assert.deepEqual(await fetchGame(blue, game), g);
  const g1 = end(g, 2, 300, -500);
  await publish(red, g1);
  const b1 = await fetchGame(blue, game);
  assert.deepEqual(b1, g1);
  const g2 = end(b1, 13, 0, 500);
  await publish(blue, g2);
  assert.deepEqual(await fetchGame(red, g1), g2);
  assert.equal(tg.msgs.size, 2); assert.equal(tg.pinned, 1);
  assert.match([...tg.msgs.values()].at(-1).text, /Bruno/);
});

test('avviso arrivato ma tabellone no: il link porta comunque la mossa', async () => {
  const { red, g } = await setup();
  const g1 = end(g, 2, 0, -500);
  const real = tg.handle.bind(tg);
  tg.handle = (t, m, p) => (m === 'editMessageText' ? tg.err(400, 'chiusa') : real(t, m, p));
  await assert.rejects(publish(red, g1));
  tg.handle = real;
  const { room, game } = readLink(blueLink());
  assert.deepEqual(await fetchGame(room, game), g1);
});

test('tabellone cancellato, gruppo migrato, rete instabile', async () => {
  const { red, g } = await setup();
  tg.msgs.delete(tg.pinned);
  const g1 = end(g, 2, 0, -500);
  await publish(red, g1);
  assert.deepEqual(await fetchGame({ ...red }, null), g1);
  tg.movedTo = -200;
  tg.fail = 1; let retries = 0;
  const g2 = end(g1, 13, 0, 500);
  await publish(red, g2, () => retries++);
  assert.equal(red.c, '-200'); assert.equal(retries, 1);
  assert.deepEqual(await fetchGame({ ...red }, null), g2);
});

test('bot senza permessi: errore chiaro e si può riprovare', async () => {
  tg = new FakeTelegram(); tg.canPin = false;
  const room = newRoom(T, '-100'), g = { names: ['A', 'B'] };
  await assert.rejects(startGame(room, g), /rights/);
  assert.equal(tg.msgs.size, 0);
  tg.canPin = true;
  await startGame(room, g);
  assert.ok(tg.pinned);
});

const last = () => [...tg.msgs.values()].at(-1);
const groupButtons = () => [...tg.msgs.values()].flatMap(m => m.reply_markup?.inline_keyboard.flat() || []);

test('nel gruppo un solo pulsante, di chi deve giocare, e si legge subito a chi tocca', async () => {
  const { red, g } = await setup();
  const check = (name, s) => {
    const b = groupButtons();
    assert.equal(b.length, 1); assert.match(b[0].text, new RegExp(name)); assert.equal(readLink(b[0].url).room.s, s);
  };
  check('Anna: gioca', 0); assert.match(last().text, /^👉 TOCCA A 🔴 ANNA \(3 colpi\)/);
  const g1 = end(g, 2, 300, -500);
  await publish(red, g1); check('Bruno: gioca', 1); assert.match(last().text, /^👉 TOCCA A 🔵 BRUNO/);
  await publish(red, end(g1, 13, 0, 500)); check('Anna: gioca', 0);
  assert.equal(readLink(tg.msgs.get(tg.pinned).entities[0].url).room.s, WATCH);
  assert.ok(!tg.log.includes('getUpdates'));
});

test('partita con i pulsanti in privato: tutto torna nel gruppo e i privati spariscono', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 'x'); tg.pressStart(22, 'x');
  const m = await call(T, 'sendMessage', { chat_id: 11, text: 'vecchio' });
  const old = { ...red, u: [11, 22], v: [m.message_id, 0] };
  tg.msgs.get(tg.pinned).entities[0].url = makeLink(old, g, WATCH);
  const opened = newRoom(T, '-100');
  assert.deepEqual(await fetchGame(opened, null), g); assert.ok(hasPrivate(opened));
  await publish(opened, g, undefined, true);
  assert.equal(groupButtons().length, 1); assert.equal(tg.priv.get(11).size, 0); assert.ok(!hasPrivate(opened));
  const again = newRoom(T, '-100'); await fetchGame(again, null); assert.ok(!hasPrivate(again));
});

test('i link della versione precedente funzionano ancora', () => {
  const q = new URLSearchParams({ t: T, c: '-100', s: 1, h: 5, w: 6, ...encode(newGame({ names: ['A', 'B'] })) });
  const { room } = readLink('#' + q);
  assert.deepEqual([room.s, room.h, room.w, room.u, room.v], [1, 5, 6, [0, 0], [0, 0]]);
});

test('colpi intermedi: si aggiorna solo il tabellone, avviso a fine turno', async () => {
  const { red, g } = await setup();
  const sent = () => tg.log.filter(m => m === 'sendMessage').length, n = sent(), blue = structuredClone(red);
  let x = g;
  for (let k = 0; k < 2; k++) {
    x = advance(x, { p: 2, vx: 100, vy: 0 }); await publish(red, x);
    assert.equal(sent(), n); assert.deepEqual(await fetchGame(blue, g), x);
  }
  await publish(red, advance(x, { p: 2, vx: 100, vy: 0 }));
  assert.equal(sent(), n + 1); assert.match(last().text, /BRUNO[^]*Anna ha fatto 3 colpi/);
});

test('fine partita, rivincita e storico', async () => {
  const { red, g } = await setup();
  const pos = g.pos.map(x => [...x]); pos[22] = [280, 60]; pos[9] = [280, 110]; pos[11] = [400, 30];
  const won = advance({ ...g, pos, score: [2, 0] }, { p: 9, vx: 0, vy: -5000 });
  await publish(red, won);
  assert.match(last().text, /HA VINTO 🔴 ANNA[^]*Vittorie 1 – 0, gol 3 – 0/);
  assert.match(groupButtons()[0].text, /Nuova partita/); assert.equal(readLink(groupButtons()[0].url).room.s, WATCH);
  const g2 = await startGame(newRoom(T, '-100'), { names: ['Anna', 'Bruno'], form: 1, color: 2 });
  assert.deepEqual(g2.tally, [1, 0, 3, 0]); assert.match(groupButtons()[0].text, /Bruno: scegli la squadra/);
  const g3 = await startGame(newRoom(T, '-100'), { names: ['Anna', 'Carla'] });
  assert.deepEqual(g3.tally, [0, 0, 0, 0]);
});

test('gruppi, token e link sbagliati', async () => {
  await setup();
  assert.deepEqual(await findGroups(T), [{ id: '-100', title: 'Sfida' }]);
  await assert.rejects(call(T + 'x', 'getMe'), e => e.code === 401);
  assert.equal(readLink('https://x.it/#t=ciao&c=-1'), null);
  assert.equal(readLink(''), null);
});

test('regole nuove: un avviso per azione, con momento della partita e motivo', async () => {
  const { red, g } = await setup(3);
  assert.match(last().text, /^👉 TOCCA A 🔴 ANNA\n[^]*1° tempo · azione 1 di 5/);
  const sent = () => tg.log.filter(m => m === 'sendMessage').length, n = sent(), m = { p: 1, vx: 0, vy: 200 };
  let x = g;
  for (const move of [m, m, m]) { x = advance(x, move); await publish(red, x); }
  assert.equal(sent(), n); assert.equal(x.phase, 'guard');
  x = advance(x, SKIP); await publish(red, x);
  assert.equal(sent(), n + 1); assert.match(last().text, /^👉 TOCCA A 🔵 BRUNO[^]*Anna ha mancato la palla/);
  assert.deepEqual(await fetchGame({ ...red }, null), x);
  assert.ok(groupButtons()[0].url.length < 600, 'link corto');
  const pens = { ...x, act: 23, shoot: [2, 0], turn: 1, ended: true };
  let z = pens; for (let k = 0; k < 3; k++) z = advance(z, { p: 20, vx: 0, vy: 1 });
  await publish(red, z);
  assert.match(last().text, /HA VINTO 🔴 ANNA[^]*0 gol su 3[^]*tiri finali 2 – 0/); assert.match(groupButtons()[0].text, /Nuova partita/);
});
