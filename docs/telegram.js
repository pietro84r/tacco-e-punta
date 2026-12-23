// Il gruppo Telegram fa da server. Il messaggio fissato ("tabellone") contiene la partita;
// a ogni colpo il bot lo aggiorna e manda un avviso con i pulsanti per aprire il campo.
import { encode, decode, newer } from './state.js';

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

// room = { t: token, c: gruppo, s: squadra di chi apre, h: tabellone, w: ultimo avviso }
export function readLink(text) {
  const q = new URLSearchParams(text.includes('#') ? text.slice(text.indexOf('#') + 1) : text);
  const t = q.get('t') || '', c = q.get('c') || '';
  if (!validToken(t) || !/^-\d+$/.test(c)) return null;
  const num = k => (/^\d+$/.test(q.get(k) || '') ? Number(q.get(k)) : 0);
  return { room: { t, c, s: q.get('s') === '1' ? 1 : 0, h: num('h'), w: num('w') }, game: decode(q) };
}

export function makeLink(room, g, s = room.s) {
  const q = new URLSearchParams({ t: room.t, c: room.c, s, h: room.h || 0, w: room.w || 0, ...encode(g) });
  return `${location.origin}${location.pathname}#${q}`;
}

// Solo il pulsante di chi deve agire: chi è di turno o, a partita finita, chi ha perso (chiede la rivincita).
const active = g => (g.over ? (g.score[0] < g.score[1] ? 0 : 1) : g.turn);
const buttons = (room, g) => {
  const s = active(g);
  return { inline_keyboard: [[{ text: `${s ? '🔵' : '🔴'} ${g.names[s]}`, url: makeLink(room, g, s) }]] };
};
const scoreLine = g => `${g.names[0]} ${g.score[0]} – ${g.score[1]} ${g.names[1]}`;

function board(room, g) {
  const now = g.over ? 'Partita finita.' : `Tocca a ${g.names[g.turn]}.`;
  return {
    text: `⚽ ${scoreLine(g)}\n${now} Lascia fissato questo messaggio: contiene la partita.`,
    entities: [{ type: 'text_link', offset: 0, length: 1, url: makeLink(room, g, active(g)) }],
    link_preview_options: { is_disabled: true }, reply_markup: buttons(room, g),
  };
}

function news(g) {
  if (!g.move) return `Nuova partita! Comincia ${g.names[0]}.`;
  const name = g.names[g.by];
  const what = {
    ok: `${name} ha mosso.`, foul: `Fallo di ${name}: colpo annullato.`,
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

export async function startGame(room, g) {
  await writeBoard(room, g);
  await publish(room, g);
}

// Prima l'avviso (che contiene già la mossa), poi il tabellone, infine via l'avviso vecchio.
// Se manca la rete riprova; onRetry serve solo a mostrare un messaggio.
export async function publish(room, g, onRetry = () => {}) {
  const old = room.w;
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
  const m = await keep(() => inGroup(room, 'sendMessage', {
    text: `${news(g)}\n${scoreLine(g)}`, reply_markup: buttons(room, g),
  }));
  room.w = m.message_id;
  await keep(() => writeBoard(room, g));
  if (old) await inGroup(room, 'deleteMessage', { message_id: old }).catch(() => {});
}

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
    if (newer(g, link.game) === link.game || link.game.n === g?.n) room.w = link.room.w || room.w;
    return newer(g, link.game);
  }
  return g;
}

export async function findGroups(token) {
  const found = new Map();
  for (const u of await call(token, 'getUpdates', { allowed_updates: ['message', 'my_chat_member'] })) {
    const chat = u.message?.chat || u.my_chat_member?.chat;
    if (!chat || !/group$/.test(chat.type)) continue;
    const status = u.my_chat_member?.new_chat_member?.status;
    found.delete(chat.id);
    if (status !== 'left' && status !== 'kicked' && !u.message?.migrate_to_chat_id) found.set(chat.id, chat.title);
  }
  return [...found].map(([id, title]) => ({ id: String(id), title })).reverse();
}
