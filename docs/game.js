import { W, H, GOAL_L, GOAL_R, CORNER, ZONE, BALL, MAX_V, radius, teamOf, kickoff, createSim, step } from './physics.js';
import { newGame, choose, advance, newer, record, COLORS } from './state.js';
import { mountPicker } from './picker.js';
import { publish, fetchGame, hasPrivate, WATCH } from './telegram.js';

const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const MX = 20, MY = 44;           // margini attorno al campo
const PULL = 220, MIN_PULL = 22;  // trascinamento per la forza massima / per annullare

let room = null, g = null, me = 0; // gruppo, partita, la mia squadra
let pos = kickoff(0);              // posizioni disegnate
let aim = null, party = null, busy = true, scale = 1, save = () => {};
const pendingKey = () => `colpo:${room.c}/${me}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const myTurn = () => g && !busy && !g.over && !g.pick && g.turn === me;
const look = t => COLORS[g?.cols[t] ?? t];
const free = () => { busy = false; $('review').disabled = !g.steps.length; draw(); };
const lock = () => { busy = true; $('review').disabled = true; };

// ---------- testo ----------
const EVENTS = {
  foul: ['Fallo: hai toccato prima l\'avversario', 'Fallo dell\'avversario'],
  far: ['Tiro da troppo lontano: gol annullato', 'Gol avversario annullato: tiro da lontano'],
  goal: ['Gol!', 'Gol dell\'avversario'], own: ['Autogol', 'Autogol dell\'avversario'],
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
}
const shots = n => `${n} ${n === 1 ? 'colpo' : 'colpi'} ${'●'.repeat(n)}`;

function show() {
  pos = g.pos;
  header(g.score);
  const [a, b] = record(g);
  $('tally').textContent = a + b ? `Vittorie ${a} – ${b}` : '';
  const lost = me !== WATCH && g.over && g.score[me] < g.score[1 - me];
  $('again').hidden = !lost;       // la rivincita la chiede chi ha perso
  $('pick').hidden = true;
  mark(g.over ? -1 : g.turn);
  const ev = me !== WATCH && EVENTS[g.result]?.[g.by === me ? 0 : 1];
  const pre = ev ? `${ev}. ` : '', mine = g.turn === me;
  if (g.over) status(me === WATCH ? `Ha vinto ${g.names[g.score[0] > g.score[1] ? 0 : 1]}` : lost ? 'Hai perso' : 'Hai vinto!', true);
  else if (g.pick) {
    status(mine ? `${g.names[g.start]} ti sfida: TOCCA A TE` : `Aspetta: ${g.names[g.turn]} deve scegliere la squadra`, mine);
    if (mine) pick('Scegli la tua squadra', g.cols[g.start], ({ form, color }) => choose(g, form, color));
  } else status(pre + (mine ? `TOCCA A TE: ${shots(g.left)}` : `${me === WATCH ? 'Stai guardando. ' : 'Aspetta: '}tocca a ${g.names[g.turn]}`), mine);
  resize();
}

// Pannello di scelta; next costruisce la nuova versione della partita da inviare.
function pick(title, taken, next) {
  $('pickTitle').textContent = title;
  const choice = mountPicker($('pickBox'), { form: g.forms[me] ?? 0, color: g.cols[me] ?? 1, taken });
  $('pick').hidden = false;
  $('pickOk').disabled = false;
  $('pickOk').onclick = async () => {
    $('pickOk').disabled = true;
    lock();
    if (!await send(next(choice()))) return;
    show(); free();
  };
}

// ---------- movimento ----------
function animate(from, move) {
  const s = createSim(from, move);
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
    hidden();
  });
}

// Invia la partita aggiornata al gruppo. Se fallisce, il colpo resta salvato e riparte alla riapertura.
async function send(next) {
  g = next;                        // versione già valida per chi gioca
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
  lock();
  const next = advance(g, { p, vx, vy }), step = next.steps.at(-1);
  // Salvato subito: se chiudi adesso il colpo vale lo stesso e parte alla riapertura.
  localStorage.setItem(pendingKey(), JSON.stringify({ i: next.i, n: next.n, move: step.move }));
  status('');
  await animate(step.from, step.move);
  const sent = send(next);         // tutto fermo: la mossa parte da sola
  await celebrate(next, step);
  if (!await sent) return;
  show(); free();
}

// Rivede i colpi indicati, uno dopo l'altro.
async function playSteps(steps) {
  $('again').hidden = true;
  $('pick').hidden = true;
  header(g.base);
  for (const [k, step] of steps.entries()) {
    const left = g.steps.length > 1 ? ` (${g.steps.indexOf(step) + 1} di ${g.steps.length})` : '';
    status(`Colpo di ${g.names[g.by]}${left}`);
    pos = step.from; draw();
    await wait(k ? 350 : 500);
    await animate(step.from, step.move);
    await celebrate(g, step);
    if (step.result === 'foul' || step.result === 'far') await wait(700);
  }
}

// Coriandoli e scritta per chi ha segnato.
async function celebrate(game, step) {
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
  ctx.strokeStyle = '#ffffffc0'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, CORNER);
  ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
  ctx.moveTo(W / 2 + 75, H / 2); ctx.arc(W / 2, H / 2, 75, 0, 7);
  ctx.rect(170, 0, 340, 130); ctx.rect(170, H - 130, 340, 130);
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
    if (canPlay && t === me) {     // anello attorno alle pedine che puoi muovere
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = i === BALL ? '#fff' : look(t).hex;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.lineWidth = i === BALL ? 2 : 3;
    ctx.strokeStyle = i === BALL ? '#222' : look(t).ink;
    ctx.stroke();
    if (i === BALL) return;
    ctx.fillStyle = look(t).ink; ctx.font = '700 18px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(i % 11 + 1, x, y + 1);
  });

  if (party) drawParty();
  if (aim) {
    const [x, y] = view(pos[aim.p]), len = Math.hypot(aim.dx, aim.dy);
    if (len < MIN_PULL) return;
    const f = Math.min(len, PULL) / PULL, ux = -aim.dx / len, uy = -aim.dy / len, r = radius(aim.p);
    const ex = x + ux * (r + 160 * f), ey = y + uy * (r + 160 * f);
    ctx.strokeStyle = ctx.fillStyle = `hsl(${60 - 60 * f} 100% 60%)`; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + ux * r, y + uy * r); ctx.lineTo(ex, ey); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(ex + ux * 20, ey + uy * 20);
    ctx.lineTo(ex - uy * 14, ey + ux * 14); ctx.lineTo(ex + uy * 14, ey - ux * 14); ctx.fill();
    // Forza in percentuale, sempre dentro il campo.
    const tx = Math.max(60, Math.min(W - 60, ex + ux * 60)), ty = Math.max(30, Math.min(H - 30, ey + uy * 50));
    ctx.font = '800 40px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.strokeStyle = '#14301f'; ctx.fillStyle = '#fff';
    const label = `${Math.round(f * 100)}%`;
    ctx.strokeText(label, tx, ty); ctx.fillText(label, tx, ty);
  }
}

// ---------- comandi: trascina indietro come una fionda e rilascia ----------
const point = e => {
  const b = canvas.getBoundingClientRect();
  return [(e.clientX - b.left) / scale - MX, (e.clientY - b.top) / scale - MY];
};
canvas.addEventListener('pointerdown', e => {
  if (aim || !myTurn()) return;
  const [x, y] = point(e);
  let best = -1, bd = Infinity;
  for (let i = me * 11; i < me * 11 + 11; i++) {
    const [px, py] = view(pos[i]), d = Math.hypot(px - x, py - y) - radius(i);
    if (d < bd) { bd = d; best = i; }
  }
  if (bd > 18) return;
  canvas.setPointerCapture(e.pointerId);
  aim = { p: best, x, y, dx: 0, dy: 0 };
});
canvas.addEventListener('pointermove', e => {
  if (!aim) return;
  const [x, y] = point(e);
  aim.dx = x - aim.x; aim.dy = y - aim.y;
  draw();
});
canvas.addEventListener('pointercancel', () => { aim = null; draw(); });
canvas.addEventListener('pointerup', () => {
  if (!aim) return;
  const { p, dx, dy } = aim, len = Math.hypot(dx, dy);
  aim = null;
  if (len < MIN_PULL) return draw();
  const v = (Math.min(len, PULL) / PULL) * (MAX_V - 2), s = flip() ? 1 : -1;
  flick(p, Math.round(s * dx / len * v), Math.round(s * dy / len * v));
});

$('again').addEventListener('click', () => {
  $('again').hidden = true;
  pick('Rivincita: scegli la tua squadra', null, ({ form, color }) => newGame({
    names: g.names, start: me, form, color, tally: record(g), i: Math.max(Date.now(), g.i + 1),
  }));
});

// ---------- avvio ----------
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
