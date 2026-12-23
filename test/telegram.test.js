import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeTelegram } from './fake.js';
import { newGame, choose, advance, encode } from '../docs/state.js';
import { startGame, publish, fetchGame, readLink, findGroups, call, enroll, newRoom, makeLink, WATCH } from '../docs/telegram.js';

const T = '123456:abcdefghijklmnopqrstuvwxyz';
let tg;
globalThis.location = { origin: 'https://esempio.github.io', pathname: '/gioco/' };
globalThis.fetch = async (url, o) => {
  const [, token, method] = /bot([^/]+)\/(\w+)$/.exec(url);
  assert.ok(o.body instanceof URLSearchParams);
  return { json: async () => tg.handle(token, method, Object.fromEntries(o.body)) };
};
// Riscrive il tabellone con un codice di sfida fisso, per link prevedibili nei test.
const rewrite = async (room, g) => { const m = tg.msgs.get(tg.pinned); m.entities[0].url = makeLink(room, g, WATCH); };
// Un colpo solo che chiude il turno: palla nell'ultima zona di chi gioca.
const end = (g, p, vx, vy) => {
  const pos = g.pos.map(x => [...x]); pos[22] = [30, g.turn ? 900 : 100];
  return advance({ ...g, pos }, { p, vx, vy });
};
const setup = async () => {
  tg = new FakeTelegram();
  const red = newRoom(T, '-100');
  let g = await startGame(red, { names: ['Anna', 'Bruno'], form: 0, color: 0 });
  red.j = ''; await rewrite(red, g);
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

const inbox = id => [...tg.priv.get(id).values()];
const play = m => (m.reply_markup?.inline_keyboard.flat() || []).filter(b => b.text.startsWith('⚽'));
const groupPlay = () => [...tg.msgs.values()].flatMap(play);

test('senza registrazione il pulsante di turno resta nel gruppo', async () => {
  const { red, g } = await setup();
  assert.deepEqual(groupPlay().map(b => b.text), ['⚽ Gioca: Anna']);
  assert.deepEqual(lastButtons().slice(1).map(b => b.url), ['https://t.me/prova_bot?start=s0_100', 'https://t.me/prova_bot?start=s1_100']);
  await publish(red, end(g, 2, 300, -500));
  assert.deepEqual(groupPlay().map(b => b.text), ['⚽ Gioca: Bruno']);
});

test('registrati: il pulsante arriva solo in privato a chi è di turno', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 's0_100'); tg.pressStart(22, 's1_100');
  await enroll(red, () => g);
  assert.equal(groupPlay().length, 0); assert.equal(play(inbox(11)[0]).length, 1);
  assert.match(inbox(22)[0].text, /Sei Bruno/);
  const g1 = end(g, 2, 300, -500);
  await publish(red, g1);
  assert.equal(inbox(11).flatMap(play).length, 0, 'pulsante di Anna rimosso');
  const link = readLink(play(inbox(22).at(-1))[0].url);
  assert.equal(link.room.s, 1); assert.deepEqual(await fetchGame(link.room, link.game), g1);
  await publish(link.room, end(g1, 13, 0, 500));
  assert.equal(inbox(22).flatMap(play).length, 0); assert.equal(inbox(11).flatMap(play).length, 1);
  assert.ok([...tg.msgs.values()].every(m => !m.reply_markup?.inline_keyboard.length), 'nel gruppo solo testo');
  assert.equal(readLink(tg.msgs.get(tg.pinned).entities[0].url).room.s, WATCH);
});

test('avversario registrato mentre tocca a me; poi blocca il bot', async () => {
  const { red, g } = await setup();
  tg.pressStart(22, 's1_100');
  const g1 = end(g, 2, 300, -500);
  await publish(red, g1);
  assert.equal(inbox(22).flatMap(play).length, 1); assert.equal(groupPlay().length, 0);
  tg.updates = []; tg.priv.delete(22);
  await publish(red, { ...end(g1, 13, 0, 500), turn: 1 });
  assert.deepEqual(groupPlay().map(b => b.text), ['⚽ Gioca: Bruno'], 'torna il pulsante nel gruppo');
});

test('una registrazione in ritardo non cancella un colpo più nuovo', async () => {
  const { red, g } = await setup();
  const blue = structuredClone(red); blue.s = 1;
  const g1 = end(g, 2, 300, -500);
  await publish(red, g1);
  tg.pressStart(22, 's1_100');
  await enroll(blue, () => g);
  assert.deepEqual(await fetchGame(newRoom(T, '-100'), null), g1);
});

test('una persona, una squadra; a partita finita gioca chi ha perso', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 's1_100'); tg.pressStart(11, 's0_100'); tg.pressStart(22, 's1_100'); tg.pressStart(33, 's0_999');
  const g1 = end(g, 2, 300, -500);
  await publish(red, g1);
  assert.deepEqual(red.u, [11, 22]);
  await publish(red, { ...g1, n: 9, score: [1, 3], over: true });
  assert.equal(inbox(11).flatMap(play).length, 1); assert.equal(inbox(22).flatMap(play).length, 0);
});

test('i link della versione precedente funzionano ancora', () => {
  const q = new URLSearchParams({ t: T, c: '-100', s: 1, h: 5, w: 6, ...encode(newGame({ names: ['A', 'B'] })) });
  const { room } = readLink('#' + q);
  assert.deepEqual([room.s, room.h, room.w, room.u, room.v], [1, 5, 6, [0, 0], [0, 0]]);
});

test('colpi intermedi: si aggiorna solo il tabellone, avviso a fine turno', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 's0_100'); tg.pressStart(22, 's1_100');
  await enroll(red, () => g);
  const texts = () => [...tg.msgs.values()].map(m => m.text), sent = () => tg.log.filter(m => m === 'sendMessage').length;
  const n = sent(), blue = structuredClone(red);
  let x = g;
  for (let k = 0; k < 2; k++) {
    x = advance(x, { p: 2, vx: 100, vy: 0 }); await publish(red, x);
    assert.equal(sent(), n); assert.deepEqual(await fetchGame(blue, g), x);
  }
  x = advance(x, { p: 2, vx: 100, vy: 0 }); await publish(red, x);
  assert.equal(sent(), n + 2); assert.match(texts().at(-1), /Anna ha fatto 3 colpi\. Tocca a Bruno!/);
  assert.equal(inbox(22).flatMap(play).length, 1); assert.equal(inbox(11).flatMap(play).length, 0);
});

test('nuova sfida nello stesso gruppo: storico e registrazioni restano solo con gli stessi nomi', async () => {
  const { red, g } = await setup();
  tg.pressStart(11, 's0_100'); tg.pressStart(22, 's1_100');
  await enroll(red, () => g);
  // Partita vinta 3-0 da Anna: terzo gol da distanza ravvicinata.
  const pos = g.pos.map(x => [...x]); pos[22] = [280, 60]; pos[9] = [280, 110]; pos[11] = [400, 30];
  const won = advance({ ...g, pos, score: [2, 0] }, { p: 9, vx: 0, vy: -5000 });
  assert.ok(won.over);
  await publish(red, won);
  assert.match([...tg.msgs.values()].at(-1).text, /Vittorie 1 – 0, gol 3 – 0/);
  assert.match(play(inbox(22).at(-1))[0].text, /Rivincita: Bruno/);
  const again = newRoom(T, '-100');
  const g2 = await startGame(again, { names: ['Anna', 'Bruno'], form: 1, color: 2 });
  assert.deepEqual(g2.tally, [1, 0, 3, 0]); assert.deepEqual(again.u, [11, 22]);
  assert.match(play(inbox(22).at(-1))[0].text, /Scegli la squadra: Bruno/);
  const other = newRoom(T, '-100');
  const g3 = await startGame(other, { names: ['Anna', 'Carla'] });
  assert.deepEqual(g3.tally, [0, 0, 0, 0]); assert.deepEqual(other.u, [0, 0], 'i vecchi Avvia non contano');
});

test('gruppi, token e link sbagliati', async () => {
  await setup();
  assert.deepEqual(await findGroups(T), [{ id: '-100', title: 'Sfida' }]);
  await assert.rejects(call(T + 'x', 'getMe'), e => e.code === 401);
  assert.equal(readLink('https://x.it/#t=ciao&c=-1'), null);
  assert.equal(readLink(''), null);
});
