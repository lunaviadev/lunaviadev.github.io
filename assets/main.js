(() => {
const { startTar } = window;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const html = document.documentElement;
const narrow = () => innerWidth < 860;

const chapters = $$('.chapter');
const work = $('#work');
const nowLabel = $('#now-label');
const projects = chapters.map((el) => {
  const alts = new Map($$('.shot', el).map((a) => [a.getAttribute('href'), $('img', a).alt]));
  const shots = el.dataset.shots.split(',').map((s) => s.trim());
  return { el, title: el.dataset.title, status: el.dataset.status, shots, alts };
});
const pad = (n) => String(n).padStart(2, '0');

try { startTar($('#tar'), { reduced }); } catch (err) { console.warn('tar shader off:', err); }

// ── text effects ────────────────────────────
// Headings split into letters for the reveal; the heading keeps its words for screen readers.
const tidy = (s) => s.replace(/[ \t\r\n]+/g, ' ').trim();
function letters(text, start = 0) {
  let i = start;
  const out = text.split(' ').map((word) =>
    `<span class="w">${[...word].map((c) => `<span class="ch" style="--i:${i++}">${c}</span>`).join('')}</span>`,
  ).join(' ');
  return [out, i];
}
$$('.chapter h3, .work-head h2, .section-head h2, .about-story h2, .contact-big, .name-main').forEach((el) => {
  const label = tidy(el.textContent);
  const lines = el.innerHTML.split(/<br\s*\/?>/i).map((l) => tidy(l.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')));
  let i = 0;
  el.innerHTML = `<span class="sr">${label}</span>` +
    lines.map((l) => { const [h, n] = letters(l, i); i = n; return `<span class="line" aria-hidden="true">${h}</span>`; }).join('');
  el.classList.add('split');
});

const GLYPHS = '█▓▒░/\\<>_-=+*#01';
function scramble(el, text) {
  if (!el) return;
  if (reduced) { el.textContent = text; return; }
  clearInterval(el._scr);
  const from = el.textContent;
  const len = Math.max(from.length, text.length);
  let f = 0;
  el._scr = setInterval(() => {
    f++;
    let out = '';
    for (let i = 0; i < len; i++) {
      const settle = i * 1.2 + 4;
      if (f >= settle) out += text[i] ?? '';
      else if (f > settle - 6) out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
      else out += from[i] ?? '';
    }
    el.textContent = out;
    if (f > len * 1.2 + 4) { clearInterval(el._scr); el.textContent = text; }
  }, 28);
}

// ── reveal on scroll ────────────────────────
const rise = $$('.chapter > *, .section-head > *, .jam, .about-story > *, .about-side > *, .contact .wrap > *');
rise.forEach((el) => el.classList.add('rise'));
function countUp(el) {
  const m = el.textContent.match(/^([\d,]+)(.*)$/);
  if (!m || reduced) return;
  const end = +m[1].replace(/,/g, ''), suffix = m[2], t0 = performance.now(), dur = 1400;
  const fmt = (n) => n.toLocaleString('en-GB');
  (function tick(now) {
    const p = Math.min(1, (now - t0) / dur);
    el.textContent = fmt(Math.round(end * (1 - (1 - p) ** 4))) + suffix;
    if (p < 1) requestAnimationFrame(tick);
  })(t0);
}
const ro = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  e.target.classList.add('in');
  $$('strong', e.target.classList.contains('stats') ? e.target : document.createElement('i')).forEach(countUp);
  ro.unobserve(e.target);
}), { rootMargin: '0px 0px -8% 0px' });
rise.forEach((el) => ro.observe(el));
requestAnimationFrame(() => $('.name-main').classList.add('in'));

// ── console ─────────────────────────────────
let psp = null;
let active = -1;

function setActive(i) {
  if (i === active) return;
  active = i;
  chapters.forEach((c, k) => c.classList.toggle('on', k === i));
  if (i < 0) {
    scramble(nowLabel, 'HOME MENU');
    psp && psp.home();
    return;
  }
  const p = projects[i];
  scramble(nowLabel, `UMD ${pad(i + 1)} · ${p.title}`);
  psp && psp.setProject(i, p);
}

function goTo(i) {
  const n = projects.length;
  const k = ((i % n) + n) % n;
  projects[k].el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}
const step = (d) => goTo(active < 0 ? (d > 0 ? 0 : projects.length - 1) : active + d);

function onAction(a) {
  if (a === 'next') step(1);
  else if (a === 'prev') step(-1);
  else if (a === 'home') { active = -2; setActive(-1); }
  else if (a === 'view') openLb(Math.max(0, active), psp && active >= 0 ? psp.current().shot : 0);
}

let activeThumb = null;
function markShot(k) {
  if (activeThumb) activeThumb.style.setProperty('--p', 0);
  activeThumb = null;
  if (active < 0) return;
  const src = projects[active].shots[k];
  $$('.shot', projects[active].el).forEach((s) => {
    const on = s.getAttribute('href') === src;
    s.classList.toggle('on', on);
    if (on) activeThumb = s;
  });
}
const onProgress = (p) => { if (activeThumb) activeThumb.style.setProperty('--p', p.toFixed(3)); };
function onPause(isPaused, manual) {
  html.classList.toggle('reel-paused', isPaused);
  html.classList.toggle('reel-held', manual);
}

async function bootConsole() {
  const probe = document.createElement('canvas');
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no webgl');
  const createPSP = await window.loadPSP();
  psp = createPSP($('#psp'), { reduced, onAction, onShot: markShot, onProgress, onPause, onHover: cursorHover });
  psp.setTitles(projects.map((p) => p.title));
  if (active >= 0) { const k = active; active = -3; setActive(k); }
  (window.requestIdleCallback || setTimeout)(() => psp.preload(projects.map((p) => p.shots[0])));
}
bootConsole().catch((err) => {
  console.warn('console off:', err);
  html.classList.add('no-webgl');
});

// ── which game is in the drive ──────────────
const co = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) setActive(chapters.indexOf(e.target));
}, { rootMargin: '-45% 0px -50% 0px' });
chapters.forEach((c) => co.observe(c));
new IntersectionObserver(([e]) => { if (e.isIntersecting) setActive(-1); }, { rootMargin: '-45% 0px -50% 0px' })
  .observe($('#top'));

// ── scroll choreography ─────────────────────
const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const TILT = [0, -.14, .12, -.06, .16];
let lastY = scrollY, vel = 0;

function poses() {
  const vh = innerHeight;
  if (narrow()) {
    const top = 1 - 2 * ((60 + vh * .2) / vh);
    return {
      hero: { nx: 0, ny: -.8, frac: .78, rx: .3, ry: -.28, rz: .04 },
      work: { nx: 0, ny: top, frac: .82, rx: .1, ry: .06, rz: 0 },
    };
  }
  return {
    hero: { nx: .46, ny: -.04, frac: .4, rx: .2, ry: -.5, rz: -.05 },
    work: { nx: -.54, ny: .02, frac: .37, rx: .07, ry: .3, rz: .02 },
  };
}

const marquee = $('#marquee');
let mx = 0;
function choreograph() {
  const vh = innerHeight;
  const r = work.getBoundingClientRect();
  const tin = smooth(clamp01((vh - r.top) / (vh * .85)));
  const tout = smooth(clamp01((vh * .7 - r.bottom) / (vh * .55)));
  const { hero, work: w } = poses();
  const tilt = active >= 0 ? TILT[active % TILT.length] : 0;

  const dy = scrollY - lastY; lastY = scrollY;
  vel += (dy - vel) * .2;
  const wobble = Math.max(-.12, Math.min(.12, vel * .0016));

  psp && psp.setTarget({
    nx: mix(hero.nx, w.nx, tin),
    ny: mix(hero.ny, w.ny, tin) + tout * 1.7,
    frac: mix(hero.frac, w.frac, tin),
    rx: mix(hero.rx, w.rx, tin) - tout * .6 + wobble,
    ry: mix(hero.ry, w.ry + tilt, tin) + tout * 1.4,
    rz: mix(hero.rz, w.rz, tin) + wobble * .5,
    opacity: 1 - tout,
  });
  html.classList.toggle('mode-work', tin > .55 && tout < .3);
  if (tout > .9 && active >= 0) setActive(-1);

  // the marquee drifts on its own and runs with the scroll
  if (!reduced && marquee) {
    mx -= .5 + Math.abs(vel) * .35;
    const half = marquee.scrollWidth / 2;
    if (half && -mx > half) mx += half;
    marquee.style.transform = `translate3d(${mx}px,0,0) skewX(${Math.max(-10, Math.min(10, -vel * .2))}deg)`;
  }
  requestAnimationFrame(choreograph);
}
requestAnimationFrame(choreograph);

// ── controls ────────────────────────────────
// keyboard: ← → games, , . stills, P pause, F fullscreen
function deckAct(act) {
  if (act === 'view') return onAction('view');
  if (!psp) return act === 'shot' ? step(1) : act === 'shotBack' ? step(-1) : onAction(act);
  if (act === 'shot') psp.nextShot(1);
  else if (act === 'shotBack') psp.nextShot(-1);
  else if (act === 'pause') psp.togglePause();
  else onAction(act);
}

addEventListener('keydown', (e) => {
  if (lb.open || !html.classList.contains('mode-work')) return;
  if (e.target.closest('input, textarea')) return;
  const map = { ArrowRight: 'next', ']': 'next', ArrowLeft: 'prev', '[': 'prev', '.': 'shot', ',': 'shotBack', p: 'pause', f: 'view' };
  const act = map[e.key];
  if (act) { e.preventDefault(); deckAct(act); }
});

$$('.shot').forEach((a) => {
  const where = () => {
    const i = chapters.indexOf(a.closest('.chapter'));
    return [i, projects[i].shots.indexOf(a.getAttribute('href'))];
  };
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const [i, k] = where();
    // phones and no-WebGL get the big viewer; desktop puts the still on the console
    if (!psp || narrow()) return openLb(i, k);
    // a second click on what's already playing opens it big
    if (i === active && psp.current().shot === k) return openLb(i, k);
    if (i !== active) setActive(i);
    psp.showShot(k);
  });
  a.addEventListener('dblclick', (e) => { e.preventDefault(); openLb(...where()); });
});

// ── lightbox ────────────────────────────────
const lb = { el: $('#lightbox'), img: $('#lb-img'), vid: $('#lb-vid'), project: 0, shot: 0, get open() { return this.el.open; } };
const VIDEO = /\.(mp4|webm)$/i;
function showLb(k) {
  const p = projects[lb.project];
  const n = p.shots.length;
  lb.shot = ((k % n) + n) % n;
  const src = p.shots[lb.shot];
  const alt = p.alts.get(src) || `${p.title} still`;
  const isVid = VIDEO.test(src);
  const media = isVid ? lb.vid : lb.img;
  lb.img.hidden = isVid; lb.vid.hidden = !isVid;
  if (!reduced) { media.classList.remove('swap'); void media.offsetWidth; media.classList.add('swap'); }
  if (isVid) {
    if (!lb.vid.src.endsWith(src)) { lb.vid.src = src; lb.vid.poster = src.replace(VIDEO, '-poster.jpg'); }
    lb.vid.setAttribute('aria-label', alt);
    lb.vid.play().catch(() => {});
  } else {
    lb.vid.pause();
    lb.img.src = src; lb.img.alt = alt;
  }
  $('#lb-title').textContent = p.title;
  $('#lb-count').textContent = `${pad(lb.shot + 1)} / ${pad(n)}`;
  $('#lb-alt').textContent = alt;
}
function openLb(i, k) {
  lb.project = i;
  showLb(k);
  if (!lb.open) lb.el.showModal();
  html.classList.add('lb-open');
}
lb.el.addEventListener('close', () => {
  html.classList.remove('lb-open');
  lb.vid.pause();
  if (psp && lb.project === active) psp.showShot(lb.shot);
});
lb.el.addEventListener('click', (e) => {
  const b = e.target.closest('[data-lb]');
  if (b) return b.dataset.lb === 'close' ? lb.el.close() : showLb(lb.shot + +b.dataset.lb);
  if (e.target === lb.el || e.target.classList.contains('lb-stage')) lb.el.close();
});
lb.el.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') showLb(lb.shot + 1);
  if (e.key === 'ArrowLeft') showLb(lb.shot - 1);
});
let swipeX = null;
lb.el.addEventListener('pointerdown', (e) => { swipeX = e.target === lb.vid ? null : e.clientX; });
lb.el.addEventListener('pointerup', (e) => {
  if (swipeX === null) return;
  const dx = e.clientX - swipeX; swipeX = null;
  if (Math.abs(dx) > 50) showLb(lb.shot + (dx < 0 ? 1 : -1));
});

// ── cursor ring ─────────────────────────────
const cursor = $('#cursor');
const cursorLabel = $('#cursor-label');
const LABELS = { drag: 'DRAG', press: 'PRESS', next: 'NEXT', view: 'VIEW', link: '' };
let consoleHover = null, domHover = null;
function paintCursor() {
  const kind = consoleHover || domHover;
  cursor.dataset.kind = kind || '';
  cursorLabel.textContent = kind ? LABELS[kind] : '';
}
function cursorHover(kind) {
  consoleHover = kind;
  if (!finePointer) return;
  document.body.style.cursor = kind ? (kind === 'drag' ? 'grab' : 'pointer') : '';
  paintCursor();
}
if (finePointer && !reduced) {
  html.classList.add('has-cursor');
  let cx = innerWidth / 2, cy = innerHeight / 2, tx = cx, ty = cy;
  addEventListener('pointermove', (e) => {
    tx = e.clientX; ty = e.clientY;
    cursor.classList.remove('gone');
    const t = e.target.closest && e.target.closest('.shot, a, button');
    domHover = t ? (t.classList.contains('shot') ? 'view' : 'link') : null;
    paintCursor();
  }, { passive: true });
  addEventListener('pointerdown', () => cursor.classList.add('down'));
  addEventListener('pointerup', () => cursor.classList.remove('down'));
  html.addEventListener('pointerleave', () => cursor.classList.add('gone'));
  (function follow() {
    cx += (tx - cx) * .22; cy += (ty - cy) * .22;
    cursor.style.transform = `translate3d(${cx}px,${cy}px,0)`;
    requestAnimationFrame(follow);
  })();

  // buttons lean toward the pointer a little
  $$('.btn').forEach((b) => {
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) / r.width;
      const y = (e.clientY - r.top - r.height / 2) / r.height;
      b.style.translate = `${x * 8}px ${y * 6}px`;
    });
    b.addEventListener('pointerleave', () => { b.style.translate = ''; });
  });
}

// ── nav state ───────────────────────────────
const navLinks = $$('.nav a');
const so = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  navLinks.forEach((l) => l.classList.toggle('on', l.getAttribute('href') === `#${e.target.id}`));
}), { rootMargin: '-50% 0px -50% 0px' });
['top', 'work', 'jams', 'about', 'contact'].forEach((id) => so.observe(document.getElementById(id)));

// ── stars: pointer trail, reveal bursts, ascii rules ──
const sky = $('#sky');
const sg = sky.getContext('2d');
const stars = [];
const STAR_GLYPHS = ['✦', '✧', '⋆', '·', '+', '*'];
let skyRaf = 0;
function sizeSky() {
  const d = Math.min(devicePixelRatio, 2);
  sky.width = innerWidth * d; sky.height = innerHeight * d;
  sg.setTransform(d, 0, 0, d, 0, 0);
}
sizeSky(); addEventListener('resize', sizeSky);
function addStar(x, y, burst = false) {
  if (reduced || stars.length > 260) return;
  const a = Math.random() * Math.PI * 2, sp = burst ? 1.2 + Math.random() * 2.6 : .2 + Math.random() * .6;
  stars.push({
    x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (burst ? .4 : .15),
    life: 1, decay: burst ? .012 + Math.random() * .01 : .02 + Math.random() * .02,
    size: (burst ? 10 : 8) + Math.random() * (burst ? 12 : 8),
    glyph: STAR_GLYPHS[(Math.random() * (burst ? 3 : STAR_GLYPHS.length)) | 0],
    spin: (Math.random() - .5) * .1, rot: Math.random() * Math.PI,
  });
  if (!skyRaf) skyRaf = requestAnimationFrame(drawSky);
}
function drawSky() {
  sg.clearRect(0, 0, innerWidth, innerHeight);
  sg.textAlign = 'center'; sg.textBaseline = 'middle';
  for (let i = stars.length - 1; i >= 0; i--) {
    const s = stars[i];
    s.x += s.vx; s.y += s.vy; s.vx *= .96; s.vy *= .96; s.rot += s.spin;
    s.life -= s.decay;
    if (s.life <= 0) { stars.splice(i, 1); continue; }
    const tw = .65 + Math.sin((1 - s.life) * 18 + i) * .35;
    sg.save();
    sg.translate(s.x, s.y); sg.rotate(s.rot);
    sg.globalAlpha = s.life * tw;
    sg.font = `${s.size * (.6 + s.life * .4)}px "Geist Mono", monospace`;
    // a little chromatic split on the brighter stars
    if (s.size > 12) {
      sg.fillStyle = 'rgba(255,40,90,.5)'; sg.fillText(s.glyph, -1.2, 0);
      sg.fillStyle = 'rgba(0,210,255,.5)'; sg.fillText(s.glyph, 1.2, 0);
    }
    sg.fillStyle = '#efebe3'; sg.fillText(s.glyph, 0, 0);
    sg.restore();
  }
  skyRaf = stars.length ? requestAnimationFrame(drawSky) : 0;
}
if (!reduced) {
  let lx = 0, ly = 0, acc = 0;
  const trail = (x, y) => {
    acc += Math.hypot(x - lx, y - ly); lx = x; ly = y;
    while (acc > 26) { acc -= 26; addStar(x + (Math.random() - .5) * 8, y + (Math.random() - .5) * 8); }
  };
  addEventListener('pointermove', (e) => trail(e.clientX, e.clientY), { passive: true });
  addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t) trail(t.clientX, t.clientY); }, { passive: true });
  addEventListener('pointerdown', (e) => { for (let i = 0; i < 7; i++) addStar(e.clientX, e.clientY, true); });
}
// a small burst of stars where a heading or badge lands
function burstAt(el, n = 9) {
  const r = el.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) return;
  for (let i = 0; i < n; i++) addStar(r.left + Math.random() * Math.min(r.width, 520), r.top + r.height * (.2 + Math.random() * .6), true);
}
const pops = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  setTimeout(() => burstAt(e.target, e.target.matches('h2, h3') ? 12 : 6), 380);
  pops.unobserve(e.target);
}), { rootMargin: '0px 0px -20% 0px' });
$$('.chapter h3, .section-head h2, .about-story h2, .contact-big, .laurel-hi, .stats strong').forEach((el) => pops.observe(el));

// ascii star rules: a line of glyphs sized to its container, a few of them twinkle
function fillRule(el) {
  const chars = Math.max(12, Math.floor(el.clientWidth / 9.6));
  let out = '';
  for (let i = 0; i < chars; i++) {
    const r = Math.random();
    const c = r < .05 ? '✦' : r < .09 ? '✧' : r < .13 ? '*' : r < .2 ? '+' : r < .55 ? '·' : ' ';
    out += /[✦✧*]/.test(c) ? `<b style="--d:${(Math.random() * 4).toFixed(2)}s">${c}</b>` : c;
  }
  el.innerHTML = out;
}
const rules = $$('.ascii-rule');
rules.forEach(fillRule);
let ruleT; addEventListener('resize', () => { clearTimeout(ruleT); ruleT = setTimeout(() => rules.forEach(fillRule), 200); });
})();
