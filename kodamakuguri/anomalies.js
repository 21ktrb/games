// anomalies.js — 異変（いへん）第1便 7種（TUNING.md 15-6）。柏木担当
// 副作用なし。main.js・tools から import できる。main.js へのつなぎは堅田。
//
// 関数の形（堅田とそろえた形）
//   pickAnomaly(depth, band, seed, prevId) → id | null
//       band：層帯の key（'asase'/'hibiki'/'shinen'/'mumyo'）か BANDS の要素。seed：その層の seed（数）
//       prevId：前の層の異変の id。同じ異変は2層続けない
//   applyAnomaly(def, id) → def の写し
//       直接書き換える：echoLife・creatures・bubbles（＋bubbleReach）・breathMult・chaseSpeed
//       倍率などで表す（無ければ 1／0 として扱う）：
//         def.pingRadiusMult    … PING_RADIUS_MAX にかける（見える範囲も聞かれる範囲も）
//         def.ambientMult       … AMBIENT_RADIUS にかける
//         def.swimSpeedMult     … SWIM_MAX_SPEED にかける
//         def.creatureSpeedMult … ミミナリの WANDER_SPEED・LOST_SPEED にかける（chaseSpeed は def で直接下げてあるので掛けない）
//         def.stoneGift         … 鳴り石の拾い物を何個増やすか（落石 +2）
//         def.scoreMult         … この層で得た点にかける（群れ ×1.2）
//         def.anomaly           … 異変の id（なければ null）
//       第2便（無い層では main.js が ?? 0/1/false で読む。写しに必ずは持たせない）：
//         slumber   … def.slumber=true, def.slumberWake=0.5, def.memoryMult=1.5
//         afterglow … def.afterglowLen=0.5, def.quietMult=0.5（光る壁は afterglowCells(cave, def.afterglowLen)）
//         hunger    … def.utsuro=+1, def.utsuroSpeedMult=1.2
//       updateAnomaly は第2便の3つでは何もしない（眠り・起床・光る道・ウツロは main.js）
//   ANOMALIES[id] = { name, line, from, ready }   line＝層の入りの詩の下に出す1行
//   updateAnomaly(F, dt, { ping(x, y, str, kind), rng, now })
//       毎フレーム（intro/ending/finale/dying 中は呼ばない）。異変の id は F.anomaly → F.def.anomaly の順に読む。
//       状態は F.anomState に置く（層が変われば F ごと作り直されるので消える）。
//       ping の kind：
//         'stonefall' … 石の落ちる音（強さ0.45）。BFS で聞こえるが **光線は出さない**。静けさ・気づかれずには数えない（鳴り石と同じ扱い）
//         'shellsong' … 拾っていない貝が自分で鳴る（強さ0.25）。貝の位置を光らせる（ここで shell.flashAt = now も入れる）。
//                       ミミナリにも聞こえる。静けさ・気づかれずには数えない

export const ANOMALY_BONUS = 250;   // 異変のある層を底門で抜けたときの点（15-6）

// 15-6 の定数（定数名は TUNING のまま）
export const ANOM = {
  ANOM_LOWTIDE_BREATH: 1.3, ANOM_LOWTIDE_BUBBLES: -2,
  ANOM_SWARM_ADD: 1, ANOM_SWARM_SCORE: 1.2,
  ANOM_DRY_ECHO: 0.6, ANOM_DRY_RADIUS: 1.15,
  ANOM_MURK_RADIUS: 0.75, ANOM_MURK_AMBIENT: 0.8,
  ANOM_HEAVY_SPEED: 0.85,
  ANOM_STONEFALL_INTERVAL: [12, 20], ANOM_STONEFALL_STRENGTH: 0.45, ANOM_STONEFALL_GIFT: 2, ANOM_STONEFALL_MIN_DIST: 10,
  ANOM_SHELLSONG_INTERVAL: 8, ANOM_SHELLSONG_STRENGTH: 0.25,
  MUMYO_CREATURE_MAX: 6,
  // 第2便（15-6）
  ANOM_SLUMBER_WAKE: 0.5, ANOM_SLUMBER_MEMORY: 1.5,
  ANOM_AFTERGLOW_LEN: 0.5, ANOM_AFTERGLOW_QUIET: 0.5,
  ANOM_HUNGER_ADD: 1, ANOM_HUNGER_SPEED: 1.2,
};

// 異変の札。line は DESIGN 7-7 の告知の一行（堅田が差し替え）。ready=false は第2便で、まだ選ばれない
export const ANOMALIES = {
  lowtide: { name: '引き潮', from: 4, ready: true, line: '潮が引いている。息が長く続く。' },
  swarm: { name: '群れ', from: 4, ready: true, line: '聞く者が、いつもより多い。' },
  dryecho: { name: '枯れ響き', from: 4, ready: true, line: '音が、すぐに痩せる。そのかわり遠くへ届く。' },
  murk: { name: '濁り', from: 4, ready: true, line: '水が濁っている。声が遠くへ届かない。' },
  heavy: { name: '重い水', from: 4, ready: true, line: '水が重い。誰の動きも鈍い。' },
  stonefall: { name: '落石', from: 4, ready: true, line: '上から、石が落ちてくる。' },
  shellsong: { name: '貝の歌', from: 4, ready: true, line: '貝が、自分から歌っている。' },
  // 第2便（まだ選ばれない）
  slumber: { name: '眠り', from: 7, ready: true, line: '聞く者たちが眠っている。一人起こせば、皆が起きる。' },
  afterglow: { name: '先人の灯', from: 7, ready: true, line: '誰かの光が、まだ残っている。' },
  hunger: { name: '飢え', from: 10, ready: true, line: '光を喰うものが、飢えている。' },
};
export const ANOMALY_IDS = Object.keys(ANOMALIES);

// 層帯ごとの出る確率（15-1）。無明は15層から 0.85
const CHANCE = { asase: 0, hibiki: 0.35, shinen: 0.5, mumyo: 0.7 };
export function anomalyChance(depth, band) {
  const key = typeof band === 'string' ? band : (band && band.key) || bandKeyOf(depth);
  if (depth < 4) return 0;
  if (key === 'mumyo' && depth >= 15) return 0.85;
  return CHANCE[key] ?? 0;
}
function bandKeyOf(n) { return n <= 3 ? 'asase' : n <= 6 ? 'hibiki' : n <= 9 ? 'shinen' : 'mumyo'; }

// 32bit の混ぜ合わせ（murmur3 の fmix32）。近い seed どうしでも結果がばらけるように、乱数の種を作る前に必ず通す
function fmix32(h) {
  h >>>= 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
function rngOf(seed) {
  let a = fmix32(seed ^ 0xa5a5f00d);
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 層の異変を1つ選ぶ（id か null）。同じ seed・depth なら毎回同じ。includeAll=true で第2便も候補に（試験用）
export function pickAnomaly(depth, band, seed, prevId = null, includeAll = false) {
  const rng = rngOf(fmix32(fmix32(seed >>> 0) ^ Math.imul(depth + 1, 0x9E3779B1)));
  rng(); rng();   // 最初の数回は捨てる（種が近いと最初の値が似るため）
  if (rng() >= anomalyChance(depth, band)) return null;
  const pool = ANOMALY_IDS.filter(id => (ANOMALIES[id].ready || includeAll) && depth >= ANOMALIES[id].from && id !== prevId);
  if (!pool.length) return null;
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

// def に異変をかけた写しを返す。id が null/不明なら倍率 1 の写し（anomaly:null）
// 割れ壁・泣き貝・水晶・苔の数は変えない（15-6：生成の評価を壊さない）
export function applyAnomaly(def, id) {
  const d = { ...def, anomaly: ANOMALIES[id] ? id : null,
    pingRadiusMult: def.pingRadiusMult ?? 1, ambientMult: def.ambientMult ?? 1, swimSpeedMult: def.swimSpeedMult ?? 1,
    creatureSpeedMult: def.creatureSpeedMult ?? 1, stoneGift: def.stoneGift ?? 0, scoreMult: def.scoreMult ?? 1 };
  switch (d.anomaly) {
    case 'lowtide':
      d.breathMult = (def.breathMult ?? 1) * ANOM.ANOM_LOWTIDE_BREATH;
      d.bubbles = Math.max(2, (def.bubbles ?? 4) + ANOM.ANOM_LOWTIDE_BUBBLES);   // 最低2つ（PMO 決定）
      // bubbleReach がある層では、そのままだと cave.js が気泡を足し戻してしまう。息が ×1.3 なので届く距離も ×1.3 に
      if (def.bubbleReach) d.bubbleReach = Math.min(60, Math.round(def.bubbleReach * ANOM.ANOM_LOWTIDE_BREATH));   // 最大60（PMO 決定）
      break;
    case 'swarm':
      d.creatures = Math.min((def.creatures ?? 0) + ANOM.ANOM_SWARM_ADD, ANOM.MUMYO_CREATURE_MAX + 1);
      d.scoreMult *= ANOM.ANOM_SWARM_SCORE;
      break;
    case 'dryecho':
      d.echoLife = (def.echoLife ?? 5) * ANOM.ANOM_DRY_ECHO;
      d.pingRadiusMult *= ANOM.ANOM_DRY_RADIUS;
      break;
    case 'murk':
      d.pingRadiusMult *= ANOM.ANOM_MURK_RADIUS;
      d.ambientMult *= ANOM.ANOM_MURK_AMBIENT;
      break;
    case 'heavy':
      d.swimSpeedMult *= ANOM.ANOM_HEAVY_SPEED;
      d.chaseSpeed = (def.chaseSpeed ?? 0) * ANOM.ANOM_HEAVY_SPEED;   // 追跡は直接
      d.creatureSpeedMult *= ANOM.ANOM_HEAVY_SPEED;                    // 徘徊・見失いは倍率で
      break;
    case 'stonefall':
      d.stoneGift += ANOM.ANOM_STONEFALL_GIFT;
      break;
    // shellsong：数値は変えない（updateAnomaly だけ）
    // 第2便：値だけ書く（堅田の口の案どおり）。眠り・起床・光る道・ウツロの動きは main.js。無い層では main.js が ?? 0/1/false で読む
    case 'slumber':
      d.slumber = true;
      d.slumberWake = ANOM.ANOM_SLUMBER_WAKE;      // この強さ以上の音が誰か1体に聞こえたら全員が起きる
      d.memoryMult = (def.memoryMult ?? 1) * ANOM.ANOM_SLUMBER_MEMORY;   // 記憶時間 ×1.5
      break;
    case 'afterglow':
      d.afterglowLen = ANOM.ANOM_AFTERGLOW_LEN;     // 入口→底門の最短路の前半（長さ×0.5）。壁のセルは afterglowCells(cave, len)
      d.quietMult = (def.quietMult ?? 1) * ANOM.ANOM_AFTERGLOW_QUIET;   // 静けさボーナス ×0.5
      break;
    case 'hunger':
      d.utsuro = (def.utsuro ?? 0) + ANOM.ANOM_HUNGER_ADD;   // 上限 MUMYO_UTSURO_MAX を1超えてよい（群れと同じ扱いの想定）
      d.utsuroSpeedMult = (def.utsuroSpeedMult ?? 1) * ANOM.ANOM_HUNGER_SPEED;
      break;
  }
  return d;
}

// 毎フレーム。音を起こす異変（落石・貝の歌）だけが何かをする
export function updateAnomaly(F, dt, { ping, rng = Math.random, now = 0 } = {}) {
  if (!F || !(dt > 0) || typeof ping !== 'function') return;
  const id = F.anomaly ?? (F.def && F.def.anomaly);
  if (id !== 'stonefall' && id !== 'shellsong') return;
  let st = F.anomState;
  if (!st || st.id !== id) {
    st = F.anomState = { id, t: id === 'stonefall' ? nextStonefall(rng) : ANOM.ANOM_SHELLSONG_INTERVAL * (0.5 + 0.5 * rng()) };
  }
  st.t -= dt;
  if (st.t > 0) return;
  if (id === 'stonefall') {
    st.t = Math.max(0.01, st.t + nextStonefall(rng));
    const c = randomWaterCell(F.cave, F.p, ANOM.ANOM_STONEFALL_MIN_DIST, rng);
    if (c) ping(c.x, c.y, ANOM.ANOM_STONEFALL_STRENGTH, 'stonefall');
  } else {
    st.t = Math.max(0.01, st.t + ANOM.ANOM_SHELLSONG_INTERVAL);
    const left = (F.shells || []).filter(s => !s.got);
    if (!left.length) return;
    // 1回に1つだけ鳴る（いっせいだと位置が一度に分かりすぎる）
    const s = left[Math.floor(rng() * left.length) % left.length];
    s.flashAt = now;
    ping(s.x, s.y, ANOM.ANOM_SHELLSONG_STRENGTH, 'shellsong');
  }
}

function nextStonefall(rng) { const [lo, hi] = ANOM.ANOM_STONEFALL_INTERVAL; return lo + (hi - lo) * rng(); }

// コダマから直線で minDist セル以上離れた水のセル（苔・岩は除く）を1つ。40回試して無ければ null
function randomWaterCell(cave, p, minDist, rng) {
  if (!cave || !cave.grid) return null;
  const { w, h, grid } = cave;
  for (let k = 0; k < 40; k++) {
    const x = 1 + Math.floor(rng() * (w - 2)), y = 1 + Math.floor(rng() * (h - 2));
    if (grid[y * w + x] !== 0) continue;
    if (p && Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) < minDist) continue;
    return { x: x + 0.5, y: y + 0.5 };
  }
  return null;
}

// 異変「先人の灯」：入口→底門の最短路（4近傍 BFS。岩・割れ壁は通らない）の前半 len 割に沿った壁（岩）のセル番号の配列。
// cave は読むだけ。最短路が複数あるときは毎回同じ道（右・左・下・上の順）。底門へ届かなければ []
// 返すのは道のセルから r マス以内（正方形）にある岩のセル（光線が当たる壁と同じ番号。main.js が残響の最後の段階 SINK→SINK_END で描く）
// r の既定 2：r=1 だと広間を横切るところで道の約36%に壁が付かず途切れる（r=2 で約14%、r=3 で約4%。8層×40シードで測定）
export function afterglowCells(cave, len = ANOM.ANOM_AFTERGLOW_LEN, r = 2) {
  const path = afterglowPath(cave, len);
  if (!path.length) return [];
  const { w, h, grid } = cave, seen = new Uint8Array(w * h), out = [];
  for (const i of path) {
    const x = i % w, y = (i / w) | 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (grid[j] === 1 && !seen[j]) { seen[j] = 1; out.push(j); }
    }
  }
  return out;
}

// 最短路の前半の水のセル番号（入口から順）。確認用にも出す
export function afterglowPath(cave, len = ANOM.ANOM_AFTERGLOW_LEN) {
  if (!cave || !cave.grid || !cave.start || !cave.gate) return [];
  const { w, h, grid } = cave;
  const si = Math.floor(cave.start.y) * w + Math.floor(cave.start.x), gi = Math.floor(cave.gate.y) * w + Math.floor(cave.gate.x);
  if (grid[gi] === 1 || grid[si] === 1) return [];
  const dist = new Int32Array(w * h).fill(-1), q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  dist[gi] = 0; q[qt++] = gi;
  while (qh < qt) {   // 底門からの距離（cave.js の bfsAll と同じ決まり：ROCK=1 以外は通れる）
    const i = q[qh++], x = i % w, y = (i / w) | 0, d = dist[i] + 1;
    if (x < w - 1 && grid[i + 1] !== 1 && dist[i + 1] < 0) { dist[i + 1] = d; q[qt++] = i + 1; }
    if (x > 0 && grid[i - 1] !== 1 && dist[i - 1] < 0) { dist[i - 1] = d; q[qt++] = i - 1; }
    if (y < h - 1 && grid[i + w] !== 1 && dist[i + w] < 0) { dist[i + w] = d; q[qt++] = i + w; }
    if (y > 0 && grid[i - w] !== 1 && dist[i - w] < 0) { dist[i - w] = d; q[qt++] = i - w; }
  }
  const L = dist[si];
  if (L < 0) return [];
  const want = Math.max(1, Math.ceil((L + 1) * Math.max(0, Math.min(1, len))));
  const path = [si];
  let i = si;
  while (path.length < want && dist[i] > 0) {
    const x = i % w, y = (i / w) | 0;
    const nb = [x < w - 1 ? i + 1 : -1, x > 0 ? i - 1 : -1, y < h - 1 ? i + w : -1, y > 0 ? i - w : -1];
    const n = nb.find(j => j >= 0 && dist[j] === dist[i] - 1);
    if (n === undefined) break;
    path.push(i = n);
  }
  return path;
}
