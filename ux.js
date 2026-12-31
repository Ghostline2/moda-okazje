/* GHOSTLINE - usprawnienia przegladania (korzysta z funkcji i danych z index.html) */
(function () {
'use strict';
const $ = id => document.getElementById(id);
let seen = [];
try { seen = JSON.parse(localStorage.getItem('gl_seen') || '[]'); } catch (e) {}
const byKey = k => items.find(i => i.key === k);

function renderSeen() {
  const list = seen.map(byKey).filter(Boolean);
  $('seenSec').hidden = !list.length;
  $('seen').innerHTML = list.map(i => cardHTML(i)).join('');
  bindImgs($('seen'));
}

/* szybki podglad z podobnymi rzeczami */
function open(key) {
  const i = byKey(key);
  if (!i) return;
  const words = new Set(norm(i.name).split(/\s+/).filter(w => w.length > 3));
  const score = o => norm(o.name).split(/\s+/).filter(w => words.has(w)).length;
  const similar = items.filter(o => o !== i && o.category === i.category && o.gender === i.gender)
    .sort((a, b) => score(b) - score(a) || Math.abs(a.best.price - i.best.price) - Math.abs(b.best.price - i.best.price)).slice(0, 4);
  const on = favs.has(i.key);
  $('quickBody').innerHTML = `<div class="q-top"><div class="q-pic">${i.image ? `<img src="${esc(i.image)}" alt="${esc(i.name)}">` : ''}</div>
    <div class="q-info"><p class="q-meta">${esc([i.category, i.brand, i.gender].filter(Boolean).join(', '))}</p><h3>${esc(i.name)}</h3>
    <p class="price">${money(Number(i.best.price))}</p><p class="shop">Cena potwierdzona w: ${esc(i.best.shop)}. Bez kosztu dostawy.</p>
    <a class="btn" href="${esc(safe(i.best.aff || i.best.url))}" target="_blank" rel="sponsored nofollow noopener">Kup w ${esc(i.best.shop)}</a>
    <div class="q-actions"><button type="button" class="chip fav-q" data-fav="${esc(i.key)}">${on ? '♥ W ulubionych' : '♡ Dodaj do ulubionych'}</button></div></div></div>
    ${similar.length ? `<h4>Podobne</h4><div class="q-similar">${similar.map(s => `<button type="button" data-open="${esc(s.key)}">${s.image ? `<img src="${esc(s.image)}" alt="" loading="lazy">` : ''}<span>${esc(s.name)}</span><b>${money(Number(s.best.price))}</b></button>`).join('')}</div>` : ''}`;
  if (!$('quick').open) $('quick').showModal();
  $('quick').scrollTop = 0;
  seen = [key, ...seen.filter(k => k !== key)].slice(0, 10);
  try { localStorage.setItem('gl_seen', JSON.stringify(seen)); } catch (e) {}
  renderSeen();
}

document.addEventListener('click', e => {
  const card = e.target.closest('.card');
  if (card && e.target.closest('.pic img, .name')) return open(card.querySelector('.fav').dataset.key);
  const o = e.target.closest('[data-open]');
  if (o) return open(o.dataset.open);
  const f = e.target.closest('[data-fav]');
  if (f) {
    const k = f.dataset.fav;
    favs.has(k) ? favs.delete(k) : favs.add(k);
    saveFavs(); renderGrid(); renderDeals(); renderFavs(); renderSeen();
    f.textContent = favs.has(k) ? '♥ W ulubionych' : '♡ Dodaj do ulubionych';
  }
  if (e.target.closest('.fav')) renderSeen();
  if (e.target === $('quick') || e.target.closest('#quickClose')) $('quick').close();
});

$('surprise').addEventListener('click', () => { if (items.length) open(items[Math.floor(Math.random() * items.length)].key); });

/* kategorie pod reka nad lista */
function cats() {
  const list = ['all', ...new Set(items.map(i => i.category))];
  $('cats').innerHTML = list.map(c => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${cat === c}">${esc(c === 'all' ? 'Wszystko' : (catCfg[c] || {}).label || c)}</button>`).join('');
}
$('cats').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  cat = b.dataset.cat; limit = PAGE; renderTiles(); renderGrid(); cats(); $('listH').scrollIntoView();
});
$('tiles').addEventListener('click', () => setTimeout(cats, 0));

/* dalsze produkty doczytuja sie same przy przewijaniu */
if ('IntersectionObserver' in window && !window.matchMedia('(hover: none), (pointer: coarse)').matches) {
  new IntersectionObserver(es => { if (es[0].isIntersecting && !$('more').hidden && items.length) $('more').click(); }, {rootMargin: '600px'}).observe($('more'));
}
const top = $('toTop');
addEventListener('scroll', () => { top.hidden = scrollY < 1200; }, {passive: true});
top.addEventListener('click', () => scrollTo({top: 0, behavior: 'smooth'}));
addEventListener('keydown', e => {
  if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !$('quick').open) { e.preventDefault(); $('q').focus(); }
});

const start = () => { cats(); renderSeen(); };
addEventListener('gl-products-ready', start);
if (window.GHOSTLINE_ITEMS) start();
})();
