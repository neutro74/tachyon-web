// Animated backgrounds, drawn on one canvas. Colours come from the theme (--ink, --accent).
// Everything moves along the logo's angle, as if the comet were flying through it.

const ANGLE = (-25 * Math.PI) / 180;
const DIR = [Math.cos(ANGLE), Math.sin(ANGLE)]; // the comet's heading; the scene drifts the other way

export class Background {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.kind = 'none';
    this.speed = 1;
    this.running = false;
    this.t = 0;
    this.last = 0;
    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
    addEventListener('resize', this.resize);
    this.resize();
  }

  colors() {
    const s = getComputedStyle(document.documentElement);
    return { ink: s.getPropertyValue('--ink').trim() || '#fff', accent: s.getPropertyValue('--accent').trim() || '#fff' };
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth;
    this.h = innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.seed();
  }

  set(kind, speed = this.speed) {
    this.kind = kind;
    this.speed = speed;
    this.seed();
    if (kind === 'none') {
      this.stop();
      this.ctx.clearRect(0, 0, this.w, this.h);
    } else this.start();
  }

  start() {
    if (this.running || this.kind === 'none') return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
  }

  seed() {
    const area = this.w * this.h;
    const rnd = Math.random;
    if (this.kind === 'stars') {
      this.stars = Array.from({ length: Math.round(area / 2600) }, () => ({ x: rnd() * this.w, y: rnd() * this.h, z: rnd() ** 2, tw: rnd() * 6.28 }));
      this.shooting = [];
    } else if (this.kind === 'flow') {
      this.lines = Array.from({ length: Math.round(area / 9000) }, () => this.line(true));
    } else if (this.kind === 'ocean') {
      // Stacked bands of slow noise waves, back to front (the same idea as Veil's Waves).
      const n = 5;
      this.bands = Array.from({ length: n }, (_, i) => {
        const k = i / (n - 1);
        return { base: 0.38 + k * 0.5, amp: 0.06 + k * 0.05, freq: 0.0012 + (1 - k) * 0.0009, speed: 0.11 + k * 0.09, drift: (i % 2 ? -1 : 1) * (16 + k * 34), seed: 17 + i * 41.3 };
      });
    }
  }

  line(anywhere = false) {
    const rnd = Math.random;
    const len = 40 + rnd() * 160;
    // Enter from the leading edge (top/right), travel against the comet's heading.
    const x = anywhere ? rnd() * this.w * 1.4 : this.w + rnd() * this.w * 0.5;
    const y = anywhere ? rnd() * this.h * 1.4 - this.h * 0.2 : -rnd() * this.h * 0.6 + rnd() * this.h;
    return { x, y, len, v: 120 + rnd() * 320, a: 0.06 + rnd() * 0.22, w: 1.6 + rnd() * 1.6 };
  }

  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000) * this.speed;
    this.last = now;
    this.t += dt;
    const { ctx, w, h } = this;
    const { ink, accent } = this.colors();
    ctx.clearRect(0, 0, w, h);
    if (this.kind === 'stars') this.drawStars(dt, ink, accent);
    else if (this.kind === 'flow') this.drawFlow(dt, ink);
    else if (this.kind === 'ocean') this.drawOcean();
    requestAnimationFrame(this.frame);
  }

  drawStars(dt, ink, accent) {
    const { ctx, w, h } = this;
    for (const s of this.stars) {
      const v = (8 + s.z * 40) * dt;
      s.x -= DIR[0] * v;
      s.y -= DIR[1] * v;
      if (s.x < -2) s.x += w + 4;
      if (s.y > h + 2) s.y -= h + 4;
      if (s.y < -2) s.y += h + 4;
    }
    // Constellation lines between nearby stars (the nearer, brighter ones), fading with distance.
    const LINK = 130;
    const nodes = this.stars.filter((s) => s.z > 0.35);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.8;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > LINK * LINK) continue;
        const f = 1 - Math.sqrt(d2) / LINK;
        ctx.globalAlpha = f * f * 0.35;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.fillStyle = ink;
    for (const s of this.stars) {
      ctx.globalAlpha = (0.25 + s.z * 0.65) * (0.75 + 0.25 * Math.sin(this.t * 1.6 + s.tw));
      const r = 0.4 + s.z * 1.3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, 6.283);
      ctx.fill();
    }
    // Now and then, a shooting star along the comet's heading.
    if (Math.random() < dt * 0.25 && this.shooting.length < 2) {
      this.shooting.push({ x: Math.random() * w * 0.6, y: h * (0.3 + Math.random() * 0.7), life: 0 });
    }
    ctx.lineCap = 'round';
    this.shooting = this.shooting.filter((m) => {
      m.life += dt;
      const p = m.life / 1.1;
      if (p >= 1) return false;
      const head = [m.x + DIR[0] * p * w * 0.5, m.y + DIR[1] * p * w * 0.5];
      const tail = [head[0] - DIR[0] * 140, head[1] - DIR[1] * 140];
      const g = ctx.createLinearGradient(tail[0], tail[1], head[0], head[1]);
      g.addColorStop(0, withAlpha(accent, 0));
      g.addColorStop(1, withAlpha(accent, 1));
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9;
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tail[0], tail[1]);
      ctx.lineTo(head[0], head[1]);
      ctx.stroke();
      return true;
    });
    ctx.globalAlpha = 1;
  }

  drawFlow(dt, ink) {
    const { ctx, w, h } = this;
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    for (let i = 0; i < this.lines.length; i++) {
      const l = this.lines[i];
      l.x -= DIR[0] * l.v * dt;
      l.y -= DIR[1] * l.v * dt;
      if (l.x + l.len < -40 || l.y > h + 200) this.lines[i] = this.line();
      ctx.globalAlpha = l.a;
      ctx.lineWidth = l.w;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(l.x + DIR[0] * l.len, l.y + DIR[1] * l.len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawOcean() {
    const { ctx, w, h, t } = this;
    const s = getComputedStyle(document.documentElement);
    const bg = s.getPropertyValue('--bg').trim();
    const ink = s.getPropertyValue('--ink').trim();
    const accent = s.getPropertyValue('--accent').trim() || ink;
    const dark = s.colorScheme !== 'light' && document.documentElement.dataset.theme !== 'light';
    const deep = mix(bg, ink, dark ? 0.025 : 0.03);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, bg);
    sky.addColorStop(1, deep);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const steps = dark ? [0.04, 0.07, 0.1, 0.135, 0.17] : [0.06, 0.1, 0.15, 0.2, 0.26];
    const step = 28;
    this.bands.forEach((b, i) => {
      const pts = [];
      for (let x = -step; x <= w + step * 2; x += step) {
        const nx = (x + t * b.drift) * b.freq;
        const n = noise2(nx, b.seed + t * b.speed) * 0.75 + noise2(nx * 2.1, b.seed * 1.7 + t * b.speed * 1.6) * 0.25;
        pts.push([x, h * (b.base + n * b.amp)]);
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], h);
      ctx.lineTo(pts[0][0], pts[0][1]);
      for (let j = 1; j < pts.length - 1; j++) {
        ctx.quadraticCurveTo(pts[j][0], pts[j][1], (pts[j][0] + pts[j + 1][0]) / 2, (pts[j][1] + pts[j + 1][1]) / 2);
      }
      ctx.lineTo(pts[pts.length - 1][0], h);
      ctx.closePath();
      ctx.fillStyle = mix(deep, accent, steps[i]);
      ctx.fill();
    });
  }
}

/** Mix two "#rrggbb" colours. */
function mix(a, b, k) {
  const A = rgb(a);
  const B = rgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
function rgb(color) {
  let x = color.replace('#', '');
  if (x.length === 3) x = [...x].map((c) => c + c).join('');
  const n = parseInt(x.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Smooth 2D value noise (quintic interpolation), roughly in [-1, 1].
const PERM = new Uint8Array(512);
const VAL = new Float32Array(256);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  for (let i = 0; i < 256; i++) VAL[i] = Math.random() * 2 - 1;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function noise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const X = xi & 255;
  const Y = yi & 255;
  const v = (i, j) => VAL[PERM[PERM[X + i] + Y + j]];
  const u = fade(x - xi);
  const w = fade(y - yi);
  const a = v(0, 0) + (v(1, 0) - v(0, 0)) * u;
  const b2 = v(0, 1) + (v(1, 1) - v(0, 1)) * u;
  return a + (b2 - a) * w;
}

/** "#rrggbb" (or "#rgb") with an alpha, as rgba() for canvas. */
function withAlpha(color, a) {
  let h = color.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return `rgba(255,255,255,${a})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
