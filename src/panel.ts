// Live tuning: move a slider while flying and feel the change at once.
import { DEFAULTS, type Tune, tune } from './sim/config';

const ROWS: [keyof Tune, string, number, number, number][] = [
  ['cruise', 'Brzina', 60, 350, 5],
  ['fast', 'Brzina na W', 80, 450, 5],
  ['slow', 'Brzina na S', 40, 250, 5],
  ['accel', 'Ubrzanje', 0.5, 12, 0.1],
  ['turnRate', 'Skretanje', 0.5, 4, 0.05],
  ['turnResponse', 'Odziv skretanja', 1, 25, 0.5],
  ['grip', 'Držanje pravca', 0.5, 20, 0.5],
  ['driftRadius', 'Veličina luka u driftu', 50, 500, 5],
  ['driftAngle', 'Ugao nosa u driftu', 30, 170, 5],
  ['driftSwing', 'Ulazak u drift', 1, 12, 0.2],
  ['driftKick', 'Guranje posle drifta', 0, 300, 10],
  ['driftMax', 'Trajanje drifta', 0.3, 4, 0.05],
  ['driftFill', 'Punjenje drifta', 0.3, 6, 0.1],
  ['boostSpeed', 'Brzina boosta', 200, 800, 10],
  ['boostTime', 'Trajanje boosta', 0.2, 2, 0.05],
  ['boostDelay', 'Čekanje na boost', 0, 6, 0.1],
  ['fireDelay', 'Čekanje na pucanj', 0.05, 0.6, 0.01],
  ['heatTime', 'Pucanje do pregrevanja', 0.5, 8, 0.1],
  ['coolTime', 'Hlađenje topa', 0.3, 6, 0.1],
  ['respawn', 'Čekanje posle pada', 0.5, 8, 0.1],
  ['damage', 'Šteta po metku', 2, 40, 1],
  ['bulletSpeed', 'Brzina metka', 300, 1200, 10],
  ['bulletLife', 'Domet metka', 0.15, 1.2, 0.01],
  ['assist', 'Pomoć pri nišanjenju', 0, 4, 0.05],
  ['follow', 'Praćenje protivnika', 0, 1, 0.05],
];
const KEY = 'craftlord-tune-7';

export function setupPanel() {
  const panel = document.getElementById('panel')!, rows = document.getElementById('rows')!, note = document.getElementById('note')!;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const [k, , lo, hi] of ROWS) if (Number.isFinite(saved[k])) tune[k] = Math.min(hi, Math.max(lo, saved[k]));
  } catch { /* storage may be blocked; defaults are fine */ }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(tune)); } catch { /* same */ } };

  const refresh: (() => void)[] = [];
  for (const [k, label, min, max, step] of ROWS) {
    const row = document.createElement('label'), name = document.createElement('span'), val = document.createElement('output'), inp = document.createElement('input');
    name.textContent = label;
    Object.assign(inp, { type: 'range', id: 'tune-' + k, min, max, step });
    const show = () => { inp.value = String(tune[k]); val.textContent = String(tune[k]); row.classList.toggle('changed', tune[k] !== DEFAULTS[k]); };
    inp.oninput = () => { tune[k] = +inp.value; show(); store(); };
    inp.onchange = () => inp.blur();
    row.append(name, val, inp); rows.append(row); refresh.push(show); show();
  }
  document.getElementById('reset')!.onclick = () => { Object.assign(tune, DEFAULTS); refresh.forEach((f) => f()); store(); note.textContent = 'Vraćeno na početno.'; };
  document.getElementById('copy')!.onclick = async () => {
    const text = JSON.stringify(tune, null, 1);
    try { await navigator.clipboard.writeText(text); note.textContent = 'Kopirano. Nalepi u chat.'; }
    catch { note.textContent = text; }
  };
  const toggle = () => { panel.hidden = !panel.hidden; };
  document.getElementById('close')!.onclick = toggle;
  document.getElementById('open')!.onclick = toggle;
  return toggle;
}
