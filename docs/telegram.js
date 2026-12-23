// Il gruppo Telegram fa da server. Il messaggio fissato ("tabellone") contiene la partita.
// A ogni colpo il bot aggiorna il tabellone; a fine turno scrive il resoconto nel gruppo
// e manda in privato il pulsante per giocare a chi è di turno.
import { encode, decode, newer, newGame, record, COLORS } from './state.js';

const API = 'https://api.telegram.org';
const wait = ms => new Promise(r => setTimeout(r, ms));

// Parametri semplici (non JSON): il browser non deve chiedere permessi preliminari a Telegram.
export async function call(token, method, params = {}) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  const r = await fetch(`${API}/bot${token}/${method}`, { method: 'POST', body, keepalive: true });
  const j = await r.json();
  if (j.ok) return j.result;
  throw Object.assign(new Error(j.description || 'Errore di Telegram'), {
    api: true, code: j.error_code, migrate: j.parameters?.migrate_to_chat_id, retry: j.parameters?.retry_after,
  });
}

// Quando un gruppo diventa "supergruppo" cambia numero: Telegram comunica quello nuovo.
async function inGroup(room, method, params = {}) {
  try { return await call(room.t, method, { chat_id: room.c, ...params }); }
  catch (e) {
    if (!e.migrate) throw e;
    room.c = String(e.migrate);
    return call(room.t, method, { chat_id: room.c, ...params });
  }
}

const TOKEN = /^\d+:[\w-]{20,}$/;
export const validToken = t => TOKEN.test(t);

export const WATCH = 2;                  // "squadra" di chi guarda soltanto
const pair = s => { const m = /^(\d+)\.(\d+)$/.exec(s || ''); return m ? [Number(m[1]), Number(m[2])] : [0, 0]; };

// room = { t: token, c: gruppo, s: squadra di chi apre, h: tabellone, w: ultimo resoconto,
//          b: username del bot, j: codice della sfida, u: chat private [rossi, blu], v: ultimi pulsanti privati }
export function newRoom(t, c) { return { t, c, s: 0, h: 0, w: 0, b: '', j: '', u: [0, 0], v: [0, 0] }; }

export function readLink(text) {
  const q = new URLSearchParams(text.includes('#') ? text.slice(text.indexOf('#') + 1) : text);
  const t = q.get('t') || '', c = q.get('c') || '';
  if (!validToken(t) || !/^-\d+$/.test(c)) return null;
  const num = k => (/^\d+$/.test(q.get(k) || '') ? Number(q.get(k)) : 0);
  const room = {
    ...newRoom(t, c), s: Math.min(num('s'), WATCH), h: num('h'), w: num('w'),
    b: /^\w+$/.test(q.get('bot') || '') ? q.get('bot') : '', j: /^\w+$/.test(q.get('j') || '') ? q.get('j') : '', u: pair(q.get('u')), v: pair(q.get('v')),
  };
  return { room, game: decode(q) };
}

export function makeLink(room, g, s = room.s) {
  const q = new URLSearchParams({
    t: room.t, c: room.c, s, h: room.h, w: room.w, bot: room.b, j: room.j, u: room.u.join('.'), v: room.v.join('.'), ...encode(g),
  });
  return `${location.origin}${location.pathname}#${q}`;
}

// Chi deve agire: chi è di turno o, a partita finita, chi ha perso (chiede la rivincita).
const active = g => (g.over ? (g.score[0] < g.score[1] ? 0 : 1) : g.turn);
const playButton = (room, g) => ({ text: `⚽ ${g.pick ? 'Scegli la squadra' : g.over ? 'Rivincita' : 'Gioca'}: ${g.names[active(g)]}`, url: makeLink(room, g, active(g)) });
const joinCode = (room, s) => `s${s}_${room.c.slice(1)}${room.j && `_${room.j}`}`;
const dot = (g, s) => (g.cols[s] === null ? '' : `${COLORS[g.cols[s]].dot} `);
const scoreLine = g => `${dot(g, 0)}${g.names[0]} ${g.score[0]} – ${g.score[1]} ${dot(g, 1)}${g.names[1]}`;

// Storico tra i due giocatori, se hanno già finito almeno una partita.
function tally(g) {
  const [a, b, x, y] = record(g);
  return a + b ? `Vittorie ${a} – ${b}, gol ${x} – ${y}\n` : '';
}

function board(room, g) {
  const now = g.over ? 'Partita finita.' : `Tocca a ${g.names[g.turn]}.`;
  return {
    text: `⚽ ${scoreLine(g)}\n${tally(g)}${now} Tocca il pallone per guardare. Lascia fissato questo messaggio: contiene la partita.`,
    entities: [{ type: 'text_link', offset: 0, length: 1, url: makeLink(room, g, WATCH) }],
    link_preview_options: { is_disabled: true },
  };
}

// Resoconto nel gruppo: solo testo, tranne per chi non ha ancora avviato la chat col bot.
function report(room, g) {
  const missing = [0, 1].filter(s => !room.u[s]), rows = [];
  if (missing.includes(active(g))) rows.push([playButton(room, g)]);
  if (missing.length && room.b) rows.push(missing.map(s => ({
    text: `🔔 Sono ${g.names[s]}`, url: `https://t.me/${room.b}?start=${joinCode(room, s)}`,
  })));
  const hint = missing.length ? '\n\n🔔 Per ricevere il tuo pulsante in privato, tocca il tuo nome e poi Avvia.' : '';
  return { text: `${news(g)}\n${scoreLine(g)}${g.over ? `\n${tally(g).trim()}` : ''}${hint}`, reply_markup: { inline_keyboard: rows } };
}

function news(g) {
  if (g.pick) return `${g.names[g.start]} lancia la sfida! ${g.names[g.turn]}, scegli formazione e colore.`;
  if (!g.steps.length) return `Squadre pronte! Comincia ${g.names[g.turn]}.`;
  const name = g.names[g.by];
  const what = {
    ok: g.steps.length > 1 ? `${name} ha fatto ${g.steps.length} colpi.` : `${name} ha mosso.`, foul: `Fallo di ${name}: colpo annullato.`,
    far: `${name} ha tirato da troppo lontano: gol annullato.`, goal: `Gol di ${name}!`, own: `Autogol di ${name}!`,
  }[g.result];
  return `${what} ${g.over ? 'Partita finita.' : `Tocca a ${g.names[g.turn]}!`}`;
}

async function newBoard(room, g) {
  const m = await inGroup(room, 'sendMessage', { ...board(room, g), disable_notification: true });
  try { await inGroup(room, 'pinChatMessage', { message_id: m.message_id, disable_notification: true }); }
  catch (e) {                            // senza permessi il tabellone non serve: lo tolgo
    await inGroup(room, 'deleteMessage', { message_id: m.message_id }).catch(() => {});
    throw e;
  }
  room.h = m.message_id;
}

async function writeBoard(room, g) {
  if (!room.h) return newBoard(room, g);
  try { await inGroup(room, 'editMessageText', { message_id: room.h, ...board(room, g) }); }
  catch (e) {
    if (/not modified/i.test(e.message)) return;
    if (/not found|can't be edited|MESSAGE_ID_INVALID/i.test(e.message)) return newBoard(room, g);
    throw e;
  }
}

// Nuova sfida nel gruppo. Se i due si sono già affrontati lì, si conserva lo storico.
export async function startGame(room, options) {
  const prev = await fetchGame(room, null);
  const same = prev && prev.names.join('\n') === newGame(options).names.join('\n');
  if (!same) Object.assign(room, { j: Date.now().toString(36), u: [0, 0], v: [0, 0] });
  const g = newGame({ ...options, tally: same ? record(prev) : undefined, i: Math.max(Date.now(), (prev?.i || 0) + 1) });
  await writeBoard(room, g);
  await publish(room, g);
  return g;
}

// Manda il pulsante a chi deve agire. Se ha bloccato il bot, si torna al pulsante nel gruppo.
async function sendTurn(room, g) {
  const s = active(g);
  if (!room.u[s]) return;
  try {
    const m = await call(room.t, 'sendMessage', {
      chat_id: room.u[s], text: `${news(g)}\n${scoreLine(g)}`, reply_markup: { inline_keyboard: [[playButton(room, g)]] },
    });
    room.v[s] = m.message_id;
  } catch (e) {
    if (e.code !== 403 && e.code !== 400) throw e;
    room.u[s] = 0;
  }
}

// Toglie un messaggio; se è troppo vecchio per cancellarlo, toglie almeno il pulsante.
const remove = (room, chat_id, message_id) => call(room.t, 'deleteMessage', { chat_id, message_id })
  .catch(() => call(room.t, 'editMessageReplyMarkup', { chat_id, message_id })).catch(() => {});

// Cerca chi ha premuto Avvia dal pulsante 🔔. Restituisce le squadre appena registrate.
async function findPlayers(room) {
  const before = [...room.u];
  if (!room.b) room.b = (await call(room.t, 'getMe')).username;
  for (const { message: m } of await updates(room.t)) {
    if (m?.chat.type !== 'private') continue;
    const s = [0, 1].find(k => m.text === `/start ${joinCode(room, k)}`);
    if (s === undefined) continue;
    room.u[s] = m.chat.id;
    if (room.u[1 - s] === m.chat.id) room.u[1 - s] = 0; // una persona, una squadra: vale l'ultima scelta
  }
  return [0, 1].filter(s => room.u[s] && room.u[s] !== before[s]);
}

// Una scrittura alla volta: una registrazione non deve sovrascrivere un colpo appena inviato.
let queue = Promise.resolve();
const inTurn = job => { const r = queue.then(job); queue = r.catch(() => {}); return r; };

// Registra i nuovi arrivati e, se tocca a loro, consegna subito il pulsante in privato.
export const enroll = (room, current) => inTurn(async () => {
  const g = current();
  if (room.u[0] && room.u[1]) return;
  if (await fetchGame(room, g) !== g) return;    // c'è una mossa più nuova: se ne riparla dopo
  const fresh = await findPlayers(room);
  if (!fresh.length) return;
  for (const s of fresh) {
    if (s === active(g)) await sendTurn(room, g);
    else await call(room.t, 'sendMessage', { chat_id: room.u[s], text: `Sei ${g.names[s]}. Quando tocca a te, il pulsante arriva qui.` });
  }
  if (room.w) await inGroup(room, 'editMessageText', { message_id: room.w, ...report(room, g) }).catch(() => {});
  await writeBoard(room, g);
});

// Prima il pulsante a chi è di turno (contiene già la mossa), poi resoconto, tabellone e pulizia.
// Se manca la rete riprova; onRetry serve solo a mostrare un messaggio.
export const publish = (room, g, onRetry = () => {}) => inTurn(async () => {
  const keep = async job => {
    for (;;) {
      try { return await job(); }
      catch (e) {
        if (e.api && e.code !== 429 && e.code < 500) throw e;
        onRetry();
        await wait((e.retry || 3) * 1000);
      }
    }
  };
  await keep(() => fetchGame(room, null));       // l'altro può essersi registrato nel frattempo
  if (!g.ended) return keep(() => writeBoard(room, g)); // turno in corso: niente messaggi
  await findPlayers(room).catch(() => {});
  const old = room.w, oldTurns = [...room.v], chats = [...room.u];
  room.v = [0, 0];
  await keep(() => sendTurn(room, g));
  const m = await keep(() => inGroup(room, 'sendMessage', report(room, g)));
  room.w = m.message_id;
  await keep(() => writeBoard(room, g));
  await Promise.all([
    old && remove(room, room.c, old),
    ...[0, 1].map(s => oldTurns[s] && chats[s] && remove(room, chats[s], oldTurns[s])),
  ]);
});

// Legge la partita dal messaggio fissato; g è la versione già nota.
export async function fetchGame(room, g) {
  const chat = await inGroup(room, 'getChat');
  const m = chat.pinned_message;
  const urls = [
    ...(m?.entities || []).map(e => e.url),
    ...(m?.reply_markup?.inline_keyboard || []).flat().map(b => b.url),
  ].filter(Boolean);
  for (const u of urls) {
    const link = readLink(u);
    if (!link?.game) continue;
    room.h = m.message_id;
    room.seen = `${link.game.i}.${link.game.n}`; // versione arrivata davvero nel gruppo
    if (newer(g, link.game) === link.game || (link.game.i === g.i && link.game.n === g.n)) {
      const { w, b, j, u, v } = link.room;
      Object.assign(room, { w: w || room.w, b: b || room.b, j, u, v });
    }
    return newer(g, link.game);
  }
  return g;
}

// Gli ultimi 100 eventi: Telegram li conserva per 24 ore.
const updates = token => call(token, 'getUpdates', { offset: -100, allowed_updates: ['message', 'my_chat_member'] });

export async function findGroups(token) {
  const found = new Map();
  for (const u of await updates(token)) {
    const chat = u.message?.chat || u.my_chat_member?.chat;
    if (!chat || !/group$/.test(chat.type)) continue;
    const status = u.my_chat_member?.new_chat_member?.status;
    found.delete(chat.id);
    if (status !== 'left' && status !== 'kicked' && !u.message?.migrate_to_chat_id) found.set(chat.id, chat.title);
  }
  return [...found].map(([id, title]) => ({ id: String(id), title })).reverse();
}
