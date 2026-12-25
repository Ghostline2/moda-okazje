/* GHOSTLINE - kreator fitow: skladasz zestaw jak komputer w konfiguratorze */
(function () {
'use strict';
const $ = id => document.getElementById(id);
if (!$('fitSec')) return;
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const low = s => String(s).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const link = i => { const u = i.best.aff || i.best.url || ''; return /^https?:\/\//i.test(u) ? u : '#'; };
const zl = n => n.toLocaleString('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' zł';

const SLOTS = [
  {id: 'cap', name: 'Czapka', match: /czap/},
  {id: 'top', name: 'Góra', match: /bluz|koszul|swetr/},
  {id: 'jacket', name: 'Kurtka', match: /kurtk|kamizel/},
  {id: 'bottom', name: 'Spodnie', match: /spodn|szort/},
  {id: 'shoes', name: 'Buty', match: /but|klapk/},
  {id: 'extra', name: 'Dodatki', match: /skarpet|plecak|torb/}
];
let fit = {}, forWho = 'Męskie', openSlot = null;
try { const s = JSON.parse(localStorage.getItem('gl_fit') || '{}'); fit = s.fit || {}; forWho = s.forWho || forWho; } catch (e) {}
const save = () => { try { localStorage.setItem('gl_fit', JSON.stringify({fit, forWho})); } catch (e) {} };

const all = () => window.GHOSTLINE_ITEMS || [];
const favs = () => window.GHOSTLINE_FAVS || new Set();
const fits = i => i.gender === forWho || i.gender === 'Unisex';
const pool = slot => all().filter(i => SLOTS.find(s => s.id === slot).match.test(low(i.category)) && fits(i));
const byKey = k => all().find(i => i.key === k);

function render() {
  let total = 0, count = 0, unknown = 0;
  $('fitRows').innerHTML = SLOTS.map(s => {
    const i = fit[s.id] && byKey(fit[s.id]);
    if (!i) return `<li class="fit-row"><span class="fit-slot">${s.name}</span><span class="fit-empty">Nic nie wybrano</span><button type="button" class="chip" data-pick="${s.id}">+ Wybierz</button></li>`;
    count++;
    if (i.best.price) total += i.best.price; else unknown++;
    return `<li class="fit-row"><span class="fit-slot">${s.name}</span>
      <span class="fit-item">${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ''}<span>${esc(i.name)}<small>${i.best.price ? zl(i.best.price) : 'sprawdź cenę'}${i.best.shop ? ' · ' + esc(i.best.shop) : ''}</small></span></span>
      <span class="fit-actions"><a class="chip fit-buy" href="${esc(link(i))}" target="_blank" rel="sponsored nofollow noopener">Kup</a><button type="button" class="chip" data-pick="${s.id}">Zmień</button><button type="button" class="chip" data-drop="${s.id}" aria-label="Usuń z fitu: ${s.name}">✕</button></span></li>`;
  }).join('');
  $('fitTotal').textContent = zl(total);
  $('fitInfo').textContent = count ? `Rzeczy w ficie: ${count}` + (unknown ? `. Bez ceny: ${unknown}, nie ma ich w sumie.` : '.') : 'Wybierz pierwszą rzecz albo gotowy fit.';
  $('fitClear').hidden = !count;
  document.querySelectorAll('[data-who]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.who === forWho)));
}

/* ---- gotowe propozycje, skladane z aktualnego katalogu (tylko rzeczy z cena i zdjeciem) ---- */
const black = i => /czarn|black/.test(low(i.name));
const byPrice = (a, b) => a.best.price - b.best.price;
const middle = l => l.sort(byPrice)[Math.floor(l.length / 2)];
/* fity marek: najpierw rzeczy z cena, a gdy ich brak, tez bez ceny */
const brandPick = l => { const p = l.filter(i => i.best.price); return p.length ? middle(p) : l[0]; };
const PRESETS = [
  {name: 'Budżetowy', slots: ['top', 'bottom', 'shoes'], pick: l => l.sort(byPrice)[0]},
  {name: 'Total black', slots: ['top', 'bottom', 'shoes'], filter: black, pick: middle},
  {name: 'Na zimę', slots: ['cap', 'top', 'jacket', 'bottom', 'shoes'], pick: middle},
  {name: 'Jordan', slots: ['top', 'bottom', 'shoes'], filter: i => /jordan/.test(low(i.name)), pick: brandPick, anyPrice: true},
  {name: 'Adidas', slots: ['top', 'bottom', 'shoes'], filter: i => /adidas/.test(low(i.name)), pick: brandPick, anyPrice: true},
  {name: 'Nike', slots: ['top', 'bottom', 'shoes'], filter: i => /nike/.test(low(i.name)), pick: brandPick, anyPrice: true}
];
function build(p) {
  const out = {};
  for (const slot of p.slots) {
    const l = pool(slot).filter(i => (p.anyPrice || i.best.price) && i.image && (!p.filter || p.filter(i)));
    if (l.length) out[slot] = p.pick(l);
  }
  return out;
}
function presets() {
  $('fitPresets').innerHTML = PRESETS.map((p, n) => {
    const items = Object.values(build(p));
    if (items.length < 3) return '';
    return `<button type="button" class="fit-preset" data-preset="${n}"><span class="fit-thumbs">${items.slice(0, 4).map(i => `<img src="${esc(i.image)}" alt="" loading="lazy">`).join('')}</span><b>${p.name}</b><small>${items.length} rzeczy · ${items.every(i => i.best.price) ? zl(items.reduce((s, i) => s + i.best.price, 0)) : 'ceny w sklepach'}</small></button>`;
  }).join('');
}

/* ---- okno wyboru produktu ---- */
function list() {
  const words = low($('fitSearch').value).split(/\s+/).filter(Boolean);
  const f = favs();
  const l = pool(openSlot).filter(i => words.every(w => low(i.name + ' ' + i.brand).includes(w)))
    .sort((a, b) => f.has(b.key) - f.has(a.key) || (a.best.price || Infinity) - (b.best.price || Infinity) || 0);
  $('fitList').innerHTML = l.slice(0, 60).map(i => `<button type="button" class="fit-card" data-key="${esc(i.key)}">
    ${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ''}<span>${f.has(i.key) ? '♥ ' : ''}${esc(i.name)}</span><b>${i.best.price ? zl(i.best.price) : 'sprawdź cenę'}</b></button>`).join('') +
    (l.length > 60 ? `<p>Pokazano 60 z ${l.length}. Wpisz markę lub model, żeby zawęzić.</p>` : '') || '<p>Brak produktów w tej kategorii.</p>';
}

$('fitSec').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.pick) {
    openSlot = d.pick;
    $('fitDialogTitle').textContent = 'Wybierz: ' + SLOTS.find(s => s.id === openSlot).name;
    $('fitSearch').value = '';
    list(); $('fitDialog').showModal();
  } else if (d.key) { fit[openSlot] = d.key; $('fitDialog').close(); save(); render(); }
  else if (d.drop) { delete fit[d.drop]; save(); render(); }
  else if (d.preset) {
    fit = Object.fromEntries(Object.entries(build(PRESETS[d.preset])).map(([slot, i]) => [slot, i.key]));
    save(); render(); $('fitRows').scrollIntoView({behavior: 'smooth', block: 'center'});
  } else if (d.who) { forWho = d.who; fit = {}; save(); presets(); render(); }
  else if (b.id === 'fitClear') { fit = {}; save(); render(); }
  else if (b.id === 'fitClose') $('fitDialog').close();
  else if (b.id === 'fitFromFavs') {
    for (const s of SLOTS) { const i = pool(s.id).find(x => favs().has(x.key)); if (i) fit[s.id] = i.key; }
    save(); render();
    if (!SLOTS.some(s => fit[s.id])) $('fitInfo').textContent = 'W ulubionych nie ma jeszcze nic dla tej grupy. Kliknij ♡ przy produkcie.';
  }
});
$('fitSearch').addEventListener('input', list);
const start = () => { presets(); render(); };
window.addEventListener('gl-products-ready', start);
if (window.GHOSTLINE_ITEMS) start();
})();
