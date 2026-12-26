{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- 3D-Modelle ---------- */
const CLIMB = { model: 'climb', origin: [441, 594.8, 0], target: [0, 0, 15], shadow: 95 };
const views = {
  start: new Viewer($('#v-start'), { ...CLIMB, target: [0, 0, 19], az: -62, el: 5, dist: 108, shift: [.46, -.14], bg: '#000000', mono: '#f1f0ec', line: '#000000', lineA: .55, hide: ['griffe', 'gitter'], fixed: true, fov: 28 }),
  climb: new Viewer($('#v-climb'), { ...CLIMB, az: -58, el: 17, dist: 118, shift: [.24, 0], whole: ['park', 'gruen'], low: .2, caps: ['dach', 'decken', 'kern', 'innen', 'wand'], bg: '#e6e6e3', line: '#1c1f22', lineA: .6 }),
  holz: new Viewer($('#v-holz'), { model: 'holz', origin: [406.3, 357.2, 0], target: [0, 0, 2.2], az: 62, el: 16, dist: 39, shift: [.22, 0], shadow: 14, sun: [.75, .5, .85], bg: '#1b1917', line: '#0d0a08', lineA: .5, spin: false }),
};
window.views = views;

for (const [id, v] of Object.entries(views)) {
  const box = $('#v-' + id).parentElement;
  $$('[data-z]', box).forEach(b => b.onclick = () => v.zoom(+b.dataset.z));
  $$('[data-hide]', box).forEach(b => b.onclick = () => {
    const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on);
    b.dataset.hide.split(',').forEach(g => on ? v.hidden.delete(g) : v.hidden.add(g)); v.ask();
  });
}

// Kletterhalle: senkrecht oder geschossweise aufschneiden
let axis = 'x'; const cut = $('#cut');
const slice = () => { const k = cut.value / 100; views.climb.clip = k === 0 ? [0, 0, 0, 1e9] : axis === 'x' ? [Math.SQRT1_2, -Math.SQRT1_2, 0, 27 - 38 * k] : [0, 0, 1, 33.5 - 32 * k]; views.climb.ask(); };
cut.oninput = () => { views.climb.anim = null; slice(); };
$$('[data-axis]').forEach(b => b.onclick = () => { axis = b.dataset.axis; $$('[data-axis]').forEach(x => x.setAttribute('aria-pressed', x === b)); if (+cut.value === 0) views.climb.glide(0, axis === 'z' ? 50 : 55, 1400, x => { cut.value = x; slice(); }); else slice(); });

// Holzbau: Schichten auseinanderziehen, einmal von selbst beim ersten Blick
const pull = $('#pull'), spread = x => { pull.value = x; const v = views.holz; v.explode = x / 100; v.target[2] = 2.2 + 3.3 * x / 100; v.dist = v.start.dist * (1 + .28 * x / 100) * (v.k || 1); };
pull.oninput = () => { views.holz.anim = null; spread(+pull.value); views.holz.ask(); };
const first = (v, el, run) => { const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && v.ready) { io.disconnect(); run(); } }, { threshold: .6 }); const go = () => io.observe(el); v.ready ? go() : v.onready = go; };
first(views.holz, $('#werk-kunst'), () => views.holz.glide(0, 70, 2600, x => { spread(x); views.holz.el = 16 + x * .17; }));


/* ---------- Inhalte ---------- */
$('#lay').innerHTML = [
  ['ld', 'Dachaufbau', '0,5 mm Stehfalzblech|8 mm strukturierte Trennlage|24 mm Profilholzschalung, Fichte|40 × 40 mm Konterlattung, Fichte|Unterspannbahn|80 mm Holzfaserdämmplatte|100 × 140 mm Sparren, Fichte|140 mm Zwischensparrendämmung|22 mm OSB-Platte|19 mm Rauspund, Fichte', '33,5 cm'],
  ['li', 'Innenwand, einseitige Installationsebene', '15 mm Lehmputz|22 mm Spanplatte|40 × 40 mm Konterlattung, Fichte|40 mm Holzfaserdämmung|22 mm OSB-Platte|160 × 80 mm Ständer, Fichte|160 mm Holzfaserdämmung|22 mm OSB-Platte|15 mm Lehmputz', '29,6 cm'],
  ['la', 'Außenwand', '15 mm Lehmputz|22 mm OSB-Platte|160 × 100 mm Ständer, Fichte|160 mm Holzfaserdämmung|22 mm Spanplatte|Wandschalungsbahn|40 × 40 mm Kanthölzer, Lärche'],
  ['lb', 'Bodenaufbau', '19 mm Rauspund, Fichte|50 mm Korkplatten|22 mm OSB-Platte|160 mm Holzfaserdämmung, zweilagig|19 mm Magnesiumoxidplatte|Nebenträger']
].map(([i, t, d, g]) => `<div><img src="img/h-${i}.webp" width="995" height="680" alt="Schichtaufbau ${t}" loading="lazy"><div><h4>${t}</h4><ul>${d.split('|').map(x => `<li>${x}</li>`).join('')}</ul>${g ? `<p>Gesamtdicke ${g}</p>` : ''}</div></div>`).join('');

const plans = [['og4', '4. Obergeschoss', 'Bouldern'], ['og3', '3. Obergeschoss', 'Bouldern'], ['og2', '2. Obergeschoss', 'Schulung'], ['og1', '1. Obergeschoss', 'Aufwärmen'], ['eg', 'Erdgeschoss', 'Check-in, Café, Umkleiden, Vorstieg und Toprope']];
$('#tabs').innerHTML = plans.map(p => `<button data-p="${p[0]}">${p[1]}</button>`).join('');
const show = id => { const p = plans.find(x => x[0] === id); $('#plan').src = `img/c-${id}.webp`; $('#plan').alt = 'Grundriss ' + p[1]; $('#plancap').textContent = p[2]; $$('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === id)); };
$$('#tabs button').forEach(b => b.onclick = () => show(b.dataset.p)); show('eg');

/* ---------- Bild groß ---------- */
const box = $('#box'), big = $('#box img');
addEventListener('click', e => { const i = e.target; if (i.matches('.body img') && !i.closest('.steps')) { big.src = i.currentSrc || i.src; big.alt = i.alt; big.className = ''; box.showModal(); } });
big.onclick = () => big.classList.toggle('big'); $('#box button').onclick = () => box.close();

/* ---------- Navigation ---------- */
const nav = $('#nav'), secs = $$('.stage,.body,.profil,.erf,.ueber,.aw,footer'), links = $$('.nav nav a');
const paint = () => {
  const at = secs.find(s => { const r = s.getBoundingClientRect(); return r.top <= 32 && r.bottom > 32; }); if (!at) return;
  nav.classList.toggle('paper', at.matches('.body,.ueber,footer')); nav.classList.toggle('ink', at.matches('.profil,.erf,.aw') && at.getBoundingClientRect().top < -8); nav.style.color = at.matches('.light') ? '#111' : ''; $('.logo img').style.filter = at.matches('.light') ? 'none' : '';
  const id = at.matches('.stage:not(.hero),.body') ? 'projekte' : at.matches('.erf') ? 'profil' : at.id; links.forEach(a => a.hash === '#' + id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
};
addEventListener('scroll', paint, { passive: true }); paint();
}
