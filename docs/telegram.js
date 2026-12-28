// Il gruppo Telegram fa da server. Il messaggio fissato ("tabellone") contiene la partita.
// A ogni colpo il bot aggiorna il tabellone; a fine turno scrive nel gruppo un solo messaggio
// che dice a chi tocca, con il solo pulsante di chi deve giocare.
import { encode, decode, newer, newGame, record, momentText, EXTRA, COLORS } from './state.js';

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

// room = { t: token, c: gruppo, s: squadra di chi apre, h: tabellone, w: ultimo avviso,
//          u, v: chat private e messaggi della versione precedente, solo per ripulirli }
export function newRoom(t, c) { return { t, c, s: 0, h: 0, w: 0, u: [0, 0], v: [0, 0] }; }

export function readLink(text) {
  const q = new URLSearchParams(text.includes('#') ? text.slice(text.indexOf('#') + 1) : text);
  const t = q.get('t') || '', c = q.get('c') || '';
  if (!validToken(t) || !/^-\d+$/.test(c)) return null;
  const num = k => (/^\d+$/.test(q.get(k) || '') ? Number(q.get(k)) : 0);
  const room = {
    ...newRoom(t, c), s: Math.min(num('s'), WATCH), h: num('h'), w: num('w'),
    u: pair(q.get('u')), v: pair(q.get('v')),
  };
  return { room, game: decode(q) };
}

export const hasPrivate = room => room.u.some(Boolean) || room.v.some(Boolean);

export function makeLink(room, g, s = room.s) {
  const q = new URLSearchParams({
    t: room.t, c: room.c, s, h: room.h, w: room.w, ...encode(g),
  });
  if (hasPrivate(room)) { q.set('u', room.u.join('.')); q.set('v', room.v.join('.')); }
  return `${location.origin}${location.pathname}#${q}`;
}

// Chi deve agire: chi è di turno o, a partita finita, chi ha perso.
const active = g => (g.over ? 1 - g.winner : g.turn);
const playButton = (room, g) => {
  if (g.over) return { text: '⚽ Nuova partita', url: makeLink(room, g, WATCH) }; // vale per entrambi: il gioco chiede chi sei
  const s = active(g);
  return { text: `${dot(g, s)}${g.names[s]}: ${g.pick ? 'scegli la squadra' : 'gioca'}`, url: makeLink(room, g, s) };
};
const dot = (g, s) => (g.cols[s] === null ? '' : `${COLORS[g.cols[s]].dot} `);
const scoreLine = g => `${dot(g, 0)}${g.names[0]} ${g.score[0]} – ${g.score[1]} ${dot(g, 1)}${g.names[1]}${g.act > EXTRA ? ` (tiri finali ${g.shoot[0]} – ${g.shoot[1]})` : ''}`;

// Storico tra i due giocatori, se hanno già finito almeno una partita.
function tally(g) {
  const [a, b, x, y] = record(g);
  return a + b ? `Vittorie ${a} – ${b}, gol ${x} – ${y}\n` : '';
}

function board(room, g) {
  const now = g.over ? 'Partita finita.' : `Tocca a ${dot(g, g.turn)}${g.names[g.turn]}: usa il pulsante nell'ultimo messaggio del bot.`;
  return {
    text: `⚽ ${scoreLine(g)}\n${!g.over && momentText(g) ? `⏱ ${momentText(g)}\n` : ''}${tally(g)}${now}\nTocca il pallone qui sopra per guardare la partita. Non togliere questo messaggio.`,
    entities: [{ type: 'text_link', offset: 0, length: 1, url: makeLink(room, g, WATCH) }],
    link_preview_options: { is_disabled: true },
  };
}

// Avviso nel gruppo: prima a chi tocca, poi cosa è successo.
function report(room, g) {
  const s = active(g), who = `${dot(g, s)}${g.names[s].toUpperCase()}`;
  const shots = g.left === 1 ? '1 colpo' : `${g.left} colpi`;
  const head = g.over ? `🏆 HA VINTO ${dot(g, 1 - s)}${g.names[1 - s].toUpperCase()}` : `👉 TOCCA A ${who}${g.pick || g.v >= 3 ? '' : ` (${shots})`}`;
  return {
    text: [head, !g.over && momentText(g) ? `⏱ ${momentText(g)}` : false, '', news(g), scoreLine(g), g.over && tally(g).trim()].filter(x => x !== false).join('\n'),
    reply_markup: { inline_keyboard: [[playButton(room, g)]] },
  };
}

function news(g) {
  if (g.pick) return `${g.names[g.start]} lancia la sfida! Ora l'avversario sceglie formazione e colore${g.v >= 3 ? ' e allena il portiere' : ''}.`;
  if (!g.steps.length) return 'Squadre pronte, si comincia!';
  const name = g.names[g.by];
  const other = g.names[1 - g.by];
  if (g.act > EXTRA) return `${name}: ${g.steps.filter(x => x.result === 'in').length} gol su ${g.steps.length} nei tiri finali.`;
  const what = {
    lost: `${name} ha perso palla.`, saved: `Parata del portiere di ${other}!`, miss: `${name} ha mancato la palla all'ultimo colpo.`,
    limit: `${name} ha finito i colpi.`,
    ok: g.steps.length > 1 ? `${name} ha fatto ${g.steps.length} colpi.` : `${name} ha mosso.`, foul: `Fallo di ${name}: colpo annullato.`,
    far: `${name} ha tirato con la palla fuori dalla zona tiro: gol annullato.`, goal: `Gol di ${name}!`, own: `Autogol di ${name}!`,
  }[g.result];
  return what;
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
  const g = newGame({ ...options, tally: same ? record(prev) : undefined, i: Math.max(Date.now(), (prev?.i || 0) + 1) });
  await writeBoard(room, g);
  await publish(room, g);
  return g;
}

// Toglie un messaggio; se è troppo vecchio per cancellarlo, toglie almeno il pulsante.
const remove = (room, chat_id, message_id) => call(room.t, 'deleteMessage', { chat_id, message_id })
  .catch(() => call(room.t, 'editMessageReplyMarkup', { chat_id, message_id })).catch(() => {});

// Una scrittura alla volta.
let queue = Promise.resolve();
const inTurn = job => { const r = queue.then(job); queue = r.catch(() => {}); return r; };

// Prima l'avviso (contiene già la mossa), poi il tabellone, infine via l'avviso vecchio.
// Durante un turno si aggiorna solo il tabellone, salvo force.
// Se manca la rete riprova; onRetry serve solo a mostrare un messaggio.
export const publish = (room, g, onRetry = () => {}, force = false) => inTurn(async () => {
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
  await keep(() => fetchGame(room, null));
  if (!g.ended && !force) return keep(() => writeBoard(room, g));
  const old = room.w, { u, v } = room;
  Object.assign(room, { u: [0, 0], v: [0, 0] });
  const m = await keep(() => inGroup(room, 'sendMessage', report(room, g)));
  room.w = m.message_id;
  await keep(() => writeBoard(room, g));
  await Promise.all([
    old && remove(room, room.c, old),
    ...[0, 1].map(s => u[s] && v[s] && remove(room, u[s], v[s])),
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
      const { w, u, v } = link.room;
      Object.assign(room, { w: w || room.w, u, v });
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
