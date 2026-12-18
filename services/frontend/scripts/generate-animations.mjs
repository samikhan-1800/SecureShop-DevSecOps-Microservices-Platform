// Generates the storefront's Lottie animations (src/animations/*.json) from
// code, so they are reviewable, diffable and always match the design-system
// palette (see :root in src/app/globals.css). Run: npm run animations
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'src', 'animations');

const rgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => Math.round(v * 1000) / 1000);
};
const hex = (h) => [...rgb(h), 1];

// Design tokens: indigo primary, teal secondary, amber highlight, slate neutrals.
const P = {
  primary: '#13254D',
  primaryDeep: '#0A1630',
  primaryLight: '#5B77B5',
  primarySoft: '#E3E9F5',
  teal: '#F26B1D',
  tealLight: '#FDAC74',
  tealSoft: '#FFE7D6',
  amber: '#FDB022',
  amberLight: '#FEC84B',
  navy: '#0A1630',
  slate: '#475467',
  line: '#D0D5DD',
  white: '#FFFFFF',
  success: '#12B76A',
};
const C = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, hex(v)]));

const arr = (v) => (Array.isArray(v) ? v : [v]);
const st = (k) => ({ a: 0, k });
const EASE = { i: { x: [0.33], y: [1] }, o: { x: [0.67], y: [0] } };
const LINEAR = { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } };
/** Animated property from [frame, value] pairs. */
const anim = (frames, ease = EASE) => ({
  a: 1,
  k: frames.map(([t, s], idx) => (idx < frames.length - 1 ? { t, s: arr(s), ...ease } : { t, s: arr(s) })),
});

const tr = (o = {}) => ({
  ty: 'tr', nm: 'Transform',
  p: o.p ?? st([0, 0]), a: st([0, 0]), s: o.s ?? st([100, 100]), r: o.r ?? st(0), o: o.o ?? st(100), sk: st(0), sa: st(0),
});
const group = (nm, items, t) => ({ ty: 'gr', nm, np: items.length, cix: 2, bm: 0, it: [...items, tr(t)] });
const ellipse = (w, h, p = [0, 0]) => ({ ty: 'el', d: 1, p: st(p), s: st([w, h]), nm: 'Ellipse' });
const rect = (w, h, r = 0, p = [0, 0]) => ({ ty: 'rc', d: 1, p: st(p), s: st([w, h]), r: st(r), nm: 'Rect' });
/** Path from vertices with optional bezier in/out tangents (relative to each vertex). */
const pathShape = (v, closed = false, i = null, o = null) => ({
  ty: 'sh', d: 1, nm: 'Path',
  ks: st({ i: i ?? v.map(() => [0, 0]), o: o ?? v.map(() => [0, 0]), v, c: closed }),
});
const fill = (c, o = 100) => ({ ty: 'fl', c: st(c), o: typeof o === 'number' ? st(o) : o, r: 1, bm: 0, nm: 'Fill' });
const gradient = (from, to, s, e) => ({
  ty: 'gf', nm: 'Gradient', o: st(100), r: 1, bm: 0, t: 1,
  g: { p: 2, k: st([0, ...rgb(from), 1, ...rgb(to)]) },
  s: st(s), e: st(e),
});
const stroke = (c, w, o = 100, dash = null) => ({
  ty: 'st', c: st(c), o: typeof o === 'number' ? st(o) : o, w: st(w), lc: 2, lj: 2, ml: 4, bm: 0, nm: 'Stroke',
  ...(dash ? { d: [{ n: 'd', nm: 'dash', v: st(dash[0]) }, { n: 'g', nm: 'gap', v: st(dash[1]) }, { n: 'o', nm: 'offset', v: st(0) }] } : {}),
});
const trim = (end, start = st(0)) => ({ ty: 'tm', s: start, e: end, o: st(0), m: 1, nm: 'Trim' });

let ind = 0;
const layer = (nm, shapes, ks, op) => ({
  ddd: 0, ind: ++ind, ty: 4, nm, sr: 1, ao: 0, ip: 0, op, st: 0, bm: 0,
  ks: {
    o: ks.o ?? st(100),
    r: ks.r ?? st(0),
    p: ks.p ?? st([0, 0, 0]),
    a: ks.a ?? st([0, 0, 0]),
    s: ks.s ?? st([100, 100, 100]),
  },
  shapes,
});
const doc = (nm, op, layers, w = 200, h = 200) => ({ v: '5.9.0', fr: 60, ip: 0, op, w, h, nm, ddd: 0, assets: [], layers });

/** A heraldic shield outline centred on 0,0 (scale 1 = 96 x 122). */
const shieldPath = (k = 1) => {
  const v = [[0, -60], [48, -44], [48, 2], [0, 62], [-48, 2], [-48, -44]].map(([x, y]) => [x * k, y * k]);
  const o = [[0, 0], [0, 0], [0, 30], [-26, -14], [0, 0], [0, 0]].map(([x, y]) => [x * k, y * k]);
  const i = [[0, 0], [0, 0], [0, 0], [26, -14], [0, 30], [0, 0]].map(([x, y]) => [x * k, y * k]);
  return pathShape(v, true, i, o);
};

/** Repeating pulse ring: grows and fades. */
const pulse = (nm, at, size, color, start, dur, op, width = 3) =>
  layer(nm, [group('ring', [ellipse(size, size), stroke(color, width)])], {
    p: st([...at, 0]),
    s: anim([[start, [100, 100, 100]], [start + dur, [190, 190, 100]], [op, [190, 190, 100]]]),
    o: anim([[0, [0]], [start, [70]], [start + dur, [0]], [op, [0]]]),
  }, op);

// 1. Splash loader: a shield outline draws itself while a gradient arc orbits.
function loader() {
  ind = 0;
  const op = 120;
  const outline = layer('shield-outline', [group('shield', [shieldPath(0.7), stroke(C.primary, 6), trim(anim([[0, [0]], [60, [100]], [100, [100]], [op, [0]]]))])], {
    p: st([100, 100, 0]),
  }, op);
  const check = layer('check', [group('check', [pathShape([[-14, 0], [-4, 10], [16, -12]]), stroke(C.teal, 6), trim(anim([[40, [0]], [70, [100]], [100, [100]], [op, [0]]]))])], {
    p: st([100, 102, 0]),
  }, op);
  const ring = layer('track', [group('track', [ellipse(150, 150), stroke(C.primarySoft, 6)])], { p: st([100, 100, 0]) }, op);
  const arc = layer('arc', [group('arc', [ellipse(150, 150), stroke(C.primary, 6), trim(st(18))])], {
    p: st([100, 100, 0]),
    r: anim([[0, [0]], [op, [720]]], LINEAR),
  }, op);
  const dot = layer('orbit-dot', [group('dot', [ellipse(12, 12, [0, -75]), fill(C.amber)])], {
    p: st([100, 100, 0]),
    r: anim([[0, [0]], [op, [-360]]], LINEAR),
  }, op);
  return doc('secureshop-loader', op, [check, outline, dot, arc, ring]);
}

// 2. Hero: a secure core (shield) orchestrating six microservice nodes; data
//    packets stream between the nodes and the core, pulses radiate out.
function hero() {
  ind = 0;
  const op = 240;
  const W = 480;
  const H = 420;
  const cx = 240;
  const cy = 210;
  const R = 150;
  const nodeColors = [C.primary, C.teal, C.amber, C.primaryLight, C.teal, C.primary];
  const nodes = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    return [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
  });

  const core = layer('core', [
    group('check', [pathShape([[-18, 0], [-5, 13], [20, -14]]), stroke(C.white, 8), trim(anim([[10, [0]], [40, [100]], [200, [100]], [230, [0]], [op, [0]]]))]),
    group('shine', [shieldPath(0.86), gradient(P.primaryLight, P.primary, [0, -60], [0, 60])], { o: st(35), s: st([86, 86]) }),
    group('shield', [shieldPath(1), gradient(P.primary, P.primaryDeep, [-40, -60], [40, 60])]),
  ], {
    p: st([cx, cy, 0]),
    s: anim([[0, [100, 100, 100]], [120, [106, 106, 100]], [op, [100, 100, 100]]]),
  }, op);

  const glow = layer('core-glow', [group('glow', [ellipse(170, 170), fill(C.primary, 10)])], {
    p: st([cx, cy, 0]),
    s: anim([[0, [90, 90, 100]], [120, [112, 112, 100]], [op, [90, 90, 100]]]),
  }, op);

  const pulses = [0, 80, 160].map((s, i) => pulse(`pulse-${i}`, [cx, cy], 120, C.primaryLight, s, 80, op, 2));

  const packets = [];
  nodes.forEach(([x, y], i) => {
    // inbound packet (node -> core) and outbound (core -> node), staggered
    const s1 = (i * 34) % 170;
    const s2 = (s1 + 95) % 170;
    const col = i % 2 ? C.teal : C.amber;
    packets.push(
      layer(`packet-in-${i}`, [group('p', [ellipse(10, 10), fill(col)])], {
        p: anim([[s1, [x, y, 0]], [s1 + 60, [cx, cy, 0]], [op, [cx, cy, 0]]]),
        o: anim([[0, [0]], [s1, [0]], [s1 + 6, [100]], [s1 + 50, [100]], [s1 + 60, [0]], [op, [0]]]),
      }, op),
      layer(`packet-out-${i}`, [group('p', [rect(9, 9, 2), fill(C.primaryLight)])], {
        p: anim([[s2, [cx, cy, 0]], [s2 + 60, [x, y, 0]], [op, [x, y, 0]]]),
        o: anim([[0, [0]], [s2, [0]], [s2 + 10, [100]], [s2 + 54, [100]], [s2 + 60, [0]], [op, [0]]]),
      }, op),
    );
  });

  const nodeLayers = nodes.map(([x, y], i) => {
    const d = i % 2 ? 7 : -7;
    return layer(`node-${i}`, [
      group('glyph', [rect(18, 18, 5), fill(nodeColors[i])]),
      group('dot', [ellipse(7, 7, [13, -13]), fill(C.success)]),
      group('card', [rect(56, 56, 16), fill(C.white), stroke(C.line, 2)]),
      group('shadow', [rect(56, 56, 16, [0, 5]), fill(C.navy, 8)]),
    ], {
      p: anim([[0, [x, y, 0]], [120, [x, y + d, 0]], [op, [x, y, 0]]]),
    }, op);
  });

  const links = layer('links', nodes.map(([x, y], i) => group(`link-${i}`, [pathShape([[cx, cy], [x, y]]), stroke(C.primaryLight, 2, 45, [6, 8])])), {}, op);

  const orbit = layer('orbit', [group('orbit', [ellipse(R * 2, R * 2), stroke(C.primarySoft, 2, 100, [3, 9])])], {
    p: st([cx, cy, 0]),
    r: anim([[0, [0]], [op, [60]]], LINEAR),
  }, op);
  const outer = layer('outer', [group('outer', [ellipse(R * 2 + 70, R * 2 + 70), stroke(C.tealSoft, 2)])], { p: st([cx, cy, 0]) }, op);

  const blobs = [
    layer('blob-a', [group('b', [ellipse(170, 170), fill(C.tealSoft, 55)])], {
      p: anim([[0, [90, 90, 0]], [120, [104, 80, 0]], [op, [90, 90, 0]]]),
    }, op),
    layer('blob-b', [group('b', [ellipse(140, 140), fill(C.primarySoft, 70)])], {
      p: anim([[0, [400, 330, 0]], [120, [386, 340, 0]], [op, [400, 330, 0]]]),
    }, op),
  ];

  return doc('secureshop-hero', op, [core, ...pulses, ...packets, ...nodeLayers, glow, links, orbit, outer, ...blobs], W, H);
}

// 3. Add to cart: a bag drops in and bounces, a "+" badge pops.
function cartAdd() {
  ind = 0;
  const op = 72;
  const badge = layer('badge', [group('plus', [pathShape([[-7, 0], [7, 0]]), pathShape([[0, -7], [0, 7]]), stroke(C.white, 4)]), group('badge', [ellipse(34, 34), fill(C.teal)])], {
    p: st([138, 62, 0]),
    s: anim([[18, [0, 0, 100]], [30, [125, 125, 100]], [38, [100, 100, 100]], [op, [100, 100, 100]]]),
  }, op);
  const handle = group('handle', [pathShape([[-16, -26], [-16, -40], [16, -40], [16, -26]]), stroke(C.primaryDeep, 6)]);
  const stripe = group('stripe', [rect(76, 8, 0, [0, -6]), fill(C.amber)]);
  const body = group('bag', [rect(76, 64, 12, [0, 6]), gradient(P.primaryLight, P.primary, [0, -26], [0, 38])]);
  const bag = layer('bag', [stripe, handle, body], {
    p: anim([[0, [100, 20, 0]], [16, [100, 112, 0]], [24, [100, 100, 0]], [30, [100, 108, 0]], [36, [100, 104, 0]], [op, [100, 104, 0]]]),
    s: anim([[0, [100, 100, 100]], [16, [112, 88, 100]], [24, [96, 104, 100]], [32, [100, 100, 100]], [op, [100, 100, 100]]]),
    o: anim([[0, [0]], [6, [100]], [op, [100]]]),
  }, op);
  const shadow = layer('shadow', [group('shadow', [ellipse(70, 10), fill(C.navy, 14)])], {
    p: st([100, 150, 0]),
    s: anim([[0, [20, 20, 100]], [16, [110, 110, 100]], [30, [100, 100, 100]], [op, [100, 100, 100]]]),
  }, op);
  return doc('secureshop-cart-add', op, [badge, bag, shadow]);
}

// 4. Checkout success: circle pops, checkmark draws, confetti bursts outwards.
function success() {
  ind = 0;
  const op = 110;
  const check = layer('check', [group('check', [pathShape([[-26, 2], [-8, 20], [28, -18]]), stroke(C.white, 10), trim(anim([[16, [0]], [40, [100]]]))])], {
    p: st([100, 100, 0]),
  }, op);
  const circle = layer('circle', [group('circle', [ellipse(110, 110), gradient(P.tealLight, P.teal, [-40, -55], [40, 55])])], {
    p: st([100, 100, 0]),
    s: anim([[0, [0, 0, 100]], [14, [112, 112, 100]], [22, [100, 100, 100]], [op, [100, 100, 100]]]),
  }, op);
  const ring = pulse('ring', [100, 100], 110, C.teal, 18, 40, op, 4);
  const palette = [C.primary, C.amber, C.teal, C.primaryLight];
  const confetti = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const r = i % 2 ? 88 : 74;
    const end = [100 + Math.cos(a) * r, 100 + Math.sin(a) * r, 0];
    return layer(`confetti-${i}`, [group('dot', [i % 3 === 0 ? rect(10, 5, 2) : i % 3 === 1 ? ellipse(9, 9) : rect(8, 8, 2), fill(palette[i % palette.length])])], {
      p: anim([[12, [100, 100, 0]], [44, end], [op, end]]),
      o: anim([[12, [0]], [16, [100]], [60, [100]], [76, [0]], [op, [0]]]),
      r: anim([[12, [0]], [76, [i % 2 ? 220 : -220]], [op, [i % 2 ? 220 : -220]]]),
    }, op);
  });
  return doc('secureshop-success', op, [check, circle, ring, ...confetti]);
}

// 5. Empty state: an open parcel floating above its shadow, sparkles twinkle.
function empty() {
  ind = 0;
  const op = 150;
  const float = (y) => anim([[0, [100, y, 0]], [75, [100, y - 10, 0]], [op, [100, y, 0]]]);
  const sparkle = (x, y, start, col) =>
    layer(`sparkle-${x}`, [group('s', [pathShape([[0, -8], [2, -2], [8, 0], [2, 2], [0, 8], [-2, 2], [-8, 0], [-2, -2]], true), fill(col)])], {
      p: st([x, y, 0]),
      s: anim([[start, [0, 0, 100]], [start + 20, [100, 100, 100]], [start + 40, [0, 0, 100]], [op, [0, 0, 100]]]),
      r: anim([[start, [0]], [start + 40, [90]], [op, [90]]]),
    }, op);
  const box = layer('box', [
    group('flap-l', [pathShape([[-40, -20], [-56, -36], [-16, -36], [0, -20]], true), fill(C.primaryLight)]),
    group('flap-r', [pathShape([[40, -20], [56, -36], [16, -36], [0, -20]], true), fill(C.teal)]),
    group('label', [rect(28, 6, 3, [0, 10]), fill(C.white, 80)]),
    group('body', [rect(80, 56, 8, [0, 8]), gradient(P.primary, P.primaryDeep, [0, -20], [0, 36])]),
  ], { p: float(96) }, op);
  const shadow = layer('shadow', [group('shadow', [ellipse(86, 12), fill(C.navy, 12)])], {
    p: st([100, 158, 0]),
    s: anim([[0, [100, 100, 100]], [75, [80, 80, 100]], [op, [100, 100, 100]]]),
  }, op);
  return doc('secureshop-empty', op, [sparkle(46, 54, 10, C.amber), sparkle(156, 66, 60, C.teal), sparkle(150, 30, 100, C.primaryLight), box, shadow]);
}

// 6. Security shield (sign-in pages): padlock inside a shield, a scan line
//    sweeps over it and rings pulse outwards.
function shield() {
  ind = 0;
  const op = 180;
  const cx = 120;
  const cy = 120;
  const lock = layer('lock', [
    group('keyhole', [ellipse(9, 9, [0, 6]), rect(4, 10, 2, [0, 12]), fill(C.primaryDeep)]),
    group('body', [rect(44, 34, 8, [0, 10]), fill(C.white)]),
    group('shackle', [pathShape([[-13, -7], [-13, -16], [13, -16], [13, -7]], false, [[0, 0], [0, 8], [-8, 0], [0, 0]], [[0, 0], [8, 0], [0, -8], [0, 0]]), stroke(C.white, 6)]),
  ], {
    p: st([cx, cy, 0]),
    s: anim([[0, [100, 100, 100]], [90, [104, 104, 100]], [op, [100, 100, 100]]]),
  }, op);
  const scan = layer('scan', [group('scan', [rect(110, 4, 2), fill(C.tealLight)])], {
    p: anim([[0, [cx, cy - 58, 0]], [90, [cx, cy + 56, 0]], [op, [cx, cy - 58, 0]]]),
    o: anim([[0, [0]], [12, [90]], [80, [90]], [90, [0]], [100, [90]], [170, [90]], [op, [0]]]),
  }, op);
  const body = layer('shield', [group('shield', [shieldPath(1.15), gradient(P.primary, P.primaryDeep, [-50, -70], [50, 70])])], {
    p: st([cx, cy, 0]),
  }, op);
  const rim = layer('rim', [group('rim', [shieldPath(1.32), stroke(C.primaryLight, 3, 60)])], { p: st([cx, cy, 0]) }, op);
  const pulses = [0, 90].map((s, i) => pulse(`pulse-${i}`, [cx, cy], 150, C.teal, s, 90, op, 2));
  const orbit = layer('orbit', [group('o', [ellipse(10, 10, [0, -100]), fill(C.amber)]), group('o2', [ellipse(8, 8, [0, 100]), fill(C.teal)])], {
    p: st([cx, cy, 0]),
    r: anim([[0, [0]], [op, [360]]], LINEAR),
  }, op);
  return doc('secureshop-shield', op, [lock, scan, body, rim, orbit, ...pulses], 240, 240);
}

// 7. Rocket (deploys): bobbing rocket with a flickering flame and exhaust.
function rocket() {
  ind = 0;
  const op = 120;
  const cx = 120;
  const cy = 104;
  const bob = anim([[0, [cx, cy, 0]], [60, [cx, cy - 8, 0]], [op, [cx, cy, 0]]]);
  const rocketBody = layer('rocket', [
    group('window', [ellipse(20, 20, [0, -12]), fill(C.tealLight), stroke(C.white, 4)]),
    group('nose', [pathShape([[-20, -36], [0, -66], [20, -36]], true, [[0, 0], [-14, 0], [0, 0]], [[0, 0], [14, 0], [0, 0]]), fill(C.primary)]),
    group('body', [rect(40, 76, 12, [0, 0]), fill(C.white)]),
    group('fin-l', [pathShape([[-20, 14], [-38, 40], [-20, 34]], true), fill(C.primary)]),
    group('fin-r', [pathShape([[20, 14], [38, 40], [20, 34]], true), fill(C.primary)]),
    group('band', [rect(40, 6, 0, [0, 24]), fill(C.amber)]),
  ], { p: bob }, op);
  const flame = layer('flame', [
    group('inner', [ellipse(12, 26, [0, 8]), fill(C.amberLight)]),
    group('outer', [ellipse(22, 40, [0, 12]), fill(C.amber)]),
  ], {
    p: anim([[0, [cx, cy + 46, 0]], [60, [cx, cy + 38, 0]], [op, [cx, cy + 46, 0]]]),
    s: anim([[0, [100, 100, 100]], [8, [88, 120, 100]], [16, [104, 92, 100]], [24, [92, 116, 100]], [32, [100, 100, 100]], [40, [90, 122, 100]], [48, [104, 94, 100]], [56, [96, 112, 100]], [64, [100, 100, 100]], [72, [88, 120, 100]], [80, [104, 92, 100]], [88, [92, 116, 100]], [96, [100, 100, 100]], [104, [90, 122, 100]], [112, [104, 94, 100]], [op, [100, 100, 100]]]),
  }, op);
  const puffs = Array.from({ length: 6 }, (_, i) => {
    const s = i * 20;
    const x = cx + (i % 2 ? 10 : -10);
    return layer(`puff-${i}`, [group('puff', [ellipse(14, 14), fill(i % 3 ? C.primarySoft : C.tealSoft)])], {
      p: anim([[s, [cx, cy + 70, 0]], [s + 60, [x, cy + 130, 0]], [op, [x, cy + 130, 0]]]),
      s: anim([[s, [40, 40, 100]], [s + 60, [160, 160, 100]], [op, [160, 160, 100]]]),
      o: anim([[0, [0]], [s, [0]], [s + 4, [90]], [s + 60, [0]], [op, [0]]]),
    }, op);
  });
  const stars = [[40, 40], [200, 60], [180, 170], [56, 160]].map(([x, y], i) =>
    layer(`star-${i}`, [group('s', [ellipse(5, 5), fill(C.primaryLight)])], {
      p: st([x, y, 0]),
      o: anim([[i * 25, [20]], [i * 25 + 30, [100]], [i * 25 + 60, [20]], [op, [20]]]),
    }, op),
  );
  return doc('secureshop-rocket', op, [rocketBody, flame, ...puffs, ...stars], 240, 240);
}

fs.mkdirSync(OUT, { recursive: true });
const all = { loader: loader(), hero: hero(), 'cart-add': cartAdd(), success: success(), empty: empty(), shield: shield(), rocket: rocket() };
for (const [name, data] of Object.entries(all)) {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data) + '\n');
  console.log(`wrote src/animations/${name}.json (${data.layers.length} layers, ${data.op} frames)`);
}
