import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeTelegram } from './fake.js';
import { newGame, advance } from '../docs/state.js';
import { startGame, publish, fetchGame, readLink, findGroups, call } from '../docs/telegram.js';

const T = '123456:abcdefghijklmnopqrstuvwxyz';
let tg;
globalThis.location = { origin: 'https://esempio.github.io', pathname: '/gioco/' };
globalThis.fetch = async (url, o) => {
  const [, token, method] = /bot([^/]+)\/(\w+)$/.exec(url);
  assert.ok(o.body instanceof URLSearchParams);
  return { json: async () => tg.handle(token, method, Object.fromEntries(o.body)) };
};
const setup = async () => {
  tg = new FakeTelegram();
  const red = { t: T, c: '-100', s: 0, h: 0, w: 0 }, g = newGame('Anna', 'Bruno');
  await startGame(red, g);
  return { red, g };
};
const lastButtons = () => [...tg.msgs.values()].at(-1).reply_markup.inline_keyboard.flat();
const blueLink = () => lastButtons()[0].url.replace('&s=0&', '&s=1&');

test('scambio di mosse: un tabellone fissato e un solo avviso', async () => {
  const { red, g } = await setup();
  const { room: blue, game } = readLink(blueLink());
  assert.equal(blue.s, 1); assert.deepEqual(await fetchGame(blue, game), g);
  const g1 = advance(g, { p: 9, vx: 300, vy: -3000 });
  await publish(red, g1);
  const b1 = await fetchGame(blue, game);
  assert.deepEqual(b1, g1);
  const g2 = advance(b1, { p: 20, vx: 0, vy: 3000 });
  await publish(blue, g2);
  assert.deepEqual(await fetchGame(red, g1), g2);
  assert.equal(tg.msgs.size, 2); assert.equal(tg.pinned, 1);
  assert.match([...tg.msgs.values()].at(-1).text, /Bruno/);
});

test('avviso arrivato ma tabellone no: il link porta comunque la mossa', async () => {
  const { red, g } = await setup();
  const g1 = advance(g, { p: 9, vx: 0, vy: -3000 });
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
  const g1 = advance(g, { p: 9, vx: 0, vy: -3000 });
  await publish(red, g1);
  assert.deepEqual(await fetchGame({ ...red }, null), g1);
  tg.movedTo = -200;
  tg.fail = 1; let retries = 0;
  const g2 = advance(g1, { p: 20, vx: 0, vy: 3000 });
  await publish(red, g2, () => retries++);
  assert.equal(red.c, '-200'); assert.equal(retries, 1);
  assert.deepEqual(await fetchGame({ ...red }, null), g2);
});

test('bot senza permessi: errore chiaro e si può riprovare', async () => {
  tg = new FakeTelegram(); tg.canPin = false;
  const room = { t: T, c: '-100', s: 0, h: 0, w: 0 }, g = newGame('A', 'B');
  await assert.rejects(startGame(room, g), /rights/);
  assert.equal(tg.msgs.size, 0);
  tg.canPin = true;
  await startGame(room, g);
  assert.ok(tg.pinned);
});

test('un solo pulsante: chi è di turno, a fine partita chi ha perso', async () => {
  const { red, g } = await setup();
  const check = (name, s) => {
    for (const m of tg.msgs.values()) {
      const b = m.reply_markup.inline_keyboard.flat();
      assert.equal(b.length, 1); assert.ok(b[0].text.endsWith(name)); assert.equal(readLink(b[0].url).room.s, s);
    }
  };
  check('Anna', 0);
  const g1 = advance(g, { p: 9, vx: 300, vy: -3000 });
  await publish(red, g1); check('Bruno', 1);
  await publish(red, advance(g1, { p: 20, vx: 0, vy: 3000 })); check('Anna', 0);
  await publish(red, { ...g1, n: 9, score: [3, 1], over: true, turn: 0 }); check('Bruno', 1);
  await publish(red, { ...g1, n: 10, score: [1, 3], over: true, turn: 1 }); check('Anna', 0);
});

test('gruppi, token e link sbagliati', async () => {
  await setup();
  assert.deepEqual(await findGroups(T), [{ id: '-100', title: 'Sfida' }]);
  await assert.rejects(call(T + 'x', 'getMe'), e => e.code === 401);
  assert.equal(readLink('https://x.it/#t=ciao&c=-1'), null);
  assert.equal(readLink(''), null);
});
