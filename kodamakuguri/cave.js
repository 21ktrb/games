// cave.js — 洞窟の手続き生成（セル・オートマトン＋連結確認＋配置＋評価）
// グリッド値: 0=水 1=岩 2=吸音苔 （気泡だまり・貝などはエンティティとして別に持つ）
// 数値は TUNING.md 1章の定数名のまま

export const WATER = 0, ROCK = 1, MOSS = 2;

export const CAVE_TUNING = {
  CA_BORDER: 1,
  CA_BIRTH: 5,
  CA_SURVIVE: 4,
  CAVE_MIN_WATER: 0.35,
  GEN_RETRY_MAX: 8,
  START_CLEAR_R: 2,
  GATE_DIST_RATIO: 0.85,
  SHELL_MIN_DIST: 12,
  SHELL_MIN_SPACING: 10,
  BUBBLE_MIN_SPACING: 10,
  CREATURE_SPAWN_MIN_DIST: 25,
  GATE_MIN_PATH: 40,
  DEADEND_MAX: 14,
  MOSS_KEEP_OUT: 2,      // 入口・貝・門・気泡の半径2セル内には苔を置かない
  // 割れ壁（TUNING.md 12章）
  CRACK_THICK_MAX: 2,       // 厚さ（通り抜ける向き）の上限
  CRACK_WIDTH_MAX: 2,       // 幅（直角の向き）の上限。隣の並びも条件を満たせば2列まで
  CRACK_MIN_SHORTCUT: 20,   // 両側の水のセルどうしの今のBFS距離 −（厚さ＋1）がこれ以上
  CRACK_MIN_START_DIST: 8,  // 入口からの最小BFS距離（両側のうち近い方）
  CRACK_MIN_SPACING: 12,    // 割れ壁どうしの最小距離（両側の水のセルで測る）
  CRACK_CLEAR_R: 2,         // 鳴り貝・底門・気泡だまり・遺り鈴の半径2セル内の岩は割れ壁にしない
  CRACK_USE_MIN: 8,         // 入口→底門／入口→鳴り貝の道のりをこれ以上縮める割れ壁を優先する（PMO：崩す動機を目的地に結びつける）
  // 割れ壁は1層に1つ以上が必須（PMO 決定）。1段目で0個なら、上限は TUNING のまま全部の候補を調べ直し、それでも0なら作り直す
  CRACK_TEST_MAX: 200,
  // 遺り鈴（TUNING.md 14-1）
  RELIC_MIN_DIST: 20,       // 入口からの最小BFS距離
  RELIC_DETOUR_MIN: 8,      // 入口→底門の最短の道からの最小BFS距離（寄り道）
  RELIC_NEAR_SPAWN_R: 6,    // ミミナリの出現位置の近く、とみなすBFS距離
  RELIC_CLEAR_R: 4,         // 入口・鳴り貝・底門・気泡だまりからこの距離内には置かない
  BUBBLE_COUNT_MAX: 5,      // BUBBLE_REACH_MAX を決めた階層で、届かなければここまで足す（TUNING 5章）
  BUBBLE_REACH_PULL: 0.8,   // 気泡を置く位置：いちばん遠いセルから reach×これ 以内（堅田の調整値）
  // 響き水晶（TUNING.md 15-3）
  CRYSTAL_MIN_SPACING: 12,  // 水晶どうしの最小BFS距離
  CRYSTAL_CLEAR_R: 6,       // 入口・底門からこのBFS距離内には置かない
  CRYSTAL_OPEN_RATIO: 0.6,  // 周り半径3セルの水の割合がこれ以上（広い空間の端）
};

// 階層ごとの新しい仕掛け（TUNING.md 12〜14章の表）。def（main.js の FLOORS）に同名の値があればそちらを使う
export const FLOOR_FEATURES = [
  { cracks: 0, relic: 1, weeping: 0 },   // 遺り鈴は PMO 決定で第1層にも（恵みの機会を最大2回に）
  { cracks: 2, relic: 1, weeping: 0 },
  { cracks: 2, relic: 1, weeping: 1 },
];
// 割れ壁の印。TUNING では新しいセルの値 CRACK=3 だが、岩の判定が各ファイルに散っているので
// グリッド上は ROCK のまま置き、cave.crackMask（Uint8Array。割れ壁の番号+1）で区別する。遊びの上では同じ
export const CRACK = 3;

export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 通れるセル全体のBFS距離（4近傍・セル単位）。届かないセルは -1
export function bfsAll(cave, sx, sy) {
  const { w, h, grid } = cave;
  const dist = new Int32Array(w * h).fill(-1);
  const q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  const s = sy * w + sx;
  if (grid[s] === ROCK) return dist;
  dist[s] = 0; q[qt++] = s;
  while (qh < qt) {
    const i = q[qh++];
    const x = i % w, y = (i / w) | 0;
    const d = dist[i] + 1;
    if (x > 0 && grid[i - 1] !== ROCK && dist[i - 1] < 0) { dist[i - 1] = d; q[qt++] = i - 1; }
    if (x < w - 1 && grid[i + 1] !== ROCK && dist[i + 1] < 0) { dist[i + 1] = d; q[qt++] = i + 1; }
    if (y > 0 && grid[i - w] !== ROCK && dist[i - w] < 0) { dist[i - w] = d; q[qt++] = i - w; }
    if (y < h - 1 && grid[i + w] !== ROCK && dist[i + w] < 0) { dist[i + w] = d; q[qt++] = i + w; }
  }
  return dist;
}

function rockAround(grid, w, h, x, y, r, includeSelf) {
  let n = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (!includeSelf && !dx && !dy) continue;
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= w || yy >= h || grid[yy * w + xx] === ROCK) n++;
  }
  return n;
}

export function countDeadEnds(cave) {
  const { w, h, grid } = cave;
  let n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (grid[i] === ROCK) continue;
    const open = (grid[i - 1] !== ROCK) + (grid[i + 1] !== ROCK) + (grid[i - w] !== ROCK) + (grid[i + w] !== ROCK);
    if (open === 1) n++;
  }
  return n;
}

// 入口から吸音苔を通らずに（水だけを通って）targets すべてへ届くか
export function soundReachesAll(cave, startI, targets) {
  const { w, h, grid } = cave;
  const seen = new Uint8Array(w * h);
  const q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  seen[startI] = 1; q[qt++] = startI;
  while (qh < qt) {
    const i = q[qh++];
    const x = i % w, y = (i / w) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of nb) if (j >= 0 && !seen[j] && grid[j] === WATER) { seen[j] = 1; q[qt++] = j; }
  }
  return targets.every(t => seen[t]);
}

// 割れ壁をすべて岩のままにしても、入口から targets（底門・貝・気泡・遺り鈴）へ行けるか
// （崩すと近道になるだけで、必須の道にはしない）
export function cracksOptional(cave, startI, cracks, targets) {
  const { w, grid } = cave;
  const saved = [];
  for (const c of cracks) for (const i of c.cells) { saved.push([i, grid[i]]); grid[i] = ROCK; }
  const d = bfsAll(cave, startI % w, (startI / w) | 0);
  for (const [i, v] of saved) grid[i] = v;
  return targets.every(t => d[t] >= 0);
}

// 複数の出発点からのBFS距離（4近傍）
function bfsMulti(cave, starts) {
  const { w, h, grid } = cave;
  const dist = new Int32Array(w * h).fill(-1);
  const q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  for (const s of starts) if (dist[s] < 0 && grid[s] !== ROCK) { dist[s] = 0; q[qt++] = s; }
  while (qh < qt) {
    const i = q[qh++];
    const x = i % w, y = (i / w) | 0, d = dist[i] + 1;
    if (x > 0 && grid[i - 1] !== ROCK && dist[i - 1] < 0) { dist[i - 1] = d; q[qt++] = i - 1; }
    if (x < w - 1 && grid[i + 1] !== ROCK && dist[i + 1] < 0) { dist[i + 1] = d; q[qt++] = i + 1; }
    if (y > 0 && grid[i - w] !== ROCK && dist[i - w] < 0) { dist[i - w] = d; q[qt++] = i - w; }
    if (y < h - 1 && grid[i + w] !== ROCK && dist[i + w] < 0) { dist[i + w] = d; q[qt++] = i + w; }
  }
  return dist;
}

// ---------- 割れ壁（薄い岩）を探す（TUNING.md 12章） ----------
// 厚さ1〜2の岩の並びで両端が水。崩すと両端の道のりが CRACK_MIN_SHORTCUT 以上縮むものだけ。
// 置いた時点では岩なので、「崩さなくても入口から全部へ行ける」は配置の確認がそのまま保証する。
// targets: [{ i: セル, d: そのセルからのBFS距離 }]（底門・鳴り貝）。崩すと入口からそこへの道のりが縮む量で優先をつける
function findCracks(cave, frng, n, dS, clearPts, C, targets = [], already = []) {
  const { w, h, grid } = cave;
  if (n <= already.length) return already.slice();
  const isW = i => grid[i] !== ROCK;
  const nearClear = c => { const x = c % w + 0.5, y = ((c / w) | 0) + 0.5; return clearPts.some(p => Math.hypot(p.x - x, p.y - y) <= C.CRACK_CLEAR_R + 0.01); };
  // 1列ぶん：(x,y) から (dx,dy) の向きに t 個の岩、前後が水
  const line = (x, y, dx, dy, t) => {
    const ex = x + dx * (t - 1), ey = y + dy * (t - 1);
    if (x < 2 || y < 2 || ex > w - 3 || ey > h - 3) return null;
    const cells = [];
    for (let k = 0; k < t; k++) { const c = (y + dy * k) * w + (x + dx * k); if (grid[c] !== ROCK) return null; cells.push(c); }
    const a = (y - dy) * w + (x - dx), b = (ey + dy) * w + (ex + dx);
    if (!isW(a) || !isW(b) || dS[a] < 0 || dS[b] < 0) return null;
    return { cells, a, b };
  };
  const cands = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    if (grid[y * w + x] !== ROCK) continue;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      // 左上の端から始まる並びだけ（同じ並びを二重に数えない）
      if (grid[(y - dy) * w + (x - dx)] === ROCK) continue;
      for (let t = 1; t <= C.CRACK_THICK_MAX; t++) {
        const L = line(x, y, dx, dy, t);
        if (!L) continue;
        if (Math.min(dS[L.a], dS[L.b]) < C.CRACK_MIN_START_DIST) break;
        if (L.cells.some(nearClear)) break;
        let use = 0;
        for (const T of targets) {
          const via = Math.min(dS[L.a] + t + 1 + T.d[L.b], dS[L.b] + t + 1 + T.d[L.a]);
          if (T.d[L.a] >= 0 && T.d[L.b] >= 0) use = Math.max(use, dS[T.i] - via);
        }
        cands.push({ ...L, x, y, dx, dy, t, use, startGain: Math.abs(dS[L.a] - dS[L.b]) });
        break;
      }
    }
  }
  // 入口からの距離差が大きいもの（近道になりそうなもの）を先に調べる。同点はシードでばらす
  for (const c of cands) c.r = frng();
  const useful = c => (c.use >= C.CRACK_USE_MIN ? 1 : 0);
  if (C.CRACK_ONLY_USEFUL) for (let k = cands.length - 1; k >= 0; k--) if (!useful(cands[k])) cands.splice(k, 1);
  cands.sort((p, q) => useful(q) - useful(p) || (useful(p) ? q.use - p.use : 0) || q.startGain - p.startGain || p.r - q.r);
  const out = already.slice();
  const used = new Set(already.flatMap(c => c.cells));
  let tested = 0;
  const toC = i => ({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
  for (const c of cands) {
    if (out.length >= n || tested > (C.CRACK_TEST_MAX || 200)) break;
    const ca = toC(c.a), cb = toC(c.b);
    if (out.some(o => [o.a, o.b].some(p => Math.min(Math.hypot(p.x - ca.x, p.y - ca.y), Math.hypot(p.x - cb.x, p.y - cb.y)) < C.CRACK_MIN_SPACING))) continue;
    if (c.cells.some(i => used.has(i))) continue;
    tested++;
    const dA = bfsAll(cave, c.a % w, (c.a / w) | 0);
    const detour = dA[c.b];
    const gain = detour - (c.t + 1);
    if (detour < 0 || gain < C.CRACK_MIN_SHORTCUT) continue;
    // 幅：直角の向きの隣の並びも同じ条件なら一緒にする（崩れた後の通り道が広くなる）
    let cells = c.cells.slice();
    const pdx = c.dy, pdy = c.dx;
    for (let wd = 1; wd < C.CRACK_WIDTH_MAX; wd++) {
      let added = false;
      for (const sgn of [1, -1]) {
        const L = line(c.x + pdx * sgn * wd, c.y + pdy * sgn * wd, c.dx, c.dy, c.t);
        if (L && !L.cells.some(nearClear) && !L.cells.some(i => used.has(i))) { cells = cells.concat(L.cells); added = true; break; }
      }
      if (!added) break;
    }
    cells.forEach(i => used.add(i));
    let sx = 0, sy = 0;
    for (const i of cells) { sx += i % w + 0.5; sy += ((i / w) | 0) + 0.5; }
    out.push({ cells, x: sx / cells.length, y: sy / cells.length, gain, use: c.use, a: ca, b: cb, dir: c.dx ? 'h' : 'v', thick: c.t, width: cells.length / c.t });
  }
  return out;
}

// ---------- 遺り鈴（恵みの鈴）の置き場所：危ない所（TUNING.md 14-1） ----------
// 1. 行き止まりのうち、入口→底門の最短の道から RELIC_DETOUR_MIN 以上離れたもの（遠い順の上位3つから1つ）
// 2. 無ければ、ミミナリの出現位置から RELIC_NEAR_SPAWN_R 以内
// 3. それも無ければ、最短の道からいちばん遠いセル
function findRelic(cave, frng, dS, gateI, creatureIs, clearFields, C) {
  const { w, h, grid } = cave;
  const dG = bfsAll(cave, gateI % w, (gateI / w) | 0);
  const L = dS[gateI];
  const path = [];
  for (let i = 0; i < w * h; i++) if (dS[i] >= 0 && dG[i] >= 0 && dS[i] + dG[i] === L) path.push(i);
  const dP = bfsMulti(cave, path);
  const cf = creatureIs.map(c => bfsAll(cave, c % w, (c / w) | 0));
  const cands = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (grid[i] !== WATER || dS[i] < C.RELIC_MIN_DIST) continue;
    if (!clearFields.every(f => f[i] < 0 || f[i] >= C.RELIC_CLEAR_R)) continue;
    cands.push(i);
  }
  if (!cands.length) return null;
  const openN = i => (grid[i - 1] !== ROCK) + (grid[i + 1] !== ROCK) + (grid[i - w] !== ROCK) + (grid[i + w] !== ROCK);
  const dead = cands.filter(i => openN(i) === 1 && dP[i] >= C.RELIC_DETOUR_MIN).sort((a, b) => dP[b] - dP[a]);
  if (dead.length) { const i = dead[Math.floor(frng() * Math.min(3, dead.length))]; return { i, kind: 'deadend', detour: dP[i] }; }
  const near = cands.filter(i => cf.some(f => f[i] >= 0 && f[i] <= C.RELIC_NEAR_SPAWN_R));
  if (near.length) { const i = near[Math.floor(frng() * near.length)]; return { i, kind: 'spawn', detour: dP[i] }; }
  cands.sort((a, b) => dP[b] - dP[a]);
  return { i: cands[0], kind: 'far', detour: dP[cands[0]] };
}

// 戻り値: { cave, ok, reason }。ok=false でも cave があれば「最後の案」として使える
function tryGenerate(rng, def, C, fseed = 0) {
  // 新しい仕掛け（割れ壁・遺り鈴・泣き貝）は別の乱数で決める（既存のシードの地形を変えないため）
  const frng = makeRng((fseed ^ 0xA5C3E1) >>> 0);
  const w = def.w, h = def.h;
  let grid = new Uint8Array(w * h);
  const B = C.CA_BORDER;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = x < B || y < B || x >= w - B || y >= h - B;
    grid[y * w + x] = edge || rng() < def.initRock ? ROCK : WATER;
  }
  for (let it = 0; it < def.steps; it++) {
    const ng = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x < B || y < B || x >= w - B || y >= h - B) { ng[i] = ROCK; continue; }
      const n = rockAround(grid, w, h, x, y, 1, false);
      ng[i] = grid[i] === ROCK ? (n >= C.CA_SURVIVE ? ROCK : WATER) : (n >= C.CA_BIRTH ? ROCK : WATER);
    }
    grid = ng;
  }
  const cave = { w, h, grid };

  // いちばん大きい連結領域だけ残す
  const seen = new Uint8Array(w * h);
  let best = null, bestN = 0;
  for (let i = 0; i < w * h; i++) {
    if (grid[i] === ROCK || seen[i]) continue;
    const d = bfsAll(cave, i % w, (i / w) | 0);
    let n = 0;
    for (let j = 0; j < w * h; j++) if (d[j] >= 0) { seen[j] = 1; n++; }
    if (n > bestN) { bestN = n; best = d; }
  }
  if (!best) return { ok: false, reason: 'empty' };
  for (let i = 0; i < w * h; i++) if (best[i] < 0) grid[i] = ROCK;
  const waterRatio = bestN / (w * h);

  // 入口：開けたセルのうち、左右どちらかの端寄り
  const open = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    if (grid[y * w + x] !== ROCK && rockAround(grid, w, h, x, y, 1, true) === 0) open.push(y * w + x);
  }
  if (open.length < 40) return { ok: false, reason: 'tooNarrow' };
  const side = rng() < 0.5;
  const sorted = open.slice().sort((a, b) => side ? (a % w) - (b % w) : (b % w) - (a % w));
  const startI = sorted[Math.floor(rng() * Math.min(25, sorted.length))];
  const sx = startI % w, sy = (startI / w) | 0;
  // 入口の周りを水にする（外周は残す）
  const R = C.START_CLEAR_R;
  for (let y = sy - R; y <= sy + R; y++) for (let x = sx - R; x <= sx + R; x++) {
    if (x >= B && y >= B && x < w - B && y < h - B && Math.hypot(x - sx, y - sy) <= R + 0.01) grid[y * w + x] = WATER;
  }
  const dist = bfsAll(cave, sx, sy);
  let maxD = 0;
  for (let i = 0; i < w * h; i++) if (dist[i] > maxD) maxD = dist[i];

  const usedFields = [];   // 置いた物からのBFS距離場（間隔の確認用）
  const farEnough = (i, minSep) => usedFields.every(f => f[i] < 0 || f[i] >= minSep);
  const pickFrom = (cands) => cands.length ? cands[Math.floor(rng() * cands.length)] : -1;
  const place = (i) => { usedFields.push(bfsAll(cave, i % w, (i / w) | 0)); };

  // 底門：入口からのBFS距離が 最大×GATE_DIST_RATIO 以上
  const gateI = pickFrom(open.filter(i => dist[i] >= maxD * C.GATE_DIST_RATIO));
  if (gateI < 0) return { ok: false, reason: 'noGate' };
  place(gateI);
  // 鳴り貝3つ：入口から SHELL_MIN_DIST 以上、互いに SHELL_MIN_SPACING 以上
  const shells = [];
  for (let k = 0; k < 3; k++) {
    const i = pickFrom(open.filter(j => dist[j] >= C.SHELL_MIN_DIST && farEnough(j, C.SHELL_MIN_SPACING) && !shells.includes(j)));
    if (i < 0) return { ok: false, reason: 'noShell' };
    shells.push(i); place(i);
  }
  // 気泡だまり：入口からも互いにも BUBBLE_MIN_SPACING 以上
  const bubbles = [];
  const bubbleFields = [dist];
  const okBub = j => bubbleFields.every(f => f[j] >= C.BUBBLE_MIN_SPACING) && usedFields.every(f => f[j] >= 3);
  const reach = def.bubbleReach || 0;
  let bubbleWorst = -1;
  if (!reach) {
    // 距離帯に散らす
    for (let k = 0; k < def.bubbles; k++) {
      const lo = maxD * (0.12 + 0.8 * k / def.bubbles), hi = maxD * (0.12 + 0.8 * (k + 1) / def.bubbles);
      let i = pickFrom(open.filter(j => dist[j] >= lo && dist[j] <= hi && okBub(j)));
      if (i < 0) i = pickFrom(open.filter(okBub));
      if (i >= 0) { bubbles.push(i); bubbleFields.push(bfsAll(cave, i % w, (i / w) | 0)); }
    }
  } else {
    // BUBBLE_REACH_MAX（TUNING 5章）：どこからでも「入口か気泡だまり」まで reach 以内にしたい。
    // いちばん遠い水のセル u を見つけ、u から reach×BUBBLE_REACH_PULL 以内で、まだ覆えていない側へいちばん寄ったセルに置く
    // （u そのものに置くより覆える範囲が広い。単純に遠い所へ置く方式では reach 35 を満たせる洞窟が1%だった）
    const near = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) near[i] = dist[i];
    const openN = i => (grid[i - 1] !== ROCK) + (grid[i + 1] !== ROCK) + (grid[i - w] !== ROCK) + (grid[i + w] !== ROCK);
    const worstCell = () => { let m = -1, u = -1; for (let j = 0; j < w * h; j++) if (near[j] > m) { m = near[j]; u = j; } return [m, u]; };
    const addBub = () => {
      const [, u] = worstCell();
      if (u < 0) return false;
      const dU = bfsAll(cave, u % w, (u / w) | 0);
      const lim = Math.floor(reach * C.BUBBLE_REACH_PULL);
      let v = -1, best = -1;
      for (let j = 0; j < w * h; j++) {
        if (dU[j] < 0 || dU[j] > lim || grid[j] !== WATER || openN(j) < 3 || !okBub(j)) continue;
        const sc = dU[j] * 1000 + near[j];
        if (sc > best) { best = sc; v = j; }
      }
      if (v < 0) return false;
      const f = bfsAll(cave, v % w, (v / w) | 0);
      bubbles.push(v); bubbleFields.push(f);
      for (let j = 0; j < w * h; j++) if (f[j] >= 0 && f[j] < near[j]) near[j] = f[j];
      return true;
    };
    for (let k = 0; k < def.bubbles; k++) if (!addBub()) break;
    // 深い層は def.bubbleMax（6）まで足せる（PMO 決定：気泡までの距離の上限を全層に）
    const bubMax = Math.max(C.BUBBLE_COUNT_MAX, def.bubbleMax || 0);
    while (worstCell()[0] > reach && bubbles.length < bubMax) if (!addBub()) break;
    bubbleWorst = worstCell()[0];
  }
  // 鳴り石（落ちているもの）
  const stones = [];
  for (let k = 0; k < def.stonePickups; k++) {
    const i = pickFrom(open.filter(j => dist[j] >= 8 && usedFields.every(f => f[j] >= 5) && bubbleFields.every(f => f[j] >= 3) && !stones.includes(j)));
    if (i >= 0) { stones.push(i); place(i); }
  }
  // ミミナリの出現位置
  const creatures = [];
  for (let k = 0; k < def.creatures; k++) {
    const i = pickFrom(open.filter(j => dist[j] >= C.CREATURE_SPAWN_MIN_DIST && !creatures.includes(j) && creatures.every(c => Math.hypot(c % w - j % w, ((c / w) | 0) - ((j / w) | 0)) >= 10)));
    if (i < 0) return { ok: false, reason: 'noCreature' };
    creatures.push(i);
  }
  // 遺り鈴（恵みの鈴）：危ない所に1つ。拾わなくても門は開く
  const FF = FLOOR_FEATURES[def.floorIdx] || {};
  const wantRelic = def.relic ?? FF.relic ?? 0;
  const wantCracks = def.cracks ?? FF.cracks ?? 0;
  const wantWeep = def.weeping ?? FF.weeping ?? 0;
  let relic = null;
  if (wantRelic > 0) {
    // 入口・鳴り貝・底門・気泡だまりから RELIC_CLEAR_R 以上（usedFields は 底門・貝・鳴り石、bubbleFields は 入口・気泡）
    relic = findRelic(cave, frng, dist, gateI, creatures, [...usedFields.slice(0, 4), ...bubbleFields], C);
    if (!relic) return { ok: false, reason: 'noRelic' };
  }
  // 吸音苔
  if (def.moss > 0) {
    const keep = [startI, gateI, ...shells, ...bubbles, ...(relic ? [relic.i] : [])];
    let made = 0;
    for (let tries = 0; made < def.moss && tries < def.moss * 20; tries++) {
      const c = open[Math.floor(rng() * open.length)];
      const cx = c % w, cy = (c / w) | 0;
      const r = def.mossR[0] + rng() * (def.mossR[1] - def.mossR[0]);
      const cells = [];
      for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        const i = y * w + x;
        if (grid[i] !== WATER) continue;
        if (Math.hypot(x - cx, y - cy) > r + rng() * 0.7) continue;
        if (keep.some(k => Math.hypot(k % w - x, ((k / w) | 0) - y) <= C.MOSS_KEEP_OUT)) continue;
        grid[i] = MOSS; cells.push(i);
      }
      // 苔が音の道をふさがないこと：入口から苔を通らずに底門・貝・気泡へ届くか。ふさいだら戻す
      if (cells.length && !soundReachesAll(cave, startI, keep)) { for (const i of cells) grid[i] = WATER; continue; }
      if (cells.length > 4) made++;
    }
  }

  // 割れ壁：苔まで置いた最後の地形で探す（苔は通れるので道のりは変わらない）
  const clearPts = [gateI, ...shells, ...bubbles, ...(relic ? [relic.i] : [])].map(i => ({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 }));
  const crackTargets = wantCracks > 0 ? [gateI, ...shells].map(i => ({ i, d: bfsAll(cave, i % w, (i / w) | 0) })) : [];
  // 1. 入口→底門／貝の道のりを CRACK_USE_MIN 以上縮めるものを1つ　2. 残りは近道の大きい順（どちらも TUNING の上限のまま）
  let cracks = wantCracks > 0 ? findCracks(cave, frng, 1, dist, clearPts, { ...C, CRACK_ONLY_USEFUL: true }, crackTargets) : [];
  cracks = findCracks(cave, frng, wantCracks, dist, clearPts, C, crackTargets, cracks);
  let crackPass = 1;
  if (wantCracks > 0 && !cracks.length) {
    crackPass = 2;
    cracks = findCracks(cave, frng, wantCracks, dist, clearPts, { ...C, CRACK_TEST_MAX: 1e9 }, crackTargets);
  }
  const crackMask = new Uint8Array(w * h);
  cracks.forEach((c, k) => c.cells.forEach(i => { crackMask[i] = k + 1; }));
  // 響き水晶（TUNING 15-3）：広い空間の端の、壁に接した水のセル。入口・底門から CRYSTAL_CLEAR_R 以上、互いに CRYSTAL_MIN_SPACING 以上（BFS）
  // 置けた数が足りなくても作り直さない（水晶は無くても遊べる）。quality.crystals に置けた数
  const crystals = [];
  const wantCrystals = def.crystals || 0;
  if (wantCrystals > 0) {
    const gateF = usedFields[0];
    const taken = new Set([startI, gateI, ...shells, ...bubbles, ...stones, ...creatures, ...(relic ? [relic.i] : [])]);
    const cands = [];
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      if (grid[i] !== WATER || taken.has(i) || crackMask[i]) continue;
      if (dist[i] < C.CRYSTAL_CLEAR_R || gateF[i] < C.CRYSTAL_CLEAR_R) continue;
      if (rockAround(grid, w, h, x, y, 1, true) === 0) continue;   // 壁に接している
      let wn = 0, n = 0;
      for (let yy = -3; yy <= 3; yy++) for (let xx = -3; xx <= 3; xx++) { if (xx * xx + yy * yy > 9) continue; n++; if (grid[(y + yy) * w + x + xx] !== ROCK) wn++; }
      if (wn / n >= C.CRYSTAL_OPEN_RATIO) cands.push(i);
    }
    const cfs = [];
    for (let k = 0; k < wantCrystals && cands.length; k++) {
      const ok = cands.filter(j => cfs.every(f => f[j] < 0 || f[j] >= C.CRYSTAL_MIN_SPACING));
      if (!ok.length) break;
      const i = ok[Math.floor(frng() * ok.length)];
      crystals.push(i); cfs.push(bfsAll(cave, i % w, (i / w) | 0));
    }
  }
  // 泣き貝：3つのうち1つ
  const weepShell = wantWeep > 0 ? Math.floor(frng() * shells.length) : -1;

  const toC = i => ({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
  const deadEnds = countDeadEnds(cave);
  const result = {
    w, h, grid,
    start: toC(startI), gate: toC(gateI),
    shells: shells.map(toC), bubbles: bubbles.map(toC), stones: stones.map(toC),
    creatures: creatures.map(toC),
    crystals: crystals.map(toC),
    cracks, crackMask, relic: relic ? { ...toC(relic.i), kind: relic.kind } : null, weepShell,
    maxDist: maxD,
    quality: { gateDist: dist[gateI], waterRatio: +waterRatio.toFixed(3), deadEnds, shellDists: shells.map(i => dist[i]),
      cracks: cracks.length, crackPass, crackGains: cracks.map(c => c.gain), crackUse: cracks.map(c => c.use), relicDist: relic ? dist[relic.i] : -1, relicKind: relic ? relic.kind : '', relicDetour: relic ? relic.detour : -1, bubbleWorst, crystals: crystals.length },
  };
  // 評価
  let reason = '';
  if (waterRatio < C.CAVE_MIN_WATER) reason = 'water';
  else if (dist[gateI] < C.GATE_MIN_PATH) reason = 'gatePath';
  else if (deadEnds > C.DEADEND_MAX) reason = 'deadEnds';
  else if (wantCracks > 0 && !cracks.length) reason = 'noCrack';
  else if (reach && bubbleWorst > reach) reason = 'bubbleReach';
  else if (!cracksOptional(cave, startI, cracks, [gateI, ...shells, ...bubbles, ...(relic ? [relic.i] : [])])) reason = 'crackNeeded';
  return { ok: !reason, reason, cave: result };
}

// def: { w, h, initRock, steps, moss, mossR:[lo,hi], bubbles, stonePickups, creatures,
//        cracks?, relic?, weeping?（無ければ floorIdx から FLOOR_FEATURES を使う）, floorIdx? }
// 戻り値に cracks:[{cells,x,y,gain,a,b,dir}]（グリッド上は岩のまま）、relic:{x,y,kind}|null、weepShell（貝の番号 / -1）
export function generateCave(seed, def, tuning = CAVE_TUNING) {
  let lastUsable = null;
  const log = [];
  // 評価つきで GEN_RETRY_MAX 回まで作り直す。超えたら最後に置けた案を使う
  // （配置そのものに失敗した案は使えないので、置ける案が出るまでは続ける）
  for (let attempt = 0; attempt < 60; attempt++) {
    const s = (seed + attempt * 7919) >>> 0;
    const rng = makeRng(s);
    const r = tryGenerate(rng, def, { ...CAVE_TUNING, ...tuning }, s);
    log.push(r.reason || 'ok');
    if (r.cave) lastUsable = r.cave;
    if (r.ok) { r.cave.seed = seed; r.cave.attempts = attempt + 1; r.cave.genLog = log; return r.cave; }
    // def.genRetry：深い層（広く、評価の条件が多い）は作り直しの回数を増やす（floors.js で 16）
    if (attempt + 1 >= Math.max(tuning.GEN_RETRY_MAX, def.genRetry || 0) && lastUsable) break;
  }
  if (lastUsable) { lastUsable.seed = seed; lastUsable.attempts = log.length; lastUsable.genLog = log; lastUsable.fallback = true; }
  return lastUsable;
}

// ---------- 凪の間（TUNING 15-7）：小さな休憩所 ----------
// REST_W×REST_H の楕円の広間（縁を少し揺らす）。左に入口、右に底門（さらに潜る）、上に浮上の口、
// 真ん中の上に古い灯籠、下に気泡だまり1つ。ミミナリ・鳴り貝・割れ壁・水晶は無い。generateCave と同じ形で返す
export const REST_W = 36, REST_H = 28;
export function generateRestCave(seed, w = REST_W, h = REST_H) {
  const rng = makeRng((seed ^ 0x4e41) >>> 0);
  const grid = new Uint8Array(w * h).fill(ROCK);
  const cx = w / 2, cy = h / 2 + 1, rx = w / 2 - 3, ry = h / 2 - 4;
  const ph = rng() * 6.28, ph2 = rng() * 6.28;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
    const a = Math.atan2(dy, dx);
    const edge = 1 - 0.09 * Math.sin(a * 5 + ph) - 0.06 * Math.sin(a * 9 + ph2);
    if (dx * dx + dy * dy < edge * edge) grid[y * w + x] = WATER;
  }
  // 岩の柱を2つ（ただの丸い部屋にしない。真ん中の道はふさがない）
  for (const [px, py] of [[cx - 7, cy + 3], [cx + 6, cy - 3]]) {
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (Math.abs(x) + Math.abs(y) < 2) grid[Math.floor(py + y) * w + Math.floor(px + x)] = ROCK;
  }
  // 浮上の口：上へ細い縦穴を掘る（天井の光へ抜ける）
  const sx = Math.floor(cx);
  for (let y = 2; y < cy; y++) for (let x = sx - 1; x <= sx + 1; x++) grid[y * w + x] = WATER;
  const carve = (x, y, r) => { for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) { const i = (y + yy) * w + x + xx; if (x + xx > 0 && y + yy > 0 && x + xx < w - 1 && y + yy < h - 1) grid[i] = WATER; } };
  const start = { x: 5.5, y: Math.floor(cy) + 0.5 }, gate = { x: w - 5.5, y: Math.floor(cy) + 0.5 };
  const surface = { x: sx + 0.5, y: 3.5 }, lamp = { x: sx + 0.5, y: Math.floor(cy) - 4 + 0.5 }, bubble = { x: sx + 0.5, y: Math.floor(cy) + 6 + 0.5 };
  for (const o of [start, gate, lamp, bubble]) carve(Math.floor(o.x), Math.floor(o.y), 1);
  // 入口から届かない水は岩に戻す
  const cave0 = { w, h, grid };
  const d = bfsAll(cave0, Math.floor(start.x), Math.floor(start.y));
  for (let i = 0; i < w * h; i++) if (grid[i] !== ROCK && d[i] < 0) grid[i] = ROCK;
  const toW = o => ({ x: o.x, y: o.y });
  return {
    w, h, grid, seed, attempts: 1, genLog: ['rest'], rest: true,
    start: toW(start), gate: toW(gate), surface, lamp,
    shells: [], bubbles: [toW(bubble)], stones: [], creatures: [], crystals: [],
    cracks: [], crackMask: null, relic: null, weepShell: -1,
    quality: { gateDist: d[Math.floor(gate.y) * w + Math.floor(gate.x)], waterRatio: 0, deadEnds: 0, shellDists: [], cracks: 0, crystals: 0 },
  };
}

// ---------- 大鐘の間（第二十層。design8 1-1） ----------
// generateCave で作った洞窟に、入口から通路で 30〜40 セルの所へ丸い広間（半径 BELL_ROOM_R）を掘って大鐘を置く。
// 底門は鐘から通路でいちばん遠いセル（BELL_GATE_MIN 以上。足りなければ作り直す）。鳴り貝は無い（鍵は鐘）。
// 気泡：入口〜鐘の道に1つ、鐘〜底門の道に3つ。吸音苔：鐘〜底門の道に BELL_MOSS か所。
// ミミナリ6：入口〜鐘の側に起きている2体（awake）、鐘〜底門の側に眠る4体。戻り値は generateCave と同じ形 ＋ bell:{x,y}、sleepers:[番号]
export const BELL = { ROOM_R: 6, DIST: [30, 40], GATE_MIN: 70, MOSS: 4, AWAKE: 2, SLEEP: 4 };
export function generateBellCave(seed, def) {
  const base = { ...def, moss: 0, cracks: 0, relic: 0, weeping: 0, crystals: 0, creatures: 0 };
  let last = null;
  for (let a = 0; a < 16; a++) {
    const cv = generateCave((seed + a * 104729) >>> 0, base);
    if (!cv) continue;
    const { w, h, grid } = cv;
    const rng = makeRng((seed ^ 0xbe11 ^ Math.imul(a + 1, 0x9E3779B1)) >>> 0);
    const ci = o => Math.floor(o.y) * w + Math.floor(o.x);
    const xy = i => ({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
    const R = BELL.ROOM_R;
    let dS = bfsAll(cv, Math.floor(cv.start.x), Math.floor(cv.start.y));
    const cand = [];
    for (let i = 0; i < w * h; i++) {
      const x = i % w, y = (i / w) | 0;
      if (dS[i] >= BELL.DIST[0] && dS[i] <= BELL.DIST[1] && x >= R + 2 && y >= R + 2 && x < w - R - 2 && y < h - R - 2) cand.push(i);
    }
    if (!cand.length) continue;
    const bi = cand[Math.floor(rng() * cand.length)];
    const bx = bi % w, by = (bi / w) | 0;
    // 丸い広間（縁は岩のまま残す）
    for (let yy = -R; yy <= R; yy++) for (let xx = -R; xx <= R; xx++) {
      if (xx * xx + yy * yy > R * R + 1) continue;
      const x = bx + xx, y = by + yy;
      if (x > 1 && y > 1 && x < w - 2 && y < h - 2) grid[y * w + x] = WATER;
    }
    dS = bfsAll(cv, Math.floor(cv.start.x), Math.floor(cv.start.y));
    const dB = bfsAll(cv, bx, by);
    // 底門：鐘から通路でいちばん遠い所（入口よりも鐘から遠い側）
    let gi = -1, gd = -1;
    for (let i = 0; i < w * h; i++) {
      if (grid[i] !== WATER || dB[i] < 0) continue;
      const x = i % w, y = (i / w) | 0;
      if (x < 3 || y < 3 || x >= w - 3 || y >= h - 3) continue;
      if (dB[i] > gd && dS[i] >= dB[i]) { gd = dB[i]; gi = i; }
    }
    const gate = gi >= 0 ? xy(gi) : cv.gate;
    const dG = bfsAll(cv, Math.floor(gate.x), Math.floor(gate.y));
    // 道の上のセル：入口→鐘 / 鐘→底門 の最短路
    const onPath = (dA, dZ, total, i) => dA[i] >= 0 && dZ[i] >= 0 && dA[i] + dZ[i] <= total + 1;
    const pathAt = (dA, dZ, total, frac) => {
      const want = Math.round(total * frac);
      let best = -1, bd = 1e9;
      for (let i = 0; i < w * h; i++) {
        if (grid[i] !== WATER || !onPath(dA, dZ, total, i)) continue;
        const d = Math.abs(dA[i] - want);
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    };
    const sb = dS[bi], bg = dB[gi >= 0 ? gi : ci(gate)];
    const bubbles = [pathAt(dS, dB, sb, 0.5), pathAt(dB, dG, bg, 0.3), pathAt(dB, dG, bg, 0.55), pathAt(dB, dG, bg, 0.8)].filter(i => i >= 0);
    // 苔：鐘〜底門の道に（気泡と底門には重ねない）。半径1の小さな島
    const taken = new Set([...bubbles, gi, bi]);
    for (let k = 0; k < BELL.MOSS; k++) {
      const c = pathAt(dB, dG, bg, 0.18 + 0.2 * k);
      if (c < 0) continue;
      const cx = c % w, cy = (c / w) | 0;
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) {
        const j = (cy + yy) * w + cx + xx;
        if (grid[j] === WATER && !taken.has(j)) grid[j] = MOSS;
      }
    }
    // 鳴り石：鐘〜底門の道から少し外れた所に3つ
    const open = [];
    for (let i = 0; i < w * h; i++) if (grid[i] === WATER && dB[i] > R + 2 && !taken.has(i)) open.push(i);
    const pick = (list, n, ok) => {
      const out = [];
      for (let t = 0; t < 400 && out.length < n && list.length; t++) {
        const i = list[Math.floor(rng() * list.length)];
        if (ok(i, out)) out.push(i);
      }
      return out;
    };
    const far = (i, out, r) => out.every(j => Math.hypot(j % w - i % w, ((j / w) | 0) - ((i / w) | 0)) >= r);
    const stones = pick(open, def.stonePickups || 3, (i, out) => dS[i] > 12 && far(i, out, 8));
    // ミミナリ：起きている2体は入口〜鐘の側（入口から12以上）、眠る4体は鐘〜底門の側（鐘からも底門からも10以上）
    const awake = pick(open, BELL.AWAKE, (i, out) => dS[i] >= 14 && dB[i] < dG[i] && dB[i] > R + 4 && far(i, out, 10));
    const sleep = pick(open, BELL.SLEEP, (i, out) => dB[i] >= 14 && dG[i] >= 10 && dS[i] > dB[i] && far(i, [...awake, ...out], 10));
    const res = { ...cv, grid, gate, bell: { x: bx + 0.5, y: by + 0.5 },
      shells: [], bubbles: bubbles.map(xy), stones: stones.map(xy), creatures: [...awake, ...sleep].map(xy),
      sleepers: sleep.map((_, k) => awake.length + k), cracks: [], crackMask: null, relic: null, weepShell: -1, crystals: [],
      quality: { ...cv.quality, gateDist: dS[gi], bellDist: sb, bellToGate: bg } };
    last = res;
    if (bg >= BELL.GATE_MIN && awake.length === BELL.AWAKE && sleep.length === BELL.SLEEP && bubbles.length === 4) { res.attempts = a + 1; return res; }
  }
  if (last) last.fallback = true;
  return last;
}
