import { W, H, GOAL_L, GOAL_R, CORNER, ZONE, BALL, MAX_V, AREA, radius, teamOf, kickoff, createSim, step } from './physics.js';
import { newGame, choose, advance, newer, record, canMove, canScore, moment, encode, decode, HALF, EXTRA, SKIP, COLORS } from './state.js';
import { mountPicker } from './picker.js';
import { publish, fetchGame, hasPrivate, makeLink, WATCH } from './telegram.js';

const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const MX = 20, MY = 44;           // margini attorno al campo
const MIN_POWER = 0.04;           // sotto questa forza il colpo è annullato

let solo = false;                  // prova: gioco per entrambe le squadre, senza Telegram
let room = null, g = null, me = 0; // gruppo, partita, la mia squadra
let pos = kickoff(0);              // posizioni disegnate
let stamp = false;                 // scritta "gol annullato" sul campo
let aim = null;                    // pedina scelta: { p, ux, uy (direzione sullo schermo), f (forza da 0 a 1) }
let  party = null, busy = true, scale = 1, save = () => {};
const pendingKey = () => `colpo:${room.c}/${me}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
let replay = null;                 // mentre si rivede un'azione: { skip, stop } (un tocco sul campo salta alla fine)
const pause = ms => (replay?.skip ? null : Promise.race([wait(ms), new Promise(r => { if (replay) replay.stop = r; })]));
const myTurn = () => g && !busy && !g.over && !g.pick && g.turn === me;
const look = t => COLORS[g?.cols[t] ?? t];
const free = () => { busy = false; $('review').disabled = !g.steps.length; controls(); draw(); };
const lock = () => { busy = true; aim = null; $('review').disabled = true; controls(); };

// ---------- testo ----------
const EVENTS = {
  foul: ['Fallo: hai toccato prima l\'avversario', 'Fallo dell\'avversario'],
  far: ['Gol annullato: palla fuori dalla zona tiro', 'Gol avversario annullato: palla fuori dalla zona tiro'],
  goal: ['Gol!', 'Gol dell\'avversario'], own: ['Autogol', 'Autogol dell\'avversario'],
  lost: ['Palla persa', 'Palla recuperata'], saved: ['Tiro parato', 'Il tuo portiere ha parato!'],
  miss: ['Ultimo colpo a vuoto', 'L\'avversario ha sbagliato l\'ultimo colpo'], limit: ['Hai finito i 6 colpi', 'L\'avversario ha finito i colpi'],
};
// Cosa è appena successo a chi sta ancora giocando il suo turno.
const NOW = {
  free: 'Mossa libera usata', area: 'Vietato fermarsi davanti alla porta', void: 'Mossa annullata: hai toccato qualcosa',
  in: 'Gol!', out: 'Niente gol',
};
function status(text, mine = false) { $('status').textContent = text; $('status').className = mine ? 'mine' : ''; }
// Evidenzia in alto il nome di chi deve giocare.
const mark = t => { for (const k of [0, 1]) $(`n${k}`).classList.toggle('turn', k === t); };
function header(score) {
  for (const t of [0, 1]) {
    $(`n${t}`).textContent = g.names[t];
    $(`n${t}`).style.setProperty('--c', g.cols[t] === null ? 'transparent' : look(t).hex);
  }
  $('score').textContent = `${score[0]} – ${score[1]}`;
  for (const t of [0, 1]) {
    const k = g.v >= 3 && g.keep[t];
    $(`k${t}`).textContent = k ? `🧤 riflessi ${k[0]} · area ${k[1]}` : '';
  }
}
// Fascia sotto il punteggio: tempo e azione in corso (o quella che si sta rivedendo).
function clock(act) {
  const m = moment(g, act), box = $('clock');
  box.hidden = !m;
  if (!m) return;
  $('period').textContent = m.period;
  const pens = g.act > EXTRA || (g.act === EXTRA && !g.ended);
  $('action').textContent = m.n ? `AZIONE ${m.n}/${m.of}` : pens ? `TIRI ${g.shoot[0]} – ${g.shoot[1]}` : '';
  $('pips').replaceChildren(...Array.from({ length: m.n ? m.of : 0 }, (_, k) => {
    const e = document.createElement('i');
    e.className = k + 1 < m.n ? 'done' : k + 1 === m.n ? 'now' : '';
    return e;
  }));
}
// Cosa deve fare chi è di turno.
function task() {
  const who = solo ? g.names[me].toUpperCase() : '';
  if (g.phase === 'guard') return `${who && `${who}: `}DIFENDI: ${g.left === 1 ? '1 mossa' : `${g.left} mosse`}, senza toccare nulla`;
  if (g.phase === 'pen') return `${who ? `${who}: tiri` : 'TIRI'} FINALI: ${shots(g.left)}`;
  return `${who ? `TOCCA A ${who}` : 'TOCCA A TE'}: ${shots(g.left)}`;
}
const shots = n => `${n} ${n === 1 ? 'colpo' : 'colpi'} ${'●'.repeat(n)}`;

function show() {
  pos = g.pos;
  header(g.score);
  const [a, b] = record(g);
  clock();
  $('tally').textContent = solo ? 'Prova da solo' : a + b ? `Vittorie ${a} – ${b}` : '';
  const lost = me !== WATCH && g.over && g.winner !== me;
  $('again').hidden = !g.over && !solo;     // la nuova partita può lanciarla chiunque dei due
  $('pick').hidden = true;
  mark(g.over ? -1 : g.turn);
  const mid = g.v >= 3 && !g.ended && g.by === me && (g.phase === 'pen' || g.steps.length > 1 || g.last === 'free' || g.last === 'area') && NOW[g.last];
  const ev = me !== WATCH && (mid || (!['guard', 'void'].includes(g.last) || g.ended ? EVENTS[g.result]?.[g.by === me ? 0 : 1] : ''));
  const half = g.v >= 3 && g.act === HALF && g.ended ? 'Inizia il 2° TEMPO. ' : '';
  const pre = half || (ev ? `${ev}${ev.endsWith('!') ? '' : '.'} ` : ''), mine = g.turn === me;
  if (g.over) status(me === WATCH || solo ? `Ha vinto ${g.names[g.winner]}` : lost ? 'Hai perso' : 'Hai vinto!', true);
  else if (g.pick) {
    status(mine ? `${g.names[g.start]} ti sfida: TOCCA A TE` : `Aspetta: ${g.names[g.turn]} deve scegliere la squadra`, mine);
    if (mine) pick(solo ? `${g.names[me]}: scegli la squadra` : 'Scegli la tua squadra', g.cols[g.start], ({ form, color, skill }) => choose(g, form, color, skill), g.v >= 3);
  } else status(pre + (mine ? task() : `${me === WATCH ? 'Stai guardando. ' : 'Aspetta: '}tocca a ${g.names[g.turn]}`), mine);
  controls();
  resize();
}

// Pannello di scelta; next costruisce la nuova versione della partita da inviare.
function pick(title, taken, next, keeper = true) {
  $('pickTitle').textContent = title;
  $('pickOk').hidden = false;
  const ready = () => { $('pickOk').disabled = !choice().ready; };
  const choice = mountPicker($('pickBox'), { form: g.forms[me] ?? 0, color: g.cols[me] ?? 1, taken, keeper, optional: solo, onChange: ready });
  $('pick').hidden = false;
  controls();
  ready();
  $('pickOk').onclick = async () => {
    $('pickOk').disabled = true;
    lock();
    if (!await send(next(choice()))) return;
    if (solo) me = g.turn;
    if (!solo && location.hash) history.replaceState(null, '', makeLink(room, g)); // ricaricando resto lo stesso giocatore
    show(); free();
  };
}

// ---------- movimento ----------
function animate(from, move, opt) {
  const s = createSim(from, move, opt);
  let last = performance.now(), acc = 0, raf = 0;
  return new Promise(resolve => {
    const paint = () => { pos = s.b.map(o => [o.x, o.y]); draw(); };
    const finish = () => {
      document.removeEventListener('visibilitychange', hidden);
      cancelAnimationFrame(raf); clearTimeout(limit);
      resolve();
    };
    // App in secondo piano: le animazioni si fermano, quindi concludo subito il colpo.
    const conclude = () => { while (!s.done) step(s); paint(); finish(); };
    const hidden = () => { if (document.hidden) conclude(); };
    const limit = setTimeout(conclude, 8000); // nessun colpo dura tanto: rete di sicurezza
    const frame = now => {
      acc += Math.max(0, Math.min(now - last, 100)) * 0.12; last = now; // 120 passi al secondo
      while (acc >= 1 && !s.done) { step(s); acc--; }
      paint();
      if (s.done) finish(); else raf = requestAnimationFrame(frame);
    };
    document.addEventListener('visibilitychange', hidden);
    raf = requestAnimationFrame(frame);
    if (replay?.skip) conclude(); else { if (replay) replay.stop = conclude; hidden(); }
  });
}

// Invia la partita aggiornata al gruppo. Se fallisce, il colpo resta salvato e riparte alla riapertura.
async function send(next) {
  g = next;                        // versione già valida per chi gioca
  if (solo) { save(g); return true; }
  save(room, g);
  try {
    await publish(room, g, () => status('Connessione assente: riprovo a inviare la mossa…'));
    localStorage.removeItem(pendingKey());
    save(room, g);
    return true;
  } catch (e) {
    status(`Mossa non inviata (${e.message}). Riapri la partita per riprovare.`);
    return false;
  }
}

async function flick(p, vx, vy) {
  const next = advance(g, { p, vx, vy });
  if (!next) return;
  lock();
  const step = next.steps.at(-1);
  // Salvato subito: se chiudi adesso il colpo vale lo stesso e parte alla riapertura.
  if (!solo) localStorage.setItem(pendingKey(), JSON.stringify({ i: next.i, n: next.n, move: step.move }));
  status('');
  if (step.result !== 'skip') await animate(step.from, step.move, step.opt);
  const sent = send(next);         // tutto fermo: la mossa parte da sola
  await celebrate(next, step);
  if (!await sent) return;
  if (solo && !g.over) me = g.turn;  // il campo si gira per l'altra squadra
  show(); free();
}

// Rivede i colpi indicati, uno dopo l'altro.
async function playSteps(steps) {
  $('again').hidden = true;
  $('pick').hidden = true;
  header(g.base);
  clock(g.a);
  replay = { skip: false, stop: null };
  for (const [k, step] of steps.entries()) {
    if (step.result === 'skip') continue;
    const left = g.steps.length > 1 ? ` (${g.steps.indexOf(step) + 1} di ${g.steps.length})` : '';
    status(`${step.opt?.mode === 'guard' ? 'Difesa' : 'Colpo'} di ${g.names[g.by]}${left} · tocca per saltare`);
    pos = step.from; draw();
    await pause(k ? 350 : 500);
    await animate(step.from, step.move, step.opt);
    await celebrate(g, step);
    if (step.result === 'in' || step.result === 'out') status(step.result === 'in' ? 'Gol!' : 'Niente gol');
    if (['foul', 'void', 'area', 'saved', 'in', 'out'].includes(step.result)) await pause(700);
  }
  replay = null;
}

// Coriandoli e scritta per chi ha segnato.
async function celebrate(game, step) {
  if (step.result === 'far') {
    status('Gol annullato: palla fuori dalla zona tiro');
    stamp = true; draw();
    await pause(1800);
    stamp = false; draw();
    return;
  }
  if (step.result !== 'goal' && step.result !== 'own') return;
  const team = step.result === 'goal' ? game.by : 1 - game.by;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  header(game.score);
  status(`Gol di ${game.names[team]}!`, team === me);
  const hues = [look(team).hex, '#ffffff', '#ffd84d'], start = performance.now(), LONG = 2400;
  party = {
    team, t: 0,
    bits: still ? [] : Array.from({ length: 90 }, (_, k) => ({
      x: W / 2, y: H * 0.45, vx: (Math.random() - 0.5) * 900, vy: -Math.random() * 900 - 150, a: Math.random() * 6, c: hues[k % 3],
    })),
  };
  const tick = now => {
    if (!party) return;
    party.t = Math.max(0, now - start) / 1000;
    draw();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  if (!document.hidden) await wait(LONG);
  party = null;
  draw();
}

function drawParty() {
  const { t, bits, team } = party;
  for (const b of bits) {
    ctx.save();
    ctx.translate(b.x + b.vx * t, b.y + b.vy * t + 700 * t * t);
    ctx.rotate(b.a + t * 6);
    ctx.fillStyle = b.c;
    ctx.fillRect(-9, -5, 18, 10);
    ctx.restore();
  }
  const size = 150 * Math.min(1, 0.4 + t * 3);
  ctx.font = `900 ${size}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 18; ctx.strokeStyle = look(team).ink; ctx.fillStyle = look(team).hex;
  ctx.strokeText('GOL!', W / 2, H * 0.45); ctx.fillText('GOL!', W / 2, H * 0.45);
}

// Le posizioni ricevute devono proseguire quelle che conoscevo.
function altered(v, old) {
  const k = v.n - old.n, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (v.i !== old.i || k <= 0 || k > v.moves.length) return false;
  if (k === v.moves.length) return !same([v.from, v.base], [old.pos, old.score]);
  return !same([v.from, v.base, v.moves.slice(0, -k)], [old.from, old.base, old.moves]);
}

// Mostra una versione appena ricevuta, rivedendo i colpi non ancora visti dell'avversario.
async function receive(v, before) {
  lock();
  const seen = before && before.i === v.i && v.n > before.n ? v.n - before.n : v.steps.length;
  const tampered = before && altered(v, before);
  g = v;
  save(room, g);
  if (g.steps.length && g.by !== me) await playSteps(g.steps.slice(-seen));
  show();
  if (tampered) status('Attenzione: le posizioni non corrispondono al colpo precedente', true);
  free();
}

$('review').addEventListener('click', async () => {
  if (busy) return;
  lock();
  await playSteps(g.steps);
  show(); free();
});

async function poll() {
  for (;;) {
    await wait(4000);
    if (busy || document.hidden || myTurn()) continue;
    try {
      const v = await fetchGame(room, g);
      if (!busy && (v.i !== g.i || v.n !== g.n)) await receive(v, g);
    } catch { /* riprova al prossimo giro */ }
  }
}

// ---------- disegno (ognuno vede la propria squadra in basso) ----------
const flip = () => me === 1;
const view = ([x, y]) => (flip() ? [W - x, H - y] : [x, y]);

function resize() {
  const box = $('wrap').getBoundingClientRect(), dpr = devicePixelRatio || 1;
  scale = Math.min(box.width / (W + 2 * MX), box.height / (H + 2 * MY));
  const w = (W + 2 * MX) * scale, h = (H + 2 * MY) * scale;
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  draw();
}

// Zona da cui vale il mio gol, solo mentre attacco io: gialla accesa quando la palla ci è dentro.
// Ognuno vede la propria squadra in basso, quindi la zona è sempre in alto.
function shootingZone() {
  if (!g || g.over || g.pick || g.phase !== 'attack') return;
  const team = busy && g.ended && g.by >= 0 ? g.by : g.turn, on = !busy && canScore(g);
  if (team !== me) return;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, CORNER); ctx.clip();
  ctx.fillStyle = on ? '#ffd84d8c' : '#ffd84d47';
  ctx.fillRect(0, 0, W, ZONE);
  ctx.fillStyle = '#ffd84d';
  ctx.fillRect(0, ZONE - 3, W, 6);
  ctx.restore();
  ctx.fillStyle = on ? '#fff' : '#ffe98f'; ctx.font = `800 ${on ? 38 : 28}px system-ui`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(on ? 'PUOI TIRARE' : 'ZONA TIRO: porta qui la palla', W / 2, ZONE + 24);
}

function draw() {
  const k = canvas.width / (W + 2 * MX);
  ctx.setTransform(k, 0, 0, k, MX * k, MY * k);
  ctx.clearRect(-MX, -MY, W + 2 * MX, H + 2 * MY);
  ctx.fillStyle = '#2f8f4e';
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, CORNER); ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = '#ffffff0d';
  for (let y = 0; y < H; y += 200) ctx.fillRect(0, y, W, 100);
  ctx.restore();
  shootingZone();
  ctx.strokeStyle = '#ffffffc0'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, CORNER);
  ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
  ctx.moveTo(W / 2 + 75, H / 2); ctx.arc(W / 2, H / 2, 75, 0, 7);
  ctx.rect(140, 0, 400, 150); ctx.rect(140, H - 150, 400, 150);
  if (g?.v >= 3) for (const y of [0, H - AREA.d]) ctx.rect(AREA.l, y, AREA.r - AREA.l, AREA.d);
  ctx.stroke();
  ctx.setLineDash([12, 12]); ctx.lineWidth = 2;
  ctx.beginPath();
  for (const y of [ZONE, H - ZONE]) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff40'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 5;
  for (const y of [-34, H]) { ctx.fillRect(GOAL_L, y, GOAL_R - GOAL_L, 34); ctx.strokeRect(GOAL_L, y, GOAL_R - GOAL_L, 34); }

  const canPlay = myTurn();
  pos.forEach((p, i) => {
    const [x, y] = view(p), r = radius(i), t = teamOf(i);
    ctx.fillStyle = '#0003'; ctx.beginPath(); ctx.arc(x + 2, y + 4, r, 0, 7); ctx.fill();
    if (canPlay && canMove(g, i)) {     // anello attorno alle pedine che puoi muovere
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = i === BALL ? '#fff' : look(t).hex;
    const edge = i === BALL ? 2 : 3; // il bordo resta dentro la misura vera: se si toccano sullo schermo, si toccano davvero
    ctx.beginPath(); ctx.arc(x, y, r - edge / 2, 0, 7); ctx.fill();
    ctx.lineWidth = edge;
    ctx.strokeStyle = i === BALL ? '#222' : look(t).ink;
    ctx.stroke();
    if (i === BALL) return;
    ctx.fillStyle = look(t).ink; ctx.font = '700 18px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(i % 11 + 1, x, y + 1);
  });

  if (stamp) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#c1121f';
    for (const [text, size, y] of [['GOL ANNULLATO', 74, 440], ['palla fuori dalla zona tiro', 40, 510]]) {
      ctx.font = `900 ${size}px system-ui`; ctx.lineWidth = size / 6;
      ctx.strokeText(text, W / 2, y); ctx.fillText(text, W / 2, y);
    }
  }
  if (party) drawParty();
  if (aim) {
    const [x, y] = view(pos[aim.p]), { ux, uy, f } = aim, r = radius(aim.p), len = 70 + 130 * f;
    ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(x, y, r + 6, 0, 7); ctx.stroke();
    const ex = x + ux * (r + len), ey = y + uy * (r + len);
    ctx.strokeStyle = ctx.fillStyle = f ? heat(f) : '#fff'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + ux * (r + 8), y + uy * (r + 8)); ctx.lineTo(ex, ey); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(ex + ux * 20, ey + uy * 20);
    ctx.lineTo(ex - uy * 14, ey + ux * 14); ctx.lineTo(ex + uy * 14, ey - ux * 14); ctx.fill();
  }
}
const heat = f => `hsl(${60 - 60 * f} 100% 60%)`;

// ---------- comandi, fase 1: tocca una pedina, poi trascina ovunque per girare la freccia ----------
const point = e => {
  const b = canvas.getBoundingClientRect();
  return [(e.clientX - b.left) / scale - MX, (e.clientY - b.top) / scale - MY];
};
function pawnAt(x, y) {
  let best = -1, bd = 18;
  for (let i = 0; i < BALL; i++) {
    if (!canMove(g, i)) continue;
    const [px, py] = view(pos[i]), d = Math.hypot(px - x, py - y) - radius(i);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
const select = p => { aim = { p, ux: 0, uy: -1, f: 0 }; controls(); draw(); };
let touch = null;                 // dito sul campo: { id, x, y, over: pedina sotto il dito, moved }
canvas.addEventListener('pointerdown', e => {
  if (replay) { replay.skip = true; replay.stop?.(); return; }
  if (touch || pull || !myTurn()) return;
  const [x, y] = point(e), over = pawnAt(x, y);
  if (!aim && over < 0) return;
  canvas.setPointerCapture(e.pointerId);
  touch = { id: e.pointerId, x, y, over, moved: false };
  if (!aim) select(over);
  else if (over < 0) turn(x, y);
});
canvas.addEventListener('pointermove', e => {
  if (touch?.id !== e.pointerId || !aim) return;
  const [x, y] = point(e);
  if (!touch.moved && Math.hypot(x - touch.x, y - touch.y) * scale < 10) return;
  touch.moved = true;
  turn(x, y);
});
function turn(x, y) {
  const [px, py] = view(pos[aim.p]), dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
  if (d < radius(aim.p)) return;
  aim.ux = dx / d; aim.uy = dy / d;
  draw();
}
canvas.addEventListener('pointercancel', () => { touch = null; });
canvas.addEventListener('pointerup', e => {
  if (touch?.id !== e.pointerId) return;
  if (aim && !touch.moved && touch.over >= 0 && touch.over !== aim.p) select(touch.over); // tocco su un'altra pedina
  touch = null;
});

// ---------- fase 2: fai scorrere il dito sulla barra, al rilascio la pedina parte ----------
const bar = $('power'), EDGE = 30; // margine: 0 e 100% si raggiungono prima del bordo dello schermo
let pull = null;
function controls() {
  const mine = !!myTurn(), on = mine && !!aim, f = aim?.f || 0;
  $('controls').hidden = me === WATCH || !$('pick').hidden;
  $('skip').hidden = !(mine && g.phase === 'guard');
  bar.classList.toggle('off', !on);
  bar.setAttribute('aria-disabled', !on);
  bar.setAttribute('aria-valuenow', Math.round(f * 100));
  $('fill').style.transform = `scaleX(${f})`;
  $('fill').style.background = heat(f);
  $('powerText').textContent = !mine ? '' : !aim ? 'Tocca una pedina' : pull ? (f < MIN_POWER ? 'Annulla' : `${Math.round(f * 100)}%`) : 'Scorri per la forza →';
}
bar.addEventListener('pointerdown', e => {
  if (pull || touch || !aim || !myTurn()) return;
  bar.setPointerCapture(e.pointerId);
  pull = { id: e.pointerId, x: e.clientX, moved: false };
  controls();
});
bar.addEventListener('pointermove', e => {
  if (pull?.id !== e.pointerId || !aim) return;
  if (!pull.moved && Math.abs(e.clientX - pull.x) < 8) return; // un tocco per sbaglio non tira
  pull.moved = true;
  const b = bar.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - b.left - EDGE) / (b.width - 2 * EDGE)));
  aim.f = f < MIN_POWER ? 0 : f;
  controls(); draw();
});
const drop = () => { pull = null; if (aim) aim.f = 0; controls(); draw(); };
bar.addEventListener('pointercancel', drop);
bar.addEventListener('pointerup', e => {
  if (pull?.id !== e.pointerId) return;
  const shot = aim;
  pull = null;
  if (!shot?.f) return drop();
  const v = shot.f * (MAX_V - 2), s = flip() ? -1 : 1;
  flick(shot.p, Math.round(s * shot.ux * v), Math.round(s * shot.uy * v));
});
$('skip').addEventListener('click', () => { if (myTurn() && g.phase === 'guard') flick(SKIP.p, 0, 0); });

// Il pulsante del gruppo è uguale per tutti: prima chiedo chi è, poi lancia la sfida a suo nome.
$('again').addEventListener('click', () => {
  if (solo) { if (!busy) challenge(0); return; }
  if (busy || !g.over) return;
  $('again').hidden = true;
  $('pickTitle').textContent = 'Nuova partita: chi sei?';
  $('pickOk').hidden = true;
  $('pickBox').replaceChildren(...[0, 1].map(t => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = g.names[t];
    b.onclick = () => challenge(t);
    return b;
  }));
  $('pick').hidden = false;
  controls();
  resize();
});
function challenge(t) {
  me = t;
  if (room) room.s = t;
  pick(`${g.names[t]}, scegli la tua squadra`, null, ({ form, color, skill }) => newGame({
    names: g.names, start: me, form, color, skill, tally: solo ? undefined : record(g), i: Math.max(Date.now(), g.i + 1),
  }));
}

// ---------- avvio ----------
// Prova da solo: tutto resta su questo dispositivo.
export function openSolo(saved, onSave) {
  solo = true; save = onSave;
  $('again').textContent = 'Ricomincia';
  addEventListener('resize', resize);
  g = saved && decode(new URLSearchParams(saved));
  const fresh = !g;
  if (fresh) g = newGame({ names: ['Squadra 1', 'Squadra 2'] });
  me = g.over ? 0 : g.turn;
  if (fresh) { me = 0; header([0, 0]); clock(); status('Prova da solo: giochi per entrambe'); challenge(0); }
  else show();
  resize();
  free();
}
export const soloText = game => new URLSearchParams(encode(game)).toString();

export async function openGame(r, fromLink, known, onSave) {
  room = r; me = r.s; save = onSave;
  addEventListener('resize', resize);
  resize();
  const local = newer(known, fromLink);
  let v = local;
  for (;;) {
    try { v = await fetchGame(room, local); break; }
    catch (e) {
      if (e.api && e.code !== 429 && e.code < 500) return status(`Telegram risponde: ${e.message}`);
      status('Connessione assente: riprovo…');
      await wait(3000);
    }
  }
  if (!v) return status('Partita non trovata: apri il link più recente dal gruppo');

  // Un colpo (o una scelta) già fatto ma non arrivato al gruppo: lo invio adesso.
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(pendingKey())); } catch { /* ignora */ }
  const late = saved && saved.i === v.i && saved.n === v.n + 1 && v.turn === me ? advance(v, saved.move)
    : me !== WATCH && v === known && room.seen !== `${v.i}.${v.n}` ? v : null;
  if (late) {
    if (!await send(late)) return;
    show(); free();
  } else {
    localStorage.removeItem(pendingKey());
    await receive(v, known);
  }
  // Partita iniziata con i pulsanti in privato: riporto l'avviso nel gruppo.
  if (hasPrivate(room)) publish(room, g, undefined, true).then(() => save(room, g)).catch(() => {});
  poll();
}
