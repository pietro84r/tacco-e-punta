import { record } from './state.js';
import { mountPicker } from './picker.js';
import { call, readLink, validToken, findGroups, startGame, makeLink, newRoom, WATCH } from './telegram.js';
import { openGame, openSolo, soloText } from './game.js';

const $ = id => document.getElementById(id);
const SAVED = 'partite';
const load = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };

// Ricorda la partita per riaprirla dall'icona dell'app.
function remember(room, g) {
  if (room.s === WATCH) return;
  const all = load();
  all[`${room.c}/${room.s}`] = { link: makeLink(room, g), title: `${g.names[0]} – ${g.names[1]}`, tally: record(g), at: Date.now() };
  localStorage.setItem(SAVED, JSON.stringify(all));
}

function enter({ room, game }) {
  const known = load()[`${room.c}/${room.s}`];
  $('home').hidden = true; $('game').hidden = false;
  openGame(room, game, known ? readLink(known.link)?.game : null, remember);
}

const say = t => { $('msg').textContent = t; };
// Disattiva il pulsante mentre lavora e mostra gli eventuali errori.
const on = (id, job) => $(id).addEventListener('click', async () => {
  $(id).disabled = true; say('');
  try { await job(); }
  catch (e) {
    say(!e.api ? (e instanceof TypeError ? 'Connessione assente: riprova.' : e.message)
      : e.code === 401 || e.code === 404 ? 'Telegram non riconosce questo token.'
      : e.code === 409 ? 'Questo bot è già usato da un altro programma: creane uno nuovo.'
      : /rights|admin/i.test(e.message) ? 'Il bot deve essere amministratore del gruppo, con il permesso di fissare i messaggi.'
      : `Telegram risponde: ${e.message}`);
  }
  $(id).disabled = false;
});

function home() {
  $('home').hidden = false;
  const list = Object.values(load()).sort((x, y) => y.at - x.at);
  $('saved').hidden = !list.length;
  $('create').open = !list.length;
  for (const p of list) {
    const b = document.createElement('button');
    b.textContent = p.title;
    const [a, z, x, y] = p.tally || [0, 0, 0, 0];
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = a + z ? `Vittorie ${a} – ${z} · Gol ${x} – ${y}` : 'Nessuna partita finita';
    b.append(sub);
    b.onclick = () => { const l = readLink(p.link); if (l) enter(l); };
    $('list').append(b);
  }
  on('open', async () => {
    const l = readLink($('link').value.trim());
    if (!l) throw new Error('Link non valido: copialo dal pulsante sotto l\'ultimo messaggio del bot.');
    enter(l);
  });

  let token = '';
  on('check', async () => {
    const t = $('token').value.trim();
    if (!validToken(t)) throw new Error('Il token ha una forma simile a 123456:ABC… Copialo intero da @BotFather.');
    const me = await call(t, 'getMe');
    token = t;
    $('add').href = `https://t.me/${me.username}?startgroup=gioco&admin=pin_messages+delete_messages`;
    $('step2').hidden = false;
    say(`Bot @${me.username} collegato.`);
  });
  on('find', async () => {
    const groups = await findGroups(token);
    if (!groups.length) throw new Error('Gruppo non trovato. Scrivi /start nel gruppo e riprova.');
    $('group').replaceChildren(...groups.map(x => new Option(x.title, x.id)));
    $('step3').hidden = false;
  });
  const mine = mountPicker($('mine'));
  const room = newRoom('', '');
  on('start', async () => {
    const { ready, ...team } = mine();
    if (!ready) throw new Error('Prima allena il portiere: bastano 5 tiri.');
    Object.assign(room, { t: token, c: $('group').value });
    const g = await startGame(room, { names: [$('red').value, $('blue').value], ...team });
    remember(room, g);
    enter({ room, game: g });
  });
}

for (const b of document.querySelectorAll('.info')) b.onclick = () => { $('guide').showModal(); $('guide').scrollTop = 0; };
$('guideClose').onclick = () => $('guide').close();
$('guide').onclick = e => { if (e.target === $('guide')) $('guide').close(); }; // tocco fuori

const SOLO = 'prova';               // …/#prova apre la prova da solo
$('solo').onclick = () => { location.hash = SOLO; };
const link = readLink(location.hash);
if (location.hash === `#${SOLO}`) {
  $('game').hidden = false;
  openSolo(localStorage.getItem(SOLO), g => localStorage.setItem(SOLO, soloText(g)));
} else if (link) enter(link); else home();
addEventListener('hashchange', () => location.reload());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
