// Scelta di formazione e colore, con anteprima della propria metà campo.
import { FORMATIONS, W, H } from './physics.js';
import { COLORS, clash } from './state.js';
import { train } from './training.js';

const SVG = 'http://www.w3.org/2000/svg';
const make = (tag, attrs = {}, ns) => {
  const e = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

// taken = colore dell'avversario (non selezionabile, come quelli troppo simili)
export function mountPicker(box, { form = 0, color = 0, taken = null, keeper = true, optional = false, onChange = () => {} } = {}) {
  let skill = null;
  const free = c => taken === null || !clash(c, taken);
  if (!free(color)) color = COLORS.findIndex((_, c) => free(c));
  const preview = make('svg', { viewBox: `0 ${H / 2} ${W} ${H / 2}`, class: 'preview', 'aria-hidden': 'true' }, SVG);
  const forms = make('div', { class: 'forms', role: 'group', 'aria-label': 'Formazione' });
  const colors = make('div', { class: 'colors', role: 'group', 'aria-label': 'Colore' });
  FORMATIONS.forEach(([name], k) => {
    const b = make('button', { type: 'button' });
    b.textContent = name;
    b.onclick = () => { form = k; paint(); };
    forms.append(b);
  });
  COLORS.forEach((c, k) => {
    const b = make('button', { type: 'button', 'aria-label': c.name, title: c.name });
    b.style.background = c.hex;
    b.disabled = !free(k);
    b.onclick = () => { color = k; paint(); };
    colors.append(b);
  });
  const drill = make('button', { type: 'button', class: 'drill' });
  drill.textContent = optional ? '🧤 Allena il portiere (facoltativo: 3 e 3)' : '🧤 Allena il portiere (5 tiri)';
  drill.onclick = async () => {
    skill = await train(COLORS[color].hex);
    if (!skill) return;
    drill.disabled = true;
    drill.textContent = `🧤 Riflessi ${skill[0]} · Area di parata ${skill[1]}`;
    onChange();
  };
  function paint() {
    [...forms.children].forEach((b, k) => b.setAttribute('aria-pressed', k === form));
    [...colors.children].forEach((b, k) => b.setAttribute('aria-pressed', k === color));
    preview.replaceChildren(...[[340, 970], ...FORMATIONS[form][1]].map(([cx, cy], k) =>
      make('circle', { cx, cy, r: k ? 20 : 26, fill: COLORS[color].hex, stroke: COLORS[color].ink, 'stroke-width': 3 }, SVG)));
  }
  box.replaceChildren(preview, forms, colors, ...(keeper ? [drill] : []));
  paint();
  return () => ({ form, color, skill: skill || undefined, ready: !keeper || optional || !!skill });
}
