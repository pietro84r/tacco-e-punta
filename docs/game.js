import { W, H, GOAL_L, GOAL_R, CORNER, ZONE, BALL, MAX_V, radius, teamOf, kickoff, createSim, step } from './physics.js';
import { newGame, advance, newer } from './state.js';
import { publish, fetchGame, enroll, WATCH } from './telegram.js';

const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const COLORS = ['#d7263d', '#1f5fd1'];
const MX = 20, MY = 44;           // margini attorno al campo
const PULL = 220, MIN_PULL = 22;  // trascinamento per la forza massima / per annullare

let room = null, g = null, me = 0; // gruppo, partita, la mia squadra
let pos = kickoff(0);              // posizioni disegnate
let aim = null, busy = true, scale = 1, save = () => {};
const pendingKey = () => `colpo:${room.c}/${me}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const myTurn = () => g && !busy && !g.over && g.turn === me;

// ---------- testo ----------
const EVENTS = {
  foul: ['Fallo: hai toccato prima l\'avversario', 'Fallo dell\'avversario'],
  far: ['Tiro da troppo lontano: gol annullato', 'Gol avversario annullato: tiro da lontano'],
  goal: ['Gol!', 'Gol dell\'avversario'], own: ['Autogol', 'Autogol dell\'avversario'],
};
function status(text, mine = false) { $('status').textContent = text; $('status').className = mine ? 'mine' : ''; }
function show() {
  pos = g.pos;
  $('n0').textContent = g.names[0];
  $('n1').textContent = g.names[1];
  $('score').textContent = `${g.score[0]} – ${g.score[1]}`;
  const lost = g.over && g.score[me] < g.score[1 - me];
  $('again').hidden = !lost;       // la rivincita la chiede chi ha perso
  const ev = me !== WATCH && EVENTS[g.result]?.[g.by === me ? 0 : 1];
  if (me === WATCH) status(g.over ? `Ha vinto ${g.names[g.score[0] > g.score[1] ? 0 : 1]}` : `Stai guardando. Tocca a ${g.names[g.turn]}`);
  else if (g.over) status(lost ? 'Hai perso' : 'Hai vinto!', true);
  else status((ev ? `${ev}. ` : '') + (g.turn === me ? 'Tocca a te' : `Tocca a ${g.names[1 - me]}`), g.turn === me);
  resize();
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
  g = next;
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
  busy = true;
  const next = advance(g, { p, vx, vy });
  // Salvato subito: se chiudi adesso il colpo vale lo stesso e parte alla riapertura.
  localStorage.setItem(pendingKey(), JSON.stringify({ i: next.i, n: next.n, move: next.move }));
  status('');
  await animate(g.pos, next.move);
  if (!await send(next)) return;   // tutto fermo: la mossa parte da sola
  show();
  busy = false; draw();
}

async function replay() {
  busy = true;
  status(`Colpo di ${g.names[g.by]}`);
  $('again').hidden = true;
  pos = g.from; draw();
  await wait(500);
  await animate(g.from, g.move);
  if (g.result !== 'ok') await wait(700);
}

// Mostra una versione appena ricevuta, rivedendo il colpo dell'avversario.
async function receive(v, before) {
  const tampered = before && v.i === before.i && v.n === before.n + 1 &&
    JSON.stringify([v.from, v.base]) !== JSON.stringify([before.pos, before.score]);
  g = v;
  save(room, g);
  if (g.move && g.by !== me) await replay();
  show();
  if (tampered) status('Attenzione: le posizioni non corrispondono al tuo ultimo colpo', true);
  busy = false; draw();
}

async function poll() {
  for (;;) {
    await wait(4000);
    if (busy || document.hidden || myTurn()) continue;
    try {
      const v = await fetchGame(room, g);
      if (!busy && (v.i !== g.i || v.n !== g.n)) { busy = true; await receive(v, g); }
      if (!busy && me !== WATCH) await enroll(room, () => g);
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
    ctx.fillStyle = i === BALL ? '#fff' : COLORS[t];
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.lineWidth = i === BALL ? 2 : 3;
    ctx.strokeStyle = i === BALL ? '#222' : canPlay && t === me ? '#ffd84d' : '#fff';
    ctx.stroke();
    if (i === BALL) return;
    ctx.fillStyle = '#fff'; ctx.font = '700 18px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(i % 11 + 1, x, y + 1);
  });

  if (aim) {
    const [x, y] = view(pos[aim.p]), len = Math.hypot(aim.dx, aim.dy);
    if (len < MIN_PULL) return;
    const f = Math.min(len, PULL) / PULL, ux = -aim.dx / len, uy = -aim.dy / len, r = radius(aim.p);
    const ex = x + ux * (r + 160 * f), ey = y + uy * (r + 160 * f);
    ctx.strokeStyle = ctx.fillStyle = `hsl(${60 - 60 * f} 100% 60%)`; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + ux * r, y + uy * r); ctx.lineTo(ex, ey); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(ex + ux * 20, ey + uy * 20);
    ctx.lineTo(ex - uy * 14, ey + ux * 14); ctx.lineTo(ex + uy * 14, ey - ux * 14); ctx.fill();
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

$('again').addEventListener('click', async () => {
  busy = true;
  $('again').hidden = true;
  if (!await send(newGame(...g.names, Math.max(Date.now(), g.i + 1)))) return;
  show();
  busy = false; draw();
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

  // Un colpo già tirato ma non arrivato al gruppo: lo invio adesso.
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(pendingKey())); } catch { /* ignora */ }
  if (saved && saved.i === v.i && (saved.n === v.n + 1 || (saved.n === v.n && v.by === me))) {
    if (!await send(saved.n === v.n ? v : advance(v, saved.move))) return;
    show(); busy = false; draw();
  } else {
    localStorage.removeItem(pendingKey());
    await receive(v, known);
  }
  if (me !== WATCH) enroll(room, () => g).then(() => save(room, g)).catch(() => {});
  poll();
}
