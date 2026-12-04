/* Elysium — motion.
   anime.js 4 and Lenis, advanced on one clock. Every word and every number is
   already in the HTML at its final value; this file only enhances. Each
   animation carries one line saying what it shows. */
import { animate, createTimeline, stagger, onScroll, spring, svg, utils, splitText, engine, cubicBezier, steps } from './assets/vendor/anime.esm.min.js';

const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
root.classList.add('js');
if (!reduce) root.classList.add('js-motion');

/* ---- tokens: read from the stylesheet, never restated ---- */
const css = getComputedStyle(root);
const tok = n => css.getPropertyValue(n).trim();
const nums = n => (tok(n).match(/-?\d*\.?\d+/g) || []).map(Number);
const T = {
  spring: Object.fromEntries(['snap', 'glide', 'float'].map(k => { const [stiffness, damping] = nums(`--spring-${k}`); return [k, { stiffness, damping }]; })),
  ease: { enter: cubicBezier(...nums('--ease-enter')), scrub: cubicBezier(...nums('--ease-scrub')), sync: t => t },
  t: Object.fromEntries(['tick', 'move', 'reveal', 'draw'].map(k => [k, parseFloat(tok(`--t-${k}`))])),
};
const sp = k => spring(T.spring[k]);
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

/* ---- one clock: Lenis, anime and the per-frame jobs advance in the same frame ---- */
let lenis = null;
const tickers = new Set();
if (!reduce && window.Lenis) {
  // the browser scrolls (on its own thread, so a busy frame never holds the page back); Lenis only reads the position and
  // speed for the animations, and still runs the smooth jumps to anchors
  lenis = new Lenis({ autoRaf: false, smoothWheel: false });
  engine.useDefaultMainLoop = false;
}
{
  let last = performance.now();
  requestAnimationFrame(function raf(t) {
    const dt = Math.min(64, t - last); last = t;
    if (lenis) { lenis.raf(t); engine.update(); }
    for (const f of tickers) f(dt);
    requestAnimationFrame(raf);
  });
}
const scrollTop = () => lenis ? lenis.scroll : scrollY;
const scrollFns = new Set();
const runScroll = () => { for (const f of scrollFns) f(); };
if (lenis) lenis.on('scroll', runScroll); else addEventListener('scroll', runScroll, { passive: true });

/* Layout is read only here — on load, on resize, when fonts land — never inside a scroll handler. */
const measures = new Set();
const remeasure = () => { for (const m of measures) m(); runScroll(); };
new ResizeObserver(remeasure).observe(document.body);
const docTop = el => el.getBoundingClientRect().top + scrollTop();
const belowFold = el => el.getBoundingClientRect().top > innerHeight;
const once = (target, enter, fn) => {
  let done = false;
  onScroll({ target, enter, onEnter: () => { if (!done) { done = true; fn(); } } });
};

/* ---- clocks: the time where each office is ---- */
{
  const fmts = new Map();
  const fmt = tz => fmts.get(tz) || fmts.set(tz, new Intl.DateTimeFormat('fr-CH', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).get(tz);
  (function tick() {
    const d = new Date();
    for (const el of $$('[data-clock]')) { el.textContent = fmt(el.dataset.tz || 'Europe/Zurich').format(d); el.dateTime = d.toISOString(); }
    setTimeout(tick, 60000 - d.getTime() % 60000 + 20);
  })();
}

/* ---- nav: steps aside while reading down, back on the first scroll up ---- */
const nav = $('#nav');
let navHoldUntil = 120;                 // the flag docks into the nav, so the nav stays put until it lands
if (!reduce) {
  let last = 0, hidden = false, out = 70;
  measures.add(() => { out = nav.offsetTop + nav.offsetHeight + 8; });
  scrollFns.add(() => {
    const y = scrollTop(), d = y - last;
    if (Math.abs(d) < 4) return;
    last = y;
    const hide = d > 0 && y > navHoldUntil && !nav.contains(document.activeElement) && $('.menu-btn')?.getAttribute('aria-expanded') !== 'true';   // never while the phone menu hangs from it
    if (hide === hidden) return;
    hidden = hide;
    // the bar slides out of the reading area and returns when the reader turns back
    animate(nav, { y: hide ? -out : 0, duration: T.t.move, ease: T.ease.enter });
  });
}

/* ---- active section: one pill travels between the nav links ---- */
{
  const ul = $('.links'), pill = $('.links .pill'), links = $$('.links a');
  let current = null;
  const clipFor = a => {
    const u = ul.getBoundingClientRect(), r = a.getBoundingClientRect();
    return `inset(0px ${(u.right - r.right).toFixed(1)}px 0px ${(r.left - u.left).toFixed(1)}px round 999px)`;
  };
  const hide = 'inset(0px 100% 0px 0px round 999px)';
  const setActive = id => {
    const a = links.find(l => l.hash === '#' + id) || null;
    if (a === current) return;
    links.forEach(l => l === a ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current'));
    for (const l of $$('.menu-list a')) l.hash === '#' + id ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current');
    const was = current; current = a;
    if (!ul.offsetParent) return;
    if (!a) { utils.set(pill, { clipPath: hide }); return; }
    // the pill slides to the section being read (FLIP through clip-path, no width animation)
    if (!was || reduce) utils.set(pill, { clipPath: clipFor(a) });
    else animate(pill, { clipPath: clipFor(a), ease: sp('snap') });
  };
  const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && setActive(e.target.id)), { rootMargin: '-45% 0px -54% 0px' });
  $$('main > section[id]').forEach(s => io.observe(s));
  measures.add(() => { if (current && ul.offsetParent) utils.set(pill, { clipPath: clipFor(current) }); });
}

/* ---- grounds: a fixed layer fades in over 30vh as its section arrives, and out as it leaves.
   --raised under raised sections; Alpine contours under the sections that carry data-topo, drifting 8vh at most ---- */
const underlay = (layer, secs, drift = 0) => {
  let spans = [], was = -1;
  measures.add(() => { spans = secs.map(s => { const t = docTop(s); return [t, t + s.offsetHeight]; }); });
  scrollFns.add(() => {
    const y = scrollTop(), vh = innerHeight, k = vh * .3, edge = y + vh * .85;
    const p = v => clamp01((edge - v) / k);
    let o = 0, d = 0;
    for (const [a, b] of spans) { const v = p(a) - p(b); if (v > o) { o = v; d = clamp01((y + vh - a) / (b - a + vh)) - .5; } }
    if (!o && !was) return;
    was = o;
    layer.style.opacity = o.toFixed(3);            // scroll-synced, linear, exactly reversible
    if (drift) layer.style.transform = `translate3d(0,${(-d * drift * vh / 100).toFixed(1)}px,0)`;
  });
};
if (!reduce) {
  underlay($('.ground'), $$('[data-ground="raised"]'));
  for (const t of $$('.topo')) underlay(t, $$(`[data-topo="${t.dataset.for}"]`), 16);
  root.classList.add('ground-live');
}

/* ---- sky: sparse stars in three depths behind the grid. Nearer stars slide further with scroll; now and then one
   brightens and fades. Each depth is drawn once, on a canvas twice the screen's height with its stars repeated in the
   lower half, and scrolling only moves the three layers, so the sky is never repainted while the page moves ---- */
{
  const base = $('.sky');
  if (base && base.getContext) {
    const LAYERS = [{ per: 9000, r: [.6, .9], a: [.14, .28], f: .03 }, { per: 26000, r: [.9, 1.2], a: [.26, .42], f: .08 }, { per: 80000, r: [1.1, 1.5], a: [.38, .55], f: .16 }];
    const cvs = [base];
    while (cvs.length < LAYERS.length) { const c = base.cloneNode(); cvs.at(-1).after(c); cvs.push(c); }
    for (const c of cvs) c.classList.add('sky-l');
    const dot = document.createElement('i'); dot.className = 'sky-tw'; dot.setAttribute('aria-hidden', 'true'); cvs.at(-1).after(dot);
    let seed, W = 0, H = 0, stars = [], from = 0, op = -1, offs = [], tw = null, wait = 3000;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;     // seeded: the same sky on every visit
    measures.add(() => {
      const dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
      seed = 11; stars = [];
      LAYERS.forEach((L, l) => { for (let i = Math.round(W * H / L.per); i--;) stars.push({ x: rnd() * W, y: rnd() * H, r: L.r[0] + rnd() * (L.r[1] - L.r[0]), a: L.a[0] + rnd() * (L.a[1] - L.a[0]), l }); });
      cvs.forEach((c, l) => {
        c.width = Math.round(W * dpr); c.height = Math.round(2 * H * dpr);
        const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#FFFFFF';
        for (const st of stars) if (st.l === l) for (const y of [st.y, st.y + H]) {
          ctx.globalAlpha = st.a;
          if (l < 2) ctx.fillRect(st.x, y, st.r, st.r); else { ctx.beginPath(); ctx.arc(st.x, y, st.r * .6, 0, 6.2832); ctx.fill(); }
        }
      });
      const first = $('main > section:not(.hero-film)');
      from = first ? docTop(first) - H : 0;                                // the film's stage lets go here
      offs = cvs.map(() => NaN);
    });
    const wrap = v => ((v % H) + H) % H;
    tickers.add(dt => {
      if (document.hidden || !W) return;
      const y = scrollTop(), o = reduce ? 1 : clamp01((y - from) / (H * .6));
      if (o !== op) { op = o; for (const c of cvs) c.style.opacity = o.toFixed(3); }
      if (!o) return;
      const yk = reduce ? 0 : y;                                          // reduced motion: one still sky
      LAYERS.forEach((L, l) => {
        const off = Math.round(wrap(yk * L.f) * 2) / 2;
        if (off !== offs[l]) { offs[l] = off; cvs[l].style.transform = `translate3d(0,${-off}px,0)`; }
      });
      // one star at a time brightens over 1.6 s, every 3 to 7 s: a single dot laid over it
      if (reduce || (!tw && (wait -= dt) > 0)) return;
      if (!tw) { const near = stars.filter(st => st.l === 2); tw = { s: near[Math.floor(Math.random() * near.length)], p: 0 }; }
      if ((tw.p += dt / 1600) >= 1) { tw = null; wait = 3000 + Math.random() * 4000; dot.style.opacity = 0; return; }
      const st = tw.s, d = st.r * 1.4;
      dot.style.width = dot.style.height = `${d}px`;
      dot.style.transform = `translate3d(${(st.x - d / 2).toFixed(1)}px,${(wrap(st.y - yk * LAYERS[2].f) - d / 2).toFixed(1)}px,0)`;
      dot.style.opacity = (o * (.95 - st.a) * Math.sin(Math.PI * tw.p) ** 2).toFixed(3);
    });
  }
}

/* ---- guiding star: a point of light on the first grid line (the last one on phones). Its height is how far below the
   hero the reader is; the tail stretches with scroll speed. One node per section on the same line is a second nav ---- */
// where it rests at the top of its line, and (Christmas) how far it has been born from the star over Bethlehem, set by the film
const guide = { x: 0, y: 0, born: 0 };
{
  const host = $('.sky-nav'), secs = $$('main > section[id]').filter(s => $('.idx', s));
  if (host && secs.length > 1) {
    const ol = document.createElement('ol');
    const nodes = secs.map(s => {
      const li = document.createElement('li'), a = document.createElement('a'), t = $('.idx', s).textContent.trim();
      a.href = '#' + s.id; a.setAttribute('aria-label', t); a.dataset.l = t.replace(' / ', ' ');
      li.append(a); ol.append(li);
      return a;
    });
    host.append(ol); host.hidden = false;
    const star = document.createElement('i'), lab = document.createElement('b');
    star.className = reduce ? 'star rm' : 'star'; star.setAttribute('aria-hidden', 'true'); star.append(lab);
    document.body.append(star);
    const phone = matchMedia('(max-width:767px)');
    let x = 0, t0 = 0, t1 = 1, a = 0, b = 1, vh = 1, ps = [], cur = -2, k = 0, still = 0, lastKey = '', vis = -1, svis = -1, sayT = 0, py = NaN;
    const say = () => {
      lab.textContent = nodes[Math.max(0, cur)].dataset.l;
      star.classList.add('say'); clearTimeout(sayT);
      sayT = setTimeout(() => star.classList.remove('say'), 1200);
    };
    measures.add(() => {
      const g = $('.grid-bg>div>div').getBoundingClientRect();
      vh = innerHeight; x = phone.matches ? g.right - .5 : g.left + .5;
      t0 = nav.offsetTop + nav.offsetHeight + 24; t1 = vh - 28; guide.x = x; guide.y = t0;
      const tops = secs.map(docTop);
      // the track runs from the first section at the reading line to the last one there (or the foot of the page)
      a = tops[0] - vh * .4; b = Math.max(a + 1, Math.min(root.scrollHeight - vh, tops.at(-1) - vh * .4));
      ps = tops.map(t => clamp01((t - vh * .4 - a) / (b - a)));
      nodes.forEach((n, i) => { n.style.transform = `translate(${x.toFixed(1)}px,${(t0 + ps[i] * (t1 - t0)).toFixed(1)}px)`; });
      star.style.setProperty('--track', `${(t1 - t0).toFixed(0)}px`);
      lastKey = '';
    });
    tickers.add(dt => {
      const y = scrollTop(), p = clamp01((y - a) / (b - a));
      const o = clamp01((y - a + vh * .3) / (vh * .3));               // appears as the hero goes behind the reader
      const so = Math.max(o, guide.born);                              // (at Christmas the star is there before its nodes)
      if (o !== vis) { vis = o; host.style.opacity = o.toFixed(3); host.classList.toggle('off', !o); }
      if (so !== svis) { svis = so; star.style.opacity = so.toFixed(3); }
      let i = -1; while (i < ps.length - 1 && p + 1e-4 >= ps[i + 1]) i++;
      if (i !== cur) {
        const was = cur; cur = i;
        nodes.forEach((n, j) => n.classList.toggle('lit', j <= i));
        // passing a node lights it and names the section for 1.2 s; on phones the name waits until the star is at rest
        if (was > -2 && o && !reduce && !phone.matches) say();
      }
      // tail: signed length follows scroll velocity (it trails behind the direction of travel), eased over ~80 ms
      const v = lenis ? lenis.velocity : (Number.isNaN(py) ? 0 : y - py) * 16 / Math.max(dt, 1);
      py = y;
      if (!reduce) k += (Math.max(-1.4, Math.min(1.4, v * .045)) - k) * (1 - Math.exp(-dt / 80));
      const moving = Math.abs(k) > .03 || Math.abs(v) > .3;
      still = moving ? 0 : still + dt;
      // no tail while it waits over the hero (Christmas), where it does not move
      const kv = reduce ? p : Math.abs(k) < .005 ? 0 : guide.born ? k * o : k;
      const key = `${(t0 + p * (t1 - t0)).toFixed(1)}|${kv.toFixed(3)}|${still > 240}`;
      if (key === lastKey) return;
      lastKey = key;
      star.style.transform = `translate3d(${x.toFixed(1)}px,${(t0 + p * (t1 - t0)).toFixed(1)}px,0)`;
      star.style.setProperty('--k', kv.toFixed(3));
      const rest = !reduce && still > 240;
      if (rest !== star.classList.contains('rest')) {
        star.classList.toggle('rest', rest);
        if (rest && phone.matches && o && !reduce) say();
      }
    });
  }
}

/* ---- Christmas: from 1 December to 6 January the film flies Geneva → Zürich → Bethlehem and ends on a greeting.
   ?film=xmas or ?film=swiss in the address shows either film in any season. ---- */
const xmas = (() => {
  const q = new URLSearchParams(location.search).get('film'), d = new Date();
  return q ? q === 'xmas' : d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
})();
root.classList.toggle('xmas', xmas);

/* ---- hero film: Switzerland as a 3D scan of real elevation data, flown Zürich → Geneva by scroll, drawn live by
   film3d.js. Its last frame is the page grid, so the film hands over to the template without a cut.
   Self-contained: remove this block, film3d.js, the .hf-* markup and the .hf-* styles to drop it. ---- */
const film = (() => {
  const sec = $('.hero-film');
  // a browser can know WebGL2 and still refuse a context (blocked GPU, remote desktop): ask for one, or keep the short hero
  const gl2 = () => { const g = document.createElement('canvas').getContext('webgl2'); g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g; };
  if (!sec || reduce || !lenis || navigator.connection?.saveData || !window.WebGL2RenderingContext || !gl2()) return null;
  const portrait = matchMedia('(max-aspect-ratio: 1/1)').matches;
  const stage = $('.hf-stage', sec), media = $('.hf-media', sec), kids = [...$('.hero', sec).children];
  const pins = $$('.hf-pin', sec), hud = $('.hf-hud', sec), cue = $('.hf-cue', sec), scrim = $('.hf-scrim', sec);
  const rd = $$('.hf-read b', sec), fr = $('.hf-frame b', sec), dot = $('.hf-route em', sec);
  const greet = $$('.hf-greet > *', sec), star = $('.hf-star', sec);
  const nf = new Intl.NumberFormat(root.lang), df = new Intl.NumberFormat(root.lang, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const sm = (a, b, v) => { v = clamp01((v - a) / (b - a)); return v * v * (3 - 2 * v); };   // film times: flight to .66, spiral to the HQ to .84, rise to .93, grid by .99
  // a monotone cubic through the knots (flat at a peak, so nothing overshoots)
  const mono = (S, T) => {
    const m = S.slice(1).map((s, i) => (T[i + 1] - T[i]) / (s - S[i]));
    const d = S.map((_, i) => i === 0 ? m[0] : i === S.length - 1 ? m[i - 1] : m[i - 1] * m[i] <= 0 ? 0 : 2 * m[i - 1] * m[i] / (m[i - 1] + m[i]));
    return s => {
      let i = 0; while (i < S.length - 2 && s > S[i + 1]) i++;
      const h = S[i + 1] - S[i], u = (s - S[i]) / h;
      return T[i] + h * ((u - 2 * u * u + u ** 3) * d[i] + (u ** 3 - u * u) * d[i + 1]) + (3 * u * u - 2 * u ** 3) * (T[i + 1] - T[i]);
    };
  };
  // Christmas, the hand-over: from the rest on the Nativity (film3d's V_END) the camera tilts up to the star and rises into
  // it, its light fills the frame, then draws back into the page grid's lines and the guiding star, and the hero lands. U
  // maps the hand-over's own time (0 to 1) to film time; kf is a keyframe track on it (log: eased in its logarithm, for sizes)
  const V_END = .86, U = x => V_END + x * (1 - V_END);
  const kf = (X, Y, log) => { const f = mono(X, log ? Y.map(Math.log) : Y); return u => { const v = f(Math.min(Math.max(u, X[0]), X.at(-1))); return log ? Math.exp(v) : v; }; };
  // when each pin may show, from its data-win (data-xwin on the Christmas flight); a pin without one stays hidden
  const WIN = pins.map(p => ((xmas ? p.dataset.xwin : p.dataset.win) || '0,0').split(',').map(Number));
  const ORDER = pins.map((p, k) => k).sort((a, b) => pins[b].classList.contains('hf-pin-ely') - pins[a].classList.contains('hf-pin-ely') || a - b);
  const api = { mark: 1, onEnd: null };
  // Christmas stations, [film time from, to]: the board shows a station's name in that window and the route lights its stop
  // from its start; the route's legs are flown from one station's end to the next one's start
  const ST = [[.014, .055], [.248, .336], [.645, .70]], HOLD = 1400;
  const stops = $$('.hf-route span.xm', sec), legs = $$('.hf-route i', sec), gbox = $('.hf-greet', sec);
  // the station board plays on the clock, not the scroll: each name rises in and holds at least HOLD ms. Geneva and Zürich,
  // passed in a flick, still get their turn, in order, and the greeting waits for them; Bethlehem (the greeting names it)
  // and any station met scrolling back show once the scroll rests in their window. Phones split by word, as the slogan does
  const wide = innerWidth >= 768;
  const board = xmas ? $$('.hf-st > p', sec).map(el => [$('.label', el), splitText(el.lastElementChild, wide ? { chars: { wrap: 'clip' } } : { words: { wrap: 'clip' } })[wide ? 'chars' : 'words']]) : [];
  board.forEach(([, c]) => utils.set(c, { y: '130%' }));   // parked past the clip's padding, so no accent (è, é, ü) peeks out
  const say = (i, on) => {
    const [l, c] = board[i];
    animate(l, on ? { opacity: [0, 1], y: [10, 0], duration: T.t.move, ease: T.ease.enter } : { opacity: 0, duration: T.t.move, ease: T.ease.scrub });
    animate(c, on ? { y: ['130%', '0%'], duration: 700, ease: T.ease.enter, delay: stagger(16) } : { y: '-130%', duration: T.t.move, ease: T.ease.scrub, delay: stagger(10) });
  };
  let cur = -1, done = -1, since = 0, ins = -1, insT = 0, lastP = 0;
  const station = p => {
    // the corner belongs to the slogan before Geneva and is left to Bethlehem's tour from .797: there the board clears at once
    const live = p >= ST[0][0] && p < .797, now = performance.now();
    let reached = -1, inside = -1;
    ST.forEach(([a, b], i) => { if (p >= a && i < ST.length - 1) reached = i; if (p >= a && p < b) inside = i; });
    if (inside !== ins) { ins = inside; insT = now; }
    done = live ? Math.min(done, reached) : reached;               // scrolling back forgets the stations ahead
    if (Math.abs(p - lastP) > .06) done = reached;                 // a leap (a reload, a link) does not replay what it skipped
    lastP = p;
    const want = !live ? -1 : done < reached ? done + 1 : now - insT > 200 ? inside : cur;
    if (want !== cur && (cur < 0 || !live || now - since > HOLD)) {
      if (cur >= 0) say(cur, 0);
      if (want >= 0) { say(want, 1); since = now; done = Math.max(done, want); }
      cur = want;
    }
    gbox.classList.toggle('wait', cur >= 0 || done < reached);
  };
  let scene = null, top = 0, span = 1, dy = 0, vw = 1, vh = 1, ended = false, lastT = -1, onScreen = true, sx = 0, sy = 0;
  // the star's light: a wash over the frame, the page grid's lines lit by it, a halo, four rays and a white core
  const bloom = xmas && document.createElement('div');
  if (bloom) {
    bloom.className = 'hf-bloom'; bloom.setAttribute('aria-hidden', 'true');
    bloom.innerHTML = '<i class="wash"></i><i class="lines"></i><i class="halo"></i><i class="ray"></i><i class="ray"></i><i class="ray"></i><i class="ray"></i><i class="core"></i>';
    media.after(bloom);
  }
  const [bWash, bLines, bHalo, ...bRays] = bloom ? [...bloom.children] : [], bCore = bRays.pop();
  // its tracks over the hand-over (u): the star's light glows down over the frame's top edge before the star comes in
  // (.1-.22) and gathers into it; as the camera rises into the star (.25-.56) it swells, the rays reach out and the sky warms
  // from it, spreading till its light fills the frame, warm white at the star and golden at the edges (.55-.62, held); then
  // it all draws in, the grid's lines catch the light, and the last of it glides to the guiding star's place (.62-.8)
  const HS = kf([.1, .2, .27, .35, .45, .5, .55, .62, .7, .78, .84, .9], [3, 2, .8, 1, 1.6, 3, 6, 6.6, 3, .5, .12, .08], 1), HO = kf([.08, .16, .27, .45, .66, .82, .9], [0, .5, .85, 1, 1, .8, 0]);
  const WO = kf([.27, .34, .42, .66, .78, .84], [0, .7, 1, 1, .6, 0]), WR = kf([.27, .38, .45, .5, .55, .62, .68, .74, .8], [.05, .14, .3, .65, .9, 1, .6, .24, .06], 1);
  const GO = kf([.58, .64, .78, .9], [0, 1, .6, 0]), RO = kf([.18, .27, .55, .7, .86], [0, .8, 1, .8, 0]);
  const RL = kf([.22, .27, .45, .5, .55, .62, .7, .78, .88], [.2, .3, .6, 1.2, 2.4, 2.6, 1.4, .6, .4], 1), RW = kf([.27, .45, .55, .62, .8], [1, 1.4, 2.2, 2.2, .6]);
  const CS = kf([.22, .27, .45, .5, .55, .62, .7, .78, .84, .9], [.6, .8, 1.2, 2, 3.5, 3.5, 1.5, .6, .3, .25], 1), CO = kf([.22, .27, .45, .82, .9], [0, .5, 1, 1, 0]);
  // the hero lands as the light draws back, one item after another (u); the slogan rises letter by letter (words on phones),
  // as it opened: its pieces come from the hero's opening (api.rise), scrubbed here, and are left as the opening left them
  // anywhere else in the film
  const LAND = [.74, .76, .84, .87, .9, .82], ry = [];
  const riseTo = v => api.rise?.forEach((c, i, A) => {
    const y = v == null ? '0' : (105 * (1 - T.ease.enter(clamp01((v - LAND[1] - .08 * i / Math.max(A.length - 1, 1)) / .06)))).toFixed(1);
    if (ry[i] !== y) { ry[i] = y; c.style.transform = `translateY(${y}%)`; }
  });
  let navLit = '';
  root.classList.add('film-live');
  // the opening frame shows at once; the live scene (about 3.4 MB of terrain and buildings) takes over when it is ready
  media.style.backgroundImage = `url(${new URL(`./assets/hero/poster-${xmas ? 'xmas-' : ''}${portrait ? 'portrait' : 'landscape'}.webp`, import.meta.url).href})`;
  const canvas = document.createElement('canvas');
  canvas.className = 'hf-canvas';
  media.prepend(canvas);
  const grid = () => {
    const g = $('.grid-bg>div>div').getBoundingClientRect(), n = innerWidth < 768 ? 4 : 12;
    return Array.from({ length: n + 1 }, (_, i) => g.left + g.width * i / n - (i === n ? 1 : 0));
  };
  // the page's version stamp (?v=, added at publish) rides along, so the scene never mixes files from two publishes
  const V = new URL(import.meta.url).search;
  import('./film3d.js' + V).then(m => m.createFilm(canvas, new URL('./assets/hero3d/', import.meta.url).href, portrait, V, xmas)).then(s => {
    scene = s; scene.resize(vw, vh, grid()); lastT = -1; root.classList.add('film-ready'); run();
    scene.xl.onload = () => { lastT = -1; run(); };                // the Christmas maps arrive after Geneva's
  }).catch(() => {});                                              // no WebGL2 or no data: the opening frame stays, the page works as before
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; }).observe(stage);

  measures.add(() => {
    top = docTop(sec); span = Math.max(1, sec.offsetHeight - innerHeight);
    vw = stage.clientWidth; vh = stage.clientHeight;
    const h1 = kids[1], saved = h1.style.transform; h1.style.transform = 'none';
    dy = vh * .86 - (h1.getBoundingClientRect().bottom - stage.getBoundingClientRect().top);   // the slogan opens low over the film
    h1.style.transform = saved;
    if (scene) { scene.resize(vw, vh, grid()); lastT = -1; }
    if (bloom) { const g = $('.grid-bg>div>div').getBoundingClientRect(); bloom.style.setProperty('--gl', `${g.left}px`); bloom.style.setProperty('--gw', `${g.width}px`); }
  });
  // film time from scroll: the flight, spiral and rise to .93 take 558vh; the city dissolving into the grid (.93 to 1) gets 192vh
  const A = .744;
  // Christmas (1600vh of scroll): slow at the three stations, brisk between them. Knots in vh of scroll -> film time:
  // opening 0-40, Geneva to 230, lake and Alps to 335, down to Zürich 370, Zürich to 590, out to 625, climb, cruise and dive
  // to 775, the dive to Bethlehem to 905 and on down into Star Street to 975, along the lit street to the square at 1155,
  // the glide into Manger Square to 1190, closing in on the Nativity, at rest at 1260 (film V_END), then the hand-over to
  // the page, given time to be followed (and the greeting with it): on the Nativity a moment to 1310, up the star's beam to
  // 1385, the rise into its light to 1485, the light settling into the page to 1545, the hero landing to 1600;
  // a monotone cubic, so no speed jumps
  const XS = mono([0, 40, 230, 335, 370, 590, 625, 775, 905, 975, 1155, 1190, 1260, 1310, 1385, 1485, 1545, 1600].map(v => v / 1600),
    [0, .012, .055, .245, .27, .336, .381, .70, .78, .80, .846, .853, V_END, U(.1), U(.27), U(.56), U(.8), 1]);
  const progress = () => { const s = clamp01((scrollTop() - top) / span); return xmas ? XS(s) : s < A ? s / A * .93 : .93 + (s - A) / (1 - A) * .07; };
  // the scene is drawn on the shared clock: every frame while the jet plays, otherwise only when the scroll moves
  tickers.add(() => {
    if (!scene || !onScreen || document.hidden) return;
    const t = progress();
    if (xmas) station(t);
    if (t === lastT && !(xmas ? t < .16 || (t > .73 && t < .9) : t > .34 && t < .8)) return;   // (at Christmas the shepherds walk on)
    lastT = t;
    scene.draw(t, performance.now());
  });
  function run() {
    const p = progress();
    // the opening (slogan out, HUD in): .02-.12 of the Swiss film; the Christmas one plays it by .016, over Geneva held still
    const op = xmas ? p * 7.5 : p;
    // faded as one layer, so the poster under the canvas never shows (at Christmas under the star's light, which hides the cut)
    media.style.opacity = (1 - (xmas ? sm(U(.56), U(.6), p) : sm(.97, 1, p))).toFixed(3);
    cue.style.opacity = (1 - sm(0, .03, op)).toFixed(3);
    hud.style.opacity = (sm(.06, .12, op) * (1 - (xmas ? sm(U(0), U(.1), p) : sm(.88, .93, p)))).toFixed(3);
    // the city darkens behind the slogan as it comes back (at Christmas the slogan lands on the clean page)
    const veil = xmas ? 0 : sm(.9, .95, p);
    scrim.style.opacity = (1 - sm(.05, .12, op) * .45 * (1 - veil)).toFixed(3);
    // the greeting closes the journey: a line at a time as the camera leaves the stable and tilts up the star's beam (u, the
    // hand-over, .12-.29); it stays through the rise into the star's light, turning dark as the light fills the
    // frame (--lit) so it still reads, and leaves as the light settles into the page, before the hero lands (.64-.72)
    const u = xmas ? clamp01((p - V_END) / (1 - V_END)) : 0;
    greet.forEach((g, j) => {
      const a = .12 + j * .05, o = xmas ? sm(a, a + .08, u) * (1 - sm(.64, .72, u)) : 0;
      g.style.opacity = o.toFixed(3); g.style.transform = `translateY(${(24 * (1 - sm(a, a + .09, u))).toFixed(1)}px)`;
    });
    if (xmas) gbox.style.setProperty('--lit', (u > 0 && u < 1 ? sm(.47, .56, u) * (1 - sm(.66, .78, u)) : 0).toFixed(3));
    scrim.style.setProperty('--veil', veil.toFixed(3));
    // eyebrow and slogan open the film and leave with the first metres; the whole hero lands on the grid at the end
    kids.forEach((k, j) => {
      let o, y;
      if (p < .5) { o = j < 2 ? 1 - sm(.02, .09, op) : 0; y = j < 2 ? dy - 60 * sm(0, .1, op) : 0; }
      else if (!xmas) { const a = .91 + j * .008; o = sm(a, a + .04, p); y = 24 * (1 - o); }
      else if (j === 1 && api.rise) { o = u > LAND[1] ? 1 : 0; y = 0; riseTo(u); }
      else { const a = LAND[j] ?? .85; o = sm(a, a + .06, u); y = 24 * (1 - o); }
      k.style.opacity = o.toFixed(3); k.style.transform = `translateY(${y.toFixed(1)}px)`;
    });
    if (p < .5 && ry.length) { riseTo(null); ry.length = 0; }
    api.mark = 1 - (xmas ? sm(U(.82), U(.92), p) : sm(.88, .94, p));
    if (!ended && p > (xmas ? U(.9) : .95)) { ended = true; api.onEnd?.(); }
    fr.textContent = String(Math.round(p * 299) + 1).padStart(3, '0');
    if (xmas) {
      stops.forEach((s, i) => s.classList.toggle('on', p >= (i ? ST[i][0] : 0)));
      legs.forEach((l, j) => {
        l.style.setProperty('--k', clamp01((p - ST[j][1]) / (ST[j + 1][0] - ST[j][1])).toFixed(4));
        l.classList.toggle('go', j ? p >= ST[1][1] : p < ST[1][1]);   // the dot rides the leg being flown, or waits at its end
      });
    } else dot.style.left = `${(100 * Math.min(p / .66, 1)).toFixed(2)}%`;   // the flight lands at .66 (Geneva)
    if (!scene) return;
    const S = scene.state(p);
    rd[0].textContent = `${df.format(Math.abs(S.lat))}° ${S.lat >= 0 ? 'N' : 'S'}`;
    rd[1].textContent = `${df.format(Math.abs(S.lon))}° ${S.lon >= 0 ? 'E' : 'W'}`;
    rd[2].textContent = `${nf.format(Math.round(S.altR ?? S.C[2]))} m`;   // (over Bethlehem the scene's ground is raised: its true height)
    rd[3].textContent = `${Math.round((S.psi * 180 / Math.PI % 360 + 360) % 360)}°`;
    if (xmas) {
      // the star over Bethlehem, rising over the horizon ahead; from the stable it stands straight overhead, out of view, and
      // comes down into the frame as the camera tilts up to it, gaining presence; rising to it, it grows as the camera closes
      // in (S.rise), then gives way to its own light
      const L = scene.project('star', p);
      if (L) { sx = L[0]; sy = L[1]; }
      star.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${((1 + .4 * sm(.15, .3, u)) / (1 - S.rise) ** .6).toFixed(3)})`;
      star.style.opacity = L ? (sm(.44, .5, p) * (1 - sm(.46, .56, u))).toFixed(3) : 0;
      // its light: centred on the star, then gliding to the guiding star's place on the first grid line (the last on phones),
      // where the guiding star is born as it arrives (.8-.86) and the rays' upright one lies on the grid line, fading into it
      bloom.style.visibility = u > 0 && u < 1 ? 'inherit' : 'hidden';
      if (u > 0) {
        const g = sm(.62, .8, u), x = sx + (guide.x - sx) * g, y = sy + (guide.y - sy) * g, at = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        bloom.style.setProperty('--x', `${x.toFixed(1)}px`); bloom.style.setProperty('--y', `${y.toFixed(1)}px`);
        bloom.style.setProperty('--wr', `${(WR(u) * Math.hypot(vw, vh)).toFixed(1)}px`);
        bWash.style.opacity = WO(u).toFixed(3); bLines.style.opacity = GO(u).toFixed(3);
        const seen = L ? 1 : 0;                                    // before the star is ahead, no light of it
        bHalo.style.cssText = `transform:${at} scale(${HS(u).toFixed(3)});opacity:${(seen * HO(u)).toFixed(3)}`;
        bCore.style.cssText = `transform:${at} scale(${CS(u).toFixed(3)});opacity:${(seen * CO(u)).toFixed(3)}`;
        const l = RL(u), w = RW(u), o = seen * RO(u), spin = 20 * sm(.22, .62, u);
        // across, upright (it stays the screen's height as it settles on the grid line, and fades last), the diagonals
        [[0, l, o], [90, Math.max(l, 2 * sm(.62, .74, u)), Math.max(o, sm(.6, .7, u) * (1 - sm(.8, .92, u)))], [45 + spin, l * .4, o * .6], [-45 + spin, l * .4, o * .6]]
          .forEach(([r, len, op], i) => { bRays[i].style.cssText = `transform:${at} rotate(${r.toFixed(2)}deg) scale(${len.toFixed(3)},${w.toFixed(3)});opacity:${op.toFixed(3)}`; });
      }
      guide.born = sm(U(.82), U(.9), p);
      // the nav's glass darkens while the light is high, so it still reads over it
      const lit = (u > 0 && u < 1 ? sm(.4, .52, u) * (1 - sm(.66, .78, u)) : 0).toFixed(3);
      if (lit !== navLit) { navLit = lit; nav.style.setProperty('--lit', lit); }
    }
    // pins sit on their place in the scene; a label that would land on one already showing waits its turn
    const placed = [];
    ORDER.forEach(k => {
      const el = pins[k], w = WIN[k], L = scene.project(el.dataset.pin, p);
      const f = xmas && Math.min(.03, (w[1] - w[0]) / 3) || .03;   // fades: the Christmas stations' short windows hold a third
      let o = 0;
      if (L) {
        const [X, Y] = L;
        if (X > 40 && X < vw - 40 && Y > 110 && Y < vh - 90) o = sm(w[0], w[0] + f, p) * (1 - sm(w[1] - f, w[1], p));
        if (o > .01 && placed.some(([a, b]) => Math.abs(a - X) < 200 && Math.abs(b - Y) < 74)) o = 0;
        if (o > .01) placed.push([X, Y]);
        el.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px)`;
        el.classList.toggle('flip', X > vw - 240);
      }
      el.style.opacity = o.toFixed(3);
    });
  }
  scrollFns.add(run);
  return api;
})();

/* ---- hero: the slogan rises out of its line box; the entrance resolves inside 1.1 s ---- */
if (!reduce) {
  // characters on wide screens; words on phones, where per-character boxes lose kerning and the slogan would wrap
  const sp1 = innerWidth >= 768 ? splitText($('.hero h1'), { chars: { wrap: 'clip' } }).chars : splitText($('.hero h1'), { words: { wrap: 'clip' } }).words;
  const chars = sp1;
  if (film) film.rise = chars;                            // the film's end lands the slogan with the same rise
  const tl = createTimeline()
    .add($('.hero .eyebrow'), { opacity: [0, 1], duration: T.t.move, ease: T.ease.enter }, 0)
    .add(chars, { y: ['105%', '0%'], duration: 700, ease: T.ease.enter, delay: stagger(16) }, 60);
  // with the film, the rest of the hero waits for the end of the flight
  if (!film) tl.add($$('.hero .lede, .hero .ctas, .hero .hero-new'), { opacity: [0, 1], y: [12, 0], duration: T.t.move, ease: T.ease.enter, delay: stagger(80) }, 560);
}

/* ---- the flag: built cell by cell, then docked into the nav as the hero leaves ---- */
{
  const fig = $('.flag'), fb = $('#flag-build'), cellsG = $('.cells', fb), solid = $('.solid', fb);
  const navMark = $('.brand .mark');
  if (reduce) {
    // static flag; the nav mark appears with a plain fade once the hero flag is off screen
    new IntersectionObserver(([e]) => animate(navMark, { opacity: e.isIntersecting ? 0 : 1, duration: T.t.tick, ease: 'linear' })).observe(fig);
  } else {
    const phone = innerWidth < 900;                    // below 900 px the flag sits in the flow under the hero text, as on a phone
    const N = 32, c = 15.5;
    const inCross = (x, y) => (x >= 13 && x < 19 && y >= 6 && y < 26) || (y >= 13 && y < 19 && x >= 6 && x < 26);
    // field cells sit in 16 concentric rings so the release can be scrubbed with 16 writes a frame
    const rings = Array.from({ length: 16 }, (_, r) => `<g data-r="${r}">`);
    let crossHtml = '';
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const cell = `<rect x="${x}" y="${y}" width="1" height="1" data-i="${y * N + x}"`;
      if (inCross(x, y)) crossHtml += `${cell} fill="#FFFFFF"/>`;
      else rings[Math.floor(Math.max(Math.abs(x - c), Math.abs(y - c)))] += `${cell} fill="#DA291C"/>`;
    }
    cellsG.innerHTML = rings.map(r => r + '</g>').join('') + `<g class="cross">${crossHtml}</g>`;
    const ringGs = $$('[data-r]', cellsG);
    const cells = $$('rect', cellsG).sort((a, b) => a.dataset.i - b.dataset.i);
    const d = stagger(1, { grid: [N, N], from: 'center' });
    const dist = cells.map((el, i) => d(el, i, cells));
    const cross = [], field = [], cd = [], fd = [];
    cells.forEach((el, i) => el.getAttribute('fill') === '#FFFFFF' ? (cross.push(el), cd.push(dist[i])) : (field.push(el), fd.push(dist[i])));
    const norm = (ds, span) => { const lo = Math.min(...ds), hi = Math.max(...ds); return ds.map(v => (v - lo) / (hi - lo) * span); };
    const cD = norm(cd, 600 - T.t.tick), fD = norm(fd, 700 - T.t.tick);
    solid.style.opacity = 0;
    utils.set(cells, { opacity: 0 });
    navMark.style.opacity = film ? 1 : 0;
    root.classList.add('dock-live');
    const build = delay => createTimeline({ delay })
      // the cross assembles in white, outward from the centre; it is never red
      .add(cross, { opacity: [0, 1], duration: T.t.tick, ease: 'linear', delay: (_, i) => cD[i] }, 0)
      // the red field closes in around the finished cross
      .add(field, { opacity: [0, 1], duration: T.t.tick, ease: 'linear', delay: (_, i) => fD[i] }, 600);
    // on a phone the flag sits below the fold, so it is built when it scrolls into view rather than unseen on load
    const fr = fig.getBoundingClientRect();
    if (film) film.onEnd = () => build(0);                // with the hero film, the flag is built as the flight lands
    else if (!phone || fr.bottom <= innerHeight || fr.top < 0) build(250); else once(fig, 'bottom 80%', () => build(0));
    const navY = () => { const t = nav.style.transform.match(/translateY\((-?[\d.]+)px\)/); return t ? +t[1] : 0; };
    const releaseRings = rel => ringGs.forEach((g, r) => { g.style.opacity = clamp01(1 - (rel * 17 - (15 - r))).toFixed(3); });

    if (phone) {
      // phones: the flag scrolls with the page until it meets the nav, then rides there position:fixed — anchored by the
      // compositor, so it holds still under a native touch scroll — while the field releases and the cross condenses into the mark
      root.classList.add('dock-fixed');
      let size = 1, left = 0, ride = 0, sRide = 0, span = 1, mx = 0, my = 0, fixed = false;
      const pin = on => Object.assign(fb.style, on ? { left: `${left}px`, top: `${ride}px`, width: `${size}px` } : { left: '', top: '', width: '' });
      measures.add(() => {
        const r = fig.getBoundingClientRect(), cs = getComputedStyle(fig), m = navMark.getBoundingClientRect();
        const pl = parseFloat(cs.paddingLeft);
        size = r.width - pl - parseFloat(cs.paddingRight); left = r.left + pl;
        fig.style.minHeight = `${size}px`;                 // keeps the flag's place in the hero while it rides
        ride = nav.offsetTop + nav.offsetHeight + 12; sRide = docTop(fig) - ride; span = innerHeight * .4;
        mx = m.left + m.width / 2; my = m.top - nav.getBoundingClientRect().top + m.height / 2;
        navHoldUntil = Math.max(120, sRide + span + 240);
        if (fixed) pin(true);
      });
      scrollFns.add(() => {
        const y = scrollTop();
        // p crosses .5 exactly as the flag meets the nav, so the ride and the condensing begin together
        const p = clamp01((y - sRide + span) / (2 * span));
        const q = T.ease.scrub(clamp01((p - .5) / .5));
        releaseRings(clamp01((p - .1) / .45));
        if (fixed !== (y >= sRide)) { fixed = !fixed; pin(fixed); fb.classList.toggle('ride', fixed); }
        const s = 1 + (16 / size - 1) * q, half = size / 2;
        const dx = (mx - left - half) * q, dy = (my + navY() - ride - half) * q;
        fb.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${s.toFixed(4)}) perspective(1200px) rotateX(${(12 * clamp01(p / .5) * (1 - q)).toFixed(2)}deg)`;
        fb.style.opacity = q > .92 ? (1 - (q - .92) / .08).toFixed(3) : 1;
        navMark.style.opacity = Math.max(film ? film.mark : 0, clamp01((q - .9) / .1)).toFixed(3);
      });
    } else {
      // dock: tilt ≤ 12°, field cells release outermost first, the white cross condenses into the 16 px nav mark
      let top = 0, h = 1, cx = 0, cy = 0, size = 1, mx = 0, my = 0;
      measures.add(() => {
        const saved = fb.style.transform; fb.style.transform = 'none';
        const r = fb.getBoundingClientRect(), m = navMark.getBoundingClientRect();
        fb.style.transform = saved;
        cx = r.left + r.width / 2; cy = r.top + scrollTop() + r.height / 2; size = r.width;
        if (film) {
          // the dock starts where the film's sticky stage lets go
          const s = $('.hero-film'), st = $('.hf-stage');
          top = docTop(s) + s.offsetHeight - innerHeight; h = innerHeight;
          cy = top + r.top - st.getBoundingClientRect().top + r.height / 2;
        } else { const hero = $('.hero'); top = docTop(hero); h = hero.offsetHeight; }
        navHoldUntil = Math.max(120, top + h * .8 + 240);
        mx = m.left + m.width / 2; my = m.top + m.height / 2;
      });
      scrollFns.add(() => {
        const p = clamp01((scrollTop() - top) / (h * .8));
        const q = T.ease.scrub(clamp01((p - .5) / .5));
        releaseRings(clamp01((p - .1) / .45));
        // the flag rides just under the nav once it reaches it, then shrinks and slides into the mark
        const s = 1 + (16 / size - 1) * q, natY = cy - scrollTop(), half = size * s / 2;
        const minY = (nav.offsetTop + nav.offsetHeight + half + 12) * (1 - q) + (my + navY()) * q;
        const dx = (mx - cx) * q, dy = Math.max(natY, minY) - natY;
        fb.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${s.toFixed(4)}) rotateX(${(12 * clamp01(p / .5) * (1 - q)).toFixed(2)}deg)`;
        fb.style.opacity = q > .92 ? (1 - (q - .92) / .08).toFixed(3) : 1;
        navMark.style.opacity = Math.max(film ? film.mark : 0, clamp01((q - .9) / .1)).toFixed(3);
      });
    }
  }
}

/* ---- images: each lazy picture starts downloading two screens before it scrolls into view, so none appears blank;
   the index's hover pictures, hidden until hovered, are fetched once the page has settled ---- */
{
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.loading = 'eager'; io.unobserve(e.target); } }), { rootMargin: '200% 0px' });
  for (const img of $$('img[loading="lazy"]')) io.observe(img);
}

/* ---- section overture: rule draws, index types, heading rises word by word, body follows ---- */
const overture = sec => {
  const rule = $('.sec-rule', sec), idx = $('.idx', sec), h2 = $('h2', sec), body = $$('.sec-head .lede', sec);
  if (!rule || !idx || !h2) return;
  const words = splitText(h2, { words: { wrap: 'clip' } }).words;
  const n = idx.textContent.length;
  const play = () => {
    const tl = createTimeline()
      // the top hairline draws left to right: a new section starts here
      .add(rule, { clipPath: ['inset(0% 100% 0% 0%)', 'inset(0% 0% 0% 0%)'], duration: 600, ease: T.ease.enter }, 0)
      // the index label types in, one character per 18 ms
      .add(idx, { clipPath: ['inset(0% 100% 0% 0%)', 'inset(0% 0% 0% 0%)'], duration: n * 18, ease: steps(n) }, 200)
      // the heading rises out of its own measure, 40 ms per word
      .add(words, { y: ['105%', '0%'], duration: T.t.reveal, ease: T.ease.enter, delay: stagger(40) }, 360);
    // the body follows once the heading has landed (a heading may stand alone)
    if (body.length) tl.add(body, { opacity: [0, 1], y: [12, 0], duration: T.t.reveal, ease: T.ease.enter }, 360 + words.length * 40 + 120);
  };
  if (!belowFold(sec)) return;
  utils.set([rule, idx], { clipPath: 'inset(0% 100% 0% 0%)' });
  utils.set(words, { y: '105%' });
  if (body.length) utils.set(body, { opacity: 0 });
  once(sec, '85% top', play);
};
if (!reduce) $$('.sec').forEach(overture);

/* ---- figures: each digit column rolls like an odometer, once the figure is on screen ---- */
if (!reduce) for (const b of $$('.fig b')) {
  const final = b.textContent.trim();
  once(b, '92% top', () => {
    const sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = final;
    const odo = document.createElement('span'); odo.className = 'odo'; odo.setAttribute('aria-hidden', 'true');
    const strips = [...final].flatMap(ch => {
      if (!/\d/.test(ch)) { odo.append(ch); return []; }   // "+82": the sign stays put, the digits roll
      const col = document.createElement('span'); col.className = 'odo-col';
      const strip = document.createElement('span'); strip.className = 'odo-strip';
      strip.innerHTML = '<i>0</i><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i><i>6</i><i>7</i><i>8</i><i>9</i>';
      col.append(strip); odo.append(col);
      return [[strip, +ch]];
    });
    b.replaceChildren(sr, odo);
    strips.forEach(([s, dg], i) => animate(s, { translateY: ['0em', `${-dg}em`], ease: sp('glide'), delay: 120 * i }));
  });
}

/* ---- roster: two rows drift in opposite directions, speed coupled to scroll velocity ---- */
{
  const readout = $('.readout');
  const rest = readout.innerHTML;
  const show = btn => {
    if (!btn) { readout.innerHTML = rest; return; }
    const name = btn.firstChild.textContent;
    readout.textContent = '';
    const b = document.createElement('b'); b.textContent = name;
    readout.append(b, ` · ${btn.dataset.m}`);
  };
  $$('.mq').forEach((mq, i) => {
    const track = $('.mq-track', mq);
    const set = btn => { $$('button', track).forEach(x => x.classList.toggle('on', x === btn)); show(btn); };
    const letGo = () => { hold = false; set(null); };
    track.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const b = e.target.closest('button'); if (b) { hold = true; set(b); } });
    track.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') return; hold = mq.contains(document.activeElement); if (!hold) set(null); });
    // touch has no hover: a tap pins the client in the readout and stops the row under the finger; a tap anywhere else lets go
    let touched = false;
    addEventListener('pointerdown', e => { touched = e.pointerType === 'touch'; if (touched && hold && !track.contains(e.target)) letGo(); });
    // the separator after a name belongs to its item, so a tap that lands between names still finds one
    track.addEventListener('click', e => { const b = e.target.closest('li')?.querySelector('button'); if (b && touched) { hold = true; set(b); } });
    // only a keyboard focus recentres the row; a tapped name stays where the finger found it
    const keyed = el => { try { return el.matches(':focus-visible'); } catch { return true; } };
    track.addEventListener('focusin', e => { hold = true; set(e.target.closest('button')); if (!reduce && keyed(e.target)) centre(e.target.closest('li')); });
    track.addEventListener('focusout', e => { if (!track.contains(e.relatedTarget)) letGo(); });
    mq.addEventListener('scroll', () => { mq.scrollLeft = 0; });       // focus must not scroll the clipped row
    let hold = false;
    if (reduce) return;
    // clones close the loop without a visible jump; they are inert and hidden from assistive tech
    const clones = [...track.children].map(li => { const c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); c.inert = true; return c; });
    track.append(...clones);
    const dir = i % 2 ? 1 : -1, base = .045;                            // px per ms at rest
    let half = 1, x = 0, s = 1, v = 0, on = false;
    measures.add(() => { half = track.scrollWidth / 2; if (dir > 0 && x === 0) x = -half; });
    const centre = li => { x = -(li.offsetLeft - mq.clientWidth / 2 + li.offsetWidth / 2); };
    // a row scrolled out of view is released, so a tapped row is moving again when the reader comes back
    new IntersectionObserver(([e]) => { on = e.isIntersecting; if (!on && hold && !mq.contains(document.activeElement)) letGo(); }).observe(mq);
    const { stiffness: k, damping: c } = T.spring.float;
    tickers.add(dt => {
      if (!on) return;
      const target = hold ? 0 : 1 + Math.min(5, Math.abs(lenis ? lenis.velocity : 0) * .12);
      // the row's speed follows scroll velocity through the float spring, and eases to a stop under the pointer
      const a = k * (target - s) - c * v; v += a * dt / 1000; s += v * dt / 1000;
      x += dir * base * s * dt;
      if (x <= -half) x += half; else if (x > 0) x -= half;
      track.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
    });
  });
}

/* ---- what we do: the sticky column counts the service being read ---- */
{
  const side = $('.xp-side'), items = $$('.xp-item');
  if (side && items.length) {
    const nEl = $('.xp-count .n', side), now = $('.xp-now', side), where = $('.xp-where', side);
    const titles = items.map(li => $('h3', li).textContent), places = items.map(li => li.dataset.where || '');
    // two digit columns, so the counter ticks like a meter
    nEl.innerHTML = '<span class="odo"><span class="odo-col"><span class="odo-strip">' + '0123456789'.split('').map(d => `<i>${d}</i>`).join('') +
      '</span></span><span class="odo-col"><span class="odo-strip">' + '0123456789'.split('').map(d => `<i>${d}</i>`).join('') + '</span></span></span>';
    const [s1, s2] = $$('.odo-strip', nEl);
    let cur = -1;
    const setTo = i => {
      if (i === cur) return;
      const first = cur < 0; cur = i;
      const n = String(i + 1).padStart(2, '0');
      const opts = first || reduce ? { duration: 0 } : { ease: sp('snap') };
      // the counter digits roll to the practice in view
      animate(s1, { translateY: `${-n[0]}em`, ...opts });
      animate(s2, { translateY: `${-n[1]}em`, ...opts });
      if (first) { now.textContent = titles[i]; where.textContent = places[i]; return; }
      // the practice name crossfades in place
      animate([now, where], { opacity: 0, duration: T.t.tick, ease: 'linear', onComplete: () => {
        now.textContent = titles[i]; where.textContent = places[i];
        animate([now, where], { opacity: 1, duration: T.t.tick, ease: 'linear' });
      } });
    };
    setTo(0);
    const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && setTo(items.indexOf(e.target))), { rootMargin: '-40% 0px -59% 0px' });
    items.forEach(li => io.observe(li));
  }
}

/* ---- record: one column per year slides sideways past a fixed playhead, 2005 → 2026, on every screen. The strip is
   pinned for the whole run; a year with more lines than the screen's height holds continues in the next column ---- */
{
  const tl = $('#timeline');
  if (tl && !reduce) {
    tl.classList.add('tl-live');
    const pin = $('.tl-pin', tl), head = $('.tl-head', tl), track = $('.tl-track', tl), list = $('.tl-list', tl), yr = $('.tl-yr', tl), items = $$('.tl-list li', tl);
    const years = items.map(li => $('time', li).getAttribute('datetime').slice(0, 4));
    let stops = [], top = 0, len = 1, ph = 0, xs = [0], cur = -1;
    // the year readout rolls on the snap spring like the site's other counters, as one number through the timeline's own
    // years, so between two stops it only ever shows years that are on the timeline, in order
    const ys = [...new Set(years)], col = document.createElement('span'), strip = document.createElement('span');
    col.className = 'odo-col'; strip.className = 'odo-strip';
    strip.innerHTML = ys.map(y => `<i>${y}</i>`).join('');
    col.append(strip); yr.replaceChildren(col);
    const roll = (y, now) => { const o = { translateY: `${-ys.indexOf(y)}em` }; now ? utils.set(strip, o) : animate(strip, { ...o, ease: sp('snap') }); };
    const layout = () => {
      // the height a column may fill: the screen, less the nav, the stage's heading and the year row above the lines
      const avail = innerHeight - nav.offsetTop - nav.offsetHeight - head.offsetHeight - parseFloat(getComputedStyle(list).paddingTop) - 72;
      let col = 0, used = 0;
      items.forEach((li, i) => {
        const first = !i || years[i] !== years[i - 1], h = li.offsetHeight;
        if (i && (first || used + h > avail)) { col++; used = 0; }
        used += h;
        li.style.setProperty('--c', col + 1);
        li.classList.toggle('y0', first);
        if (first) li.dataset.y = years[i];
      });
      // the first line of each column, to know which column, and so which year, is at the playhead
      stops = items.filter((li, i) => !i || li.style.getPropertyValue('--c') !== items[i - 1].style.getPropertyValue('--c'));
    };
    measures.add(() => {
      layout();
      top = docTop(pin); len = Math.max(1, pin.offsetHeight - innerHeight); ph = Math.max(track.clientWidth < 600 ? 0 : track.clientWidth * .24, stops[0].offsetWidth);
      // the playhead sits at least one column in, so the column being read is always whole on screen
      track.style.setProperty('--ph', `${ph.toFixed(1)}px`); xs = stops.map(li => li.offsetLeft); cur = -1;
    });
    scrollFns.add(() => {
      const p = clamp01((scrollTop() - top) / len), at = xs[0] + p * (xs.at(-1) - xs[0]);
      // the strip slides linearly with scroll, like every other scrub on the page, so it is exactly reversible
      list.style.transform = `translate3d(${(ph - at).toFixed(1)}px,0,0)`;
      let k = 0; while (k < xs.length - 1 && at + 1 >= xs[k + 1]) k++;
      if (k === cur) return;
      const first = cur < 0; cur = k;
      const y = years[items.indexOf(stops[k])];
      roll(y, first);
      // every line up to the playhead's year is lit; later years wait at a third of their brightness
      items.forEach((li, i) => li.classList.toggle('on', years[i] <= y));
    });
  }
}

/* ---- private AI: the perimeter draws, then the flow inside it, then the closed route out ---- */
{
  const diag = $('.pai-diag');
  if (diag && !reduce) {
    const [edge] = svg.createDrawable($('.pai-edge rect', diag));
    const nodes = $$('.pai-node, .pai-org-l', diag), arrows = $$('.pai-arrow', diag), down = $('.pai-down', diag), x = $('.pai-x', diag), out = $('.pai-out', diag);
    // in the stacked phone layout the arrows point down, so they draw downwards
    const grow = matchMedia('(max-width:699px)').matches ? 'scaleY' : 'scaleX';
    if (belowFold(diag)) { utils.set(edge, { draw: '0 0' }); utils.set(nodes, { opacity: 0 }); utils.set(arrows, { [grow]: 0 }); utils.set(down, { scaleY: 0 }); utils.set([x, out], { opacity: 0 }); }
    once(diag, '75% top', () => createTimeline()
      // the organisation's perimeter is traced first: everything that follows happens inside it
      .add(edge, { draw: ['0 0', '0 1'], duration: T.t.draw, ease: T.ease.enter }, 0)
      // documents, server and team appear in reading order
      .add(nodes, { opacity: [0, 1], translateY: [12, 0], duration: T.t.reveal, ease: T.ease.enter, delay: stagger(120) }, 400)
      // the data path draws from documents to server to team
      .add(arrows, { [grow]: [0, 1], duration: T.t.move, ease: T.ease.enter, delay: stagger(180) }, 800)
      // the route out to public providers draws, and stops at the perimeter
      .add(down, { scaleY: [0, 1], duration: T.t.move, ease: T.ease.enter }, 1200)
      .add([x, out], { opacity: [0, 1], duration: T.t.tick, ease: 'linear' }, 1560));
  }
  // "Register interest" starts the message for the visitor
  for (const a of $$('[data-topic]')) a.addEventListener('click', () => {
    const msg = $('#f-msg');
    if (msg && !msg.value.trim()) msg.value = a.dataset.topic.trim() + ' ';
  });
}

/* ---- card pictures: a screen is drawn bottom-up as it rises into place; a phone view slides in from the right a beat
   later and settles upright on the glide spring. Armed for the page on load, and for a portfolio group when its tab opens ---- */
const revealShot = s => {
  const img = $('img', s);
  return (img && !img.complete ? img.decode().catch(() => {}) : Promise.resolve()).then(() => animate(s, {
    clipPath: ['inset(100% 0% 0% 0%)', 'inset(0% 0% 0% 0%)'], ...(s.classList.contains('desk') ? { y: [40, 0] } : {}),
    duration: T.t.reveal, ease: T.ease.enter }));
};
const slidePhone = (ph, delay) => animate(ph, { opacity: [0, 1], x: [80, 0], y: [40, 0], rotate: [6, 0], ease: sp('glide'), delay });
const armReveal = scope => {
  if (reduce) return;
  for (const s of $$('.case .shot:not(.phone)', scope)) {
    if (!belowFold(s)) continue;
    utils.set(s, { clipPath: 'inset(100% 0% 0% 0%)', ...(s.classList.contains('desk') ? { y: 40 } : {}) });
    once(s, '95% top', () => revealShot(s));        // as it enters, so no frame ever slides in empty
  }
  // a cover: its contours and number fade up while its words rise in turn
  for (const f of $$('.case .frame.type', scope)) {
    if (!belowFold(f)) continue;
    f.classList.add('dim'); utils.set([...f.children], { opacity: 0, y: 24 });
    once(f, '95% top', () => { f.classList.remove('dim'); animate([...f.children], { opacity: [0, 1], y: [24, 0], duration: T.t.reveal, ease: T.ease.enter, delay: stagger(90) }); });
  }
  for (const ph of $$('.case .shot.phone', scope)) {
    if (!belowFold(ph)) continue;
    utils.set(ph, { opacity: 0, x: 80, y: 40, rotate: 6 });
    once(ph.parentElement, '90% top', () => slidePhone(ph, 240));
  }
};

/* ---- work: screenshots unmask, drift inside their frames, and cases stack as the next arrives ---- */
{
  // only the portfolio group on screen is stacked: hidden groups are measured again when their tab opens
  let cases = [];
  const shots = $$('.case .shot');
  if (!reduce) {
    armReveal(document);
    const imgs = shots.map(s => $('img', s));
    utils.set(imgs, { scale: 1.08 });
    let tops = [], phs = [], covers = [];
    root.classList.add('stack-live');
    measures.add(() => {
      // natural positions: sticky cases are measured from their flow order, not their stuck position
      // each list (Selected work, Startups, R&D) stacks on its own, so its first case starts at the list's own top
      cases = $$('.case').filter(c => c.offsetParent);
      let list = null, gap = 0, y = 0;
      tops = cases.map(c => {
        if (c.parentElement !== list) { list = c.parentElement; gap = parseFloat(getComputedStyle(list).rowGap) || 0; y = docTop(list); }
        const t = y; y += c.offsetHeight + gap; return [t, c.offsetHeight];
      });
      // a case taller than the screen sticks only once its foot is in view, so none is covered before it has been seen
      for (const c of cases) c.style.setProperty('--case-h', `${c.offsetHeight}px`);
      phs = cases.map(c => $$('.shot.phone', c));
      covers = cases.map(c => $('.frame.type', c));
    });
    scrollFns.add(() => {
      const st = scrollTop(), vh = innerHeight;
      cases.forEach((c, i) => {
        const [t, h] = tops[i] || [0, 1];
        // the image drifts at most 40 px inside its frame while the case is on screen
        const p = clamp01((st + vh - t) / (vh + h));
        for (const img of $$('img', c)) img.style.transform = `translateY(${((p - .5) * 40).toFixed(1)}px) scale(1.08)`;
        // a phone view floats against the desktop view: it travels the other way, so the pair reads in depth
        for (const ph of phs[i] || []) ph.style.translate = `0 ${((p - .5) * -56).toFixed(1)}px`;
        covers[i]?.style.setProperty('--drift', (p - .5).toFixed(3));
        if (i === cases.length - 1 || cases[i + 1].parentElement !== c.parentElement) return;
        // the case steps back to .94 as the next one arrives over it
        const [tn] = tops[i + 1] || [0];
        const q = clamp01((st + vh - tn) / (vh - 80));
        c.style.transform = `scale(${(1 - .06 * q).toFixed(4)})`;
      });
    });
  }
}

/* ---- portfolio tabs: Selected work, Startups and R&D, as on elysium.cc. The pill slides to the chosen group, the group on
   screen steps down and out, the page returns to the top of the portfolio and the new group's first cards rise into place ---- */
{
  const bar = $('.pf-bar');
  if (bar) {
    bar.hidden = false;
    const tabs = $$('[role="tab"]', bar), pill = $('.pf-pill', bar), head = $('#work .sec-head');
    const panels = tabs.map(t => $('#' + t.getAttribute('aria-controls'))), ledes = $$('.lede[data-for]', head);
    let cur = 0, busy = false;
    const place = (i, now) => { const o = { x: tabs[i].offsetLeft, width: tabs[i].offsetWidth }; now || reduce ? utils.set(pill, o) : animate(pill, { ...o, ease: sp('snap') }); };
    const mark = i => {
      tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
      panels.forEach((p, k) => { p.hidden = k !== i; });
      ledes.forEach(l => { l.hidden = l.dataset.for !== panels[i].id; });
    };
    const show = (i, focus) => {
      if (i === cur || busy) return;
      const from = panels[cur]; cur = i; busy = true;
      if (focus) tabs[i].focus();
      place(i);
      const swap = () => {
        utils.set(from, { opacity: 1, y: 0 });
        mark(i);
        // a group always starts with its own introduction: if the reader was further down, the page returns to it
        const top = docTop(ledes.find(l => !l.hidden)) - nav.offsetTop - nav.offsetHeight - 24;
        if (scrollTop() > top) lenis ? lenis.scrollTo(top, { immediate: true }) : scrollTo(0, top);
        remeasure();
        const first = $$('.case', panels[i]).slice(0, 2);
        if (reduce) { busy = false; return; }
        animate(first, { opacity: [0, 1], y: [56, 0], duration: T.t.reveal, ease: T.ease.enter, delay: stagger(110), onComplete: () => { busy = false; } });
        $$('.shot:not(.phone)', first[0]).forEach((sh, k) => setTimeout(() => revealShot(sh), 220 + k * 90));
        first.forEach((c, k) => $$('.shot.phone', c).forEach(ph => slidePhone(ph, 650 + k * 110)));
        armReveal(panels[i]);
        animate(ledes.filter(l => !l.hidden), { opacity: [0, 1], y: [10, 0], duration: T.t.move, ease: T.ease.enter });
      };
      reduce ? swap() : animate(from, { opacity: [1, 0], y: [0, 28], duration: T.t.move * .6, ease: T.ease.enter, onComplete: swap });
    };
    tabs.forEach((t, i) => t.addEventListener('click', () => show(i)));
    bar.addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); show((cur + d + tabs.length) % tabs.length, true); }
    });
    // the bar leaves with the stack: from the moment the group's last card is pushed up by the end of its list, the bar
    // rides up with it instead of covering the card's title
    const tabsEl = $('.pf-tabs', bar);
    let leaveAt = Infinity;
    measures.add(() => {
      const last = $$('.case', panels[cur]).at(-1);
      // only a pinned bar has to leave with the stack (on phones it stays at the top of the portfolio)
      leaveAt = last && getComputedStyle(bar).position === 'sticky' ? docTop(panels[cur]) + panels[cur].offsetHeight - last.offsetHeight - parseFloat(getComputedStyle(last).top) : Infinity;
    });
    scrollFns.add(() => { const d = Math.min(0, leaveAt - scrollTop()); tabsEl.style.transform = d ? `translate3d(0,${d.toFixed(1)}px,0)` : ''; });
    mark(0); remeasure();
    measures.add(() => place(cur, true));
    place(0, true);
  }
}

/* ---- cities: Switzerland's outline is traced, then the two offices light up ---- */
{
  const ch = $('.ch svg');
  if (ch && !reduce) {
    const [o] = svg.createDrawable($('.outline', ch));
    const pts = $$('circle, text', ch);
    if (belowFold(ch)) { utils.set(o, { draw: '0 0' }); utils.set(pts, { opacity: 0 }); }
    once(ch, '75% top', () => createTimeline()
      // the border of Switzerland, drawn from Natural Earth's outline
      .add(o, { draw: ['0 0', '0 1'], duration: T.t.draw, ease: T.ease.enter }, 0)
      // Geneva, then Zürich, at their true coordinates
      .add(pts, { opacity: [0, 1], duration: T.t.move, ease: 'linear', delay: stagger(90) }, 900));
  }
}

/* ---- contact form: validates inline, then opens an email to info@elysium.cc with the fields filled in ---- */
{
  const f = $('#contact-form'), E = f.dataset;
  const rules = {
    'f-name': el => el.value.trim() ? '' : E.errName,
    'f-email': el => !el.value.trim() ? E.errEmail : el.validity.typeMismatch ? E.errFormat : '',
    'f-msg': el => el.value.trim() ? '' : E.errMsg,
  };
  const check = el => {
    const msg = rules[el.id]?.(el) ?? '';
    el.setAttribute('aria-invalid', String(!!msg));
    const err = $('#e-' + el.id.slice(2));
    if (err) err.textContent = msg;
    return !msg;
  };
  let tried = false;
  for (const id of Object.keys(rules)) {
    const el = $('#' + id);
    el.addEventListener('blur', () => { if (tried || el.value) check(el); });
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') check(el); });
  }
  f.addEventListener('submit', e => {
    e.preventDefault();
    tried = true;
    const bad = Object.keys(rules).map(id => $('#' + id)).filter(el => !check(el));
    const ok = $('.ok', f);
    if (bad.length) { bad[0].focus(); ok.textContent = ''; return; }
    // ponytail: mailto needs an email app on the visitor's side; swap for a form endpoint once Elysium picks one
    const lab = el => el.labels?.[0]?.textContent.trim() || el.name;
    const lang = $('input[name=lang]:checked', f), fields = ['f-name', 'f-org', 'f-email'].map(id => $('#' + id)).filter(el => el.value.trim());
    const body = [...fields.map(el => `${lab(el)}: ${el.value.trim()}`), `${$('legend', f).textContent.trim()}: ${lang ? lab(lang) : ''}`, '', $('#f-msg').value.trim()].join('\n');
    const subject = [$('#f-name').value.trim(), $('#f-org').value.trim()].filter(Boolean).join(' · ');
    location.href = `mailto:info@elysium.cc?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    ok.textContent = E.sent;
  });
}

/* ---- pills: press answers on snap; primary pills lean toward the pointer, 6 px at most, or toward the pressing finger, 4 px ---- */
if (!reduce) for (const b of $$('.pill-btn')) {
  const primary = b.classList.contains('primary');
  const toward = (e, box, max) => {
    const nx = (e.clientX - box.left - box.width / 2) / (box.width / 2), ny = (e.clientY - box.top - box.height / 2) / (box.height / 2);
    return { x: utils.clamp(nx * max, -max, max), y: utils.clamp(ny * max, -max, max) };
  };
  // touch has no hover to lean on, so the press itself leans toward the finger
  b.addEventListener('pointerdown', e => animate(b, { scale: .97, ...(primary && e.pointerType === 'touch' ? toward(e, b.getBoundingClientRect(), 4) : {}), ease: sp('snap') }));
  const up = e => {
    animate(b, { scale: 1, ease: sp('snap') });
    if (e.pointerType === 'touch') animate(b, { x: 0, y: 0, ease: sp('float') });
  };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointerleave', up);
  if (!primary || !matchMedia('(hover: hover)').matches) continue;
  let box = null;
  b.addEventListener('pointerenter', () => { box = b.getBoundingClientRect(); });
  b.addEventListener('pointermove', e => {
    if (!box) return;
    animate(b, { ...toward(e, box, 6), ease: sp('snap') });
  });
  b.addEventListener('pointerleave', () => { box = null; animate(b, { x: 0, y: 0, ease: sp('float') }); });
}

/* in-page links go through Lenis so anchor jumps share the same clock */
if (lenis) for (const a of $$('a[href^="#"]')) a.addEventListener('click', e => {
  const id = a.getAttribute('href'); if (id.length < 2) return;
  const t = $(id); if (!t) return;
  e.preventDefault(); lenis.scrollTo(t, { offset: id === '#top' ? 0 : -8 }); history.replaceState(null, '', id);
});

remeasure();
if (document.fonts) document.fonts.ready.then(remeasure);
addEventListener('load', remeasure);

/* ---- Ask Elysium: Elysium's Vapi assistant (the <vapi-widget> in the page), fetched 1.5 s after load so it never competes with the film ---- */
{
  const w = $('vapi-widget');
  // Vapi only takes messages from elysium.cc, so on this preview the greeting says the assistant will answer once the site moves there
  if (w && !/(^|\.)elysium\.cc$/.test(location.hostname)) w.setAttribute('chat-first-message', `${w.getAttribute('chat-first-message')}\n\n_${w.dataset.preview}_`);
  // the widget's own status words, in the page's language; React keeps its text nodes, so they are edited in place
  const en = ['End Chat', 'Chat active', 'Assistant is typing...', 'Connecting...'], ui = (w?.dataset.ui || '').split('|');
  // once the widget has read its title, the attribute goes, so no browser tooltip floats over the panel
  const say = () => { if (w.hasAttribute('title') && w.firstElementChild) w.removeAttribute('title'); const t = document.createTreeWalker(w, NodeFilter.SHOW_TEXT); for (let n; (n = t.nextNode());) { const i = en.indexOf(n.data.trim()); if (i >= 0 && ui[i]) n.data = ui[i]; } };
  if (w) new MutationObserver(say).observe(w, { childList: true, subtree: true, characterData: true });
  // the glass follows the page: its rim's light turns once over the whole page; the sheen and a slight squash follow the speed of travel
  const lit = [w, $('.menu-btn'), $('#menu')].filter(Boolean);
  if (w && !reduce) {
    let sv = 0, last = '';
    tickers.add(() => {
      sv += (utils.clamp((lenis ? lenis.velocity : 0) / 40, -1, 1) - sv) * .12;
      const k = Math.abs(sv), max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      const v = [`${(135 + 360 * scrollTop() / max).toFixed(1)}deg`, `${(30 + sv * 40).toFixed(1)}%`, (1 + k * .05).toFixed(3), (1 - k * .07).toFixed(3), `${(sv * -6).toFixed(1)}px`];
      const key = v.join(); if (key === last) return; last = key;
      for (const el of lit) ['--ask-a', '--ask-x', '--ask-sx', '--ask-sy', '--ask-y'].forEach((n, i) => el.style.setProperty(n, v[i]));
    });
  }
  if (navigator.userAgentData?.brands?.some(b => b.brand === 'Chromium')) root.classList.add('lens');
  // open: the pill's size is read on press, so the panel's clip starts as the pill itself and flows out of it (styles.css)
  // close: the widget would drop the panel at once, so the press is held while the panel flows back into the pill
  const PANEL = 'div[style*="28rem"]';
  let shutting = false;
  if (w) document.addEventListener('click', e => {
    const pill = e.target.closest?.('vapi-widget [class*="hover:scale-105"]');
    if (pill) { const r = pill.getBoundingClientRect(); w.style.setProperty('--ask-pw', `${r.width}px`); w.style.setProperty('--ask-ph', `${r.height}px`); return; }
    const x = e.target.closest?.(`vapi-widget ${PANEL} > div:first-child button:last-child`);
    if (!x || shutting || reduce) return;
    e.preventDefault(); e.stopPropagation(); shutting = true;
    x.closest(PANEL).classList.add('ask-closing');
    setTimeout(() => { w.classList.add('ask-back'); x.click(); shutting = false; setTimeout(() => w.classList.remove('ask-back'), 400); }, 400);
  }, true);
  // the panel is as tall as its conversation; when a message changes its height, it glides there instead of jumping
  const tall = new WeakMap(), ro = !reduce && new ResizeObserver(es => {
    for (const { target: el } of es) {
      const h = el.offsetHeight, was = tall.get(el); tall.set(el, h);
      if (was === undefined || Math.abs(h - was) < 2 || el.classList.contains('ask-closing') || el.getAnimations().some(a => a.id === 'ask-grow')) continue;
      el.animate([{ height: `${was}px` }, { height: `${h}px` }], { id: 'ask-grow', duration: 460, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  });
  if (w && reduce) new MutationObserver(() => { const el = $(PANEL, w); if (el) el.style.height = 'auto'; }).observe(w, { childList: true, subtree: true });
  if (w && ro) new MutationObserver(() => { const el = $(PANEL, w); if (el && !tall.has(el)) { el.style.height = 'auto'; tall.set(el, el.offsetHeight); ro.observe(el); } }).observe(w, { childList: true, subtree: true });
  const load = () => setTimeout(() => document.body.append(Object.assign(document.createElement('script'), { src: 'https://unpkg.com/@vapi-ai/client-sdk-react@0.1.1/dist/embed/widget.umd.js', async: true })), 1500);
  if (w) { if (document.readyState === 'complete') load(); else addEventListener('load', load); }
}

/* ---- menu (phones and tablets): the glass button flows open into the sections and back; a link, Escape, a tap outside or
   a screen wide enough for the nav links closes it ---- */
{
  const btn = $('.menu-btn'), m = $('#menu');
  if (btn && m) {
    const isOpen = () => btn.getAttribute('aria-expanded') === 'true';
    const open = () => { m.classList.remove('shut'); m.hidden = false; btn.setAttribute('aria-expanded', 'true'); $('a', m).focus({ preventScroll: true }); };
    const close = (back = true) => {
      if (!isOpen()) return;
      btn.setAttribute('aria-expanded', 'false');
      if (back) btn.focus({ preventScroll: true });
      if (reduce) { m.hidden = true; return; }
      m.classList.add('shut');
      const done = e => { if (e.target !== m) return; m.removeEventListener('animationend', done); if (!isOpen()) m.hidden = true; m.classList.remove('shut'); };
      m.addEventListener('animationend', done);
    };
    btn.addEventListener('click', () => (isOpen() ? close() : open()));
    m.addEventListener('click', e => { if (e.target.closest('a')) close(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    document.addEventListener('pointerdown', e => { if (isOpen() && !m.contains(e.target) && !btn.contains(e.target)) close(false); });
    matchMedia('(min-width:1101px)').addEventListener('change', e => { if (e.matches) { btn.setAttribute('aria-expanded', 'false'); m.hidden = true; } });
  }
}
