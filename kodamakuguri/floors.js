// floors.js — 層帯（BANDS）と「深さ n の層の定義」floorDef（堅田担当。TUNING.md 15-1・15-2）
// 副作用なし。main.js・tools から import できる。
// 第1〜3層は main.js の FLOORS（今の値）をそのまま使う。第4層から下はこの表と式から作る。
// 響き水晶（crystals）は cave.js が置き、main.js が鳴らす。ウツロ（utsuro）は第2便（値の口だけ）。
import { makeRng } from './cave.js';

// 15-2 無明の式の定数
export const MUMYO_START = 10, MUMYO_CREATURE_STEP = 3, MUMYO_CREATURE_MAX = 6, MUMYO_CHASE_STEP = 0.04, CHASE_SPEED_CAP = 4.0;
export const MUMYO_ECHO_STEP = 0.08, MUMYO_ECHO_MIN = 2.6, MUMYO_BREATH_STEP = 0.01, MUMYO_BREATH_MIN = 0.8, MUMYO_UTSURO_STEP = 5, MUMYO_UTSURO_MAX = 3;

// 15-1 層帯の表。wall・particle・edge は描画の色の組み（main.js は F.def から読む）。
// 浅瀬帯の色は第1層の色（第1〜3層は FLOORS の層ごとの色が優先）。深い層帯の色は PMO 連絡の色を壁に。粒・縁は DESIGN 7-1 の値（白石、art4）
// ambientMult：AMBIENT_RADIUS にかける（15-2。深淵 0.85・無明 0.8）。bgm：snd.biome(bgm, depth0) に渡す名前
// anomalyChance：異変の出る確率（無明は15層から anomalyChanceDeep）
export const BANDS = [
  { id: 'asase', name: '浅瀬帯', from: 1, to: 3, wall: '#7fe8ff', particle: '#9ff5d0', edge: '#071a1f', ambientMult: 1, bgm: 'shallows', anomalyChance: 0,
    poems: [] },
  { id: 'hibiki', name: '響き堂', from: 4, to: 6, wall: '#9a7bff', particle: '#7f6fd0', edge: '#0d0a1f', ambientMult: 1, bgm: 'hall', anomalyChance: 0.35,
    places: ['入口', '回廊', '奥殿'], poems: ['石が、声を返す。', '声が、声を呼ぶ。', 'ここで、誰かが歌っていた。'] },
  { id: 'shinen', name: '深淵', from: 7, to: 9, wall: '#c04a7a', particle: '#7a3a6a', edge: '#14060f', ambientMult: 0.85, bgm: 'abyss', anomalyChance: 0.5,
    places: ['縁', '底なし', '沈黙'], poems: ['光を、喰うものがいる。', '下は、もう見えない。', '眠りを、起こさないように。'] },
  { id: 'mumyo', name: '無明', from: MUMYO_START, to: Infinity, wall: '#aab0c4', particle: '#5a5f70', edge: '#030305', ambientMult: 0.8, bgm: 'void', anomalyChance: 0.7, anomalyChanceDeep: 0.85, deepFrom: 15,
    poems: ['ここに、名前はない。', '誰の声も、届かない。', 'まだ、下がある。', '鐘の音が、近い。', '暗さに、慣れてはいけない。', '来た道は、もう光らない。'] },
];
export const bandById = id => BANDS.find(b => b.id === id) || BANDS[0];
export function bandOf(n) { for (const b of BANDS) if (n >= b.from && n <= b.to) return b; return BANDS[0]; }

// 15-2 層4〜9の表（name は層帯の名前、place は 4-3 の層名の後ろ半分）
const DEEP = {
  4: { hint: '水晶は、遠くを照らし、遠くを呼ぶ。', hintTouch: '水晶は、遠くを照らし、遠くを呼ぶ。', w: 84, h: 64, initRock: 0.46, creatures: 2, chaseSpeed: 3.2, echoLife: 4.5, breathMult: 1.0, bubbles: 4, moss: 2, cracks: 2, weeping: 0, crystals: 3, utsuro: 0 },
  5: { hint: '水晶は、水晶を鳴らす。', hintTouch: '水晶は、水晶を鳴らす。', w: 88, h: 66, initRock: 0.47, creatures: 2, chaseSpeed: 3.3, echoLife: 4.3, breathMult: 1.0, bubbles: 4, moss: 3, cracks: 2, weeping: 1, crystals: 4, utsuro: 0 },
  6: { w: 88, h: 66, initRock: 0.47, creatures: 3, chaseSpeed: 3.4, echoLife: 4.2, breathMult: 1.0, bubbles: 4, moss: 3, cracks: 3, weeping: 1, crystals: 5, utsuro: 0 },
  7: { hint: '残響が欠けたら、そこに何かいる。', hintTouch: '残響が欠けたら、そこに何かいる。', w: 92, h: 70, initRock: 0.48, creatures: 2, chaseSpeed: 3.5, echoLife: 4.0, breathMult: 1.0, bubbles: 4, moss: 3, cracks: 2, weeping: 1, crystals: 2, utsuro: 1 },
  8: { w: 96, h: 72, initRock: 0.48, creatures: 3, chaseSpeed: 3.6, echoLife: 3.8, breathMult: 0.95, bubbles: 3, moss: 4, cracks: 2, weeping: 1, crystals: 2, utsuro: 1 },
  9: { w: 96, h: 72, initRock: 0.49, creatures: 3, chaseSpeed: 3.7, echoLife: 3.6, breathMult: 0.95, bubbles: 3, moss: 4, cracks: 3, weeping: 1, crystals: 3, utsuro: 2 },
};

// 漢数字（第四層、第十二層、第百三層…）
const KD = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export function kanjiNum(n) {
  n = Math.max(0, Math.floor(n));
  if (n < 10) return KD[n];
  if (n >= 10000) return String(n);
  let s = '';
  for (const [u, c] of [[1000, '千'], [100, '百'], [10, '十']]) {
    const d = Math.floor(n / u) % 10;
    if (d) s += (d === 1 ? '' : KD[d]) + c;
  }
  const r = n % 10;
  return r ? s + KD[r] : s;
}

// 無明（k = n − 10）の式（15-2）
export function mumyoNumbers(n) {
  const k = Math.max(0, n - MUMYO_START);
  return {
    creatures: Math.min(MUMYO_CREATURE_MAX, 3 + Math.floor(k / MUMYO_CREATURE_STEP)),
    chaseSpeed: +Math.min(CHASE_SPEED_CAP, 3.7 + MUMYO_CHASE_STEP * k).toFixed(3),
    echoLife: +Math.max(MUMYO_ECHO_MIN, 3.6 - MUMYO_ECHO_STEP * k).toFixed(3),
    breathMult: +Math.max(MUMYO_BREATH_MIN, 0.95 - MUMYO_BREATH_STEP * k).toFixed(3),
    utsuro: Math.min(MUMYO_UTSURO_MAX, 1 + Math.floor(k / MUMYO_UTSURO_STEP)),
  };
}

// 深さ n（1から）の層の定義。floors = main.js の FLOORS（第1〜3層）。seed = 潜行の seed（無明の「〜」の範囲を決める）
// 戻り値は FLOORS と同じ形（generateCave にそのまま渡せる）＋ depth・floorIdx・band・bandName・bgm・ambientMult・anomalyChance・crystals・utsuro・place
export function floorDef(n, floors, seed = 0) {
  n = Math.max(1, Math.floor(n));
  const band = bandOf(n);
  const base = { depth: n, floorIdx: n - 1, band: band.id, bandName: band.name, bgm: band.bgm, ambientMult: band.ambientMult,
    anomalyChance: band.anomalyChanceDeep && n >= band.deepFrom ? band.anomalyChanceDeep : band.anomalyChance };
  if (n <= floors.length) return { crystals: 0, utsuro: 0, place: '', ...floors[n - 1], ...base };
  const f3 = floors[floors.length - 1];
  const common = { ...f3, wall: band.wall, particle: band.particle, edge: band.edge, ...base,
    num: kanjiNum(n), name: band.name, hint: '', hintTouch: '', steps: 5, mossR: [2, 3], stonePickups: 3, relic: 1,
    // 気泡までの距離の上限（PMO 決定）：響き堂・深淵 45、無明 50。届かなければ bubbleMax まで気泡を足す
    bubbleReach: band.id === 'mumyo' ? 50 : 45, bubbleMax: 6, genRetry: 16 };
  const i = n - band.from;
  if (DEEP[n]) return { ...common, ...DEEP[n], place: band.places[i], poem: band.poems[i % band.poems.length] };
  // 無明：seed で「〜」の範囲を決める（同じ seed・同じ層なら毎回同じ）
  const rng = makeRng(((seed >>> 0) ^ Math.imul(n, 0x9E3779B1)) >>> 0);
  const ri = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  return { ...common, w: 96, h: 72, initRock: 0.48, bubbles: 3, weeping: 1,
    moss: ri(3, 5), cracks: ri(2, 3), crystals: ri(2, 4), ...mumyoNumbers(n),
    place: '', poem: band.poems[i % band.poems.length],
    ...(n === MUMYO_START ? { hint: 'ここから先に、底はない。', hintTouch: 'ここから先に、底はない。' } : {}) };
}
