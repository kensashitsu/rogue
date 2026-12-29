// 立体の敵（試し・2026-12-28）: URL に ?mon3d=1 を付けたときだけ r3d.js が読み込む。付けなければ、このファイルは使われない。
// 見えない体を升目の粗さで描き、表面をその敵の字で埋める。今あるのは 14 種（K E B S H I R O Z L C Q A N）。自分が振る長剣（ARMS）は切ってある。アイテムは元の絵のまま（立体の 9 種は切ってある）。ほかの敵と遠くの敵は、今までの板のまま。
// 見本（1 匹ずつ動かして見られるページ）は mihon/snake.html
const now = () => performance.now(), KINDS = {};
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const curve = pts => a => { for (let i = 1; i < pts.length; i++) if (a <= pts[i][0]) return mix(pts[i - 1][1], pts[i][1], sm(pts[i - 1][0], pts[i][0], a)); return pts[pts.length - 1][1]; };
const toward = (v, to, k) => v + (to - v) * k;
// 色番号（読み出しの青）: 蛇の仲間は 0〜191。ほかの敵は、いま描いている種ごとに 8 つずつの枠を貸す（26 種ぶんの固定の番号は取れないため）
const SLOT = {}, slotOf = ch => SLOT[ch] || (SLOT[ch] = { value: 0 }), SNAKY = 'SR';
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function fall(bits, dt) {
  for (const b of bits) {
    b.age += dt;
    if (b.age < 0) continue;
    if (!b.land) { b.vy -= 5.5 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.y < .02) { b.y = .02; if (b.vy < -1.2) { b.vy *= -.28; b.vx *= .5; b.vz *= .5; } else b.land = b.age; } }
  }
  for (let i = bits.length - 1; i >= 0; i--) if (bits[i].land && bits[i].age - bits[i].land > 2.4) bits.splice(i, 1);
}

// 明るさ: 燭台ごとに面の向きで照らす（本体の litCol と同じ落ち方）
function shade(E, x, y, z, nx, ny, nz, base, thin) {   // thin: 薄い膜（裏から当たる光も透ける）
  const t = E.time; let e = .07, w = 0;
  for (const l of E.ls) {
    const dx = l.x - x, dy = l.y - y, dz = l.z - z, d = Math.hypot(dx, dy, dz) || 1;
    const nl = (nx * dx + ny * dy + nz * dz) / d, k = thin ? Math.max(nl, -nl * .8) * .88 + .12 : Math.max(0, nl * .88 + .12);
    const q = k * k * l.f / (1 + .6 * d * d * d) * 4.6; e += q; w += q;
  }
  const cx = E.cam.x - x, cy = E.cam.y - y, cz = E.cam.z - z, cd = Math.hypot(cx, cy, cz) || 1, nv = Math.max(0, (nx * cx + ny * cy + nz * cz) / cd);
  e += nv * nv * 2.6 * E.hand / (1 + 3 * cd * cd);
  e *= mix(.12, 1, sm(-.02, .19, y + ny * .06));   // 床際の陰
  const v = e / (e + .5), wv = w / (e + .5), sc = .1 + 1.0 * v, f = E.flash;
  const r = base[0] * sc + 95 * wv * v, g = base[1] * sc + 45 * wv * v, b = base[2] * sc * (1 - .3 * wv);
  return [mix(r, 255, f), mix(g, 255, f), mix(b, 255, f), v];
}
// 飛ぶ敵・歩く敵に共通の口（蛇は snake() の中に同じ名前で持つ）
function base(D, H, k, bits, f) {
  const k0 = { ...k };
  return { ch: D.ch, H, F: [0, 0], face: null, bits, col: D.col, hand: D.hand, E: null, hurt: 0, queue: [], actAt: 0,
    get ver() { return k.ver; }, bump() { k.ver++; }, get dead() { return k.dead; }, set dead(v) { k.dead = v; }, get flash() { return k.flash; }, get act() { return k.act; },
    pos: () => [k.x, k.z], busy: () => !k.slow && !k.still, leads: f.leads,
    wake() { k.slow = k.still = false; }, quiet() { k.t0 = now() - 1200; },
    go: f.act, step: f.step, setup: f.setup, pose: f.pose, casters: f.casters, marks: f.marks, root: f.root,
    place(x, z, yaw, name, t) { const ver = k.ver + 1; Object.assign(k, k0, f.init, { x, z, yaw, ver }); H[0] = x; H[2] = z; bits.length = 0; f.act(name, t - 4000); for (let i = 0; i < 200; i++) f.sim(t - 4000 + i * 20, .02); },   // 見えたときには、もうその姿で落ち着いている
    color: m => D.col[m & 7], clear: m => (D.thin || []).includes(m & 7) };
}

// ---------------------------------------------------------------------------
// スネーク: 頭の通った道を体がなぞる
// ---------------------------------------------------------------------------
const L = 3.3, AN = 1.12, N = 111, RING = 12, DS = .02;   // 体長、持ち上がる首の長さ、輪の数、輪の分割、道の刻み
const wave = p => .95 * Math.sin(p * 2 * Math.PI / 1.25);
// a は鼻先からの距離
const WID = curve([[0, .05], [.05, .1], [.2, .17], [.38, .08], [.6, .088], [1.4, .118], [2.2, .11], [L, .008]]);
const HEI = curve([[0, .035], [.05, .068], [.19, .115], [.38, .074], [.6, .082], [1.4, .108], [2.2, .1], [L, .008]]);

const CT = [], ST = [];
function profile(WID, HEI) { const WT = [], HT = [], SL = []; for (let i = 0; i < N; i++) { const a = i * L / (N - 1); WT.push(WID(a)); HT.push(HEI(a)); const v = Math.min(2.5, Math.max(-.5, (WID(a + .03) - WID(Math.max(0, a - .03))) / .06 * .9 + (a < .03 ? 1.5 : 0))), q = Math.hypot(1, v); SL.push([1 / q, v / q]); } return { WT, HT, SL }; }
for (let j = 0; j < RING; j++) { CT.push(Math.cos(j / RING * Math.PI * 2)); ST.push(Math.sin(j / RING * Math.PI * 2)); }
// 斑紋: 背に濃い鞍形が並び、腹は淡い
function skin(a, up) {   // up: 背が 1、腹が -1
  if (up < -.35) return a > AN * .9 ? [70, 40, 34] : Math.sin(a * 2 * Math.PI / .13) > .2 && a > .3 ? [205, 140, 84] : [255, 214, 150];
  const b = Math.sin(a * 2 * Math.PI / .36);
  const c = a > .36 && b > .1 - up * .3 ? [190, 36, 52] : [255, 122, 90], k = a > AN * .9 ? .3 + .8 * sm(-.3, .8, up) : 1;   // 胴の脇は隣の巻きの陰になる
  return [c[0] * k, c[1] * k, c[2] * k];
}
function mesh(THREE, rows) {
  const g = new THREE.BufferGeometry(), k = rows * RING, idx = [];
  for (const [n, s] of [['position', 3], ['normal', 3], ['aA', 1], ['aU', 1]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(k * s), s).setUsage(THREE.DynamicDrawUsage));
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < RING; j++) { const a = i * RING + j, b = i * RING + (j + 1) % RING; idx.push(a, b, a + RING, b, b + RING, a + RING); }
  g.setIndex(idx); return g;
}
// D: 字・大きさ・太さ・柄。rattle は、立てて震わせる尾（ラトルスネーク）
function snake(D) {
const { SIZE, HEI, skin, rattle } = D, { WT, HT, SL } = profile(D.WID, HEI);
const S = { act: 'idle', t0: 0, ver: 0, still: false, did: false }, H = [0, 0, 0];
const st = { x: 0, z: 0, h: 0, p: 10, path: [], coil: 1, raise: 1, jaw: 0, amp: 0, wp: 0, lean: 0, flash: 0, front: -1, dead: false, sleep: 0, tongue: 0, live: 1 };
const DS = .02, bits = [];
const pathAt = p => { const i = Math.max(0, Math.round(p / DS)); return st.path[i] ?? st.h; };
const wave = p => .95 * Math.sin(p * 2 * Math.PI / 1.25);
const node = Array.from({ length: N }, () => ({ a: 0, x: 0, y: 0, z: 0, T: [1, 0, 0], V: [0, 0, 1], U: [0, 1, 0], w: 0, h: 0 }));
let last = 0;
const aim = () => api.face != null && (S.act === 'idle' || S.act === 'sleep') ? Math.PI / 2 - api.face : Math.atan2(api.F[1] - st.z, api.F[0] - st.x);   // 向く方角
function step(now) {   // 描くのが遅い端末でも動きの速さが変わらないように、細かく刻んで進める
  if (S.still) { last = now; return; }
  let k = Math.min(.4, (now - last) / 1000 || 0); last = now;
  do { sim(now - k * 1000, Math.min(.02, k)); k -= .02; } while (k > 0);
  pose(now / 1000); S.ver++;
  const rest = (S.act === 'idle' || S.act === 'sleep') && !st.move && st.live < .004 && Math.abs(angDiff(aim(), st.h)) < .01 && (S.act === 'sleep' ? st.sleep > .99 : st.sleep < .01 && st.coil > .995 && Math.abs(st.raise - .86) < .003);
  if (!bits.length && (rest || st.dead)) S.still = true;
}
function sim(now, dt) {
  const t = (now - S.t0) / 1000, T = now / 1000;
  let raise = .86, coil = 1, jaw = 0, lean = 0, speed = 0, kr = 5, face = aim(), sleep = 0, kc = 3;
  const hx = H[0] - st.x, hz = H[2] - st.z, far = Math.hypot(hx, hz);
  if (st.move ? far > .06 : far > .12) {   // 隣のマスへ這う。体は頭の通った道をなぞる
    if (!st.move) { st.move = true; for (let i = 0; i <= Math.round(st.p / DS); i++) st.path[i] = st.h + wave(i * DS); }
    face = Math.atan2(hz, hx); coil = 0; raise = .5; kc = 7; speed = Math.min(5, Math.max(.8, far * 5));
  } else st.move = false;
  if (S.act === 'bite') {   // 引く → 飛びかかる → 戻る
    if (t < .5) { raise = 1.12; lean = -.25; kr = 9; } else if (t < .8) { raise = .5; lean = .5; jaw = 1; kr = 26; if (!S.did) { S.did = true; } } else if (t < 1.1) { jaw = .5; raise = .8; kr = 7; } else { S.act = 'idle'; S.t0 = now; }
    if (t > .3 && t < .8) jaw = 1;
  } else if (S.act === 'hit') {
    if (!S.did && t > .12) { S.did = true; st.flash = 1; burst(26); }
    if (t > .12 && t < .5) { lean = -.55; raise = 1.05; kr = 20; jaw = .7; }
    if (t > .8) { S.act = 'idle'; S.t0 = now; }
  } else if (S.act === 'kill') {
    if (!S.did && t > .12) { S.did = true; st.flash = 1; burst(40); }
    if (t > .12) { raise = t < .4 ? 1.05 : .02; lean = t < .4 ? -.6 : 0; kr = t < .4 ? 18 : 7; jaw = .6; }
    if (t > .55) { const f = (t - .55) * 3.2; crumble(st.front, f); st.front = f; if (f > L) st.dead = true; }
  } else if (S.act === 'sleep') { raise = .1; sleep = 1; kr = 1.6; }
  st.raise = toward(st.raise, raise, 1 - Math.exp(-kr * dt)); st.lean = toward(st.lean, lean, 1 - Math.exp(-kr * dt));
  st.coil = toward(st.coil, coil, 1 - Math.exp(-kc * dt)); st.jaw = toward(st.jaw, jaw, 1 - Math.exp(-22 * dt));
  st.sleep = toward(st.sleep, sleep, 1 - Math.exp(-2 * dt)); st.flash = Math.max(0, st.flash - dt * 6);
  if (S.act !== 'kill') st.h += st.move ? angDiff(face, st.h) * (1 - Math.exp(-14 * dt)) : Math.max(-4 * dt, Math.min(4 * dt, angDiff(face, st.h)));
  let left = speed * dt;
  while (left > 0) {
    const d = Math.min(DS, left); left -= d; st.p += d;
    const yaw = st.h + wave(st.p) * .6 * (1 - st.coil); st.path[Math.round(st.p / DS)] = yaw;
    st.x += Math.cos(face) * d; st.z += Math.sin(face) * d;
  }
  const quiet = S.act === 'sleep' || S.act === 'idle' && t > .9 && !st.move; st.live = toward(st.live, quiet ? 0 : 1, 1 - Math.exp(-3 * dt));   // 用がなければ、揺れ・息・舌を静めて止まる
  const tc = T % 2.7; st.tongue = !st.sleep || st.sleep < .3 ? (tc < .5 ? Math.abs(Math.sin(tc / .5 * Math.PI * 2)) : 0) * st.live : 0;
  fall(bits, dt);
}
function setNode(i, a, x, y, z, yaw, pit, T) {
  const n = node[i], cp = Math.cos(pit), sp = Math.sin(pit), cy = Math.cos(yaw), sy = Math.sin(yaw);
  n.a = a; n.x = x; n.y = y; n.z = z;
  n.T = [cy * cp, sp, sy * cp]; n.V = [-sy, 0, cy]; n.U = [-cy * sp, cp, -sy * sp];
  const br = 1 + st.live * .035 * Math.sin(T * 2.1 - a * 1.5) * sm(.6, 1.3, a);   // 息づかい
  n.w = WT[i] * br; n.h = HT[i] * br;
}
function pose(T) {
  const da = L / (N - 1), ib = Math.round(AN / da), y0 = HEI(AN);
  const RHO = .16, CC = .24;
  const rise = .17 * st.coil * (1 - sm(0, .6, st.front)); let x = st.x, y = y0 + rise, z = st.z;
  // 首（付け根 → 頭）
  const sway = (1 - st.sleep) * st.coil * st.live;
  for (let i = ib; i >= 0; i--) {
    const a = i * da, u = 1 - a / AN;
    const pit = st.raise * (sm(0, .3, u) * 1.75 - sm(.52, .8, u) * 2.3) - st.lean * sm(.05, .4, u) * (1 - sm(.6, .9, u)) * 1.1;
    const cr = st.h + wave(st.p + (AN - a)) * (1 - sm(.1, .8, u));
    const co = st.h + sway * (.42 * Math.sin(T * 1.25 + .4) * sm(.05, .5, u) - .42 * Math.sin(T * 1.25 + .4) * sm(.6, .95, u)) + st.sleep * 2.2 * u;
    const yaw = mix(cr, co, st.coil);
    if (i < ib) { x += Math.cos(yaw) * Math.cos(pit) * da; y += Math.sin(pit) * da; z += Math.sin(yaw) * Math.cos(pit) * da; }
    setNode(i, a, x, Math.max(y, HEI(a) * .95), z, yaw, pit, T);
  }
  x = st.x; z = st.z; let lift = 0;
  for (let i = ib + 1; i < N; i++) {   // 胴（付け根 → 尾）: 這うときは頭の通った道をなぞる / とぐろは渦
    const a = i * da, b = a - AN;
    const th = (Math.sqrt(RHO * RHO + CC * b / Math.PI) - RHO) * 2 * Math.PI / CC;
    const tip = st.live * st.coil * .35 * Math.sin(T * 3) * sm(2.9, L, a);
    let yaw = mix(pathAt(st.p - b), st.h + th + (rattle ? 0 : tip), st.coil);
    const on = rattle ? (1 - st.sleep) * (1 - sm(0, 1, st.front)) : 0, up = on * sm(UP, UP + .2, a) * mix(.4, 1.3, st.coil), dl = da * (1 - .36 * on * sm(UP, UP + .1, a));   // 立てた尾は、首の脇に見えるように真上へ
    if (a > UP) yaw = mix(yaw, st.h + 2.2, on * st.coil * sm(UP, UP + .15, a));
    lift += Math.sin(up) * dl; x -= Math.cos(yaw) * Math.cos(up) * dl; z -= Math.sin(yaw) * Math.cos(up) * dl;
    const sh = up ? sm(RAT - .1, L, a) * .05 * st.live * (1 - st.sleep) * Math.sin(T * 71) : 0;   // 鳴子を震わせる
    setNode(i, a, x - Math.sin(yaw) * sh, HEI(a) + rise * (1 - sm(0, 1.35, b)) + lift, z + Math.cos(yaw) * sh, yaw, -up, T);
  }
  // 通路の幅に収まるように縮め、とぐろの真ん中をマスの真ん中に寄せる
  let mx = 0, mz = 0; for (let i = ib + 1; i < N; i++) { mx += node[i].x - st.x; mz += node[i].z - st.z; }
  const mk = st.coil / (N - ib - 1) * (rattle ? mix(.4, 1, st.sleep) : 1); mx *= mk; mz *= mk;   // 尾を立てる蛇は、首と尾の間が真ん中に来るように
  for (const n of node) { n.x = st.x + (n.x - st.x - mx) * SIZE; n.y *= SIZE; n.z = st.z + (n.z - st.z - mz) * SIZE; n.w *= SIZE; n.h *= SIZE; }
}
// 体の表面の点と法線
function surf(i, th, out, c = Math.cos(th), s = Math.sin(th)) {
  const n = node[i];
  const open = st.jaw * sm(.3, .16, n.a);   // 口を開けると、上あごは薄く反る
  const lift = open * (.3 - n.a) * .45 * SIZE;
  const hh = n.h * (s < 0 ? 1 - .7 * open : 1);
  out.x = n.x + n.V[0] * c * n.w + n.U[0] * (s * hh + lift);
  out.y = n.y + n.V[1] * c * n.w + n.U[1] * (s * hh + lift);
  out.z = n.z + n.V[2] * c * n.w + n.U[2] * (s * hh + lift);
  let nx = c / n.w, ny = s / n.h; const l = Math.sqrt(nx * nx + ny * ny), [q, nt] = SL[i]; nx *= q / l; ny *= q / l;
  out.nx = n.V[0] * nx + n.U[0] * ny + n.T[0] * nt; out.ny = n.V[1] * nx + n.U[1] * ny + n.T[1] * nt; out.nz = n.V[2] * nx + n.U[2] * ny + n.T[2] * nt;
  return out;
}
function jawPt(k, th, out) {   // 下あご: k 0 = 付け根、1 = 先
  const n = node[Math.round(.27 / (L / (N - 1)))], a = st.jaw * .85, len = .25 * k * SIZE, wid = mix(.09, .035, k * k) * SIZE, hh = .022 * SIZE;
  const c = Math.cos(th), s = Math.sin(th), f = len * Math.cos(a), d = -len * Math.sin(a) - .03 * SIZE;
  const P = j => n.T[j] * f + n.U[j] * (d + s * hh) + n.V[j] * c * wid;
  out.x = n.x + P(0); out.y = n.y + P(1); out.z = n.z + P(2);
  out.nx = n.V[0] * c * .4 + n.U[0] * s; out.ny = n.V[1] * c * .4 + n.U[1] * s; out.nz = n.V[2] * c * .4 + n.U[2] * s;
  return out;
}

const tmp = {};
function spawn(a0, a1, k, vel) {
  const da = L / (N - 1);
  for (let j = 0; j < k; j++) {
    const a = mix(a0, a1, Math.random()), i = Math.min(N - 1, Math.max(0, Math.round(a / da)));
    surf(i, Math.random() * Math.PI * 2, tmp);
    bits.push({ x: tmp.x, y: Math.max(.02, tmp.y), z: tmp.z, vx: tmp.nx * vel * Math.random() + (Math.random() - .5) * vel * .5, vy: Math.random() * vel, vz: tmp.nz * vel * Math.random() + (Math.random() - .5) * vel * .5, age: 0, land: 0, col: skin(a, .5), ch: D.ch, fl: api });
  }
}
const burst = k => spawn(.35, .8, k, 1.9);
const crumble = (a0, a1) => { a0 = Math.max(0, a0); a1 = Math.min(L, a1); if (a1 > a0) spawn(a0, a1, Math.round((a1 - a0) * 60 + Math.random()), .5); };
let G = null;
const st0 = { ...st };
const api = { ch: D.ch, H, F: [0, 0], face: null, bits, hand: 1, E: null, hurt: 0, queue: [],
  get ver() { return S.ver; }, bump() { S.ver++; }, get dead() { return st.dead; }, set dead(v) { st.dead = v; }, get flash() { return st.flash; },
  pos: () => [st.x, st.z], busy: () => !S.still, get act() { return S.act; }, leads: .6,
  wake() { S.still = false; }, quiet() { S.t0 = now() - 700; },
  go(name, t0) { S.act = name; S.t0 = t0; S.did = false; S.still = false; st.live = 1; },
  place(x, z, y, name, t) { Object.assign(st, st0, { path: [], x, z, h: Math.PI / 2 - y, raise: name === 'sleep' ? .1 : .86, sleep: name === 'sleep' ? 1 : 0, live: 0, move: false }); H[0] = x; H[2] = z; bits.length = 0; for (let i = 0; i <= Math.round(st.p / DS); i++) st.path[i] = st.h + wave(i * DS); S.act = name; S.t0 = t - 4000; S.still = false; last = t; },
  step, root: () => G.root,
  setup(THREE, scene) {
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { front: { value: -1 }, hurt: { value: 0 } },
    vertexShader: `attribute float aA, aU; varying float vA, vD, vU; varying vec3 vN; void main(){ vA=aA; vU=aU; vN=normal; vec4 m=viewMatrix*vec4(position,1.); vD=-m.z; gl_Position=projectionMatrix*m; }`,
    // 法線を 2 つの数に畳む（八面体）。青は体の位置、透明度は奥行き
    fragmentShader: `uniform float front, hurt; varying float vA, vD, vU; varying vec3 vN; void main(){ if(vA<front || fract(sin(dot(floor(vec2(vA*20.,vU*4.)),vec2(12.9,78.2)))*43758.5)<hurt) discard; vec3 n=normalize(vN); n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.y>=0.?n.xz:(1.-abs(n.zx))*vec2(n.x>=0.?1.:-1.,n.z>=0.?1.:-1.); gl_FragColor=vec4(e*.5+.5, (floor(clamp(vA/3.4,0.,1.)*47.)*4.+floor(clamp(vU*.5+.5,0.,.99)*4.))/255., clamp(vD/16.,1./255.,1.)); }` });
    const body = new THREE.Mesh(mesh(THREE, N), mat), jaw = new THREE.Mesh(mesh(THREE, 6), mat), root = new THREE.Group();
    body.frustumCulled = jaw.frustumCulled = false; root.add(body, jaw); scene.add(root); G = { root, body, jaw, mat, ver: -1 };
  },
  pose() {
    G.mat.uniforms.hurt.value = api.hurt; if (G.ver === S.ver) return; G.ver = S.ver;
    fill(G.body, N, surf, i => i * L / (N - 1)); fill(G.jaw, 6, (i, th, o) => jawPt(i / 5, th, o), i => .2 - i * .03); G.mat.uniforms.front.value = st.front;
  },
  casters: () => node.filter((n, i) => i % 3 === 0 && n.a >= st.front),
  color: m => skin((m >> 2) / 47 * 3.4, ((m & 3) + .5) / 2 - 1), clear: () => false,
  marks(mark, proj, ctx, font) {
    if (st.dead || st.front >= .05) return;
    for (const k of [-1, 1]) {   // 目
      surf(Math.round(.12 / (L / (N - 1))), k > 0 ? .75 : Math.PI - .75, tmp);
      mark(tmp.x, tmp.y, tmp.z, st.sleep > .6 ? '-' : '*', st.sleep > .6 ? '#c07060' : '#ffe08a', .1, [tmp.nx, tmp.ny, tmp.nz]);
    }
    const lift = st.jaw * .06;
    const q = node[1];
    if (st.jaw > .3) for (const k of [-1, 1]) mark(q.x + q.V[0] * k * .055 - q.U[0] * .03 - q.T[0] * .04, q.y - q.U[1] * .0 - .02 + lift, q.z + q.V[2] * k * .055 - q.U[2] * .03 - q.T[2] * .04, 'v', '#fff6e0', .1, q.T);
    else if (st.tongue > .25) { const l = .01 + .045 * st.tongue; mark(q.x + q.T[0] * l, q.y + q.T[1] * l - .015, q.z + q.T[2] * l, 'Y', '#ff5a7a', .075, null); }
    if (st.sleep > .8) { const b = node[8], p = proj(b.x, b.y + .3, b.z), z = p && p.u * .09; if (p) { ctx.fillStyle = '#6cc6d6'; ctx.font = `700 ${font(z)}px "BIZ UDGothic", monospace`; ctx.fillText('z', p.x, p.y + z * .6); ctx.font = `700 ${font(z * 1.4)}px "BIZ UDGothic", monospace`; ctx.fillText('Z', p.x + z * .8, p.y - z * .4); } }
  } };
function fill(m, rows, fn, aOf) {
  const P = m.geometry.attributes.position, Q = m.geometry.attributes.normal, A = m.geometry.attributes.aA, B = m.geometry.attributes.aU;
  for (let i = 0, k = 0; i < rows; i++) for (let j = 0; j < RING; j++, k++) { fn(i, j / RING * Math.PI * 2, tmp, CT[j], ST[j]); P.setXYZ(k, tmp.x, tmp.y, tmp.z); Q.setXYZ(k, tmp.nx, tmp.ny, tmp.nz); A.setX(k, aOf(i)); B.setX(k, ST[j]); }
  P.needsUpdate = Q.needsUpdate = A.needsUpdate = B.needsUpdate = true;
}

return api;
}
KINDS.S = () => snake({ ch: 'S', SIZE: .8, WID, HEI, skin });
// ラトルスネーク: 太い体、三角の頭、背に菱形の柄、とぐろの脇に立てた尾の鳴子
const RAT = 2.84, UP = 1.9;   // 鳴子の始まりと、尾が立ち上がる所（鼻先からの距離）
const beads = a => .062 + .02 * Math.cos((a - RAT) * 2 * Math.PI / .11);
KINDS.R = () => snake({ ch: 'R', SIZE: .86, rattle: true,
  WID: (f => a => a > RAT ? beads(a) * (1 - .55 * sm(L - .1, L, a)) : f(a))(curve([[0, .045], [.05, .1], [.22, .215], [.4, .078], [.6, .092], [1.5, .138], [2.1, .09], [RAT, .04]])),
  HEI: (f => a => a > RAT ? beads(a) * .8 * (1 - .55 * sm(L - .1, L, a)) : f(a))(curve([[0, .035], [.05, .068], [.2, .112], [.4, .074], [.6, .086], [1.5, .126], [2.1, .084], [RAT, .04]])),
  skin(a, up) {
    if (a > RAT) return Math.cos((a - RAT) * 2 * Math.PI / .11) < -.3 ? [150, 92, 60] : [255, 226, 150];
    if (a > RAT - .22) return Math.sin((a - RAT) * 2 * Math.PI / .1) > 0 ? [255, 236, 214] : [70, 26, 30];   // 尾の付け根の白黒の輪
    if (up < -.35) return a > AN * .9 ? [70, 40, 34] : [255, 204, 146];
    const q = Math.abs((a / .34) % 1 - .5) * 2, e = q * .9 + (1 - up) * .5, k = a > AN * .9 ? .3 + .8 * sm(-.3, .8, up) : 1;   // 菱形: 明るい縁と濃い中
    const c = a < .36 ? (up > .3 ? [214, 58, 48] : [255, 128, 84]) : e < .5 ? [122, 24, 38] : e < .78 ? [255, 196, 128] : [226, 74, 52];
    return [c[0] * k, c[1] * k, c[2] * k];
  } });

// 飛ぶ敵の共通部品: 形は一度だけ作り、翼・首・尾の関節の角度だけを動かす。普段は空中の一点で羽ばたく。
// D に敵ごとの違い（形 build・色 col・居場所 home・動きの癖）を渡す
function flyer(D) {
const KH = [0, D.home[1], 0], BAT = D.ch === 'B', k = { x: KH[0], y: KH[1], z: KH[2], yaw: 0, pitch: D.pitch, roll: 0, ph: 0, amp: .8, bias: .12, sweep: 0, tail: 1, head: 0, talon: 0, flash: 0, cut: 0, act: 'idle', t0: 0, ver: 0, tick: 0, slow: false, still: false, dead: false, shut: 0 };
const kb = [];   // 散った K の字
const KCOL = D.col;
let KG = null, kLast = 0;
function kAct(name, t0 = now()) { k.act = name; k.t0 = t0; k.did = false; k.slow = k.still = false; }
function kBits(n, vel) { for (let j = 0; j < n; j++) { const s = (Math.random() - .5) * .9, q = (Math.random() - .5) * .3, c = Math.cos(k.yaw), d = Math.sin(k.yaw); kb.push({ x: k.x + s * c + q * d, y: Math.max(.03, k.y + (Math.random() - .4) * .2), z: k.z - s * d + q * c, vx: (Math.random() - .5) * vel, vy: Math.random() * vel * .8, vz: (Math.random() - .5) * vel, age: 0, land: 0, col: KCOL[[0, 0, 2, 4, 1][j % 5]], ch: D.ch, fl: api }); } }
function kStep(t1) {
  if (k.still && !kb.length) { kLast = t1; return; }
  if (k.slow) {   // 休みの羽ばたき: 4 コマの繰り返し。操作がないまま描き直しが止まる前に、翼を広げて止まる
    kLast = t1; if (t1 - k.tick < 90) return;
    k.tick = t1; const rest = t1 - api.actAt > 4200;
    if (rest) { if (k.amp) { k.amp = 0; k.bias = .5; k.ver++; } } else { k.amp = .8; k.bias = .12; k.ph = (Math.round(k.ph / (Math.PI / 2)) + 1) * Math.PI / 2; k.ver++; }
    return;
  }
  let q = Math.min(.4, (t1 - kLast) / 1000 || 0); kLast = t1;
  do { kSim(t1 - q * 1000, Math.min(.02, q)); q -= .02; } while (q > 0);
  k.ver++;
}
function kSim(tn, dt) {
  const F = api.F, t = (tn - k.t0) / 1000, foe = api.face != null && (k.act === 'idle' || k.act === 'sleep') ? api.face : Math.atan2(F[0] - k.x, F[1] - k.z);
  const fd = Math.hypot(F[0] - KH[0], F[1] - KH[2]) || 1, bx = (F[0] - KH[0]) / fd, bz = (F[1] - KH[2]) / fd, away = Math.hypot(KH[0] - k.x, KH[2] - k.z);
  let P = [KH[0], KH[1] + .025 * Math.sin(tn / 260), KH[2]], kr = 5 + 6 * Math.min(1, away), yaw = foe, pitch = D.pitch, roll = 0, amp = .8, bias = .12, sweep = 0, hz = D.hz, tail = 1, talon = 0, shut = 0, head = 0, ka = 9;
  if (BAT && k.act === 'idle' && t < 1.6) P = [KH[0] + .05 * Math.sin(tn / 97), KH[1] + .05 * Math.sin(tn / 71), KH[2]];
  if (k.act === 'idle' && away > .25) { pitch = BAT ? .35 : .15; tail = .5; hz *= 1.4; }   // 隣のマスへ飛ぶ
  if (BAT && k.act === 'sleep') {   // 天井から逆さにぶら下がり、翼で体を包む
    P = [KH[0], .8, KH[2]]; kr = 2.6; const g = k.y > .74; roll = g ? Math.PI : 0; pitch = g ? 1.35 : D.pitch; amp = g ? 0 : .9; bias = g ? -.95 : .1; sweep = g ? .5 : 0; shut = g ? 1 : 0; ka = 6;
  } else if (k.act === 'bite') {   // 上がって翼を畳み、突っ込んで爪を出す
    const G = [mix(KH[0], F[0], .34), .5, mix(KH[2], F[1], .34)];
    if (t < .5) { P = [KH[0] - bx * .15, .74, KH[2] - bz * .15]; amp = 1; hz = 5; pitch = .6; } else if (t < .78) { P = G; kr = 13; sweep = .95; amp = 0; bias = .15; pitch = -.25; tail = .2; ka = 22; } else if (t < 1.15) { P = G; kr = 10; pitch = .8; amp = .2; bias = .42; talon = 1; hz = 5; ka = 20; } else if (t > 1.9) kAct('idle');
  } else if (k.act === 'hit') {
    if (!k.did && t > .12) { k.did = true; k.flash = 1; kBits(16, 1.9); }
    if (t > .12 && t < .6) { P = [KH[0] - bx * .22, .5, KH[2] - bz * .22]; roll = .85; pitch = .9; amp = 1.1; hz = 7; kr = 12; ka = 16; }
    if (t > .95) kAct('idle');
  } else if (k.act === 'kill') {
    if (!k.did && t > .12) { k.did = true; k.flash = 1; k.vy = 1.1; kBits(20, 2); }
    if (t > .12) {
      k.vy -= 6 * dt; k.y = Math.max(.1, k.y + k.vy * dt); P = null; amp = 0; ka = 10;
      if (k.y > .1) { k.z -= .5 * dt; roll = 2.4; bias = 1; pitch = -.3; } else { roll = 2.9; bias = -.12; pitch = 0; }
      if (t > .7) { const c = sm(.7, 1.3, t); if (c > k.cut) kBits(Math.round((c - k.cut) * 90 + Math.random() * .8), .5); k.cut = c; if (c >= 1) k.dead = true; }
    }
  } else if (k.act === 'sleep') { P = [KH[0], .2, KH[2]]; kr = 2.4; const g = k.y < .3; pitch = g ? .75 : .5; amp = g ? 0 : .6; bias = g ? -.25 : .1; sweep = g ? 1.3 : 0; tail = g ? .25 : 1; shut = g ? 1 : 0; head = g ? -.75 : 0; }
  const f = 1 - Math.exp(-kr * dt), g = 1 - Math.exp(-ka * dt);
  if (P) { k.x = toward(k.x, P[0], f); k.y = toward(k.y, P[1], f); k.z = toward(k.z, P[2], f); }
  k.yaw += angDiff(yaw, k.yaw) * (k.act === 'kill' ? 0 : g); k.pitch = toward(k.pitch, pitch, g); k.roll = toward(k.roll, roll, g); k.amp = toward(k.amp, amp, g); k.bias = toward(k.bias, bias, g); k.sweep = toward(k.sweep, sweep, g); k.tail = toward(k.tail, tail, g); k.talon = toward(k.talon, talon, g); k.head = toward(k.head, head, g * .5); k.shut = toward(k.shut, shut, g * .4);
  k.flash = Math.max(0, k.flash - dt * 6); k.ph += hz * Math.PI * 2 * dt; fall(kb, dt);
  if (k.act === 'idle' && t > 1.6 && !kb.length && away < .05) { k.slow = true; k.pitch = D.pitch; k.roll = 0; k.sweep = 0; k.tail = 1; k.flash = 0; [k.x, k.y, k.z] = KH; }
  if (k.act === 'sleep' && k.shut > .97 && !kb.length || k.dead && !kb.length) k.still = true;
}

function kSetup(THREE, scene) {
  const cut = { value: 0 };
  const mat = part => partMat(THREE, D, cut, part);
  const add = (p, g, part) => { const m = new THREE.Mesh(g, mat(part)); m.frustumCulled = false; p.add(m); return m; }, grp = p => { const g = new THREE.Group(); p.add(g); return g; };
  KG = { ...D.build(THREE, add, grp, scene), cut, v: new THREE.Vector3() };
}
function kPose() {
  const { root, head, tail, wings } = KG, s = Math.sin(k.ph), s2 = Math.sin(k.ph - .95);
  root.position.set(k.x, k.y, k.z); root.rotation.set(-k.pitch, k.yaw, k.roll);
  const fold = BAT ? 0 : sm(.9, 1.3, k.sweep);
  for (const [a, b] of wings) { a.rotation.set(D.twist * (1 - fold), k.sweep, k.bias + k.amp * s); b.rotation.set(.08, k.sweep * .25 + .12, -.1 - (BAT ? 1.5 * k.shut : 0) + k.amp * .75 * s2 - fold * .05); }
  head.rotation.x = k.pitch * .85 - k.head; tail.rotation.x = .35 * k.tail; tail.scale.x = mix(.45, 1.15, k.tail); KG.cut.value = Math.max(k.cut, api.hurt) * 1.01;
  root.updateMatrixWorld(true);
}
const kAt = (g, x, y, z) => KG.v.set(x, y, z).applyMatrix4(g.matrixWorld);
function kCasters() {   // 影を落とす点: 胴と左右の翼
  const o = []; const p = (g, x, r) => { const v = kAt(g, x, 0, -.03); o.push({ x: v.x, y: v.y, z: v.z, w: r }); };
  p(KG.root, 0, .13); for (const [a, b] of KG.wings) { p(a, .1, .13); p(a, .22, .13); p(b, .12, .11); p(b, .27, .07); } return o;
}
function kMarks(mark, proj, ctx, font) {
  if (k.dead || k.cut > .02) return;
  const v = kAt(KG.head, 0, 0, 0), c = [v.x, v.y, v.z];
  for (const s of [-1, 1]) { const e = kAt(KG.head, s * D.eye[0], D.eye[1], D.eye[2]); mark(e.x, e.y, e.z, k.shut > .6 ? '-' : '*', k.shut > .6 ? '#a08890' : '#ffe08a', D.eye[3], [e.x - c[0], e.y - c[1], e.z - c[2]]); }
  if (BAT && k.talon > .35) for (const s of [-1, 1]) { const e = kAt(KG.head, s * .032, -.055, .09); mark(e.x, e.y, e.z, 'v', '#fff6e0', .075, null, true); }
  if (!BAT && k.talon > .35) for (const s of [-1, 1]) { const e = kAt(KG.root, s * .07, -.17, .13); mark(e.x, e.y, e.z, 'v', '#ffd24a', .11, null, true); }
  if (k.shut > .8) { const p = proj(c[0], c[1] + (BAT ? -.02 : .24), c[2]); if (p) { const z = p.u * .09; ctx.fillStyle = '#6cc6d6'; ctx.font = `700 ${font(z)}px "BIZ UDGothic", monospace`; ctx.fillText('z', p.x, p.y + z * .6); ctx.font = `700 ${font(z * 1.4)}px "BIZ UDGothic", monospace`; ctx.fillText('Z', p.x + z * .8, p.y - z * .4); } }
}
const api = base(D, KH, k, kb, { act: kAct, sim: kSim, step: kStep, setup: kSetup, pose: kPose, casters: kCasters, marks: kMarks, root: () => KG.root, leads: .66, init: { y: KH[1], pitch: D.pitch } });
return api;
}
function partMat(THREE, D, cut, part) {   // 部品の材質: 向き・色番号・奥行きを書く
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { part: { value: part }, cut, id: D.id ? { value: D.id } : slotOf(D.ch) },
    vertexShader: `varying vec3 vN, vO, vM; varying float vD; void main(){ vO=position; vM=normal; vN=mat3(modelMatrix)*normal; vec4 m=viewMatrix*modelMatrix*vec4(position,1.); vD=-m.z; gl_Position=projectionMatrix*m; }`,
    // 青は色番号: 敵は借りた枠（SLOT）、アイテムと武器は決まった番号
    fragmentShader: `uniform float part, cut, id; varying vec3 vN, vO, vM; varying float vD;
      float h(vec3 p){ return fract(sin(dot(floor(p*22.), vec3(12.9,78.2,37.7)))*43758.5); }
      ${D.paint}
        vec3 n=normalize(vN); n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.y>=0.?n.xz:(1.-abs(n.zx))*vec2(n.x>=0.?1.:-1.,n.z>=0.?1.:-1.); gl_FragColor=vec4(e*.5+.5,(id+c)/255.,clamp(vD/16.,1./255.,1.)); }` });
}
function tube(THREE, axis, rings) {   // rings: [軸の位置, 幅, 厚み, 前後または上下のずれ]
  const M = 12, pos = [], nor = [], idx = [];
  rings.forEach(([a, w, h, o = 0], i) => { for (let j = 0; j < M; j++) {
    const c = Math.cos(j / M * Math.PI * 2), s = Math.sin(j / M * Math.PI * 2), l = Math.hypot(c / w, s / h), A = rings[Math.max(0, i - 1)], B = rings[Math.min(rings.length - 1, i + 1)], sl = -(B[1] - A[1]) / (B[0] - A[0] || 1);
    if (axis === 'z') { pos.push(c * w, s * h + o, a); nor.push(c / w / l, s / h / l, Math.max(-2, Math.min(2, sl))); } else { pos.push(a, s * h, c * w + o); nor.push(0, s / h / l, c / w / l); }
    if (i) { const p = (i - 1) * M + j, q = (i - 1) * M + (j + 1) % M; idx.push(p, q, p + M, q, q + M, p + M); }
  } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}

KINDS.K = () => flyer({ ch: 'K', home: [26.5, .53, 6.6], pitch: .5, hz: 3.6, twist: -.62, hand: 2.4, eye: [.05, .02, .06, .075],
  col: [[236, 82, 54], [140, 38, 32], [255, 158, 112], [236, 92, 62], [176, 62, 62], [150, 176, 220], [255, 206, 70], [220, 110, 90]],   // 背・背の斑・腹・腹の斑・風切羽・頭・くちばし・尾
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.; bool up = vM.y > .1;
        float bar = sin(vO.x*62.), spot = sin(vO.z*58.)*sin(vO.x*66.+vO.y*40.);
        if (part < .5) c = up ? (spot > .45 ? 1. : 0.) : (spot > .62 ? 3. : 2.);
        else if (part < 1.5) c = vO.y > -.015 ? 5. : 2.;
        else if (part < 2.5) c = up ? (spot > .5 ? 1. : 0.) : (bar > .8 ? 3. : 2.);
        else if (part < 3.5) c = up || vO.x > .19 ? 4. : (bar > .75 ? 3. : 2.);
        else if (part < 4.5) c = vO.z < -.21 ? 4. : 7.;
        else c = 6.;`,
  build(THREE, add, grp, scene) {
  const root = grp(scene); root.scale.setScalar(1.12); root.rotation.order = 'YXZ';
  add(root, tube(THREE, 'z', [[-.23, .02, .02], [-.17, .06, .055], [-.05, .1, .095], [.06, .122, .118, -.005], [.15, .1, .1, .01], [.21, .065, .07, .035], [.25, .03, .03, .05]]), 0);
  const head = grp(root); head.position.set(0, .075, .22);
  add(head, tube(THREE, 'z', [[-.09, .02, .02], [-.05, .07, .066], [0, .1, .088], [.05, .082, .07], [.085, .035, .035], [.095, .008, .008]]), 1);
  add(head, tube(THREE, 'z', [[.07, .03, .03, -.012], [.12, .02, .026, -.022], [.15, .004, .01, -.045]]), 5);
  const tail = grp(root); tail.position.set(0, .01, -.17); add(tail, tube(THREE, 'z', [[-.29, .11, .008], [-.27, .15, .014], [-.14, .09, .018], [0, .035, .026]]), 4);
  const wings = [1, -1].map(s => { const side = grp(root); side.scale.x = s; const a = grp(side); a.position.set(.07, .05, .07); a.rotation.order = 'ZYX';
    add(a, tube(THREE, 'x', [[-.02, .06, .03], [.06, .125, .03, -.03], [.16, .135, .024, -.035], [.26, .12, .02, -.03]]), 2);
    const b = grp(a); b.position.set(.245, 0, 0); b.rotation.order = 'ZYX'; add(b, tube(THREE, 'x', [[-.01, .118, .02, -.03], [.1, .11, .017, -.045], [.22, .078, .014, -.075], [.32, .04, .011, -.11], [.38, .008, .006, -.14]]), 3); return [a, b]; });
  return { root, head, tail, wings };
  } });
// バット: 指の骨の筋が入った皮膜の翼（後ろの縁は波形）、大きな耳
KINDS.B = () => flyer({ ch: 'B', home: [27.45, .56, 6.3], pitch: .95, hz: 4.6, twist: -.15, hand: 2.4, thin: [2, 3], eye: [.045, .02, .07, .07],
  col: [[158, 92, 112], [214, 150, 150], [226, 74, 66], [255, 150, 116], [255, 150, 160], [188, 112, 134], [255, 240, 220], [90, 50, 66]],   // 毛・胸の毛・皮膜・指の骨・耳の内・頭・牙・足
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) c = vM.y < -.25 ? 1. : 0.;
        else if (part < 1.5) c = vO.z > .055 && vO.y < 0. ? 1. : 5.;
        else if (part < 2.5) { float g = min(abs(vO.x - .13 - vO.z * .15), abs(vO.z - .075)); c = g < .016 ? 3. : 2.; }
        else if (part < 3.5) { float a = atan(vO.x + .02, .09 - vO.z), q = abs(fract(a / .5 + .1) - .5); c = q > .4 || abs(vO.z - .075 + vO.x * .12) < .018 ? 3. : 2.; }
        else if (part < 4.5) c = vM.z > .1 ? 4. : 5.;
        else c = 7.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.12); root.rotation.order = 'YXZ';
    add(root, tube(THREE, 'z', [[-.17, .02, .02], [-.13, .055, .05], [-.04, .085, .078], [.05, .1, .09], [.12, .08, .075], [.17, .05, .05]]), 0);
    const head = grp(root); head.position.set(0, .05, .19);
    add(head, tube(THREE, 'z', [[-.08, .02, .02], [-.045, .07, .065], [0, .088, .08], [.05, .07, .06], [.085, .04, .035, -.01], [.1, .015, .015, -.01]]), 1);
    for (const s of [-1, 1]) { const e = grp(head); e.position.set(s * .058, .05, -.005); e.rotation.set(-1.45, 0, 0); e.rotation.z = -s * .3; add(e, tube(THREE, 'z', [[0, .042, .02], [.05, .05, .018], [.1, .03, .012], [.15, .004, .004]]), 4); }
    const tail = grp(root); tail.position.set(0, 0, -.15); for (const s of [-1, 1]) { const t = add(tail, tube(THREE, 'z', [[-.09, .008, .008], [0, .018, .018]]), 5); t.position.x = s * .035; }
    // 翼の膜: 前の縁は骨、後ろの縁は指の間でくぼむ
    const film = (x0, x1, n, front, back) => tube(THREE, 'x', Array.from({ length: n }, (_, i) => { const x = x0 + (x1 - x0) * i / (n - 1), f = front(x), b = back(x); return [x, Math.max(.006, (f - b) / 2), .012, (f + b) / 2]; }));
    const scal = (x, w, d) => d * Math.abs(Math.sin(x / w * Math.PI));
    const wings = [1, -1].map(s => { const side = grp(root); side.scale.x = s; const a = grp(side); a.position.set(.06, .03, .06); a.rotation.order = 'ZYX';
      add(a, film(-.01, .2, 8, () => .09, x => -.19 + scal(x, .13, .045)), 2);
      const b = grp(a); b.position.set(.195, 0, 0); b.rotation.order = 'ZYX';
      add(b, film(-.005, .36, 16, x => .09 - x * .12 - Math.max(0, x - .24) ** 2 * 6, x => -.2 + x * .32 + scal(x, .12, .06)), 3); return [a, b]; });
    return { root, head, tail, wings };
  } });


// 歩く敵（エミュー・ホブゴブリン）の共通部品。姿勢は敵ごとの表（rest・run・wind・strike・hit・fall・sleep）で渡す。
// 脚は足先の位置から関節の角度を決める。着いている足は床の上で滑らない（進んだ距離で歩調を進める）
function walker(D) {
const H = [0, 0, 0], REST = D.rest, [BEAT, WIND, STRIKE] = D.beat;
const SIDE = D.side;   // 立つときは体を斜めに構え、顔だけ相手に向ける（真正面だと細くて形が読めない）
const k = { x: H[0], y: 0, z: H[2], yaw: 0, ph: 0, run: 0, ...REST, flash: 0, cut: 0, act: 'idle', t0: 0, ver: 0, tick: 0, slow: false, still: false, dead: false };
const kb = []; let G = null, last = 0;
function wAct(name, t0 = now()) { k.act = name; k.t0 = t0; k.did = false; k.slow = k.still = false; }
function bitsOut(n, vel, y) { for (let j = 0; j < n; j++) kb.push({ x: k.x + (Math.random() - .5) * .45 - (k.act === 'kill' ? Math.sin(k.roll) * .3 * Math.cos(k.yaw) : 0), y: Math.max(.03, y + (Math.random() - .4) * .25), z: k.z + (Math.random() - .5) * .35, vx: (Math.random() - .5) * vel, vy: Math.random() * vel * .8, vz: (Math.random() - .5) * vel, age: 0, land: 0, col: D.col[[0, 1, 0, 7, 2][j % 5]], ch: D.ch, fl: api }); }
function wStep(t1) {
  if (k.still && !kb.length) { last = t1; return; }
  if (k.slow) {   // 休み: 鳥らしく、首をカクッと向ける（向きが変わったときだけ形を計算する）
    last = t1; const rest = t1 - api.actAt > 4200, hy = -SIDE + (rest ? 0 : [0, .6, .6, 0, -.4, 0][Math.floor(t1 / 650) % 6]);
    if (hy !== k.hy) { k.hy = hy; k.ah = REST.ah + (hy !== -SIDE ? .14 : 0); k.ver++; } return;
  }
  let q = Math.min(.4, (t1 - last) / 1000 || 0); last = t1;
  do { sim(t1 - q * 1000, Math.min(.02, q)); q -= .02; } while (q > 0);
  k.ver++;
}
function sim(tn, dt) {
  const F = api.F, t = (tn - k.t0) / 1000, foe = () => api.face != null && (k.act === 'idle' || k.act === 'sleep') ? api.face : Math.atan2(F[0] - k.x, F[1] - k.z);
  const fd = Math.hypot(F[0] - H[0], F[1] - H[2]) || 1, bx = (F[0] - H[0]) / fd, bz = (F[1] - H[2]) / fd, away = Math.hypot(H[0] - k.x, H[2] - k.z);
  let yaw = foe(), P = [H[0], H[2]], vmax = 4.5, ka = 9, T = { ...REST }; const pose3 = k.act === 'idle' || k.act === 'sleep' || k.act === 'hit'; if (pose3) { yaw += SIDE; if (k.act === 'idle') T.hy = -SIDE; }
  if (k.act === 'idle' && away > .15) { Object.assign(T, D.run, { roll: 0, hy: 0 }); yaw = Math.atan2(H[0] - k.x, H[2] - k.z); }   // 隣のマスへ走る
  if (k.act === 'bite') {   // 駆け寄り、構えてから打つ（エミューは2回つつく、ホブゴブリンは棍棒を1回振り下ろす）
    const g = [mix(H[0], F[0], .3), mix(H[2], F[1], .3)];
    if (t < .45 + STRIKE + .1) { P = g; vmax = D.vmax; const c = t < .45 ? 0 : (t - .45) % BEAT; if (t >= .45) { if (c < WIND) Object.assign(T, D.wind); else if (c < STRIKE) { Object.assign(T, D.strike); ka = 30; } } }
    else if (t > .45 + STRIKE + .5) wAct('idle');
  } else if (k.act === 'hit') {
    if (!k.did && t > .12) { k.did = true; k.flash = 1; bitsOut(16, 1.9, .45); }
    if (t > .12 && t < .55) { P = [H[0] - bx * .2, H[2] - bz * .2]; Object.assign(T, D.hit); ka = 18; }
    if (t > 1.1) wAct('idle');
  } else if (k.act === 'kill') {   // 膝から崩れて横に倒れる
    if (!k.did && t > .12) { k.did = true; k.flash = 1; bitsOut(20, 2, .45); }
    if (t > .12) {
      P = null; ka = t < .45 ? 8 : 6; Object.assign(T, D.fall[t < .45 ? 0 : 1]);
      if (t > .9) { const c = sm(.9, 1.5, t); if (c > k.cut) bitsOut(Math.round((c - k.cut) * 100 + Math.random() * .8), .5, .1); k.cut = c; if (c >= 1) k.dead = true; }
    }
  } else if (k.act === 'sleep') { Object.assign(T, D.sleep); ka = 3.2; }
  let sp = 0;
  if (P) {
    const dx = P[0] - k.x, dz = P[1] - k.z, d = Math.hypot(dx, dz), m = Math.min(d * (1 - Math.exp(-9 * dt)), vmax * dt);
    if (d > .004) { k.x += dx / d * m; k.z += dz / d * m; sp = m / dt; }
    const f = Math.cos(k.yaw) * dz + Math.sin(k.yaw) * dx; k.ph += (f < 0 ? -1 : 1) * m / D.stride / D.scale * Math.PI * 2;
  }
  k.run = toward(k.run, Math.min(1, sp / .5), 1 - Math.exp(-14 * dt)); const g = 1 - Math.exp(-ka * dt);
  if (k.act !== 'kill') k.yaw += angDiff(yaw, k.yaw) * (1 - Math.exp(-9 * dt));
  for (const q in REST) k[q] = toward(k[q], T[q], q === 'shut' ? g * .5 : g);
  k.flash = Math.max(0, k.flash - dt * 6); fall(kb, dt);
  if (k.act === 'idle' && t > 1.6 && !kb.length && k.run < .02 && away < .05) { Object.assign(k, REST, { slow: true, hy: -SIDE, run: 0, flash: 0, x: H[0], z: H[2], yaw: foe() + SIDE }); }
  if (k.act === 'sleep' && k.shut > .985 && !kb.length || k.dead && !kb.length) k.still = true;
}
function setup(THREE, scene) {
  const cut = { value: 0 }, mats = {}, mat = p => mats[p] || (mats[p] = partMat(THREE, D, cut, p));
  const add = (p, g, part) => { const m = new THREE.Mesh(g, mat(part)); m.frustumCulled = false; p.add(m); return m; }, grp = p => { const g = new THREE.Group(); p.add(g); return g; };
  G = { ...D.build(THREE, add, grp, scene), cut, v: new THREE.Vector3() };
}
function pose() {
  const { root, legs } = G, two = Math.cos(k.ph * 2), bh = k.bh + .018 * k.run * two;
  root.position.set(k.x, Math.sin(Math.min(1.5, Math.abs(k.roll))) * (k.act === 'kill' ? .13 : 0), k.z); root.rotation.set(0, k.yaw, k.roll);
  k.hurt = api.hurt; D.upper(G, k, bh);
  legs.forEach((l, i) => {
    const re = l.front ? k.re : 0, lz = l.z || 0, q = ((k.ph / Math.PI / 2 + (l.ph ?? i / 2)) % 1 + 1) % 1, a = D.stride / 4, sit = sm(.36, .2, k.bh);   // 前半は床に着いて後ろへ、後半は上げて前へ
    const fz = k.run * (q < .5 ? a - q * 4 * a : -a + (q - .5) * 4 * a) + sit * D.sit + lz + re * .3, fy = .035 + re + k.run * (q < .5 ? 0 : .13 * Math.sin((q - .5) * Math.PI * 2));
    const hy = bh - D.hip + lz * Math.sin(k.pt || 0), hz = lz * Math.cos(k.pt || 0) - .01, dy = fy - hy, dz = fz - hz, L = Math.min(D.leg[0] + D.leg[1] - .002, Math.max(Math.abs(D.leg[0] - D.leg[1]) + .01, Math.hypot(dy, dz))), f = Math.atan2(dy, dz);
    const u = f + (l.knee ?? D.knee) * Math.acos(Math.max(-1, Math.min(1, (D.leg[0] ** 2 + L * L - D.leg[1] ** 2) / (2 * D.leg[0] * L)))), jy = hy + D.leg[0] * Math.sin(u), jz = hz + D.leg[0] * Math.cos(u);
    l.up.position.set(l.x, hy, hz); l.up.rotation.x = -u; l.lo.position.set(l.x, jy, jz); l.lo.rotation.x = -Math.atan2(fy - jy, fz - jz);
    l.foot.position.set(l.x, fy, fz); l.foot.rotation.x = q < .5 ? 0 : k.run * .9 * Math.sin((q - .5) * Math.PI * 2);
  });
  G.cut.value = Math.max(k.cut, api.hurt) * 1.01; root.updateMatrixWorld(true);
}
const at = (g, x, y, z) => G.v.set(x, y, z).applyMatrix4(g.matrixWorld);
function casters() {
  const o = [], p = (g, z, w) => { const v = at(g, 0, 0, z); o.push({ x: v.x, y: v.y, z: v.z, w }); };
  D.cast(G, p); for (const l of G.legs) p(l.foot, .02, .05); return o;
}
function marks(mark, proj, ctx, font) {
  if (k.dead || k.cut > .02) return;
  const v = at(G.head, 0, 0, 0), c = [v.x, v.y, v.z], zz = k.shut > .6;
  for (const s of [-1, 1]) { const e = at(G.head, s * D.eye[0], D.eye[1], D.eye[2]); mark(e.x, e.y, e.z, zz ? '-' : '*', zz ? '#a08890' : '#ffe08a', D.eye[3], [e.x - c[0], e.y - c[1], e.z - c[2]]); }
  if (k.shut > .8) { const p = proj(c[0], c[1] + .24, c[2]); if (p) { const z = p.u * .09; ctx.fillStyle = '#6cc6d6'; ctx.font = `700 ${font(z)}px "BIZ UDGothic", monospace`; ctx.fillText('z', p.x, p.y + z * .6); ctx.font = `700 ${font(z * 1.4)}px "BIZ UDGothic", monospace`; ctx.fillText('Z', p.x + z * .8, p.y - z * .4); } }
}
const api = base(D, H, k, kb, { act: wAct, sim, step: wStep, setup, pose, casters, marks, root: () => G.root, leads: .45 + WIND + .08, init: {} });
return api;
}
// エミュー: 蓑のように垂れた羽、青い首、2本の長い脚
KINDS.E = () => walker({
  rest: { bh: .43, bp: .05, a1: 1.05, a2: 1.8, ah: .02, hy: 0, roll: 0, shut: 0 }, side: .85, beat: [.6, .26, .44, 1.75], vmax: 2.6, sit: .05, hip: .05, knee: -1,
  run: { bp: -.06, a1: .75, a2: 1.45, roll: -.16 }, wind: { a1: 1.75, a2: 2.0, ah: .1, bp: .16 }, strike: { a1: .35, a2: .1, ah: -.35, bp: -.2 }, hit: { a1: 1.9, a2: 2.5, ah: .7, hy: .6, roll: .22, bp: .25 },
  fall: [{ bh: .3, a1: 1.6, a2: 2.2, ah: .6 }, { bh: .3, roll: 1.45, a1: .5, a2: .3, ah: -.2 }], sleep: { bh: .16, bp: .02, a1: 2.0, a2: .1, ah: -.45, shut: 1 },
  upper({ body, n1, n2, head }, k, bh) {
    const nod = .13 * k.run * Math.sin(k.ph * 2); body.position.set(0, bh, 0); body.rotation.x = -k.bp;
    n1.rotation.x = -(k.a1 - nod - k.bp); n2.rotation.x = -(k.a2 - k.a1 + nod * 2); head.rotation.set(-(k.ah - k.a2 - nod), k.hy, 0);
  },
  cast(G, p) { p(G.body, -.13, .13); p(G.body, .08, .13); p(G.n2, .05, .05); p(G.head, .02, .06); },
  ch: 'E', home: [25.5, 0, 6.4], scale: 1.12, hand: 3, stride: .62, leg: [.19, .23], eye: [.05, .02, .035, .07],
  col: [[226, 88, 62], [255, 158, 104], [104, 168, 224], [255, 226, 196], [150, 78, 84], [255, 206, 96], [236, 140, 96], [150, 50, 44]],   // 羽・羽の明るい筋・首の青い肌・首の付け根の白・頭の黒い毛・くちばし・脚・羽の影
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.; float st = sin(vO.z*52. + vO.y*26. + sin(vO.x*40.)*1.6);
        if (part < .5) c = st > .55 ? 1. : (vM.y < -.35 || st < -.8 ? 7. : 0.);
        else if (part < 1.5) c = vO.z < .035 ? 3. : 2.;
        else if (part < 2.5) c = vO.y > .018 || vO.z < -.03 ? 4. : 2.;
        else if (part < 3.5) c = 5.;
        else if (part < 4.5) c = st > .3 ? 0. : 7.;
        else c = 6.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.12); root.rotation.order = 'YXZ'; const body = grp(root);
    add(body, tube(THREE, 'z', [[-.31, .02, .03, -.1], [-.27, .07, .08, -.07], [-.19, .125, .13, -.02], [-.07, .155, .15, .01], [.05, .145, .135, .01], [.14, .1, .1, .02], [.19, .055, .06, .035]]), 0);
    const n1 = grp(body); n1.position.set(0, .045, .13); add(n1, tube(THREE, 'z', [[-.03, .065, .065], [.04, .056, .056], [.1, .042, .042], [.17, .037, .037]]), 1);
    const n2 = grp(n1); n2.position.set(0, 0, .16); add(n2, tube(THREE, 'z', [[-.02, .036, .036], [.06, .034, .034], [.15, .034, .034]]), 1.4);
    const head = grp(n2); head.position.set(0, 0, .155);
    add(head, tube(THREE, 'z', [[-.065, .02, .02], [-.04, .05, .048], [0, .062, .056], [.04, .048, .042], [.065, .03, .026]]), 2);
    add(head, tube(THREE, 'z', [[.05, .032, .02, -.008], [.1, .024, .014, -.014], [.135, .008, .006, -.02]]), 3);
    const legs = [1, -1].map(s => { const up = grp(root), lo = grp(root), foot = grp(root);
      add(up, tube(THREE, 'z', [[-.03, .06, .07], [.05, .062, .066], [.13, .036, .038], [.19, .024, .024]]), 4);
      add(lo, tube(THREE, 'z', [[-.01, .026, .026], [.12, .019, .019], [.23, .022, .022]]), 5);
      for (const y of [-.5, 0, .5]) { const t = grp(foot); t.rotation.y = y; add(t, tube(THREE, 'z', [[-.02, .018, .016, -.012], [.06, .016, .013, -.018], [.105, .005, .005, -.024]]), 5); }
      return { up, lo, foot, x: s * .075 }; });
    return { root, body, n1, n2, head, legs };
  } });
// ホブゴブリン: 大きな頭と耳、猫背、棍棒。写実の人には寄せず、影の形で分かるようにする
// 腕の角度: 0=真下、1.57=前、3.14=真上。ar/ae/ac=右の肩・肘・棍棒、al=左の肩
KINDS.H = () => walker({
  rest: { bh: .36, bp: .2, ar: .3, ae: .1, ac: .15, al: .2, sp: .55, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .2, beat: [2, .42, .85, 1.6], vmax: 2.2, sit: .2, hip: .03, knee: 1,
  run: { sp: .5, bp: .5, ar: 1.0, ae: 1.3, ac: 1.0, al: .5, roll: -.08 }, wind: { sp: .3, bp: -.12, ar: 2.75, ae: .9, ac: .8, al: 1.3, ah: .1 }, strike: { sp: .4, bp: .7, bh: .3, ar: 1.15, ae: .15, ac: .35, al: -.5, ah: .1 }, hit: { sp: .2, bp: -.4, ar: 1.7, ae: .4, ac: .9, al: 1.9, ah: .35, hy: .5, roll: .2 },
  fall: [{ bh: .22, bp: .5, ar: .3, ae: .3, al: .3, ah: -.4 }, { bh: .3, roll: 1.45, bp: .1, ar: 1.9, ae: .3, ac: .5, al: 1.2, ah: .2 }], sleep: { sp: .5, bh: .11, bp: .3, ar: .7, ae: .25, ac: .6, al: .7, ah: -.55, shut: 1 },
  upper({ body, head, arms, club }, k, bh) {
    arms[0].side.rotation.z = k.sp;   // 棍棒の腕の開き（正=下げた腕が外へ、負=上げた腕が外へ）
    const w = k.run * Math.sin(k.ph); body.position.set(0, bh, 0); body.rotation.set(k.bp, .22 * w, .06 * w);
    head.rotation.set(-k.ah - k.bp, k.hy - .2 * w, 0);
    arms.forEach(({ up, lo }, i) => { up.rotation.x = Math.PI / 2 - (i ? k.al + .75 * w : k.ar - .35 * w) - k.bp; lo.rotation.x = -(i ? .5 : k.ae); }); club.rotation.x = -k.ac;
  },
  cast(G, p) { p(G.torso, .06, .13); p(G.torso, .2, .13); p(G.head, 0, .12); p(G.club, .22, .05); },
  ch: 'H', home: [29.6, 0, 6.5], scale: 1.12, hand: 2.6, stride: .5, leg: [.17, .17], eye: [.05, .022, .09, .08],
  col: [[242, 84, 62], [255, 150, 106], [158, 46, 44], [150, 116, 150], [255, 172, 136], [255, 240, 220], [226, 180, 112], [84, 24, 30]],   // 肌・腹と鼻・肌の影・腰布・耳の内・歯・棍棒・口
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) c = vO.z < .035 ? 3. : vO.z > .185 ? 2. : (vO.y < -.045 && abs(vO.x) < .075 && vO.z < .185 ? 0. : 2.);
        else if (part < 1.5) { bool f = vO.z > .045 && abs(vO.x) < .075; c = f && abs(vO.y + .045) < .016 ? (sin(vO.x * 105.) > .1 ? 5. : 7.) : (vO.y > .075 ? 2. : vO.z > .05 && vO.y > -.03 ? 1. : 0.); }
        else if (part < 2.5) c = vM.z > .2 && vO.x < .25 ? 4. : 0.;
        else if (part < 3.5) c = 1.;
        else if (part < 4.5) c = vM.y > .75 ? 2. : 0.;
        else if (part < 5.5) c = sin(vO.z * 60. + vO.x * 30.) > .75 ? 2. : 6.;
        else c = 2.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.12); root.rotation.order = 'YXZ'; const body = grp(root), torso = grp(body); torso.rotation.x = -Math.PI / 2;
    add(torso, tube(THREE, 'z', [[-.07, .1, .085], [-.02, .112, .095], [.07, .125, .11, -.012], [.16, .135, .1, .006], [.23, .12, .08, .016], [.29, .06, .05, .01]]), 0);
    const head = grp(body); head.position.set(0, .345, .06); head.scale.setScalar(1.15);
    add(head, tube(THREE, 'z', [[-.1, .03, .03], [-.075, .085, .078], [-.01, .122, .102], [.05, .112, .09, -.004], [.085, .08, .062, -.012], [.105, .03, .025, -.02]]), 1);
    add(head, tube(THREE, 'z', [[.07, .034, .03, -.004], [.125, .03, .028, -.014], [.165, .008, .008, -.026]]), 3);
    for (const s of [1, -1]) { const e = grp(head); e.scale.x = s; e.rotation.set(0, s * .2, s * .5); add(e, tube(THREE, 'x', [[.08, .022, .055], [.16, .018, .062], [.25, .012, .036], [.33, .004, .006]]), 2); }
    let club; const arms = [1, -1].map(s => { const side = grp(body); side.position.set(s * .135, .225, 0); side.rotation.z = s * .55; const up = grp(side), lo = grp(up); lo.position.z = .15;
      add(up, tube(THREE, 'z', [[-.03, .045, .045], [.03, .05, .05], [.15, .034, .034]]), 4); add(lo, tube(THREE, 'z', [[-.01, .034, .034], [.07, .042, .042], [.14, .034, .034], [.17, .044, .044], [.205, .02, .02]]), 4);
      if (s > 0) { club = grp(lo); club.position.z = .17; add(club, tube(THREE, 'z', [[-.07, .018, .018], [.05, .024, .024], [.18, .046, .046], [.3, .062, .062], [.35, .05, .05], [.365, .01, .01]]), 5); } return { side, up, lo }; });
    const legs = [1, -1].map(s => { const up = grp(root), lo = grp(root), foot = grp(root);
      add(up, tube(THREE, 'z', [[-.03, .06, .06], [.05, .06, .06], [.17, .042, .042]]), 4); add(lo, tube(THREE, 'z', [[-.01, .042, .042], [.06, .046, .046], [.17, .034, .034]]), 4);
      add(foot, tube(THREE, 'z', [[-.05, .025, .02, -.008], [.02, .044, .03, -.006], [.09, .046, .022, -.014], [.12, .015, .01, -.02]]), 4); return { up, lo, foot, x: s * .1 }; });
    return { root, body, torso, head, arms, club, legs };
  } });
// 角ばった氷の柱: 面ごとに向きが違うので、明かりで面が分かれて見える
function spike(THREE, h, r, n = 6) {
  const R = [[-.04, r * .8], [h * .12, r], [h * .62, r * .82], [h, .004]], pos = [], nor = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const P = (i, j) => { const t = j / n * Math.PI * 2 + .3, q = R[i][1] * (1 + .16 * Math.sin(j % n * 2.4 + h * 9)); return [Math.cos(t) * q, Math.sin(t) * q, R[i][0]]; };
  for (let i = 0; i < 3; i++) for (let j = 0; j < n; j++) for (const T of [[P(i, j), P(i, j + 1), P(i + 1, j)], [P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)]]) {
    a.set(...T[0]); b.set(...T[1]).sub(a); c.set(...T[2]).sub(a); b.cross(c).normalize(); for (const v of T) { pos.push(...v); nor.push(b.x, b.y, b.z); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
// アイスモンスター: 尖った氷の柱が立つ塊。脚は無く、床を滑る。目は低い所にあって、体の周りを動いてこちらを追う
// ln=前への傾き、gr=柱の伸び、sp=柱の開き（倒れると、柱がばらばらに外へ倒れる）
const ICE = [[2.9, .06, .98, .11, .04], [1.35, .2, .74, .095, .1], [-1.5, .23, .56, .09, .13], [.62, .24, .42, .08, .12], [-.75, .24, .34, .075, .16], [2.3, .22, .6, .085, .16], [-2.4, .2, .8, .09, .12], [1.55, .34, .3, .07, .22], [-1.4, .36, .24, .065, .26], [0, .27, .24, .07, .2]];   // 向き・中心からの距離・長さ・太さ・傾き（開きすぎると手に見える）
KINDS.I = () => walker({
  rest: { bh: 0, ln: 0, gr: 1, sp: 0, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .3, beat: [2, .34, .7, 1.6], vmax: 1.9, sit: 0, hip: 0, knee: 1,
  run: { ln: .2, gr: .94 }, wind: { ln: -.2, gr: .74, sp: -.12 }, strike: { ln: .5, gr: 1.24, sp: .16 }, hit: { ln: -.3, gr: .92, sp: .16, hy: .5, roll: .1 },
  fall: [{ sp: .3, gr: 1.05 }, { sp: 1.25, gr: .8, ln: 0 }], sleep: { gr: .74, sp: .05, shut: 1 },
  upper({ body, head, cols }, k) {
    body.rotation.x = k.ln; head.rotation.y = k.hy * .6;
    cols.forEach(({ g, tilt }, i) => { g.rotation.x = -Math.PI / 2 + tilt + k.sp * (i ? 1 : .9); g.scale.z = k.gr * (i % 2 && k.hurt ? .6 : 1); });   // 弱ると、柱が何本か折れて短くなる
  },
  cast(G, p) { p(G.body, 0, .3); for (const { g } of G.cols) p(g, .2, .1); },
  ch: 'I', scale: 1, hand: 2.6, stride: .5, leg: [.1, .1], eye: [.12, .3, .33, .1],
  col: [[236, 74, 62], [150, 34, 48], [255, 138, 120], [206, 232, 255], [255, 196, 190], [120, 28, 44], [255, 138, 120], [206, 232, 255]],   // 柱・柱の影の筋・柱の上のほう・氷の先・先の手前・土台
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part > 8.5) c = vM.z > .55 ? 0. : 5.;
        else { float t = vO.z / (part * .1 + .2), q = sin(vO.z * 34. + atan(vO.y, vO.x) * 3.); c = t > .8 ? 3. : t > .68 ? 4. : t > .48 ? (q > .6 ? 4. : 2.) : q < -.72 ? 1. : 0.; }`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.rotation.order = 'YXZ'; const body = grp(root), head = grp(body), base = grp(body); base.rotation.x = -Math.PI / 2;
    add(base, tube(THREE, 'z', [[0, .39, .31], [.06, .385, .305], [.14, .32, .27], [.23, .2, .19], [.28, .03, .03]]), 9);
    const cols = ICE.map(([az, d, h, r, tilt]) => { const g = grp(body); g.position.set(Math.sin(az) * d, .03, Math.cos(az) * d); g.rotation.order = 'YXZ'; g.rotation.y = az; add(g, spike(THREE, h, r), (h - .2) * 10); return { g, tilt }; });
    return { root, body, head, cols, legs: [] };
  } });
// オーク: 盛り上がった肩、長く太い腕、前に突き出た小さな頭と上向きの牙。武器は持たず、両のこぶしを振り下ろす（棍棒のホブゴブリンと影の形で分ける）
KINDS.O = () => walker({
  rest: { bh: .37, bp: .3, ar: .42, ae: .3, al: .3, sp: .42, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .25, beat: [2, .46, .9, 1.7], vmax: 2, sit: .2, hip: .04, knee: 1,
  run: { bp: .52, ar: .6, al: .5, ae: .7, sp: .35, roll: -.05 }, wind: { bp: -.18, ar: 2.75, al: 2.75, ae: .7, sp: .12, ah: .15 }, strike: { bp: .8, bh: .3, ar: 1.2, al: 1.2, ae: .1, sp: .05, ah: .25 }, hit: { bp: -.25, ar: 1.3, al: 1.5, ae: .8, sp: .6, ah: .3, hy: .45, roll: .16 },
  fall: [{ bh: .22, bp: .6, ar: .5, al: .5, ah: -.3 }, { bh: .3, roll: 1.45, bp: .15, ar: 1.6, al: 1.0, ah: .2 }], sleep: { bh: .12, bp: .42, ar: .75, al: .75, ae: .5, sp: .4, ah: -.5, shut: 1 },
  upper({ body, head, arms }, k, bh) {
    const w = k.run * Math.sin(k.ph); body.position.set(0, bh, 0); body.rotation.set(k.bp, .2 * w, .08 * w); head.rotation.set(-k.ah - k.bp, k.hy - .18 * w, 0);
    arms.forEach(({ side, up, lo }, i) => { side.rotation.z = (i ? -1 : 1) * k.sp; up.rotation.x = Math.PI / 2 - (i ? k.al + .55 * w : k.ar - .55 * w) - k.bp; lo.rotation.x = -k.ae; });
  },
  cast(G, p) { p(G.torso, .04, .16); p(G.torso, .24, .19); p(G.head, 0, .1); for (const a of G.arms) p(a.lo, .18, .07); },
  ch: 'O', scale: 1.18, hand: 2.6, stride: .52, leg: [.17, .18], eye: [.048, .028, .088, .08],
  col: [[226, 70, 54], [255, 142, 98], [136, 36, 40], [122, 92, 124], [255, 206, 82], [255, 244, 224], [92, 26, 34], [255, 172, 128]],   // 肌・腹・肌の影・腰布・金の袋・牙と爪・髪と口・鼻
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) c = vO.z < .02 ? 3. : (vO.y < -.05 && abs(vO.x) < .1 && vO.z < .2 ? 1. : vM.x * vO.x < 0. || abs(vO.x) > .17 && vO.z < .2 ? 2. : 0.);
        else if (part < 1.5) c = vO.z > .06 && vO.y < -.05 && vO.y > -.075 && abs(vO.x) < .06 ? 6. : vO.y > .06 && vO.z < .05 ? 6. : vO.z > .02 ? 7. : 0.;
        else if (part < 2.5) c = vO.z > .137 && abs(abs(vO.x) - .015) < .009 ? 6. : 1.;
        else if (part < 3.5) c = 5.;
        else if (part < 4.5) c = vM.y > .75 ? 2. : 0.;
        else if (part < 5.5) c = vO.z > .2 ? 1. : vM.y > .8 ? 2. : 0.;
        else if (part < 6.5) c = 4.;
        else c = 2.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.18); root.rotation.order = 'YXZ'; const body = grp(root), torso = grp(body); torso.rotation.x = -Math.PI / 2;
    add(torso, tube(THREE, 'z', [[-.09, .11, .1], [-.02, .15, .135, -.012], [.07, .165, .15, -.022], [.17, .185, .135, -.004], [.26, .205, .12, .014], [.33, .15, .1, .02], [.38, .06, .05, .02]]), 0);
    const head = grp(body); head.position.set(0, .385, .125); head.scale.setScalar(1.08);
    add(head, tube(THREE, 'z', [[-.1, .04, .04], [-.07, .082, .08], [0, .1, .094], [.06, .096, .078, -.012], [.1, .07, .05, -.026], [.115, .03, .02, -.03]]), 1);
    add(head, tube(THREE, 'z', [[.08, .034, .026, .002], [.135, .036, .028, -.004], [.145, .012, .01, -.004]]), 2);   // 上を向いた太い鼻
    for (const s of [1, -1]) {
      const t = grp(head); t.position.set(s * .056, -.06, .1); t.rotation.set(-Math.PI / 2 + .3, 0, 0); add(t, tube(THREE, 'z', [[-.01, .013, .013], [.03, .012, .012], [.07, .003, .003]]), 3);   // 下あごから上へ突き出る牙
      const e = grp(head); e.scale.x = s; e.rotation.set(0, .5, .1); add(e, tube(THREE, 'x', [[.07, .012, .034], [.12, .012, .034], [.165, .003, .004]]), 7);
    }
    const arms = [1, -1].map(s => { const side = grp(body); side.position.set(s * .2, .27, .01); const up = grp(side), lo = grp(up); lo.position.z = .185;
      add(up, tube(THREE, 'z', [[-.075, .03, .03], [-.05, .075, .075], [.02, .09, .09], [.1, .064, .064], [.19, .048, .048]]), 4); add(lo, tube(THREE, 'z', [[-.02, .044, .044], [.06, .062, .062], [.15, .046, .046], [.19, .07, .062], [.245, .066, .06], [.275, .025, .025]]), 5); return { side, up, lo }; });
    const pouch = grp(body); pouch.position.set(.14, -.03, .09); add(pouch, tube(THREE, 'z', [[-.045, .015, .015], [-.03, .038, .042], [.015, .042, .05], [.045, .015, .015]]), 6);   // 金に目がないので、腰に金の袋
    const legs = [1, -1].map(s => { const up = grp(root), lo = grp(root), foot = grp(root);
      add(up, tube(THREE, 'z', [[-.04, .07, .07], [.05, .078, .078], [.17, .054, .054]]), 4); add(lo, tube(THREE, 'z', [[-.01, .054, .054], [.06, .058, .058], [.18, .042, .042]]), 4);
      add(foot, tube(THREE, 'z', [[-.06, .03, .022, -.008], [.02, .054, .034, -.006], [.1, .058, .026, -.014], [.135, .02, .01, -.022]]), 4); return { up, lo, foot, x: s * .11 }; });
    return { root, body, torso, head, arms, legs };
  } });
const feet = (THREE, add, grp, root, x, w, [a, b], part, shoe = part) => [1, -1].map(s => {   // 二本の脚。w=太さ、a・b=腿とすねの長さ
  const up = grp(root), lo = grp(root), foot = grp(root);
  add(up, tube(THREE, 'z', [[-.03, w, w], [a * .3, w, w], [a, w * .7, w * .7]]), part); add(lo, tube(THREE, 'z', [[-.01, w * .7, w * .7], [b * .35, w * .75, w * .75], [b, w * .55, w * .55]]), part);
  add(foot, tube(THREE, 'z', [[-.05, w * .4, .02, -.008], [.02, w * .72, .03, -.006], [.09, w * .75, .022, -.014], [.12, w * .25, .01, -.02]]), shoe); return { up, lo, foot, x: s * x }; });
// ゾンビ: やせた体、かしいだ首、前へ突き出した両腕。片足を引きずるように体を大きく揺らして歩く
// tl=首のかしぎ
KINDS.Z = () => walker({
  rest: { bh: .37, bp: .16, ar: 1.42, al: 1.05, ae: .12, sp: .1, tl: .42, ah: -.1, hy: 0, roll: 0, shut: 0 }, side: .62, beat: [2, .4, .8, 1.65], vmax: 1.9, sit: .22, hip: .03, knee: 1,
  run: { bp: .3, tl: -.25 }, wind: { bp: -.15, ar: 2.2, al: 2.0, tl: -.3, ah: .25 }, strike: { bp: .7, bh: .33, ar: 1.35, al: 1.3, ae: .5, sp: -.1, tl: .1, ah: .3 }, hit: { bp: -.35, ar: .9, al: 1.7, tl: -.8, ah: .3, roll: .18 },
  fall: [{ bh: .2, bp: .3, ar: .3, al: .3, tl: .9 }, { bh: .3, roll: 1.45, bp: .1, ar: 1.7, al: .6, tl: .6 }], sleep: { bh: .12, bp: .5, ar: .5, al: .45, ae: .2, tl: .5, ah: -.6, shut: 1 },
  upper({ body, head, arms }, k, bh) {
    const w = k.run * Math.sin(k.ph); body.position.set(.03 * w, bh, 0); body.rotation.set(k.bp, .12 * w, .2 * w); head.rotation.set(-k.ah - k.bp, k.hy, k.tl + .15 * w);
    arms.forEach(({ side, up, lo, hand }, i) => { side.rotation.z = (i ? -1 : 1) * k.sp; up.rotation.x = Math.PI / 2 - (i ? k.al : k.ar) - k.bp + .1 * w; lo.rotation.x = -k.ae; hand.rotation.x = .55; });
  },
  cast(G, p) { p(G.torso, .05, .1); p(G.torso, .22, .12); p(G.head, 0, .09); for (const a of G.arms) p(a.lo, .12, .05); },
  ch: 'Z', scale: 1.16, hand: 2.6, stride: .42, leg: [.17, .18], eye: [.042, .012, .078, .08],
  col: [[222, 78, 62], [255, 206, 176], [118, 32, 40], [158, 52, 56], [255, 150, 112], [255, 240, 214], [70, 20, 28], [206, 92, 74]],   // 肉・骨と顔・影・服・肌・歯・穴と髪・服の明るい所
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.; float rag = sin(vO.x * 47. + vO.y * 31.) * .022;
        if (part < .5) { bool f = vO.y < -.01; c = vO.z < .05 + rag ? 3. : f && abs(vO.x) < .085 && vO.z < .235 ? (sin(vO.z * 128.) > -.1 ? 1. : 6.) : vO.z > .06 ? (rag > .01 ? 7. : 3.) : 0.; }
        else if (part < 1.5) c = vO.z > .035 && abs(vO.y + .045) < .02 && abs(vO.x) < .055 ? (sin(vO.x * 150.) > 0. ? 5. : 6.) : vO.z > .055 && abs(abs(vO.x) - .042) < .022 && abs(vO.y - .008) < .016 ? 6. : vO.y > .055 && sin(vO.x * 90.) > -.3 ? 6. : vO.x > .05 && vO.y > .02 ? 0. : 1.;
        else if (part < 2.5) c = vO.z < .1 + rag * 2. ? 3. : 4.;
        else if (part < 3.5) c = sin(vO.z * 70.) > .8 ? 0. : 4.;
        else if (part < 4.5) c = 1.;
        else c = vO.z < .1 + rag * 2. ? 3. : 0.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.16); root.rotation.order = 'YXZ'; const body = grp(root), torso = grp(body); torso.rotation.x = -Math.PI / 2;
    add(torso, tube(THREE, 'z', [[-.07, .09, .07], [-.02, .1, .076], [.06, .08, .062], [.15, .115, .078], [.23, .128, .07, .008], [.28, .07, .045, .01], [.35, .034, .034, .005]]), 0);
    const head = grp(body); head.position.set(0, .4, .03);
    add(head, tube(THREE, 'z', [[-.085, .03, .03, .015], [-.06, .07, .074, .012], [0, .088, .094, .008], [.045, .08, .082, -.004], [.075, .05, .056, -.02], [.09, .015, .02, -.03]]), 1);
    const arms = [1, -1].map(s => { const side = grp(body); side.position.set(s * .125, .235, 0); const up = grp(side), lo = grp(up); lo.position.z = .16; const hand = grp(lo); hand.position.z = .16;
      add(up, tube(THREE, 'z', [[-.035, .035, .035], [.02, .044, .044], [.16, .03, .03]]), 2); add(lo, tube(THREE, 'z', [[-.01, .03, .03], [.05, .034, .034], [.16, .022, .022]]), 3);
      add(hand, tube(THREE, 'z', [[-.01, .02, .02], [.03, .036, .018], [.05, .034, .016]]), 4); for (const x of [-.024, 0, .024]) { const f = grp(hand); f.position.set(x, 0, .045); add(f, tube(THREE, 'z', [[-.01, .01, .01], [.05, .008, .008], [.07, .002, .002]]), 4); } return { side, up, lo, hand }; });
    return { root, body, torso, head, arms, legs: feet(THREE, add, grp, root, .075, .048, [.17, .18], 5, 3) };
  } });
// レプラコーン: 小さな体に大きな帽子とひげ。片手に金の袋。跳ねるように走って、手を伸ばして金をかすめ取る
KINDS.L = () => walker({
  rest: { bh: .3, bp: .06, ar: .5, al: .9, ae: .5, sp: .5, hop: 0, ah: .06, hy: 0, roll: 0, shut: 0 }, side: .3, beat: [.8, .22, .42, 1.3], vmax: 4, sit: 0, hip: .03, knee: 1,
  run: { bp: .35, ar: .9, al: 1.3, hop: 1, ae: 1 }, wind: { bp: -.1, bh: .24, al: .2, ae: 1.2, ah: .1 }, strike: { bp: .55, al: 1.75, ae: .02, hop: .8, ah: .3 }, hit: { bp: -.4, ar: 1.8, al: 2.1, ae: .3, sp: .9, ah: .3, hop: .7, roll: .3 },
  fall: [{ bh: .16, bp: .3, ar: .6, al: .5, ah: -.3 }, { bh: .28, roll: 1.45, bp: .05, ar: 1.8, al: 1.4, ah: .1 }], sleep: { bh: .1, bp: .15, ar: .4, al: .5, ae: .9, ah: -.45, shut: 1 },
  upper({ body, head, arms }, k, bh) {
    const w = k.run * Math.sin(k.ph), up = .1 * k.hop * Math.abs(Math.cos(k.ph)); body.position.set(0, bh + up, 0); body.rotation.set(k.bp, .2 * w, .08 * w); head.rotation.set(-k.ah - k.bp, k.hy, -.1 * w);
    arms.forEach(({ side, up, lo }, i) => { side.rotation.z = (i ? -1 : 1) * k.sp; up.rotation.x = Math.PI / 2 - (i ? k.al + .5 * w : k.ar - .3 * w) - k.bp; lo.rotation.x = -k.ae; });
  },
  cast(G, p) { p(G.torso, .06, .12); p(G.head, 0, .12); p(G.sack, 0, .07); },
  ch: 'L', scale: 1.06, hand: 2.8, stride: .5, leg: [.14, .14], eye: [.046, .012, .09, .085],
  col: [[232, 66, 54], [255, 176, 132], [136, 32, 40], [104, 222, 118], [255, 146, 58], [255, 214, 84], [112, 50, 46], [62, 146, 80]],   // 上着・肌・上着の影・帽子・ひげ・金・靴と帯・帽子の影
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) c = abs(vO.z - .035) < .022 ? (abs(vO.x) < .035 && vO.y < 0. ? 5. : 6.) : vO.y < -.03 && abs(vO.x) < .014 ? 5. : abs(vO.x) > .1 ? 2. : 0.;
        else if (part < 1.5) c = vO.y < -.022 + abs(vO.x) * .5 ? 4. : 1.;
        else if (part < 2.5) c = 4.;
        else if (part < 3.5) c = vO.z < .062 && vO.z > .012 ? (vO.y < 0. && abs(vO.x) < .034 ? 5. : 6.) : vM.x * vM.x > .6 ? 7. : 3.;
        else if (part < 4.5) c = vO.z > .11 ? 1. : vM.y > .7 ? 2. : 0.;
        else if (part < 5.5) c = vO.z > .055 ? 6. : 5.;
        else if (part < 6.5) c = 6.;
        else c = 0.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.06); root.rotation.order = 'YXZ'; const body = grp(root), torso = grp(body); torso.rotation.x = -Math.PI / 2;
    add(torso, tube(THREE, 'z', [[-.1, .13, .115], [-.04, .125, .115], [.04, .118, .112], [.12, .1, .085], [.18, .06, .05]]), 0);
    const head = grp(body); head.position.set(0, .255, .02);
    add(head, tube(THREE, 'z', [[-.09, .03, .03], [-.065, .078, .075], [0, .108, .096], [.055, .098, .08], [.085, .055, .05], [.1, .02, .02]]), 1);
    add(head, tube(THREE, 'z', [[.08, .024, .024], [.12, .03, .028], [.14, .012, .012]]), 7);   // 赤い鼻
    const beard = grp(head); beard.position.set(0, -.05, .05); beard.rotation.x = Math.PI / 2 - .2; add(beard, tube(THREE, 'z', [[-.03, .09, .05], [.04, .085, .05], [.1, .05, .035], [.15, .006, .006]]), 2);
    const hat = grp(head); hat.position.set(0, .06, -.01); hat.rotation.set(-Math.PI / 2 - .12, 0, 0); add(hat, tube(THREE, 'z', [[-.004, .02, .02], [0, .19, .17], [.014, .19, .17], [.018, .1, .1]]), 3); add(hat, tube(THREE, 'z', [[.01, .1, .096], [.12, .092, .088], [.23, .108, .1], [.238, .02, .02]]), 3);
    let sack; const arms = [1, -1].map(s => { const side = grp(body); side.position.set(s * .1, .12, 0); const up = grp(side), lo = grp(up); lo.position.z = .11;
      add(up, tube(THREE, 'z', [[-.03, .034, .034], [.02, .042, .042], [.11, .034, .034]]), 4.2); add(lo, tube(THREE, 'z', [[-.01, .034, .034], [.1, .036, .036], [.112, .026, .026], [.14, .036, .034], [.175, .012, .012]]), 4);
      if (s > 0) { sack = grp(lo); sack.position.set(0, -.05, .15); sack.rotation.x = -.9; sack.scale.setScalar(1.3); add(sack, tube(THREE, 'z', [[-.09, .02, .02], [-.07, .062, .062], [-.01, .07, .07], [.045, .034, .034], [.06, .028, .028], [.085, .046, .046]]), 5); } return { side, up, lo }; });
    return { root, body, torso, head, arms, sack, legs: feet(THREE, add, grp, root, .06, .045, [.14, .14], 7, 6) };
  } });
// 馬の四本脚（部品の番号: 5=腿、6=すね、7=ひづめ）
const hooves = (THREE, add, grp, root) => [[1, .11, 0, 1, 1], [-1, .11, .5, 1, 1], [1, -.29, .5, 0, -1], [-1, -.29, 0, 0, -1]].map(([s, z, ph, front, knee]) => { const up = grp(root), lo = grp(root), foot = grp(root);
      add(up, tube(THREE, 'z', front ? [[-.05, .055, .06], [.04, .055, .06], [.24, .032, .034]] : [[-.06, .06, .08], [.05, .066, .09], [.24, .032, .036]]), 5); add(lo, tube(THREE, 'z', [[-.01, .032, .034], [.08, .026, .026], [.2, .024, .024], [.24, .032, .032]]), 6);
      add(foot, tube(THREE, 'z', [[-.045, .03, .028, -.004], [.02, .042, .034, -.002], [.06, .034, .018, -.014], [.068, .01, .006, -.02]]), 7); return { up, lo, foot, x: s * .085, z, ph, front, knee }; });
// ケンタウロス: 馬の体に人の上半身。立つときは馬の体を斜めに見せ、上半身だけこちらへひねる。攻撃は前脚を上げて踏みつける
KINDS.C = () => walker({
  rest: { bh: .5, pt: 0, re: 0, bp: .02, ar: .35, al: .35, ae: .75, sp: .4, ta: 0, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .85, beat: [2, .5, .85, 1.7], vmax: 3, sit: .1, hip: .04, knee: 1,
  run: { bp: .22, ar: .8, al: .8, ae: 1.3, ta: .6 }, wind: { pt: .62, re: .36, bp: .1, ar: 2.3, al: 2.3, ae: .6, ta: .4, hy: 0 }, strike: { pt: -.1, bh: .46, bp: .5, ar: .9, al: .9, ae: .3, ah: .2, hy: 0 }, hit: { pt: .25, re: .12, bp: -.3, ar: 1.3, al: 1.7, ta: .8, ah: .3, hy: -.3, roll: .12 },
  fall: [{ bh: .3, pt: -.3, bp: .5, ar: .3, al: .3 }, { bh: .34, roll: 1.4, pt: 0, bp: .3, ar: 1.5, al: .8 }], sleep: { bh: .2, bp: .38, ar: .45, al: .45, ae: 1.1, ah: -.5, shut: 1 },
  upper({ body, waist, head, arms, tail }, k, bh) {
    const w = k.run * Math.sin(k.ph); body.position.set(0, bh + .03 * k.run * Math.cos(k.ph * 2), 0); body.rotation.set(-k.pt, 0, .03 * w); waist.rotation.set(k.bp + k.pt * .8, k.hy * .75, 0); head.rotation.set(-k.ah - k.bp, k.hy * .25, 0);
    arms.forEach(({ side, up, lo }, i) => { side.rotation.z = (i ? -1 : 1) * k.sp; up.rotation.x = Math.PI / 2 - (i ? k.al + .4 * w : k.ar - .4 * w) - k.bp; lo.rotation.x = -k.ae; }); tail.rotation.x = k.ta - 1.1;
  },
  cast(G, p) { p(G.body, -.28, .14); p(G.body, -.08, .14); p(G.body, .12, .14); p(G.torso, .2, .12); p(G.head, 0, .09); },
  ch: 'C', scale: .95, hand: 2.6, stride: .7, leg: [.24, .24], eye: [.04, .014, .076, .075],
  col: [[206, 56, 46], [255, 158, 114], [128, 30, 38], [255, 128, 84], [150, 62, 40], [255, 226, 176], [236, 88, 62], [160, 44, 44]],   // 馬の体・肌・馬の影・腹・髪と尾・ひづめと帯・馬の明るい所・脚
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) c = vM.y < -.5 ? 2. : vM.y > .6 ? (abs(vO.x) < .02 ? 4. : 6.) : 0.;
        else if (part < 1.5) c = vO.z < .035 ? 5. : abs(vO.x) < .012 && vO.z < .24 ? 3. : abs(vO.z - .2) < .012 && vO.y < 0. ? 3. : 1.;
        else if (part < 2.5) c = vO.y > .055 || vO.z < -.03 || vO.y < -.056 && vO.z > .0 ? 4. : 1.;
        else if (part < 3.5) c = 1.;
        else if (part < 4.5) c = 4.;
        else if (part < 5.5) c = vO.z > .15 ? 7. : 0.;
        else if (part < 6.5) c = vO.z > .17 ? 5. : 7.;
        else c = 5.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(.95); root.rotation.order = 'YXZ'; const body = grp(root);
    add(body, tube(THREE, 'z', [[-.42, .04, .05, .03], [-.38, .115, .12, .015], [-.28, .145, .14, .005], [-.12, .13, .125, -.008], [.04, .135, .135, 0], [.14, .125, .14, .01], [.2, .08, .1, .02], [.22, .02, .03, .02]]), 0);
    const waist = grp(body); waist.position.set(0, .08, .11); const torso = grp(waist); torso.rotation.x = -Math.PI / 2;
    add(torso, tube(THREE, 'z', [[-.05, .11, .1], [.04, .092, .078], [.12, .1, .076], [.21, .135, .088, .004], [.27, .125, .07, .008], [.31, .05, .042, .005], [.36, .04, .038]]), 1);
    const head = grp(waist); head.position.set(0, .41, .02);
    add(head, tube(THREE, 'z', [[-.09, .03, .03], [-.065, .072, .078], [0, .084, .092], [.05, .074, .08, -.004], [.078, .045, .055, -.012], [.09, .012, .02, -.014]]), 2);
    const mane = grp(waist); mane.position.set(0, .4, -.06); mane.rotation.x = Math.PI / 2 + .25; add(mane, tube(THREE, 'z', [[-.09, .03, .03], [-.04, .07, .04], [.08, .06, .034], [.2, .01, .01]]), 4);   // たてがみのように長い髪
    const arms = [1, -1].map(s => { const side = grp(waist); side.position.set(s * .135, .235, .005); const up = grp(side), lo = grp(up); lo.position.z = .15;
      add(up, tube(THREE, 'z', [[-.045, .02, .02], [-.03, .048, .048], [.03, .054, .054], [.15, .036, .036]]), 3); add(lo, tube(THREE, 'z', [[-.01, .036, .036], [.05, .042, .042], [.13, .03, .03], [.16, .042, .04], [.2, .034, .034], [.215, .01, .01]]), 3); return { side, up, lo }; });
    const tail = grp(body); tail.position.set(0, .06, -.39); tail.scale.z = -1; add(tail, tube(THREE, 'z', [[-.02, .02, .02], [.05, .036, .036], [.16, .05, .046], [.27, .03, .03], [.33, .004, .004]]), 4);
    const legs = hooves(THREE, add, grp, root);
    return { root, body, waist, torso, head, arms, tail, legs };
  } });
// クアッガ: 首と体の前半分だけに縞がある馬。立つときは体を斜めに見せ、首をひねってこちらを見る。前脚を浮かせてから噛みつく
// np=首の上がり、hp=顔の上がり、jw=口の開き、ta=尾の跳ね
KINDS.Q = () => walker({
  rest: { bh: .5, pt: 0, re: 0, np: 1.05, hp: -.62, jw: 0, ta: 0, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .95, beat: [2, .42, .8, 1.6], vmax: 3.2, sit: .1, hip: .04, knee: 1,
  run: { np: .7, hp: -.35, ta: .7 }, wind: { pt: .4, re: .22, np: 1.45, hp: -.3, hy: 0 }, strike: { pt: -.08, np: .35, hp: -.1, jw: 1, hy: 0 }, hit: { pt: .2, re: .1, np: 1.5, hp: .3, jw: .8, ta: .8, hy: -.3, roll: .12 },
  fall: [{ bh: .3, pt: -.3, np: .5, hp: -.6 }, { bh: .34, roll: 1.4, pt: 0, np: .3, hp: -.3, jw: .5 }], sleep: { bh: .2, np: .35, hp: -.75, shut: 1 },
  upper({ body, neck, head, jaw, tail }, k, bh) {
    const w = k.run * Math.sin(k.ph), nod = .1 * k.run * Math.cos(k.ph * 2); body.position.set(0, bh + .03 * k.run * Math.cos(k.ph * 2), 0); body.rotation.set(-k.pt, 0, .03 * w);
    neck.rotation.set(-(k.np - k.pt + nod), k.hy, 0); head.rotation.x = -(k.hp + k.ah - k.np - nod); jaw.rotation.x = .5 * k.jw; tail.rotation.x = k.ta - 1.2;
  },
  cast(G, p) { p(G.body, -.28, .14); p(G.body, -.08, .14); p(G.body, .12, .14); p(G.neck, .18, .08); p(G.head, .06, .07); },
  ch: 'Q', scale: 1, hand: 2.6, stride: .72, leg: [.24, .24], eye: [.058, .035, .03, .08],
  col: [[222, 70, 52], [255, 214, 170], [130, 32, 38], [92, 24, 32], [255, 170, 128], [255, 226, 176], [66, 24, 30], [184, 54, 46]],   // 体・縞の明るい所・影・縞の濃い所・鼻先・ひづめ・口と鼻の穴・脚
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) c = vM.y < -.55 ? 4. : vO.z > -.1 + vO.y * .4 ? (sin(vO.z * 56. + abs(vO.y) * 9.) > .05 ? 1. : 3.) : vM.y > .8 && abs(vO.x) < .02 ? 2. : 0.;
        else if (part < 1.5) c = sin(vO.z * 56.) > .05 ? 1. : 3.;
        else if (part < 2.5) c = vO.z > .15 ? (vO.z > .175 && abs(abs(vO.x) - .022) < .012 && vO.y > -.012 ? 6. : 1.) : vO.y > .02 && abs(vO.x) < .018 ? 1. : 0.;
        else if (part < 3.5) c = 4.;
        else if (part < 4.5) c = sin(vO.z * 74.) > .05 ? 0. : 3.;
        else if (part < 5.5) c = vO.z > .15 ? 7. : 0.;
        else if (part < 6.5) c = vO.z > .17 ? 4. : 7.;
        else if (part < 7.5) c = 5.;
        else c = 2.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.rotation.order = 'YXZ'; const body = grp(root);
    add(body, tube(THREE, 'z', [[-.42, .04, .05, .03], [-.38, .12, .125, .015], [-.28, .15, .145, .005], [-.12, .138, .138, -.012], [.04, .138, .14, -.002], [.14, .125, .14, .012], [.2, .085, .1, .03], [.23, .02, .03, .04]]), 0);
    const neck = grp(body); neck.position.set(0, .05, .14); neck.rotation.order = 'YXZ'; add(neck, tube(THREE, 'z', [[-.08, .09, .11], [.02, .078, .11], [.14, .06, .082], [.26, .052, .066], [.31, .03, .04]]), 1);
    const mane = grp(neck); mane.position.set(0, .085, 0); add(mane, tube(THREE, 'z', [[-.02, .008, .01, .005], [.04, .018, .05], [.2, .018, .05, -.01], [.33, .016, .045, -.02], [.36, .006, .01, -.02]]), 4);   // 立ったたてがみ
    const head = grp(neck); head.position.set(0, .01, .27); head.scale.setScalar(1.28);
    add(head, tube(THREE, 'z', [[-.07, .025, .03], [-.04, .058, .066], [.02, .064, .074], [.08, .05, .058, -.004], [.14, .04, .042, -.01], [.185, .044, .042, -.014], [.21, .03, .028, -.018], [.22, .008, .008, -.02]]), 2);
    const jaw = grp(head); jaw.position.set(0, -.045, .03); add(jaw, tube(THREE, 'z', [[-.03, .036, .024], [.06, .03, .02], [.13, .03, .018], [.155, .012, .008]]), 3);
    for (const e of [1, -1]) { const g = grp(head); g.position.set(e * .042, .06, -.035); g.rotation.set(-1.25, e * .25, 0); add(g, tube(THREE, 'z', [[-.01, .02, .014], [.04, .026, .014], [.1, .004, .004]]), 3); }
    const tail = grp(body); tail.position.set(0, .06, -.4); tail.scale.z = -1; add(tail, tube(THREE, 'z', [[-.02, .02, .02], [.12, .018, .018], [.2, .04, .036], [.3, .024, .024], [.35, .004, .004]]), 8);
    return { root, body, neck, head, jaw, tail, legs: hooves(THREE, add, grp, root) };
  } });
// アクエイター: 宙に浮くくらげ。傘を縮めて進み、下に垂れた足を前へ投げ出して触れる
// fl=傘の高さ、ln=傘の傾き、pu=傘のすぼまり、sw=足の開き、cu=足の曲がり
KINDS.A = () => walker({
  rest: { bh: .5, fl: .52, ln: .1, pu: 0, sw: .12, cu: .1, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .3, beat: [2, .4, .75, 1.6], vmax: 2.2, sit: 0, hip: 0, knee: 1,
  run: { ln: .32, pu: .35, sw: -.05, cu: -.2 }, wind: { fl: .64, ln: .25, pu: .9, sw: -.12, cu: -.1 }, strike: { fl: .56, ln: -.85, pu: -.25, sw: .3, cu: -.22 }, hit: { fl: .62, ln: -.35, pu: .7, sw: .6, cu: .4, hy: .5 },
  fall: [{ fl: .5, pu: -.3, sw: .9, cu: .3 }, { fl: .06, ln: .1, pu: -.6, sw: 1.35, cu: .12 }], sleep: { fl: .27, ln: .05, pu: -.1, sw: .85, cu: .55, shut: 1 },
  upper({ body, bell, head, arms }, k) {
    const b = .25 * k.run * Math.sin(k.ph * 2), p = k.pu + b, s = 1 - .22 * p; body.position.set(0, k.fl + .03 * b, 0); body.rotation.set(k.ln, 0, 0); bell.scale.set(s, s, 1 + .25 * p); head.rotation.y = k.hy * .6; head.scale.set(s, 1, s);
    arms.forEach(({ g, segs, d, az }, i) => { const v = .12 * Math.sin(i * 2.3 + k.hy * 4 + k.ph); g.position.set(Math.sin(az) * d * s, .01, Math.cos(az) * d * s); segs[0].rotation.x = Math.PI / 2 - k.sw * (d > .1 ? 1 : .5) + v; segs[1].rotation.x = -k.cu - v * 1.6; segs[2].rotation.x = -k.cu * 1.4 + v * 2; });
  },
  cast(G, p) { p(G.body, 0, .24); for (const a of G.arms) p(a.segs[2], .06, .03); },
  ch: 'A', scale: 1, hand: 2.8, stride: .6, leg: [.1, .1], thin: [0, 1, 2, 4], eye: [.12, .105, .262, .1],
  col: [[232, 72, 58], [255, 150, 112], [160, 38, 50], [255, 222, 190], [255, 128, 96], [206, 66, 66], [120, 28, 44], [255, 190, 150]],   // 傘・傘の斑・傘の筋・ふち・内の足・外の足・傘の裏・足の先
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) { float a = atan(vO.y, vO.x), rr = sin(a * 8.); c = vO.z < .035 ? (rr > -.2 ? 3. : 4.) : vO.z > .13 && sin(a * 5. + vO.z * 30.) * sin(vO.z * 60.) > .35 ? 1. : rr > .9 ? 2. : 0.; }
        else if (part < 1.5) c = 6.;
        else if (part < 2.5) c = sin(vO.z * 80.) > .5 ? 7. : 4.;
        else if (part < 3.5) c = sin(vO.z * 80.) > .5 ? 4. : 5.;
        else c = 7.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.rotation.order = 'YXZ'; const body = grp(root), bell = grp(body), head = grp(body), up = grp(bell); up.rotation.x = -Math.PI / 2;
    add(up, tube(THREE, 'z', [[-.03, .31, .31], [0, .335, .335], [.05, .325, .325], [.13, .28, .28], [.2, .205, .205], [.25, .11, .11], [.268, .015, .015]]), 0);
    add(up, tube(THREE, 'z', [[-.03, .31, .31], [.03, .2, .2], [.05, .02, .02]]), 1);
    const arms = [...Array.from({ length: 9 }, (_, i) => [i / 9 * Math.PI * 2 + .2, .26, .16, .017, 3]), ...[.5, 2.6, 4.7].map(a => [a, .06, .15, .036, 2])].map(([az, d, len, w, part]) => {
      const g = grp(body); g.rotation.y = az; let q = g; const segs = [0, 1, 2].map(i => { const n = grp(q); if (i) n.position.z = len; const e = w * (1 - i * .22); add(n, tube(THREE, 'z', [[-.01, e, e], [len * .5, e * 1.15, e * 1.15], [len + .005, e * .8, e * .8]]), i > 1 ? 4 : part); q = n; return n; }); return { g, segs, d, az }; });
    return { root, body, bell, head, arms, legs: [] };
  } });
// ニンフ: 足まで隠れる長い衣と、背に流れる長い髪。床を滑るように近づき、片手を差し伸べて物を取る
// ln=体の傾き、hr=髪のなびき
KINDS.N = () => walker({
  rest: { bh: .5, dn: 0, ln: 0, ar: .5, al: 1.15, ae: .7, sp: 1.05, hr: .25, tl: .14, ah: 0, hy: 0, roll: 0, shut: 0 }, side: .4, beat: [1.1, .3, .55, 1.4], vmax: 3, sit: 0, hip: 0, knee: 1,
  run: { ln: .2, ar: .3, al: .3, sp: .7, hr: .9 }, wind: { ln: -.1, ar: 1.7, al: 2.1, ae: 1.1, sp: .8, hr: .2 }, strike: { ln: .3, ar: 1.3, al: 1.6, ae: .02, sp: .2, hr: .7, tl: -.2 }, hit: { ln: -.28, ar: 1.6, al: 2, ae: .8, sp: .9, hr: -.2, hy: .5, tl: .4, roll: .15 },
  fall: [{ dn: .22, ln: -.2, ar: 1.4, al: 1.8, tl: .4 }, { dn: .1, roll: 1.4, ln: 0, ar: 2, al: .8, ae: .3, hr: .4 }], sleep: { dn: .3, ln: .12, ar: .5, al: .5, ae: 1, sp: .35, tl: .45, ah: -.4, shut: 1 },
  upper({ body, skirt, waist, head, hair, arms }, k) {
    const w = k.run * Math.sin(k.ph); body.rotation.set(k.ln * .5, 0, .05 * w); skirt.scale.set(1 + k.dn * 1.1, 1 - k.dn * 1.9, 1 + k.dn * 1.1);
    waist.position.y = .47 * (1 - k.dn * 1.9); waist.rotation.set(k.ln * .7, .15 * w, 0); head.rotation.set(-k.ah - k.ln, k.hy, k.tl); hair[0].rotation.set(Math.PI / 2 + .12 + k.hr * .7, .62 * (1 - k.dn * 2), 0, 'ZXY'); hair[1].rotation.x = -.18 + k.hr * .35 + .15 * w;
    arms.forEach(({ side, up, lo }, i) => { side.rotation.z = (i ? -1 : 1) * k.sp; up.rotation.x = Math.PI / 2 - (i ? k.al : k.ar) - k.ln; lo.rotation.x = -k.ae; });
  },
  cast(G, p) { p(G.body, 0, .2); p(G.waist, 0, .12); p(G.head, 0, .09); for (const a of G.arms) p(a.lo, .1, .04); },
  ch: 'N', scale: 1.02, hand: 2.7, stride: .6, leg: [.1, .1], eye: [.036, .006, .074, .07],
  col: [[226, 66, 62], [255, 204, 172], [146, 34, 50], [255, 206, 96], [255, 132, 120], [255, 236, 214], [198, 132, 58], [124, 212, 140]],   // 衣・肌・衣のひだの影・髪・衣の明るい所・すそと帯・髪の影・花の冠の葉
  paint: `void main(){ if (h(vO + part) < cut) discard; float c = 0.;
        if (part < .5) { float f = sin(atan(vO.y, vO.x) * 7. + vO.z * 6.); c = vO.z < .035 ? 5. : f > .55 ? 4. : f < -.6 ? 2. : 0.; }
        else if (part < 1.5) c = vO.z < .03 ? 5. : vO.z > .235 ? 1. : abs(vO.x) > .075 ? 2. : 0.;
        else if (part < 2.5) c = vO.y > .05 && vO.y < .072 ? (sin(vO.x * 130.) > .2 ? 5. : 7.) : vO.y > .04 || vO.z < .0 || abs(vO.x) > .062 ? 3. : 1.;
        else if (part < 3.5) c = sin(vO.x * 120. + vO.z * 12.) > .35 ? 6. : 3.;
        else if (part < 4.5) c = vO.z > .1 ? 4. : 0.;
        else c = 1.;`,
  build(THREE, add, grp, scene) {
    const root = grp(scene); root.scale.setScalar(1.02); root.rotation.order = 'YXZ'; const body = grp(root), skirt = grp(body), sk = grp(skirt); sk.rotation.x = -Math.PI / 2;
    add(sk, tube(THREE, 'z', [[.004, .25, .22], [.05, .225, .2], [.16, .17, .15], [.3, .128, .112], [.42, .104, .09], [.5, .085, .072]]), 0);
    const waist = grp(body), torso = grp(waist); torso.rotation.x = -Math.PI / 2;
    add(torso, tube(THREE, 'z', [[-.03, .088, .075], [.03, .082, .07], [.12, .096, .076], [.19, .12, .072], [.235, .1, .058], [.265, .038, .034], [.36, .03, .03]]), 1);
    const head = grp(waist); head.position.set(0, .415, .012); head.scale.setScalar(1.12);
    add(head, tube(THREE, 'z', [[-.085, .03, .03, .008], [-.06, .074, .08, .006], [0, .086, .094], [.045, .07, .08, -.004], [.072, .044, .054, -.01], [.084, .012, .014, -.012]]), 2);
    const h1 = grp(head); h1.position.set(0, .03, -.055); add(h1, tube(THREE, 'z', [[-.05, .05, .03], [0, .086, .046], [.12, .076, .044], [.24, .07, .036]]), 3);
    const h2 = grp(h1); h2.position.z = .23; add(h2, tube(THREE, 'z', [[-.01, .07, .036], [.1, .068, .032], [.2, .046, .024], [.27, .008, .008]]), 3);
    const arms = [1, -1].map(s => { const side = grp(waist); side.position.set(s * .115, .205, 0); const up = grp(side), lo = grp(up); lo.position.z = .15;
      add(up, tube(THREE, 'z', [[-.03, .03, .03], [.02, .038, .038], [.1, .054, .054], [.145, .064, .064], [.15, .026, .026]]), 4); add(lo, tube(THREE, 'z', [[-.01, .03, .03], [.1, .027, .027], [.15, .022, .022], [.175, .032, .018], [.225, .012, .008]]), 5); return { side, up, lo }; });
    return { root, body, skirt, waist, head, hair: [h1, h2], arms, legs: [] };
  } });

// ---------------------------------------------------------------------------
// 画面との受け渡し。r3d.js の drawTerm から、begin → render → before → cells → debris → marks の順に呼ばれる
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 床のアイテム: 動かないので、形は一度作ったら置くだけ。色番号は 192〜223 を、col の数だけ順に使う（今は 218 まで）
// col の null は、その札の元の色（薬の色など）。gloss: 光の照り返し、thin: 光が透ける
// ---------------------------------------------------------------------------
const ITEMS = {
  '!': { id: 192, col: [null, [150, 176, 196], [176, 122, 74]], gloss: [.9, 1, 0], thin: [0, 1], paint: 'void main(){ float c = part < .5 ? (vO.z > .215 ? 1. : 0.) : part;',   // 薬: 丸い瓶・首・栓
    cast: [[0, .1, 0, .15], [0, .05, .2, .06]],   // 横倒しの瓶。胴と口の縁が床に着く
    build(THREE, add, root) {
      const up = new THREE.Group(); up.position.set(0, .17, -.12); up.rotation.x = .3; root.add(up);
      add(up, tube(THREE, 'z', [[0, .01, .01], [.004, .1, .1], [.03, .145, .145], [.09, .178, .178], [.15, .172, .172], [.21, .13, .13], [.25, .075, .075], [.28, .05, .05]]), 0);
      add(up, tube(THREE, 'z', [[.27, .046, .046], [.37, .046, .046], [.375, .07, .07], [.4, .07, .07], [.405, .04, .04]]), 1);
      add(up, tube(THREE, 'z', [[.395, .038, .038], [.45, .044, .044], [.455, .005, .005]]), 2);
    } },
  '*': { id: 195, col: [[246, 196, 70], [172, 112, 30]], gloss: [1, .3], paint: 'void main(){ float c = part < .5 ? 1. : abs(vM.z) > .6 ? 0. : 1.;',   // 金貨: 円い金貨が積もった山
    cast: [[0, .06, 0, .18]],
    build(THREE, add, root) {
      const up = up3(THREE, root), coin = tube(THREE, 'z', [[-.014, .004, .004], [-.013, .062, .062], [.013, .062, .062], [.014, .004, .004]]);
      add(up, tube(THREE, 'z', [[0, .25, .25], [.05, .17, .17], [.1, .08, .08], [.13, .02, .02]]), 0);
      let q = 7; const rnd = () => (q = q * 16807 % 2147483647) / 2147483647;
      for (const [n, rad, h] of [[12, .25, .02], [9, .18, .055], [6, .1, .095], [1, 0, .14]]) for (let i = 0; i < n; i++) {
        const a = (i + rnd() * .5) / n * Math.PI * 2, m = add(root, coin, 1); m.position.set(Math.cos(a) * rad, h + rnd() * .02, Math.sin(a) * rad);
        m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2 + .2 + rnd() * .6, Math.PI / 2 - a + (rnd() - .5) * .8, 0);   // 山の外へ傾いて重なる
      }
      for (const [x, z] of [[.36, .1], [-.3, .24], [.12, -.37]]) { const m = add(root, coin, 1); m.position.set(x, .014, z); m.rotation.x = -Math.PI / 2; }   // こぼれた金貨
    } },
  ')': { id: 197, col: [[206, 218, 230], [120, 134, 152], [226, 178, 84], [150, 84, 50]], gloss: [1, .7, .8, 0], paint: 'void main(){ float c = part < .5 ? (abs(vO.x) < .012 ? 1. : 0.) : part;',   // 武器: 床に落ちた剣
    cast: [[0, .03, -.2, .05], [0, .03, 0, .05], [0, .03, .14, .1]],
    build(THREE, add, root) {
      const up = new THREE.Group(); up.position.set(0, .025, -.3); up.rotation.order = 'YXZ'; up.rotation.set(-.2, 0, -.5); root.add(up);   // 鍔の片側が床に着き、柄が少し浮いて、刃の面がこちらを向く
      add(up, tube(THREE, 'z', [[-.02, .03, .01], [.06, .046, .016], [.34, .056, .018], [.36, .05, .018]]), 0);
      add(up, tube(THREE, 'x', [[-.16, .012, .012], [-.15, .026, .026], [0, .03, .024], [.15, .026, .026], [.16, .012, .012]]), 2).position.z = .37;
      add(up, tube(THREE, 'z', [[.38, .022, .022], [.45, .028, .028], [.52, .022, .022]]), 3);
      add(up, tube(THREE, 'z', [[.51, .015, .015], [.53, .042, .042], [.56, .042, .042], [.58, .01, .01]]), 2);
    } },
  '?': { id: 201, col: [[214, 204, 176], [104, 92, 78], [168, 112, 66]], gloss: [0, 0, .2],   // 巻物: 半分ほどけて、端が手前へ伸びた紙
    paint: 'void main(){ float c = part; if (part < .5 && abs(vO.x) > .035 && abs(vO.z) < .17 && fract(vO.x * 14.) < .45 && fract(sin(floor(vO.z * 40.) * 7.3 + floor(vO.x * 14.) * 3.1) * 43.7) > .3) c = 1.;',
    cast: [[-.1, .05, -.12, .08], [-.1, .05, .12, .08], [.08, .02, 0, .16]],
    build(THREE, add, root) {
      const roll = add(root, tube(THREE, 'z', [[-.23, .06, .06], [-.225, .072, .072], [.225, .072, .072], [.23, .06, .06]]), 0); roll.position.set(-.11, .072, 0);
      for (const z of [-1, 1]) { const k = add(root, tube(THREE, 'z', [[-.04, .02, .02], [.02, .022, .022], [.03, .034, .034], [.06, .034, .034], [.07, .01, .01]]), 2); k.position.set(-.11, .072, z * .235); if (z < 0) k.rotation.y = Math.PI; }
      const g = new THREE.PlaneGeometry(.34, .44, 14, 1), P = g.attributes.position;   // 紙: 手前の端が少し巻き上がる
      for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getY(i), u = (x + .17) / .34; P.setXYZ(i, x, .012 + .1 * sm(.72, 1.05, u) + .012 * Math.sin(u * 5), z); }
      g.computeVertexNormals(); const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (N.getY(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
      add(root, g, 0).position.set(.07, 0, 0);
    } },
  ']': { id: 204, col: [null, [58, 62, 74], [178, 128, 72]], gloss: [1, 0, .5],   // 鎧: 床に座った胸当て。後ろへ少し傾き、首と腕の穴が暗い
    paint: 'void main(){ float c = part; if (part < .5) c = vO.z > .3 - .5 * max(0., .075 - abs(vO.x)) * step(0., vO.y) && abs(vO.x) < .085 ? 1. : abs(vO.x) > .15 && vO.z > .17 ? 1. : abs(vO.z - .06) < .022 ? 2. : 0.; else if (part > 2.5) c = 0.;',
    cast: [[0, .06, -.1, .12], [0, .06, .1, .12], [-.06, .2, 0, .14]],
    build(THREE, add, root) {
      const g = new THREE.Group(); g.position.y = .02; g.rotation.z = .3; root.add(g); const up = up3(THREE, g); up.rotation.z = -Math.PI / 2;
      add(up, tube(THREE, 'z', [[-.01, .165, .115], [.05, .135, .095], [.13, .165, .125], [.22, .195, .135], [.29, .165, .1], [.33, .1, .07], [.335, .03, .03]]), 0);
      for (const k of [-1, 1]) add(up, tube(THREE, 'x', [[-.075, .02, .015], [-.05, .075, .04], [.02, .085, .045], [.07, .05, .03], [.08, .01, .01]]), 3).position.set(k * .19, 0, .3);
    } },
  '/': { id: 207, col: [[168, 112, 66], [226, 178, 84], [255, 226, 140]], gloss: [.3, .8, 0], glow: 2, paint: 'void main(){ float c = part < .5 ? (abs(vO.z + .3) < .02 || abs(vO.z - .27) < .02 ? 1. : 0.) : part;',   // 杖: 先に光る玉
    cast: [[0, .03, -.25, .03], [0, .03, 0, .03], [0, .03, .25, .04]],
    build(THREE, add, root) {
      const up = new THREE.Group(); up.position.set(0, .06, 0); up.rotation.x = -.05; root.add(up);
      add(up, tube(THREE, 'z', [[-.33, .01, .01], [-.32, .03, .03], [.2, .036, .036], [.29, .042, .042], [.3, .01, .01]]), 0);
      const o = add(up, new THREE.SphereGeometry(.066, 12, 8), 2); o.position.z = .35;
    } },
  ':': { id: 210, col: [[250, 134, 78], [255, 248, 228], [186, 84, 48]], gloss: [.45, .3, .2], paint: 'void main(){ float c = part < .5 ? (h(vO * .7) > .72 ? 2. : 0.) : part;',   // 食料: 骨付き肉
    cast: [[0, .08, -.1, .15], [0, .04, .2, .05]],
    build(THREE, add, root) {
      const up = new THREE.Group(); up.position.set(0, .125, -.1); up.rotation.x = .22; root.add(up);
      add(up, tube(THREE, 'z', [[-.17, .02, .02], [-.155, .07, .065], [-.09, .13, .12], [0, .15, .13], [.09, .115, .1], [.17, .055, .05], [.2, .02, .02]]), 0);
      add(up, tube(THREE, 'z', [[.15, .026, .026], [.34, .026, .026]]), 1);
      for (const k of [-1, 1]) add(up, new THREE.SphereGeometry(.042, 10, 7), 1).position.set(k * .034, 0, .36);
    } },
  '=': { id: 213, col: [null, [255, 240, 190]], gloss: [1, 1], glow: 1, paint: 'void main(){ float c = part;',   // 指輪: 宝石を枕に、輪が手前へ傾く
    cast: [[0, .04, 0, .12]],
    build(THREE, add, root) {
      const up = new THREE.Group(); up.position.set(0, .1, 0); up.rotation.z = -.62; root.add(up);
      add(up, new THREE.TorusGeometry(.125, .024, 8, 26).rotateX(Math.PI / 2), 0);
      const g = add(up, new THREE.OctahedronGeometry(.058, 0), 1); g.position.set(-.165, .012, 0);
    } },
  ',': { id: 215, col: [null, [255, 214, 120], [255, 246, 214]], gloss: [1, 1, 1], glow: 2, paint: 'void main(){ float c = part;',   // 魔除け: 床に広がった鎖と、手前に光る玉の飾り
    cast: [[.16, .04, 0, .1], [-.1, .02, 0, .15]],
    build(THREE, add, root) {
      const link = new THREE.SphereGeometry(.024, 7, 5), n = 26;
      for (let i = 0; i < n; i++) { const a = (i + .5) / n * Math.PI * 2, x = Math.cos(a), z = Math.sin(a); add(root, link, 0).position.set(-.1 + x * .2 + (x > 0 ? .06 * (1 - Math.abs(z)) : 0), .024, z * .25 * (1 - .25 * Math.max(0, x))); }
      const up = new THREE.Group(); up.position.set(.24, .06, 0); up.rotation.z = -.5; root.add(up);
      add(up, new THREE.TorusGeometry(.085, .022, 7, 20).rotateX(Math.PI / 2), 1); add(up, new THREE.SphereGeometry(.058, 12, 8), 2);
    } },
};
function up3(THREE, root) { const g = new THREE.Group(), h = new THREE.Group(); g.rotation.x = -Math.PI / 2; g.add(h); root.add(g); return h; }   // 筒の軸 z を上に向ける
const ISIZE = .65, IFAR = 9, IMAX = 12;   // 床のアイテムの大きさ・立体で描く遠さと数（遠くで板に戻すと、急に大きく立って見える）
// アイテムの立体は切ってある: 床に落ちた形では小さくて、何か見分けにくい。元の絵のほうが分かりやすい（2026-12-28 ユーザー判断）。&item3d=1 を足すと見られる
const ITEM3D = new URLSearchParams(location.search).get('item3d') === '1';
const ITEM_OF = []; for (const ch in ITEMS) ITEMS[ch].col.forEach((_, i) => { ITEM_OF[ITEMS[ch].id - 192 + i] = ch; });
function gleam(E, x, y, z, nx, ny, nz) {   // 照り返し: 燭台と手元の明かりが、面で跳ね返って目に届く分
  let vx = E.cam.x - x, vy = E.cam.y - y, vz = E.cam.z - z; const vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
  let g = Math.max(0, nx * vx + ny * vy + nz * vz) ** 24 * .5 * E.hand / (1 + .5 * vl * vl);
  for (const l of E.ls) { const dx = l.x - x, dy = l.y - y, dz = l.z - z, d = Math.hypot(dx, dy, dz) || 1, hx = dx / d + vx, hy = dy / d + vy, hz = dz / d + vz, hl = Math.hypot(hx, hy, hz) || 1; g += Math.max(0, (nx * hx + ny * hy + nz * hz) / hl) ** 30 * l.f / (1 + .25 * d * d) * 1.5; }
  return Math.min(1, g);
}

// ---------------------------------------------------------------------------
// 振る武器: 手元（視点）に付けて動かす。長さ・当たる時刻は r3d.js の SWING_MS・SWING_HIT に合わせる。色番号は 218〜223
// 握りの位置 h と刃の向き d を、[ミリ秒, h, d] の並びでつなぐ（視点から見て x 右・y 上・z 手前）。並びの true は、そこへ加速しながら入る印
// ---------------------------------------------------------------------------
const ARMS = {
  1: { len: .66,   // 長剣: 右肩の上から、左下へ斜めに斬り下ろす
    hit: [[0, [.25, -.12, -.52], [.22, .93, .02]], [55, [.29, -.06, -.5], [.42, .88, .15]], [150, [.2, -.2, -.52], [-.7, .5, -.5], true], [230, [.185, -.215, -.52], [-.75, .42, -.5]], [330, [.02, -.33, -.5], [-.93, -.05, -.36]], [420, [-.12, -.62, -.46], [-.9, -.4, -.2]]],
    miss: [[0, [.25, -.12, -.52], [.22, .93, .02]], [55, [.29, -.06, -.5], [.42, .88, .15]], [150, [.2, -.2, -.52], [-.7, .5, -.5], true], [260, [-.04, -.32, -.5], [-.95, -.12, -.3]], [420, [-.18, -.68, -.46], [-.85, -.5, -.1]]],
    build(THREE, add, g) {
      add(g, tube(THREE, 'z', [[.05, .034, .012], [.1, .036, .013], [.52, .03, .011], [.6, .02, .008], [.66, .002, .002]]), 0);
      add(g, tube(THREE, 'x', [[-.1, .01, .01], [-.092, .018, .018], [0, .02, .016], [.092, .018, .018], [.1, .01, .01]]), 2).position.z = .045;
      add(g, tube(THREE, 'z', [[-.09, .015, .015], [.04, .015, .015]]), 3); add(g, tube(THREE, 'z', [[-.125, .008, .008], [-.115, .024, .024], [-.09, .024, .024], [-.08, .01, .01]]), 2);
    } },
};
const ARM = { id: 218, ch: ')))|@@', col: [[214, 224, 236], [116, 128, 148], [232, 182, 84], [150, 92, 56], [226, 172, 128], [112, 88, 66]], gloss: [1, .5, .7, 0, 0, 0], low: [.98, .72, .55, .5, .5, .3],   // 刃・樋・鍔と柄頭・柄・手・袖
  paint: 'void main(){ float c = part < .5 ? (abs(vO.x) < .007 && vO.z < .5 ? 1. : 0.) : part;' };
function armPose(A, hit, t, sx) {   // sx: 縦長の画面では、手元を内へ寄せる
  const K = hit ? A.hit : A.miss; let i = 1; while (i < K.length - 1 && t > K[i][0]) i++;
  const a = K[i - 1], b = K[i], u = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))), q = b[3] ? u * u : 1 - (1 - u) * (1 - u), v = k => a[k].map((x, j) => mix(x, b[k][j], q)), d = v(2), l = Math.hypot(...d);
  const h = v(1); h[0] *= sx; return { h, d: d.map(x => x / l) };
}

const NEAR = 3.6, KEEP = 3.95, MAX_NEAR = 5, W = 80;   // 立体で描く近さ、いったん立体になった敵を板に戻す遠さ、同時に立体で描く数
const FG = 128, FW = 8;   // 床の影の格子の細かさと広さ（自分の周り）
export function create(THREE) {
  const scene = new THREE.Scene(), pool = {}, floorS = new Float32Array(FG * FG);
  const SLOTS = [248, 240, 232, 224, ...(ITEM3D ? [] : [216, 208, 200, 192])];   // 貸し出す枠。アイテムを立体で描くときは、そのぶん少ない
  let lent = {}, live = [], key = '', fresh = false, E = null, occ = new Float32Array(0), mine = new Uint8Array(0);
  const take = ch => { const p = pool[ch] || (pool[ch] = []); if (p.length) return p.pop(); const m = KINDS[ch](); m.setup(THREE, scene); m.uid = Math.random(); return m; };
  const drop = m => { m.root().visible = false; m.dying = 0; m.queue.length = 0; pool[m.ch].push(m); };
  const shown = () => live.filter(m => !m.dead);
  // アイテム: 近くにあるものだけ置く。cell -> { ch, root, col, … }
  const ipool = {}, items = new Map(), turned = new Map();   // turned: 初めて見たときに決めた向き（その階の間は変えない）
  const itake = ch => { const p = ipool[ch] || (ipool[ch] = []); if (p.length) return p.pop(); const D = ITEMS[ch], cut = { value: 0 }, root = new THREE.Group(), mats = {}; const add = (g, geo, part) => { const m = new THREE.Mesh(geo, mats[part] || (mats[part] = partMat(THREE, D, cut, part))); m.frustumCulled = false; g.add(m); return m; }; D.build(THREE, add, root); root.scale.setScalar(ISIZE); scene.add(root); return { ch, D, root }; };
  const idrop = (c, o) => { o.root.visible = false; ipool[o.ch].push(o); items.delete(c); };
  // 振る武器
  const arms = {}; let sw = null, armE = null;
  function armOf(w) {
    if (arms[w]) return arms[w];
    const cut = { value: 0 }, root = new THREE.Group(), aim = new THREE.Group(), g = new THREE.Group(), fore = new THREE.Group(), mats = {}; root.matrixAutoUpdate = false; root.add(aim); aim.add(g, fore);
    const add = (p, geo, part) => { const m = new THREE.Mesh(geo, mats[part] || (mats[part] = partMat(THREE, ARM, cut, part))); m.frustumCulled = false; p.add(m); return m; };
    ARMS[w].build(THREE, add, g);
    add(g, tube(THREE, 'z', [[-.075, .02, .022], [-.06, .036, .034], [-.01, .042, .038], [.025, .036, .034], [.035, .02, .02]]), 4);   // 握った手
    add(fore, tube(THREE, 'z', [[0, .024, .024], [.045, .027, .027], [.06, .036, .036], [.17, .042, .042], [.18, .015, .015]]), 5);   // 袖（手首の先まで）
    root.visible = false; scene.add(root); return arms[w] = { root, aim, g, fore, m: new THREE.Matrix4(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), q: new THREE.Vector3() };
  }
  function armSet(A, P) {   // 刃の向きを z、斬り進む向きを x（刃の幅）にそろえる
    A.z.set(...P.d); A.x.set(-.62, -.78, -.1).addScaledVector(A.z, -A.x.dot(A.z)).normalize(); A.y.crossVectors(A.z, A.x);
    A.m.makeBasis(A.x, A.y, A.z).setPosition(...P.h);
  }
  function armPlace(camera) {
    const A = armOf(sw.w), P = armPose(ARMS[sw.w], sw.hit, sw.t, sw.sx = Math.max(.5, Math.min(1, camera.aspect)));
    A.root.visible = true; A.root.matrix.copy(camera.matrixWorld); A.root.matrixWorldNeedsUpdate = true; A.aim.rotation.y = sw.yaw;
    armSet(A, P); A.m.decompose(A.g.position, A.g.quaternion, A.q);
    A.fore.position.set(...P.h); A.z.set(.4, -.75, .3).normalize(); A.fore.quaternion.setFromUnitVectors(A.x.set(0, 0, 1), A.z); A.root.updateMatrixWorld(true);
  }
  function pickItems(sprites, cam, e) {
    if (!ITEM3D) return;
    const seen = new Set(), dist = sp => Math.hypot(sp.userData.cell % W + .5 - cam.x, Math.floor(sp.userData.cell / W) + .5 - cam.z);
    let list = sprites.filter(sp => ITEMS[sp.userData.ch] && sp.userData.cell != null); if (list.length > IMAX) list = list.sort((a, b) => dist(a) - dist(b)).slice(0, IMAX);
    for (const sp of list) {
      const u = sp.userData, D = ITEMS[u.ch]; if (u.cell == null || !D || u.det || u.dim) continue;
      const x = u.cell % W + .5, z = Math.floor(u.cell / W) + .5, d = Math.hypot(x - cam.x, z - cam.z); let o = items.get(u.cell); if (o && o.ch !== u.ch) { idrop(u.cell, o); o = null; }
      if (d > IFAR || (x - cam.x) * -e[8] + (z - cam.z) * -e[10] < -.6) continue;
      if (!o) {
        items.set(u.cell, o = itake(u.ch)); let a = turned.get(u.cell);
        if (a == null) { const q = (Math.imul(u.cell + 1, 2654435761) >>> 0) / 4294967296; turned.set(u.cell, a = Math.atan2(z - cam.z, x - cam.x) + Math.PI + (q - .5) * 1.3); }   // 長い物は、初めて見た所から横向きに近く見えるように置く（真っすぐ奥を向くと形が読めない）
        o.root.position.set(x, 0, z); o.root.rotation.y = -a; o.root.visible = true; o.x = x; o.z = z; o.root.updateMatrixWorld(true);
        o.cast = D.cast.map(([cx, cy, cz, w]) => ({ x: x + (cx * Math.cos(a) - cz * Math.sin(a)) * ISIZE, y: cy * ISIZE, z: z + (cx * Math.sin(a) + cz * Math.cos(a)) * ISIZE, w: w * ISIZE }));
      }
      const k = ISIZE * (1 + .5 * sm(1.3, 3.5, d)); if (o.k !== k) { o.k = k; o.root.scale.setScalar(k); o.root.updateMatrixWorld(true); }   // 遠いほど少しだけ大きめに（升目の粗さで消えないように）
      const n = parseInt(u.col.slice(1), 16); o.col = [n >> 16 & 255, n >> 8 & 255, n & 255]; u.m3 = true; seen.add(u.cell);
    }
    for (const [c, o] of items) if (!seen.has(c)) idrop(c, o);
  }
  const cellAt = (y, x) => live.find(m => !m.dying && m.cell === y * W + x);
  return {
    // 立体で描く敵を選び、ゲームの様子（場所・向き・眠り・体力）を伝えて動きを進める。1 匹でもいれば true
    begin({ camera, sprites, state, actAt }) {
      const t = now(), cam = camera.position, e = camera.matrixWorld.elements, want = [];
      for (const sp of sprites) {
        const u = sp.userData; u.m3 = false;
        if (u.cell == null || !KINDS[u.ch] || u.det || u.dim) continue;
        if (live.some(m => m.dying && m.cell === u.cell && m.ch === u.ch && t - m.dying < 700)) { u.m3 = true; continue; }   // 倒れていく途中（画面の字はまだ消えていない）
        const x = u.cell % W + .5, z = Math.floor(u.cell / W) + .5, d = Math.hypot(x - cam.x, z - cam.z), had = live.some(m => !m.dying && m.cell === u.cell && m.ch === u.ch);
        if (d < (had ? KEEP : NEAR) && (x - cam.x) * -e[8] + (z - cam.z) * -e[10] > -.6) want.push({ u, x, z, d });
      }
      want.sort((a, b) => a.d - b.d); want.length = Math.min(want.length, MAX_NEAR);
      const free = new Set(live.filter(m => !m.dying)), next = live.filter(m => m.dying);
      const claim = (w, m) => { free.delete(m); w.m = m; next.push(m); };
      for (const w of want) { const m = [...free].find(m => m.ch === w.u.ch && m.cell === w.u.cell); if (m) claim(w, m); }
      for (const w of want) if (!w.m) {   // 動いた敵: 同じ字でいちばん近いもの
        let best = null, bd = 2.6; for (const m of free) if (m.ch === w.u.ch) { const d = Math.hypot(m.H[0] - w.x, m.H[2] - w.z); if (d < bd) { bd = d; best = m; } }
        if (best) claim(w, best);
      }
      for (const m of free) drop(m);
      for (const w of want) {
        const s = state.get(w.u.cell), face = s && s.sleep && s.face ? Math.atan2(s.face[1], s.face[0]) : null; let m = w.m;   // 眠っていれば決まった向き、起きていればこちらを見る
        const aim = Math.atan2(cam.x - w.x, cam.z - w.z);
        w.u.m3 = true;
        if (!m) { m = take(w.u.ch); m.asleep = !!(s && s.sleep); m.hurt = 0; m.dying = 0; m.face = face; m.F[0] = cam.x; m.F[1] = cam.z; m.aim = aim; m.place(w.x, w.z, face ?? aim, m.asleep ? 'sleep' : 'idle', t); next.push(m); }
        const moved = m.cell !== w.u.cell || m.face !== face || face === null && Math.abs(angDiff(aim, m.aim)) > .2;   // こちらが回り込んだら、向き直る
        if (moved) m.aim = aim;
        m.cell = w.u.cell; m.H[0] = w.x; m.H[2] = w.z; m.face = face;
        if (s) {
          if (m.asleep !== !!s.sleep) { m.asleep = !!s.sleep; if (!m.queue.length) m.go(m.asleep ? 'sleep' : 'idle', t); }
          const hurt = s.hp < .5 ? .2 : 0; if (hurt !== m.hurt) { m.hurt = hurt; m.bump(); }   // 体力が半分を切ると、形が欠ける
        }
        if (moved) { m.wake(); if (m.act === 'idle') m.quiet(); }
      }
      live = next;
      for (const m of live) {
        m.F[0] = cam.x; m.F[1] = cam.z; m.actAt = actAt;
        while (m.queue.length && m.queue[0].at <= t) { const q = m.queue.shift(); m.go(q.name, q.t0); }
        m.step(t);
        if (m.dying && !m.dead && Math.hypot(m.H[0] - cam.x, m.H[2] - cam.z) < .7) m.dead = true;   // 倒れた所へ踏み込んだら、体は消して散った字だけ残す
      }
      pickItems(sprites, cam, e);
      live = live.filter(m => { if (m.dying && m.dead && !m.bits.length) { drop(m); return false; } return true; });
      if (sw) { sw.t = t - sw.t0; if (sw.t >= 420) { armOf(sw.w).root.visible = false; sw = null; } else { const f = Math.atan2(-e[8], -e[10]), a = Math.atan2(sw.x - cam.x, sw.z - cam.z); sw.yaw = Math.max(-.5, Math.min(.5, angDiff(a, f))); } }
      return live.length > 0 || items.size > 0 || !!sw;
    },
    // 当たり・攻撃・とどめ。どれも、その敵を立体で描いていれば true
    hit(y, x, at) { const m = cellAt(y, x); if (!m) return false; m.queue = m.queue.filter(q => q.name === 'bite'); m.queue.push({ at, t0: at - 120, name: 'hit' }); m.queue.sort((a, b) => a.at - b.at); return true; },
    attack(y, x, at) { const m = cellAt(y, x); if (!m) return false; m.queue.push({ at: at - 200, t0: at - m.leads * 1000, name: 'bite' }); m.queue.sort((a, b) => a.at - b.at); return true; },
    kill(y, x, at) { const m = cellAt(y, x); if (!m) return false; m.dying = now(); m.queue = [{ at, t0: at - 120, name: 'kill' }]; return true; },
    // 自分が武器を振る。立体の形がある武器なら true
    swing(w, hit, y, x, t0) { if (!ARMS[w] || !globalThis.__swing3d) return false;   // 切ってある: 今の振りのほうが分かりやすい（2026-12-28 ユーザー判断）。見本 mihon/swing.html だけが使う
      if (sw) armOf(sw.w).root.visible = false; sw = { w, hit, x: x + .5, z: y + .5, t0, t: 0, yaw: 0 }; return true; },
    clear() { for (const m of live) drop(m); live = []; for (const [c, o] of items) idrop(c, o); turned.clear(); },
    busy: () => !!sw || live.some(m => m.queue.length || m.bits.length || !m.dead && m.busy()),

    // 体を、地形と同じ入れ物の上半分に描く（読み出しは地形と一緒に 1 回で済む）。形も視点も前と同じなら描き直さない
    render({ renderer, camera, rt, C, R }) {
      const m = camera.matrixWorld.elements, k = [...live.map(q => q.uid + ':' + q.ver + (q.dead ? 'x' : '')), sw ? sw.t : '', 'i', ...[...items].map(([c, o]) => c + o.ch), C, R, rt.texture.id, m[0], m[1], m[2], m[12], m[13], m[14]].join();
      fresh = k !== key; if (!fresh) return;
      key = k;
      const kinds = [...new Set(live.filter(q => !q.dead && !SNAKY.includes(q.ch)).map(q => q.ch))]; lent = {};
      for (const ch of kinds) if (slotOf(ch).value && !lent[SLOT[ch].value]) lent[SLOT[ch].value] = ch;   // 前と同じ枠が空いていれば、そのまま
      for (const ch of kinds) if (lent[SLOT[ch].value] !== ch) for (const v of SLOTS) if (!lent[v]) { lent[v] = ch; SLOT[ch].value = v; break; }
      for (const q of live) { q.root().visible = !q.dead; if (!q.dead) q.pose(); }
      if (sw) armPlace(camera);
      rt.viewport.set(0, R, C, R); rt.scissor.set(0, R, C, R);
      renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera);
    },
    // 光源をそろえ、床に落ちる影を作る（体の節を、いちばん強く当たる燭台から床へ投げた丸と、真下の丸で済ませる）
    before({ camera: cam, lights, C, R, depthOf, kindOf }) {
      const t = now() / 1000, all = lights.map(([x, y, z, w]) => ({ x, y, z, f: w * (1 + .55 * (.6 * Math.sin(t * 11.1 + x * 3 + z * 7) + .4 * Math.sin(t * 27 + x * 5))) }));
      E = { time: t, cam: cam.position, flash: 0, ls: [], hand: 1 - .13 * (.5 + .5 * (.6 * Math.sin(t * 9.3) + .4 * Math.sin(t * 21.7 + 1.3))) };
      for (const m of live) { const [px, pz] = m.pos(); m.E = { ...E, flash: m.flash, hand: E.hand * m.hand, ls: all.map(l => ({ ...l, d: Math.hypot(l.x - px, l.z - pz) })).filter(l => l.d < 5).sort((a, b) => a.d - b.d).slice(0, 6) }; }
      if (sw) armE = { ...E, hand: E.hand * .8, flash: sw.hit && sw.t > 140 && sw.t < 215 ? .6 : 0, ls: all.map(l => ({ ...l, d: Math.hypot(l.x - cam.position.x, l.z - cam.position.z) })).filter(l => l.d < 6).sort((a, b) => a.d - b.d).slice(0, 6) };
      for (const o of items.values()) o.E = { ...E, hand: E.hand * 2.2, ls: all.map(l => ({ ...l, d: Math.hypot(l.x - o.x, l.z - o.z) })).filter(l => l.d < 5).sort((a, b) => a.d - b.d).slice(0, 6) };
      if (!fresh && occ.length === C * R) return occ;
      if (occ.length !== C * R) occ = new Float32Array(C * R); else occ.fill(0);
      const list = [...shown(), ...[...items.values()].map(o => ({ E: o.E, casters: () => o.cast }))]; if (!list.length) return occ;
      floorS.fill(0);
      const o = cam.position, x0 = o.x - FW / 2, z0 = o.z - FW / 2, u = FG / FW;
      const disc = (x, z, r, v) => {
        const cx = (x - x0) * u, cz = (z - z0) * u, q = r * u;
        for (let j = Math.max(0, Math.ceil(cz - q)); j <= Math.min(FG - 1, cz + q); j++) for (let i = Math.max(0, Math.ceil(cx - q)); i <= Math.min(FG - 1, cx + q); i++) {
          const d = 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (q * q); if (d > 0) floorS[j * FG + i] = Math.max(floorS[j * FG + i], v * Math.min(1, d * 1.8));
        }
      };
      for (const m of list) {
        const ls = m.E.ls, l = ls[0], sum = ls.reduce((a, q) => a + q.f / (1 + .6 * q.d ** 3), .1), sh = l ? Math.min(.85, l.f / (1 + .6 * l.d ** 3) / sum * 1.3) : 0;
        for (const n of m.casters()) {
          if (n.y < .3) disc(n.x, n.z, n.w * 1.9, .85 * sm(.3, .08, n.y)); else disc(n.x, n.z, n.w * 1.5, .4);
          if (l && n.y < l.y - .12) { const t = l.y / (l.y - n.y); if (t < 3.5) disc(l.x + (n.x - l.x) * t, l.z + (n.z - l.z) * t, n.w * Math.min(2, t) * 1.2, sh); }
        }
      }
      const th = Math.tan(cam.fov * Math.PI / 360), e = cam.matrixWorld.elements;
      for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        const kd = kindOf(x, y); if (kd !== 4 && kd !== 5 && kd !== 10 && kd !== 11) continue;
        const kx = ((x + .5) / C * 2 - 1) * th * cam.aspect, ky = (1 - (y + .5) / R * 2) * th, dy = e[1] * kx + e[5] * ky - e[9]; if (dy > -.01) continue;
        const k = -o.y / dy, i = Math.round((o.x + (e[0] * kx + e[4] * ky - e[8]) * k - x0) * u), j = Math.round((o.z + (e[2] * kx + e[6] * ky - e[10]) * k - z0) * u);
        if (i >= 0 && j >= 0 && i < FG && j < FG) occ[y * C + x] = floorS[j * FG + i];
      }
      return occ;
    },
    // 地形の字を並べる前に、体のある升をその敵の字で埋める。升の奥行きも敵のものに置き換える。返すのは、敵が占めた升
    cells({ camera: cam, C, R, tcw, tch, tbuf, put }) {
      const B = C * R * 4, list = shown();
      if (mine.length !== C * R) mine = new Uint8Array(C * R); else mine.fill(0);
      if (!list.length && !items.size && !sw) return mine;
      if (sw && sw.t > 70 && sw.t < 330) {   // 刃の通った跡: 少し前の刃先の並びを、薄い字の弧で残す
        const A = armOf(sw.w), L0 = ARMS[sw.w].len, end = Math.min(sw.t, sw.hit ? 150 : 270), v = A.q, half = Math.tan(cam.fov * Math.PI / 360), seen = new Map();
        for (let b = Math.max(56, sw.t - 85); b < end - 4; b += 2.5) { const P = armPose(ARMS[sw.w], sw.hit, b, sw.sx), k = 1 - (sw.t - b) / 85; if (k <= 0) continue;
          for (let q = .45; q <= 1; q += .035) { v.set(P.h[0] + P.d[0] * L0 * q, P.h[1] + P.d[1] * L0 * q, P.h[2] + P.d[2] * L0 * q).applyMatrix4(A.aim.matrix); if (v.z > -.1) continue;
            const x = Math.floor((v.x / (-v.z * half * cam.aspect) + 1) / 2 * C), y = Math.floor((1 - v.y / (-v.z * half)) / 2 * R); if (x < 0 || y < 0 || x >= C || y >= R) continue; const id = y * C + x, w = k * (.35 + .65 * q); if (w > (seen.get(id) || 0)) seen.set(id, w); } }
        for (const [id, w] of seen) { const x = id % C, y = (id - x) / C; const u = tbuf[B + ((R - 1 - y) * C + x) * 4 + 3]; if (u || (x + y) & 1 && w < .55 || tbuf[B + ((R - 1 - y) * C + x) * 4 + 2] >= ARM.id && tbuf[B + ((R - 1 - y) * C + x) * 4 + 2] < 224) continue; put(')', (x + .5) * tcw, (y + .54) * tch, num([40 + 150 * w, 46 + 160 * w, 58 + 175 * w])); mine[id] = 2; }
      }
      const near = {}; for (const o of items.values()) o.n = 0;
      for (const o of items.values()) (near[o.ch] || (near[o.ch] = [])).push(o);
      const e = cam.matrixWorld.elements, o = cam.position, thv = Math.tan(cam.fov * Math.PI / 360), by = {};
      for (const m of list) { const q = SNAKY.includes(m.ch) ? 'S' : m.ch; (by[q] || (by[q] = [])).push(m); }
      for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
        const j = ((R - 1 - y) * C + x) * 4, i = B + j, a = tbuf[i + 3];
        if (!a || tbuf[j + 3] && tbuf[j + 3] < a - 4) continue;
        const d = a / 255 * 16;
        let nx = tbuf[i] / 127.5 - 1, nz = tbuf[i + 1] / 127.5 - 1, ny = 1 - Math.abs(nx) - Math.abs(nz);
        if (ny < 0) { const ox = nx; nx = (1 - Math.abs(nz)) * (nx >= 0 ? 1 : -1); nz = (1 - Math.abs(ox)) * (nz >= 0 ? 1 : -1); }
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l;
        const kx = ((x + .5) / C * 2 - 1) * thv * cam.aspect * d, ky = (1 - (y + .5) / R * 2) * thv * d;
        const px = o.x + e[0] * kx + e[4] * ky - e[8] * d, py = o.y + e[1] * kx + e[5] * ky - e[9] * d, pz = o.z + e[2] * kx + e[6] * ky - e[10] * d;
        const c = tbuf[i + 2]; if (mine[y * C + x] === 2) continue;
        if (sw && c >= ARM.id && c < 224) {   // 振っている武器と手
          const n = c - ARM.id, col = shade(n < 2 ? armE : { ...armE, flash: 0 }, px, 1, pz, nx, ny, nz, ARM.col[n]), g = ARM.gloss[n] ? ARM.gloss[n] * gleam(armE, px, py, pz, nx, ny, nz) : 0, lo = ARM.low[n]; for (let k = 0; k < 3; k++) col[k] = Math.max(col[k], ARM.col[n][k] * lo);   // 刃は暗い所でも沈ませない
          put(ARM.ch[n] + '!', (x + .5) * tcw, (y + .54) * tch, num([mix(col[0], 255, g), mix(col[1], 250, g), mix(col[2], 235, g)]));
          mine[y * C + x] = 1; tbuf[j + 3] = Math.max(1, a); continue;
        }
        if (ITEM3D && c > 191 && c < 224) {   // アイテム
          const os = near[ITEM_OF[c - 192]]; if (!os) continue;
          let o = os[0]; if (os.length > 1) { let bd = 1e9; for (const q of os) { const dd = (q.x - px) ** 2 + (q.z - pz) ** 2; if (dd < bd) { bd = dd; o = q; } } }
          o.n++; const D = o.D, n = c - D.id, col = D.glow === n ? D.col[n] : shade(o.E, px, py + .14, pz, nx, ny, nz, D.col[n] || o.col, D.thin && D.thin.includes(n)), g = D.gloss[n] ? D.gloss[n] * gleam(o.E, px, py, pz, nx, ny, nz) : 0;
          put(o.ch + '!', (x + .5) * tcw, (y + .54) * tch, num([mix(col[0], 255, g), mix(col[1], 246, g), mix(col[2], 220, g)]));
          mine[y * C + x] = 1; tbuf[j + 3] = a; continue;
        }
        const same = by[c > 191 ? lent[c & 248] : 'S']; if (!same) continue;
        let m = same[0]; if (same.length > 1) { let bd = 1e9; for (const q of same) { const p = q.pos(), dd = (p[0] - px) ** 2 + (p[1] - pz) ** 2; if (dd < bd) { bd = dd; m = q; } } }   // 同じ種類が並ぶときは、近いほうの体
        const col = shade(m.E, px, py, pz, nx, ny, nz, m.color(c), m.clear(c));
        put((col[3] < .2 ? m.ch.toLowerCase() : m.ch) + '!', (x + .5) * tcw, (y + .54) * tch, num(col));
        mine[y * C + x] = 1; tbuf[j + 3] = a;
      }
      return mine;
    },
    debris(c) {   // 飛び散った字 → 床に落ちて . になる
      const all = live.flatMap(m => m.bits); if (!all.length) return;
      const proj = projector(c), { tcw, tch, depthOf, put } = c;
      for (const b of all) {
        const p = proj(b.x, b.y, b.z); if (b.age < 0 || !p || depthOf(Math.floor(p.x / tcw), Math.floor(p.y / tch)) < p.d - .15) continue;
        const g = b.land ? b.age - b.land : 0, dot = g > .9, k = 1 - sm(1.2, 2.4, g), base = b.col;
        const q = shade({ ...b.fl.E, flash: 0 }, b.x, b.y + .1, b.z, 0, 1, 0, dot ? [mix(150, base[0], k), mix(140, base[1], k), mix(130, base[2], k)] : base), v = dot ? .25 + .75 * k : 1;
        put(dot ? '.' : g > .5 ? b.ch.toLowerCase() + '!' : b.ch + '!', p.x, p.y, num([q[0] * v, q[1] * v, q[2] * v]));
      }
    },
    marks(c) {   // 目・牙・舌・寝息だけは、大きさの違う字で重ねる
      const { camera: cam, tcw, tch, ctx, depthOf, font } = c, o = cam.position, proj = projector(c);
      const own = (px, py) => depthOf(Math.floor(px / tcw), Math.floor(py / tch));
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.globalAlpha = 1;
      const mark = (x, y, z, t, col, size, n, always) => {
        const p = proj(x, y, z); if (!p) return;
        if (own(p.x, p.y) < p.d - (always ? .3 : .1)) return;
        if (n && n[0] * (o.x - x) + n[1] * (o.y - y) + n[2] * (o.z - z) < 0) return;
        const sz = Math.max(tch, p.u * size); ctx.font = `700 ${font(sz)}px "BIZ UDGothic", monospace`;
        ctx.fillStyle = '#000'; ctx.fillRect(p.x - sz * .24, p.y - sz * .4, sz * .48, sz * .8); ctx.fillStyle = col; ctx.fillText(t, p.x, p.y);
      };
      for (const o of items.values()) if (o.n < 4) { const q = shade(o.E, o.x, .3, o.z, 0, 1, 0, o.D.col[0] || o.col), h = v => Math.min(255, v * 1.3 | 0); mark(o.x, .05, o.z, o.ch, `rgb(${h(q[0])},${h(q[1])},${h(q[2])})`, .1, null, true); }   // 遠くて形にならないときは、字を 1 つだけ
      for (const m of shown().sort((a, b) => Math.hypot(b.H[0] - o.x, b.H[2] - o.z) - Math.hypot(a.H[0] - o.x, a.H[2] - o.z))) m.marks(mark, proj, ctx, font);
    },
  };
}
const num = c => Math.min(255, c[0] | 0) << 16 | Math.min(255, c[1] | 0) << 8 | Math.min(255, c[2] | 0);
const projector = c => { const { camera: cam, C, R, tcw, tch } = c, inv = cam.matrixWorldInverse.elements, thv = Math.tan(cam.fov * Math.PI / 360);
  return (x, y, z) => { const vz = -(inv[2] * x + inv[6] * y + inv[10] * z + inv[14]); if (vz < .08) return null; const vx = inv[0] * x + inv[4] * y + inv[8] * z + inv[12], vy = inv[1] * x + inv[5] * y + inv[9] * z + inv[13]; return { x: (vx / (vz * thv * cam.aspect) + 1) / 2 * C * tcw, y: (1 - vy / (vz * thv)) / 2 * R * tch, d: vz, u: R * tch / (2 * vz * thv) }; }; };
