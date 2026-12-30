/* GHOSTLINE — lokalne funkcje: lista polowania, historia cen, GHOST DROP i generator stylowek. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number(n).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})+' zł';
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??f}catch{return f}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
let watch=read('gl_watchlist',[]),selectedKey=null,style='streetwear',gender='Męskie';
const all=()=>window.GHOSTLINE_ITEMS||[];
const byKey=k=>all().find(i=>i.key===k);
const link=i=>{const u=i?.best?.aff||i?.best?.url||'';return /^https?:\/\//i.test(u)?u:'#'};
const img=i=>i?.image?'<img src="'+esc(i.image)+'" alt="" loading="lazy">':'<div class="empty">Brak zdjęcia</div>';
function renderHistory(){
 const host=$('priceHistory');if(!host)return;
 if(!watch.length){host.innerHTML='<div class="empty">Dodaj produkt do listy „Poluję na to”, aby zobaczyć jego historię.</div>';return}
 const history=window.GHOSTLINE_HISTORY||{};
 host.innerHTML=watch.map(w=>{const i=byKey(w.key);if(!i)return '';
 const entries=Object.entries(history[i.best.url||w.key]||{}).sort((a,b)=>a[0].localeCompare(b[0])).filter(x=>Number(x[1])>0);
 if(!entries.length)return '<article class="history-card"><b>'+esc(i.name)+'</b><div class="history-current">'+money(i.best.price)+'</div><p class="history-note">Brak zapisanych pomiarów dla tego produktu.</p></article>';
 const vals=entries.map(x=>Number(x[1])),min=Math.min(...vals),max=Math.max(...vals),span=max-min||1;
 const pts=vals.map((v,n)=>(8+n/Math.max(1,vals.length-1)*284).toFixed(1)+','+(65-(v-min)/span*48).toFixed(1)).join(' ');
 return '<article class="history-card"><b>'+esc(i.name)+'</b><div class="history-current">'+money(i.best.price)+'</div><svg viewBox="0 0 300 78" role="img" aria-label="Wykres zapisanych cen"><line x1="8" y1="66" x2="292" y2="66" stroke="#50566d"/><polyline points="'+pts+'" fill="none" stroke="#9dabff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><div class="history-stats"><span>Min. '+money(min)+'</span><span>Max. '+money(max)+'</span></div><div class="history-note">'+esc(entries[0][0])+' — '+esc(entries[entries.length-1][0])+' · '+entries.length+' pomiarów</div></article>';
 }).join('')||'<div class="empty">Brak danych historii.</div>';
}
function notifyTargetHits(){
 if(!('Notification' in window)||Notification.permission!=='granted')return;
 watch.forEach(w=>{
  const i=byKey(w.key);if(!i||Number(i.best.price)>Number(w.target))return;
  const stamp='gl_notified_'+w.key+'_'+Number(w.target);
  if(localStorage.getItem(stamp))return;
  try{
   new Notification('GHOSTLINE · cena osiągnięta',{body:i.name+' kosztuje teraz '+money(i.best.price)+'. Twój cel: '+money(w.target)+'.'});
   localStorage.setItem(stamp,'1');
  }catch(e){}
 });
}
function renderWatch(){
 const host=$('watchList');if(!host)return;
 watch=watch.filter(w=>w&&w.key&&Number(w.target)>0);save('gl_watchlist',watch);
 if(!watch.length){host.innerHTML='<div class="empty">Nie masz jeszcze celów cenowych. Kliknij ◎ przy produkcie i ustaw cenę, za którą chcesz go kupić.</div>';renderHistory();return}
 host.innerHTML=watch.map(w=>{const i=byKey(w.key);if(!i)return '<article class="watch-card"><div class="watch-meta">Produkt nie jest już w aktualnym katalogu.</div><button class="remove-watch" type="button" data-unwatch="'+esc(w.key)+'">Usuń</button></article>';
 const price=Number(i.best.price),hit=price<=Number(w.target);
 return '<article class="watch-card">'+img(i)+'<div><b>'+esc(i.name)+'</b><div class="watch-meta">'+esc(i.best.shop||'')+'</div><div class="watch-meta">Teraz: <strong>'+money(price)+'</strong></div><div class="watch-meta">Twój cel: <strong>'+money(w.target)+'</strong></div><div class="watch-meta">'+(hit?'<span style="color:#a7e3b2;font-weight:700">✓ Cena osiągnęła Twój cel</span>':'Brakuje '+money(price-Number(w.target)))+'</div><div class="watch-actions"><a href="'+esc(link(i))+'" target="_blank" rel="sponsored nofollow noopener">Sprawdź ofertę</a><button type="button" data-edit-watch="'+esc(w.key)+'">Zmień cel</button><button type="button" class="remove-watch" data-unwatch="'+esc(w.key)+'">Usuń</button></div></div></article>';
 }).join('');renderHistory();notifyTargetHits();
}
function openWatch(key){const i=byKey(key);if(!i)return;selectedKey=key;const old=watch.find(w=>w.key===key);$('watchProductName').textContent=i.name+' · aktualnie '+money(i.best.price);$('watchTarget').value=old?old.target:Math.max(1,Math.floor(Number(i.best.price)*.85));$('watchDialog').showModal()}
$('watchForm')?.addEventListener('submit',e=>{e.preventDefault();const target=Number($('watchTarget').value);if(!selectedKey||!Number.isFinite(target)||target<=0)return;const old=watch.find(w=>w.key===selectedKey);if(old)old.target=target;else watch.unshift({key:selectedKey,target,createdAt:new Date().toISOString()});save('gl_watchlist',watch);if('Notification' in window && Notification.permission==='default'){Notification.requestPermission().then(()=>notifyTargetHits()).catch(()=>{});}else{notifyTargetHits();}$('watchDialog').close();renderWatch()});
$('watchClose')?.addEventListener('click',()=>$('watchDialog').close());
document.addEventListener('click',e=>{const add=e.target.closest('[data-watch-key]');if(add){openWatch(add.dataset.watchKey);return}const edit=e.target.closest('[data-edit-watch]');if(edit){openWatch(edit.dataset.editWatch);return}const remove=e.target.closest('[data-unwatch]');if(remove){watch=watch.filter(w=>w.key!==remove.dataset.unwatch);save('gl_watchlist',watch);renderWatch()}});
function renderDrop(){
 const host=$('ghostDrop');if(!host)return;const list=all(),terms=/jordan|dunk|air force|samba|gazelle|campus|carhartt|salomon|shox|990|9060|1906|retro|classic|originals|tech fleece|air max/i;
 const chosen=[],used=new Set(),picks=list.filter(i=>terms.test(i.name)).sort((a,b)=>(b.st.drop||0)-(a.st.drop||0));
 for(const i of picks){if(!used.has(i.key)){chosen.push(i);used.add(i.key)}if(chosen.length>=8)break}
 if(chosen.length<8)for(const i of list.slice().sort((a,b)=>Number(a.best.price)-Number(b.best.price))){if(!used.has(i.key)){chosen.push(i);used.add(i.key)}if(chosen.length>=8)break}
 host.innerHTML=chosen.map(i=>'<article class="drop-card">'+img(i)+'<b>'+esc(i.name)+'</b><div class="drop-price">'+money(i.best.price)+'</div><div class="watch-meta">'+esc(i.best.shop||'')+(i.st?.drop>=3?' · -'+i.st.drop+'%':'')+'</div><a class="btn" href="'+esc(link(i))+'" target="_blank" rel="sponsored nofollow noopener">Zobacz model</a></article>').join('');
}
const styleWords={streetwear:/street|oversize|baggy|hoodie|jordan|nike|adidas|carhartt|dunk|air force|cargo|graphic|tech fleece/i,y2k:/retro|metallic|silver|cargo|baggy|track|shox|p-6000|1906|530|2000/i,minimal:/basic|plain|classic|simple|white|black|beige|cream|neutral|essential|core/i,sport:/sport|running|training|nike|adidas|puma|asics|salomon|under armour|performance/i};
const slots=[{name:'Góra',cats:/bluz|koszul|swetr|kamizel/i},{name:'Spodnie',cats:/spodn|szort/i},{name:'Buty',cats:/but|klapk/i}];
function choose(pool,rx){const scored=pool.map(i=>({i,score:(rx.test(i.name+' '+i.brand+' '+i.category)?2:0)+(i.image?1:0)})).sort((a,b)=>b.score-a.score);const top=scored.slice(0,Math.min(12,scored.length));return top.length?top[Math.floor(Math.random()*top.length)].i:null}
function generateStyle(){
 const pool=all().filter(i=>gender==='Unisex'?i.gender==='Unisex':(i.gender===gender||i.gender==='Unisex')),rx=styleWords[style],selected=[];
 for(const slot of slots){const candidates=pool.filter(i=>slot.cats.test(i.category)),item=choose(candidates.length?candidates:pool,rx);if(item&&!selected.some(x=>x.key===item.key))selected.push(item)}
 if(!selected.length){$('styleResult').innerHTML='<div class="empty">Nie udało się dobrać zestawu. Spróbuj ponownie.</div>';return}
 const total=selected.reduce((sum,i)=>sum+Number(i.best.price||0),0),names={streetwear:'Streetwear',y2k:'Y2K',minimal:'Minimal',sport:'Sport'};
 $('styleResult').innerHTML=selected.map((i,n)=>'<article class="style-card">'+img(i)+'<span class="style-slot">'+esc(slots[n]?.name||'Element zestawu')+'</span><b>'+esc(i.name)+'</b><div class="style-price">'+money(i.best.price)+'</div><div class="watch-meta">'+esc(i.best.shop||'')+'</div><a class="btn" href="'+esc(link(i))+'" target="_blank" rel="sponsored nofollow noopener">Zobacz ofertę</a></article>').join('')+'<div class="style-total"><div><strong>'+money(total)+'</strong><div>Łączna cena zestawu · bez dostawy</div></div><span>Styl: '+names[style]+'</span></div>';
}
$('styleControls')?.addEventListener('click',e=>{const b=e.target.closest('[data-style],[data-gender]');if(!b)return;if(b.dataset.style){style=b.dataset.style;$('styleControls').querySelectorAll('[data-style]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))}if(b.dataset.gender){gender=b.dataset.gender;$('styleControls').querySelectorAll('[data-gender]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))}});
$('generateStyle')?.addEventListener('click',generateStyle);
function start(){renderWatch();renderDrop()}
window.addEventListener('gl-products-ready',start);if(window.GHOSTLINE_ITEMS)start();
})();