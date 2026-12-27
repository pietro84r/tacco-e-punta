// Allenamento del portiere: un tiro di prova e cinque veri. Restituisce [riflessi, area], da 1 a 5.
const $ = id => document.getElementById(id);
const VW = 360, VH = 330, G = { l: 30, r: 330, t: 110, b: 300 };  // porta vista dal portiere
const FLIGHT = 1000, REAL = 5;                                    // durata del tiro in millisecondi

const level = (v, limits) => 5 - limits.filter(x => v > x).length;
// ms = prontezza del tocco, miss = distanza dal punto d'arrivo (1 = larghezza della porta)
export const rate = (ms, miss) => [level(ms, [420, 520, 640, 800]), level(miss, [0.07, 0.12, 0.18, 0.26])];
// Media dei tiri; un tocco in anticipo o mancato vale zero.
export const total = shots => [0, 1].map(k => Math.max(1, Math.min(5, Math.round(shots.reduce((s, x) => s + x[k], 0) / shots.length))));

export function train(hex) {
  const box = $('train'), c = $('trainField'), ctx = c.getContext('2d'), say = t => { $('trainMsg').textContent = t; };
  const go = $('trainGo'), dpr = devicePixelRatio || 1;
  c.width = VW * dpr; c.height = VH * dpr;
  let shot = null, raf = 0, timer = 0, n = 0, finish = null, tap = null;
  const shots = [];

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2f8f4e'; ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = '#1d4a30'; ctx.fillRect(0, 0, VW, 60);
    ctx.strokeStyle = '#ffffff60'; ctx.lineWidth = 2; ctx.strokeRect(120, 60, 120, 24);
    ctx.fillStyle = '#ffffff14'; ctx.fillRect(G.l, G.t, G.r - G.l, G.b - G.t);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(G.l, G.b); ctx.lineTo(G.l, G.t); ctx.lineTo(G.r, G.t); ctx.lineTo(G.r, G.b); ctx.stroke();
    let x = VW / 2, y = 72, r = 5;
    if (shot?.t0) {
      const k = Math.min(1, (now - shot.t0) / FLIGHT), s = k * (0.45 + 0.55 * k);  // si avvicina accelerando
      x += (shot.x - x) * s; y += (shot.y - y) * s; r += 17 * s;
    }
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    if (tap) {                                  // dove hai toccato e dove arrivava davvero
      ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 3; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(tap.to[0], tap.to[1], 22, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = hex; ctx.strokeStyle = '#fff';
      ctx.beginPath(); ctx.arc(tap.at[0], tap.at[1], 14, 0, 7); ctx.fill(); ctx.stroke();
    }
  }
  const loop = now => {
    draw(now);
    if (shot?.t0 && now - shot.t0 > FLIGHT + 150) return end([0, 0], 'Troppo tardi!');
    if (shot) raf = requestAnimationFrame(loop);
  };

  function next() {
    cancelAnimationFrame(raf); clearTimeout(timer);
    tap = null; go.hidden = true;
    shot = { x: G.l + 25 + Math.random() * (G.r - G.l - 50), y: G.t + 25 + Math.random() * (G.b - G.t - 40), t0: 0 };
    say(`${n ? `Tiro ${n} di ${REAL}` : 'Tiro di prova'}: aspetta…`);
    timer = setTimeout(() => { if (shot) shot.t0 = performance.now(); }, 900 + Math.random() * 1800);
    raf = requestAnimationFrame(loop);
  }

  function end(result, text) {
    cancelAnimationFrame(raf); clearTimeout(timer);
    shot = null; draw(0);
    if (n) shots.push(result);
    say(`${text} Riflessi ${result[0]}, area ${result[1]}.`);
    n++;
    if (n === 1) { go.textContent = 'Inizia i 5 tiri'; go.hidden = false; go.onclick = next; return; }
    if (n <= REAL) { timer = setTimeout(next, 1300); return; }
    const skill = total(shots);
    say(`Il tuo portiere: riflessi ${skill[0]} su 5, area di parata ${skill[1]} su 5.`);
    go.textContent = 'Fatto'; go.hidden = false; go.onclick = () => finish(skill);
  }

  const touch = e => {
    if (!shot) return;
    const b = c.getBoundingClientRect(), at = [(e.clientX - b.left) / b.width * VW, (e.clientY - b.top) / b.height * VH];
    if (!shot.t0) return end([0, 0], 'Troppo presto!');
    const now = performance.now(), ms = now - shot.t0, to = [shot.x, shot.y];
    tap = { at, to };
    const miss = Math.hypot(at[0] - to[0], at[1] - to[1]) / (G.r - G.l);
    end(rate(ms, miss), miss < 0.12 ? 'Parata!' : miss < 0.26 ? 'Quasi!' : 'Lontano.');
  };
  const hidden = () => { if (document.hidden && shot) { cancelAnimationFrame(raf); clearTimeout(timer); shot = null; } else if (!document.hidden && !shot && go.hidden) next(); };

  return new Promise(resolve => {
    const cancel = e => { if (n > 0 || shot) e.preventDefault(); else finish(null); };  // iniziato: si finisce
    finish = skill => {
      cancelAnimationFrame(raf); clearTimeout(timer);
      c.removeEventListener('pointerdown', touch); box.removeEventListener('cancel', cancel);
      document.removeEventListener('visibilitychange', hidden);
      box.close(); resolve(skill);
    };
    c.addEventListener('pointerdown', touch);
    box.addEventListener('cancel', cancel);
    document.addEventListener('visibilitychange', hidden);
    say('Tocca il punto della porta in cui sta arrivando la palla. Conta quanto sei veloce e quanto sei preciso.');
    go.textContent = 'Tiro di prova'; go.hidden = false; go.onclick = next;
    box.showModal(); draw(0);
  });
}
