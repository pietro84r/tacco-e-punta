import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeTelegram } from './fake.js';
import { newGame, advance, encode } from '../docs/state.js';
import { startGame, publish, fetchGame, readLink, findGroups, call, enroll, newRoom, WATCH } from '../docs/telegram.js';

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
  const red = newRoom(T, '-100'), g = newGame('Anna', 'Bruno');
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
  const room = newRoom(T, '-100'), g = newGame('A', 'B');
  await assert.rejects(startGame(room, g), /rights/);
  assert.equal(tg.msgs.size, 0);
  tg.canPin = true;
  await startGame(room, g);
  assert.ok(tg.pinned);
});

const inbox = id => [...tg.priv.get(id).values()];
const play = m => (m.reply_markup?.inline_keyboard.flat() || []).filter(b => b.text.startsWith('⚽'));
const groupPlay = () => [...tg.msgs.values()].flatMap(play);

test('senza registrazione il pulsante di turno resta nel gruppo', async () => {
  const { red, g } = await setup();
  assert.deepEqual(groupPlay().map(b => b.text), ['⚽ Gioca: Anna']);
  assert.deepEqual(lastButtons().slice(1).map(b => b.url), ['https://t.me/prova_bot?start=s0_100', 'https://t.me/prova_bot?start=s1_100']);
  await publish(red, advance(g, { p: 9, vx: 300, vy: -3000 }));
  assert.deepEqual(groupPlay().map(b => b.text), ['⚽ Gioca: Bruno']);
});

test('registrati: il pulsante arriva solo in privato a chi è di turno', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 's0_100'); tg.pressStart(22, 's1_100');
  await enroll(red, () => g);
  assert.equal(groupPlay().length, 0); assert.equal(play(inbox(11)[0]).length, 1);
  assert.match(inbox(22)[0].text, /Giochi con i Blu/);
  const g1 = advance(g, { p: 9, vx: 300, vy: -3000 });
  await publish(red, g1);
  assert.equal(inbox(11).flatMap(play).length, 0, 'pulsante di Anna rimosso');
  const link = readLink(play(inbox(22).at(-1))[0].url);
  assert.equal(link.room.s, 1); assert.deepEqual(await fetchGame(link.room, link.game), g1);
  await publish(link.room, advance(g1, { p: 20, vx: 0, vy: 3000 }));
  assert.equal(inbox(22).flatMap(play).length, 0); assert.equal(inbox(11).flatMap(play).length, 1);
  assert.ok([...tg.msgs.values()].every(m => !m.reply_markup?.inline_keyboard.length), 'nel gruppo solo testo');
  assert.equal(readLink(tg.msgs.get(tg.pinned).entities[0].url).room.s, WATCH);
});

test('avversario registrato mentre tocca a me; poi blocca il bot', async () => {
  const { red, g } = await setup();
  tg.pressStart(22, 's1_100');
  const g1 = advance(g, { p: 9, vx: 300, vy: -3000 });
  await publish(red, g1);
  assert.equal(inbox(22).flatMap(play).length, 1); assert.equal(groupPlay().length, 0);
  tg.updates = []; tg.priv.delete(22);
  await publish(red, { ...advance(g1, { p: 20, vx: 0, vy: 3000 }), turn: 1 });
  assert.deepEqual(groupPlay().map(b => b.text), ['⚽ Gioca: Bruno'], 'torna il pulsante nel gruppo');
});

test('una registrazione in ritardo non cancella un colpo più nuovo', async () => {
  const { red, g } = await setup();
  const blue = structuredClone(red); blue.s = 1;
  const g1 = advance(g, { p: 9, vx: 300, vy: -3000 });
  await publish(red, g1);
  tg.pressStart(22, 's1_100');
  await enroll(blue, () => g);
  assert.deepEqual(await fetchGame(newRoom(T, '-100'), null), g1);
});

test('una persona, una squadra; a partita finita gioca chi ha perso', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 's1_100'); tg.pressStart(11, 's0_100'); tg.pressStart(22, 's1_100'); tg.pressStart(33, 's0_999');
  const g1 = advance(g, { p: 9, vx: 300, vy: -3000 });
  await publish(red, g1);
  assert.deepEqual(red.u, [11, 22]);
  await publish(red, { ...g1, n: 9, score: [1, 3], over: true });
  assert.equal(inbox(11).flatMap(play).length, 1); assert.equal(inbox(22).flatMap(play).length, 0);
});

test('i link della versione precedente funzionano ancora', () => {
  const q = new URLSearchParams({ t: T, c: '-100', s: 1, h: 5, w: 6, ...encode(newGame('A', 'B')) });
  const { room } = readLink('#' + q);
  assert.deepEqual([room.s, room.h, room.w, room.u, room.v], [1, 5, 6, [0, 0], [0, 0]]);
});

test('gruppi, token e link sbagliati', async () => {
  await setup();
  assert.deepEqual(await findGroups(T), [{ id: '-100', title: 'Sfida' }]);
  await assert.rejects(call(T + 'x', 'getMe'), e => e.code === 401);
  assert.equal(readLink('https://x.it/#t=ciao&c=-1'), null);
  assert.equal(readLink(''), null);
});
