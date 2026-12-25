/* GHOSTLINE - przymierzalnia 3D. Czysty WebGL, bez bibliotek i pobieranych modeli. */
(function () {
'use strict';
const root = document.getElementById('tryonSec');
if (!root) return;
const $ = id => document.getElementById(id);
const canvas = $('tryCanvas'), status = $('tryStatus');

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `
precision highp float;
uniform vec2 res;
uniform float yaw, tall, build, kc, kw, kh, lim, topE, botE, topL;
uniform vec3 skinC, hairC;
uniform int topT, botT, shoeT, capT;
uniform vec3 topC, botC, shoeC, capC;

float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float ell(vec3 p,vec3 r){float k0=length(p/r),k1=length(p/(r*r));return k0*(k0-1.)/k1;}
/* stozek zaokraglony od a (promien r1) do b (promien r2) */
float limb(vec3 p,vec3 a,vec3 b,float r1,float r2){vec3 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);return length(pa-ba*h)-mix(r1,r2,h);}
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
vec2 pick(vec2 a,float d,float id){return d<a.x?vec2(d,id):a;}

float torso(vec3 p,float fat){
  float chest=ell(p-vec3(0.,1.32,0.),vec3(.172*kc,.19,.112*kc)+fat);
  float waist=limb(p*vec3(1.,1.,1.35),vec3(0.,1.02,0.),vec3(0.,1.22,0.),.128*kw+fat,mix(.132*kw,.132*kc,.45)+fat);
  float hips=ell(p-vec3(0.,.97,0.),vec3(.158*kh,.125,.108*kh)+fat);
  float sh=limb(p,vec3(-.15*build,1.43,0.),vec3(.15*build,1.43,0.),.062+fat,.062+fat);
  return smin(smin(smin(chest,waist,.07),hips,.07),sh,.07);
}
/* rece: p.x jest juz odbite (abs) */
float arm(vec3 p,float r,float len){
  float o=max(max(kw,kh)-1.,0.)*.13;
  vec3 s=vec3(.2*build,1.425,0.),e=vec3(.285*build+o,1.14,-.005),w=vec3(.335*build+o,.875,.025);
  vec3 m=mix(s,e,clamp(len*2.,0.,1.));
  float d=limb(p,s,m,.056*lim+r,mix(.056,.04,clamp(len*2.,0.,1.))*lim+r);
  if(len>.5) d=smin(d,limb(p,e,mix(e,w,(len-.5)*2.),.04*lim+r,.029*lim+r*.9),.02);
  return d;
}
float leg(vec3 p,float r,float bottom){
  vec3 h=vec3(.083*kh,.94,0.),k=vec3(.1*kh,.52,.008),f=vec3(.112*kh,.09,-.005);
  float d=limb(p,h,k,.082*lim+r,.05*lim+r);
  float t=clamp((k.y-bottom)/(k.y-f.y),0.,1.);
  if(t>0.) d=smin(d,limb(p,k,mix(k,f,t),.05*lim+r,.034*lim+r*1.15),.025);
  return d;
}

vec2 scene(vec3 p){
  p.y/=tall; p.x/=1.; 
  vec3 a=vec3(abs(p.x),p.y,p.z);
  vec2 res_=vec2(p.y,0.); /* podloga */

  /* cialo manekina */
  float body=torso(p,0.);
  body=smin(body,limb(p,vec3(0.,1.46,0.),vec3(0.,1.58,.005),.046,.042),.025);
  float head=ell(p-vec3(0.,1.672,.008),vec3(.078,.108,.09));
  head=smin(head,ell(p-vec3(0.,1.628,.033),vec3(.053,.055,.062)),.035);
  head=smin(head,limb(p,vec3(0.,1.675,.094),vec3(0.,1.648,.103),.008,.012),.016);
  head=smin(head,ell(a-vec3(.079,1.665,-.002),vec3(.012,.028,.018)),.008);
  body=smin(body,head,.018);
  body=smin(body,arm(a,0.,1.),.035);
  vec3 hd=a-vec3(.349*build+max(max(kw,kh)-1.,0.)*.13,.805,.035);
  float hand=ell(hd,vec3(.024,.072,.038));
  hand=smin(hand,limb(a,vec3(.325*build+max(max(kw,kh)-1.,0.)*.13,.845,.05),vec3(.315*build+max(max(kw,kh)-1.,0.)*.13,.79,.072),.014,.009),.014);
  body=smin(body,hand,.028);
  body=smin(body,leg(a,0.,.09),.025);
  res_=pick(res_,body,1.);
  res_=pick(res_,ell(a-vec3(.029,1.682,.089),vec3(.011,.0065,.008)),10.);
  res_=pick(res_,limb(a,vec3(.014,1.703,.094),vec3(.046,1.701,.085),.004,.0025),11.);
  res_=pick(res_,limb(p,vec3(-.018,1.623,.088),vec3(.018,1.623,.088),.0045,.0045),12.);
  if(capT==0){
    float hr=ell(p-vec3(0.,1.70,-.006),vec3(.087,.093,.102));
    hr=max(hr,min(1.728-p.y+(p.z-.05)*.9, p.z+.02+(1.70-p.y)));
    res_=pick(res_,hr+.0025*sin(p.x*300.)*sin(p.z*260.),11.);
  }

  /* gora: 1 koszulka 2 bluza z kapturem 3 kurtka puchowa 4 sweter/longsleeve 5 koszula 6 kamizelka */
  if(topT>0){
    float fat=.014, sl=.42, hem=.9;
    if(topT==2){fat=.027;sl=.93;hem=.89;}
    if(topT==3){fat=.043;sl=.93;hem=.9;}
    if(topT==4){fat=.019;sl=.93;hem=.91;}
    if(topT==5){fat=.016;sl=.93;hem=.86;}
    if(topT==6){fat=.04;sl=0.;hem=.93;}
    fat=max(fat+topE,.004);
    hem-=topL;
    float t=torso(p,fat);
    t=smin(t,limb(p*vec3(1.,1.,1.3),vec3(0.,hem,0.),vec3(0.,1.18,0.),.158*max(kh,kw)+fat,.135*kw+fat),.05);
    if(sl>0.) t=smin(t,arm(a,fat*.85,sl),.03);
    t=max(t,hem-p.y);
    /* wyciecie na szyje */
    t=max(t,-limb(p,vec3(0.,1.47,.012),vec3(0.,1.66,.02),.056,.07));
    /* faldy materialu */
    t+=(.0022+max(topE,0.)*.035)*sin(p.y*68.+sin(p.x*23.+p.z*17.)*2.)*sin(p.x*31.+p.z*29.+p.y*12.)*smoothstep(1.24,1.02,p.y)*step(.5,float(topT!=3));
    t+=.002*sin((p.y+a.x*.8)*90.)*smoothstep(.2,.27,a.x)*smoothstep(1.24,1.12,p.y);
    if(topT==3||topT==6) t+=.011*(1.-pow(abs(sin(p.y*33.)),.35));
    if(topT==2){
      float hood=ell(p-vec3(0.,1.46,-.098),vec3(.13,.1,.07));
      float rim=length(vec2(length((p.xz-vec2(0.,-.005))*vec2(1.,1.15))-.088,p.y-1.495))-.022;
      t=smin(t,smin(hood,rim,.03),.025);
    }
    if(topT==3) t=smin(t,max(abs(length(p.xz-vec2(0.,.008))-.068)-.014,abs(p.y-1.515)-.045),.02);
    if(topT==5){
      vec3 c=a-vec3(.042,1.495,.078);c.xy=mat2(.8,-.6,.6,.8)*c.xy;
      t=smin(t,box(c,vec3(.036,.011,.018),.006),.008);
    }
    float id=2.;
    if(topT==2 && abs(a.x-.028)<.006 && p.z>.05 && p.y<1.43 && p.y>1.25) id=6.;
    if((topT==3||topT==6) && a.x<.006 && p.z>0.) id=7.;
    if(topT==5 && a.x<.02 && p.z>0.){ id=8.; if(a.x<.008 && abs(fract(p.y*11.)-.5)<.07) id=6.; }
    if(topT!=2&&topT!=5 && p.y<hem+.03) id=8.;
    if(topT==2 && (p.y<hem+.045 || (a.x>.28 && p.y<.925))) id=8.;
    /* kieszen kangurka: ciemniejszy szew na materiale */
    if(topT==2 && p.z>.04 && p.y>.975 && p.y<1.09){ float w=(.105-max(p.y-1.04,0.)*.6)*build; if(abs(a.x-w)<.005||(a.x<w&&(abs(p.y-1.088)<.004||abs(p.y-.979)<.004))) id=8.; }
    res_=pick(res_,t,id);
  }

  /* dol: 1 spodnie 2 szorty */
  if(botT>0){
    float end=botT==2?.58:.115;
    float be=max(.021+botE,.005);
    float b=max(torso(p,max(.012+botE*.7,.004)),p.y-1.045);
    b=smin(b,leg(a,be,end),.03);
    b+=max(botE,0.)*.07*sin(p.y*60.+sin(p.x*30.+p.z*20.)*2.)*smoothstep(.55,.2,p.y);
    b=max(b,end-p.y);
    b+=.0022*sin(p.y*95.+p.x*40.)*(smoothstep(.3,.14,p.y)+smoothstep(.1,0.,abs(p.y-.52)));
    float id=3.;
    if(p.y>1.01) id=9.;
    res_=pick(res_,b,id);
  }

  /* buty */
  if(shoeT>0){
    vec3 s=a-vec3(.115*kh,0.,.035);
    float up=ell(s-vec3(0.,.062,.012),vec3(.06,.058,.132));
    up=smin(up,limb(s,vec3(0.,.06,-.045),vec3(0.,.128,-.042),.056,.046),.03);
    float sole=box(s-vec3(0.,.022,.018),vec3(.038,.004,.112),.022);
    float lace=limb(s,vec3(0.,.115,.02),vec3(0.,.085,.09),.018,.012);
    res_=pick(res_,up,4.);
    res_=pick(res_,sole,6.);
    res_=pick(res_,lace,6.);
  } else {
    res_=pick(res_,ell(a-vec3(.115*kh,.045,.04),vec3(.048,.045,.115)),1.);
  }

  /* czapka */
  if(capT>0){
    float c=ell(p-vec3(0.,1.718,.002),vec3(.092,.082,.104));
    c=max(c,(1.712-p.y)+p.z*.12);
    float brim=max(ell(p-vec3(0.,1.722-.18*max(p.z-.08,0.),.108),vec3(.074,.011,.082)),.06-p.z);
    c=smin(c,brim,.008);
    c=min(c,length(p-vec3(0.,1.802,.002))-.011);
    res_=pick(res_,c,5.);
  }
  res_.x*=min(tall,1.);
  return res_;
}

vec3 normal(vec3 p){vec2 e=vec2(.0015,-.0015);return normalize(e.xyy*scene(p+e.xyy).x+e.yyx*scene(p+e.yyx).x+e.yxy*scene(p+e.yxy).x+e.xxx*scene(p+e.xxx).x);}
float shadow(vec3 ro,vec3 rd){float r=1.,t=.02;for(int i=0;i<28;i++){float h=scene(ro+rd*t).x;r=min(r,9.*h/t);t+=clamp(h,.015,.14);if(r<.02||t>2.2)break;}return clamp(r,0.,1.);}
float ao(vec3 p,vec3 n){float o=0.,s=1.;for(int i=1;i<=4;i++){float h=.022*float(i);o+=(h-scene(p+n*h).x)*s;s*=.7;}return clamp(1.-5.*o,0.,1.);}
float hash(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}

void main(){
  vec2 uv=(2.*gl_FragCoord.xy-res)/res.y;
  float c=cos(yaw),s=sin(yaw);
  vec3 ta=vec3(0.,.93,0.);
  float dist=4.6*max(1.,.62*res.y/res.x);
  vec3 ro=ta+vec3(s*dist,.22,c*dist);
  vec3 f=normalize(ta-ro),r=normalize(cross(f,vec3(0.,1.,0.))),u=cross(r,f);
  vec3 rd=normalize(f*4.05+uv.x*r+uv.y*u);

  vec3 bg=mix(vec3(.055,.055,.062),vec3(.2,.2,.23),exp(-1.6*dot(uv-vec2(0.,.1),uv-vec2(0.,.1))));
  vec3 col=bg;
  float t=2.,id=-1.;
  for(int i=0;i<110;i++){
    vec3 p=ro+rd*t;vec2 h=scene(p);
    if(h.x<.0009){id=h.y;break;}
    t+=h.x*.75;
    if(t>9.)break;
  }
  if(id>-.5){
    vec3 p=ro+rd*t, n=id<.5?vec3(0.,1.,0.):normal(p);
    /* swiatlo studyjne obraca sie razem z kamera */
    vec3 key=normalize(r*-.65+u*.65-f*.55), rim=normalize(r*.7+u*.25+f*.65);
    float dif=clamp(dot(n,key),0.,1.), sh=shadow(p+n*.004,key), occ=ao(p,n);
    float fill=clamp(dot(n,normalize(r*.8-f*.4)),0.,1.), back=clamp(dot(n,rim),0.,1.);
    float amb=.5+.5*n.y;
    vec3 alb=skinC; float gloss=18., spec=.1, weave=.12;
    if(id>1.5&&id<9.5){weave=1.;gloss=8.;spec=.05;}
    if(id==10.){alb=vec3(.12,.08,.06);gloss=80.;spec=.7;weave=0.;}
    else if(id==11.){alb=hairC;gloss=14.;spec=.12;weave=1.6;}
    else if(id==12.){alb=skinC*vec3(.85,.6,.6);}
    else if(id==2.){alb=topC; if(topT==3||topT==6){gloss=20.;spec=.3;weave=.3;}}
    else if(id==3.){alb=botC; alb*=1.+.09*sin((p.x+p.y+p.z)*900.)+.12*(hash(floor(p*vec3(260.,60.,260.)))-.5);}
    else if(id==4.){alb=shoeC;gloss=30.;spec=.25;weave=.2;}
    else if(id==5.) alb=capC;
    else if(id==6.){alb=vec3(.82,.81,.78);weave=.2;}
    else if(id==7.){alb=vec3(.3);gloss=40.;spec=.6;weave=0.;}
    else if(id==8.) alb=topC*.72;
    else if(id==9.) alb=botC*.7;
    alb=pow(alb,vec3(2.2));
    alb*=1.+weave*.16*(hash(floor(p*520.))-.5);
    vec3 lin=vec3(2.5,2.35,2.15)*dif*mix(.25,1.,sh)+vec3(.42,.48,.6)*amb*occ+vec3(.55,.6,.75)*fill*.5*occ+vec3(.18)*occ;
    vec3 c3=alb*lin;
    c3+=spec*pow(clamp(dot(n,normalize(key-rd)),0.,1.),gloss)*sh;
    c3+=vec3(.5,.65,.25)*pow(back,3.)*.35*occ;
    if(id<.5){
      float shd=mix(.3,1.,sh)*mix(.35,1.,occ);
      col=bg*shd*1.05;
      float ring=smoothstep(.008,.002,abs(length(p.xz)-.62));
      col=mix(col,vec3(.84,1.,.12)*.8,ring);
      col=mix(col,bg,smoothstep(.7,1.9,length(p.xz)));
    } else col=pow(c3/(1.+c3*.28),vec3(1./2.2));
  }
  col+=(hash(vec3(gl_FragCoord.xy,1.))-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

let gl, U = {}, yaw = .35, pending = false, dragging = false, lastX = 0, settle = 0;
const state = {top: 2, bot: 1, shoe: 1, cap: 0, col: {top: '#2b2b30', bot: '#3d4f6b', shoe: '#e9e7e2', cap: '#1c1c1f'}};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

function fail(msg) { status.textContent = 'BRAK PODGLĄDU 3D'; $('tryNote').textContent = msg; }

function setup() {
  gl = canvas.getContext('webgl', {antialias: false, powerPreference: 'high-performance'});
  if (!gl) { fail('Ta przeglądarka ma wyłączone WebGL. Włącz akcelerację sprzętową albo otwórz stronę w innej przeglądarce.'); return false; }
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(sh)); fail('Karta graficzna nie obsłużyła podglądu 3D.'); return false; }
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); fail('Karta graficzna nie obsłużyła podglądu 3D.'); return false; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  for (const n of ['res', 'yaw', 'tall', 'build', 'kc', 'kw', 'kh', 'lim', 'topE', 'botE', 'topL', 'skinC', 'hairC', 'topT', 'botT', 'shoeT', 'capT', 'topC', 'botC', 'shoeC', 'capC']) U[n] = gl.getUniformLocation(prog, n);
  return true;
}

/* obraz liczony tylko po zmianie; podczas obracania w nizszej rozdzielczosci */
function draw() {
  if (!gl || pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const k = dragging ? .5 : Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.round(canvas.clientWidth * k), h = Math.round(canvas.clientHeight * k);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(U.res, w, h);
    gl.uniform1f(U.yaw, yaw);
    gl.uniform1f(U.tall, Number($('tryHeight').value) / 178);
    const b = body();
    const kc = b.chest / 96, kw = b.waist / 80, kh = b.hips / 96;
    gl.uniform1f(U.kc, kc); gl.uniform1f(U.kw, kw); gl.uniform1f(U.kh, kh);
    gl.uniform1f(U.build, Math.sqrt(kc));
    gl.uniform1f(U.lim, Math.pow((kc + kw + kh) / 3, .8));
    const te = chosen_size('top') - b.chest, be = chosen_size('bot') - b.waist;
    const m = v => Math.max(-.016, Math.min(.04, v * .0016));
    gl.uniform1f(U.topE, m(te)); gl.uniform1f(U.botE, m(be));
    gl.uniform1f(U.topL, (SIZES.indexOf($('tryTopS').value) - 1) * .014);
    gl.uniform3fv(U.skinC, rgb($('trySkin').value));
    gl.uniform3fv(U.hairC, rgb($('tryHair').value));
    showFit(b);
    for (const s of ['top', 'bot', 'shoe', 'cap']) {
      gl.uniform1i(U[s + 'T'], state[s]);
      gl.uniform3fv(U[s + 'C'], rgb(state.col[s]));
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    status.textContent = 'GOTOWE';
  });
}

/* ---- wymiary i dopasowanie ---- */
const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
/* orientacyjnie: dla jakiego obwodu ciala (cm) jest rozmiar; kazda marka ma wlasna tabele */
const CHART = {top: [92, 100, 108, 116, 124], bot: [76, 84, 92, 100, 108]};
const FIELDS = ['tryHeight', 'tryChest', 'tryWaist', 'tryHips', 'tryTopS', 'tryBotS', 'trySkin', 'tryHair'];
const chosen_size = slot => CHART[slot][SIZES.indexOf($(slot === 'top' ? 'tryTopS' : 'tryBotS').value)];
function body() {
  const n = (id, min, max, def) => { const v = Number($(id).value); return v ? Math.max(min, Math.min(max, v)) : def; };
  return {chest: n('tryChest', 76, 140, 98), waist: n('tryWaist', 60, 135, 82), hips: n('tryHips', 76, 140, 96)};
}
function verdict(d) { return d < -6 ? 'za ciasne' : d < -2 ? 'obcisłe' : d <= 6 ? 'dopasowane' : d <= 14 ? 'luźne' : 'mocno oversize'; }
function showFit(b) {
  const line = (slot, label, value) => {
    const best = SIZES[CHART[slot].findIndex(c => c >= value - 2)] || 'XXL';
    return `${label} ${$(slot === 'top' ? 'tryTopS' : 'tryBotS').value}: <b>${verdict(chosen_size(slot) - value)}</b> (sugerowany ${best})`;
  };
  $('tryFit').innerHTML = line('top', 'Góra', b.chest) + '<br>' + line('bot', 'Dół', b.waist);
}

/* ---- produkty ---- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const low = s => String(s).toLowerCase();
function slotOf(i) {
  const c = low(i.category), n = low(i.name);
  if (/but|klapk/.test(c)) return 'shoe';
  if (/czap/.test(c)) return 'cap';
  if (/spodn|szort/.test(c)) return 'bot';
  if (/bluz|koszul|kurtk|swetr|kamizel/.test(c)) return 'top';
  return null;
}
function typeOf(slot, i) {
  const t = low(i.category + ' ' + i.name);
  if (slot === 'bot') return /szort|spodenk|shorts?\b/.test(t) ? 2 : 1;
  if (slot !== 'top') return 1;
  if (/kamizel|bezr[eę]kaw|\bvest\b|gilet/.test(t)) return 6;
  if (/kurtk|jacket|puch|parka/.test(t)) return 3;
  if (/bluzka|koszula|shirt jac|overshirt/.test(t)) return 5;
  if (/swet|longsleeve|d[lł]ugim r[eę]kawem|crew/.test(t)) return 4;
  if (/bluz|hood|kaptur/.test(t)) return 2;
  return 1;
}
const COLORS = [[/czarn|black/, '#1d1d21'], [/bia[lł]|white/, '#eeece7'], [/granat|navy/, '#1f2a4a'], [/niebiesk|b[lł][eę]kit|blue/, '#3b6fb6'],
  [/szar|gr[ae]y/, '#85868c'], [/be[zż]|beige|sand/, '#c8b596'], [/br[aą]z|brown/, '#6b4a33'], [/krem|ecru|cream/, '#e6dcc4'],
  [/khaki|oliw|olive/, '#66693f'], [/zielon|green/, '#2f6b47'], [/czerwon|bordo|red\b/, '#a02a2e'], [/r[oó][zż]ow|pink/, '#d97f9f'],
  [/fiolet|purple/, '#6c4f98'], [/pomara|orange/, '#d9702c'], [/[zż][oó][lł]|yellow/, '#d8b832']];
const colorOf = name => (COLORS.find(([re]) => re.test(low(name))) || [])[1];

const SLOTS = {top: 'tryTop', bot: 'tryBot', shoe: 'tryShoe', cap: 'tryCap'};
let bySlot = {}, chosen = {};

function fill() {
  const items = window.GHOSTLINE_ITEMS || [], favs = window.GHOSTLINE_FAVS || new Set();
  for (const slot in SLOTS) {
    const sel = $(SLOTS[slot]), cur = sel.value;
    bySlot[slot] = items.filter(i => slotOf(i) === slot);
    const opt = i => `<option value="${esc(i.key)}">${esc(i.name)}</option>`;
    const mine = bySlot[slot].filter(i => favs.has(i.key));
    sel.innerHTML = sel.options[0].outerHTML + sel.options[1].outerHTML +
      (mine.length ? `<optgroup label="♥ Ulubione">${mine.map(opt).join('')}</optgroup>` : '') +
      `<optgroup label="Wszystkie">${bySlot[slot].filter(i => !favs.has(i.key)).map(opt).join('')}</optgroup>`;
    sel.value = cur || sel.options[0].value;
  }
}

function showPicked() {
  $('tryPicked').innerHTML = Object.values(chosen).filter(Boolean).map(i => {
    const link = i.best.aff || i.best.url || '';
    const price = i.best.price ? i.best.price.toFixed(2).replace('.', ',') + ' zł' : 'sprawdź cenę';
    return `<a href="${/^https?:/i.test(link) ? esc(link) : '#'}" target="_blank" rel="sponsored nofollow noopener">` +
      (i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : '') + `<span>${esc(i.name)}<b>${price}</b></span></a>`;
  }).join('');
}

/* zestaw ze zdjec sklepowych, ulozony od glowy do stop */
function showBoard() {
  const html = ['cap', 'top', 'bot', 'shoe'].map(slot => {
    const i = chosen[slot];
    return i && i.image ? `<figure class="p-${slot}"><img src="${esc(i.image)}" alt="${esc(i.name)}"><figcaption>${esc(i.name)}</figcaption></figure>` : '';
  }).join('');
  $('tryBoard').innerHTML = html || '<p>Wybierz produkty z list, a zobaczysz tu ich prawdziwe zdjęcia.</p>';
  $('tryBoard').querySelectorAll('img').forEach(im => im.addEventListener('error', () => im.replaceWith(document.createTextNode('brak zdjęcia'))));
}
function view(photo) {
  $('tryBoard').hidden = !photo;
  canvas.parentElement.hidden = photo;
  $('tabPhoto').setAttribute('aria-pressed', String(photo));
  $('tab3d').setAttribute('aria-pressed', String(!photo));
  if (!photo) draw();
}

function choose(slot) {
  const v = $(SLOTS[slot]).value;
  chosen[slot] = null;
  if (v === 'none') state[slot] = 0;
  else if (v === 'basic') state[slot] = slot === 'top' ? 2 : 1;
  else {
    const item = bySlot[slot].find(i => i.key === v);
    if (!item) return;
    chosen[slot] = item;
    state[slot] = typeOf(slot, item);
    const c = colorOf(item.name);
    if (c) { state.col[slot] = c; $(SLOTS[slot] + 'C').value = c; }
    $('tryNote').textContent = c ? 'Krój i kolor to przybliżenie na podstawie nazwy produktu.' : 'Nazwa produktu nie podaje koloru. Ustaw go w kwadracie obok listy, patrząc na zdjęcie.';
  }
  showPicked(); showBoard(); if (chosen[slot]) view(true); else draw();
}

function init() {
  $('tabPhoto').addEventListener('click', () => view(true));
  $('tab3d').addEventListener('click', () => view(false));
  showBoard();
  if (!setup()) view(true);
  for (const slot in SLOTS) {
    $(SLOTS[slot]).addEventListener('change', () => choose(slot));
    $(SLOTS[slot] + 'C').addEventListener('input', e => { state.col[slot] = e.target.value; draw(); });
  }
  /* wymiary zostaja tylko w tej przegladarce */
  try { const saved = JSON.parse(localStorage.getItem('gl_body') || '{}'); FIELDS.forEach(f => { if (saved[f]) $(f).value = saved[f]; }); } catch (e) {}
  const changed = () => {
    $('heightOut').textContent = $('tryHeight').value + ' cm';
    try { localStorage.setItem('gl_body', JSON.stringify(Object.fromEntries(FIELDS.map(f => [f, $(f).value])))); } catch (e) {}
    draw();
  };
  FIELDS.forEach(f => $(f).addEventListener('input', changed));
  $('heightOut').textContent = $('tryHeight').value + ' cm';
  $('tryRotate').addEventListener('click', () => { yaw += Math.PI / 2; draw(); });
  $('tryReset').addEventListener('click', () => { yaw = .35; draw(); });
  canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!dragging) return; yaw -= (e.clientX - lastX) * .012; lastX = e.clientX; draw(); });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { dragging = false; draw(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('Podgląd 3D się zatrzymał. Odśwież stronę.'); });
  window.addEventListener('resize', draw);
  document.addEventListener('click', e => { if (e.target.closest('.fav')) setTimeout(fill, 0); });
  window.addEventListener('gl-products-ready', fill);
  if (window.GHOSTLINE_ITEMS) fill();
  /* rysuj dopiero, gdy sekcja jest blisko ekranu */
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); draw(); } }, {rootMargin: '200px'});
    io.observe(canvas);
  } else draw();
}
init();
})();
