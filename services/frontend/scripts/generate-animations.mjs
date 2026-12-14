// Generates the storefront's Lottie animations (src/animations/*.json) from
// code, so they are reviewable, diffable and use the design-system palette.
// Run: npm run animations
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'src', 'animations');

const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1].map((v) => Math.round(v * 1000) / 1000);
};
const C = { ink: hex('#16131c'), accent: hex('#d9482b'), teal: hex('#1f6b57'), gold: hex('#e0a526'), paper: hex('#f5f1ea'), line: hex('#e3dccf') };

const arr = (v) => (Array.isArray(v) ? v : [v]);
const st = (k) => ({ a: 0, k });
const ease = { i: { x: [0.33], y: [1] }, o: { x: [0.67], y: [0] } };
const anim = (frames) => ({
  a: 1,
  k: frames.map(([t, s], idx) => (idx < frames.length - 1 ? { t, s: arr(s), ...ease } : { t, s: arr(s) })),
});

const tr = () => ({ ty: 'tr', p: st([0, 0]), a: st([0, 0]), s: st([100, 100]), r: st(0), o: st(100), sk: st(0), sa: st(0), nm: 'Transform' });
const group = (nm, items) => ({ ty: 'gr', nm, np: items.length, cix: 2, bm: 0, it: [...items, tr()] });
const ellipse = (w, h, p = [0, 0]) => ({ ty: 'el', d: 1, p: st(p), s: st([w, h]), nm: 'Ellipse' });
const rect = (w, h, r = 0, p = [0, 0]) => ({ ty: 'rc', d: 1, p: st(p), s: st([w, h]), r: st(r), nm: 'Rect' });
const pathShape = (v, closed = false) => ({
  ty: 'sh', d: 1, nm: 'Path',
  ks: st({ i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), v, c: closed }),
});
const fill = (c, o = 100) => ({ ty: 'fl', c: st(c), o: st(o), r: 1, bm: 0, nm: 'Fill' });
const stroke = (c, w) => ({ ty: 'st', c: st(c), o: st(100), w: st(w), lc: 2, lj: 2, ml: 4, bm: 0, nm: 'Stroke' });
const trim = (end) => ({ ty: 'tm', s: st(0), e: end, o: st(0), m: 1, nm: 'Trim' });

let ind = 0;
const layer = (nm, shapes, ks, op) => ({
  ddd: 0, ind: ++ind, ty: 4, nm, sr: 1, ao: 0, ip: 0, op, st: 0, bm: 0,
  ks: {
    o: ks.o ?? st(100),
    r: ks.r ?? st(0),
    p: ks.p ?? st([100, 100, 0]),
    a: ks.a ?? st([0, 0, 0]),
    s: ks.s ?? st([100, 100, 100]),
  },
  shapes,
});
const doc = (nm, op, layers, w = 200, h = 200) => ({ v: '5.9.0', fr: 60, ip: 0, op, w, h, nm, ddd: 0, assets: [], layers });

// 1. Splash / loader: three dots bouncing in sequence inside a slowly spinning ring.
function loader() {
  ind = 0;
  const op = 120;
  const dots = [-28, 0, 28].map((x, i) =>
    layer(`dot-${i}`, [group('dot', [ellipse(18, 18), fill(i === 1 ? C.accent : C.ink)])], {
      p: anim([[i * 10, [100 + x, 104, 0]], [i * 10 + 18, [100 + x, 84, 0]], [i * 10 + 36, [100 + x, 104, 0]], [op, [100 + x, 104, 0]]]),
      s: anim([[i * 10, [100, 100, 100]], [i * 10 + 18, [90, 112, 100]], [i * 10 + 36, [100, 100, 100]], [op, [100, 100, 100]]]),
    }, op),
  );
  const ring = layer('ring', [group('ring', [ellipse(132, 132), stroke(C.line, 6)]), group('arc', [ellipse(132, 132), stroke(C.accent, 6), trim(st(22))])], {
    r: anim([[0, [0]], [op, [360]]]),
  }, op);
  return doc('secureshop-loader', op, [...dots, ring]);
}

// 2. Add to cart: a shopping bag drops in and bounces, a "+1" badge pops.
function cartAdd() {
  ind = 0;
  const op = 72;
  const badge = layer('badge', [group('badge', [ellipse(34, 34), fill(C.accent)]), group('plus', [pathShape([[-7, 0], [7, 0]]), pathShape([[0, -7], [0, 7]]), stroke(C.paper, 4)])], {
    p: st([138, 62, 0]),
    s: anim([[18, [0, 0, 100]], [30, [125, 125, 100]], [38, [100, 100, 100]], [op, [100, 100, 100]]]),
  }, op);
  const handle = group('handle', [pathShape([[-16, -26], [-16, -40], [16, -40], [16, -26]]), stroke(C.ink, 6)]);
  const body = group('bag', [rect(76, 64, 10, [0, 6]), fill(C.ink)]);
  const stripe = group('stripe', [rect(76, 8, 0, [0, -6]), fill(C.gold)]);
  const bag = layer('bag', [stripe, handle, body], {
    p: anim([[0, [100, 20, 0]], [16, [100, 112, 0]], [24, [100, 100, 0]], [30, [100, 108, 0]], [36, [100, 104, 0]], [op, [100, 104, 0]]]),
    s: anim([[0, [100, 100, 100]], [16, [112, 88, 100]], [24, [96, 104, 100]], [32, [100, 100, 100]], [op, [100, 100, 100]]]),
    o: anim([[0, [0]], [6, [100]], [op, [100]]]),
  }, op);
  const shadow = layer('shadow', [group('shadow', [ellipse(70, 10), fill(C.ink, 18)])], {
    p: st([100, 150, 0]),
    s: anim([[0, [20, 20, 100]], [16, [110, 110, 100]], [30, [100, 100, 100]], [op, [100, 100, 100]]]),
  }, op);
  return doc('secureshop-cart-add', op, [badge, bag, shadow]);
}

// 3. Checkout success: circle pops, checkmark draws, confetti dots burst outwards.
function success() {
  ind = 0;
  const op = 100;
  const check = layer('check', [group('check', [pathShape([[-26, 2], [-8, 20], [28, -18]]), stroke(C.paper, 10), trim(anim([[16, [0]], [40, [100]]]))])], {}, op);
  const circle = layer('circle', [group('circle', [ellipse(110, 110), fill(C.teal)])], {
    s: anim([[0, [0, 0, 100]], [14, [112, 112, 100]], [22, [100, 100, 100]], [op, [100, 100, 100]]]),
  }, op);
  const palette = [C.accent, C.gold, C.teal, C.ink];
  const confetti = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const r = 84;
    const end = [100 + Math.cos(a) * r, 100 + Math.sin(a) * r, 0];
    return layer(`confetti-${i}`, [group('dot', [i % 2 ? rect(9, 9, 2) : ellipse(9, 9), fill(palette[i % palette.length])])], {
      p: anim([[12, [100, 100, 0]], [40, end], [op, end]]),
      o: anim([[12, [0]], [16, [100]], [52, [100]], [64, [0]], [op, [0]]]),
      r: anim([[12, [0]], [64, [i % 2 ? 180 : -180]], [op, [i % 2 ? 180 : -180]]]),
    }, op);
  });
  return doc('secureshop-success', op, [check, circle, ...confetti]);
}

// 4. Empty state: an open box floating gently above its shadow.
function empty() {
  ind = 0;
  const op = 150;
  const float = (y) => anim([[0, [100, y, 0]], [75, [100, y - 10, 0]], [op, [100, y, 0]]]);
  const box = layer('box', [
    group('flap-l', [pathShape([[-40, -20], [-56, -36], [-16, -36], [0, -20]], true), fill(C.gold)]),
    group('flap-r', [pathShape([[40, -20], [56, -36], [16, -36], [0, -20]], true), fill(C.accent)]),
    group('body', [rect(80, 56, 6, [0, 8]), fill(C.ink)]),
    group('label', [rect(28, 6, 3, [0, 10]), fill(C.paper, 70)]),
  ], { p: float(96) }, op);
  const shadow = layer('shadow', [group('shadow', [ellipse(86, 12), fill(C.ink, 15)])], {
    p: st([100, 158, 0]),
    s: anim([[0, [100, 100, 100]], [75, [80, 80, 100]], [op, [100, 100, 100]]]),
  }, op);
  return doc('secureshop-empty', op, [box, shadow]);
}

fs.mkdirSync(OUT, { recursive: true });
for (const [name, data] of Object.entries({ loader: loader(), 'cart-add': cartAdd(), success: success(), empty: empty() })) {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data) + '\n');
  console.log(`wrote src/animations/${name}.json (${data.layers.length} layers, ${data.op} frames)`);
}
