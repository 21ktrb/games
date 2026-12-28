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
  { id: 'mumyo', name: '無明', from: MUMYO_START, to: 19, wall: '#aab0c4', particle: '#5a5f70', edge: '#030305', ambientMult: 0.8, bgm: 'void', anomalyChance: 0.7, anomalyChanceDeep: 0.85, deepFrom: 15,
    poems: ['ここに、名前はない。', '誰の声も、届かない。', 'まだ、下がある。', '鐘の音が、近い。', '暗さに、慣れてはいけない。', '来た道は、もう光らない。'] },
  // 第3便（design8）：20層 大鐘の間・21〜29 鐘裏・30〜39 写し身・40〜 還らず。色は仮（白石が仕上げる）。bgm は鈴森と合わせた名前
  // 異変は main.js（deep.js）が無明の異変＋帯ごとの異変から選ぶ（anomalyChance はそこで使う）
  { id: 'okane', name: '大鐘の間', from: 20, to: 20, wall: '#c8b27a', particle: '#6a5f48', edge: '#060503', ambientMult: 0.8, bgm: 'bell', anomalyChance: 0,
    poems: ['鐘を鳴らせ。そして、逃げろ。'] },
  { id: 'kaneura', name: '鐘裏', from: 21, to: 29, wall: '#a89c86', particle: '#5c5446', edge: '#040403', ambientMult: 0.8, bgm: 'kaneura', anomalyChance: 0.85,
    poems: ['鐘の音が、まだ壁に残っている。', '次の一打まで、息をひそめる。', '三つ数えたら、また鳴る。', '鳴ったのは、どの鐘だろう。', 'ここでは、鐘が時を数える。', '数えているのは、誰だろう。'] },
  { id: 'utsushimi', name: '写し身', from: 30, to: 39, wall: '#9a9ca6', particle: '#56585f', edge: '#030304', ambientMult: 0.8, bgm: 'utsushimi', anomalyChance: 0.85,
    poems: ['ここまで来たのは、二度目だ。', '後ろを泳ぐのは、わたしだ。', 'さっき鳴らしたのは、誰。', '同じ道を、もう一度。', 'あなたの声を、覚えた。', '振り返らないで。'] },
  { id: 'kaerazu', name: '還らず', from: 40, to: Infinity, wall: '#8a8e96', particle: '#4c4f55', edge: '#020203', ambientMult: 0.8, bgm: 'kaerazu', anomalyChance: 0.85,
    poems: ['帰らないで。', 'もう少し、下へ。', 'おかえり。', '灯籠を、置いていって。', '上には、もう何もない。', 'ずっと、ここにいて。'] },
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
  if (n >= BELL_DEPTH) return deepDef(n, band, common, seed);
  // 無明：seed で「〜」の範囲を決める（同じ seed・同じ層なら毎回同じ）
  const rng = makeRng(((seed >>> 0) ^ Math.imul(n, 0x9E3779B1)) >>> 0);
  const ri = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  return { ...common, w: 96, h: 72, initRock: 0.48, bubbles: 3, weeping: 1,
    moss: ri(3, 5), cracks: ri(2, 3), crystals: ri(2, 4), ...mumyoNumbers(n),
    place: '', poem: band.poems[i % band.poems.length],
    ...(n === MUMYO_START ? { hint: 'ここから先に、底はない。', hintTouch: 'ここから先に、底はない。' } : {}) };
}

// ---------- 第3便（design8）：20層から下 ----------
export const BELL_DEPTH = 20, KANEURA_FROM = 21, UTSUSHIMI_FROM = 30, KAERAZU_FROM = 40;
// 帯ごとの数（design8 2章。初期値）
export const DEEP3 = {
  // 鐘裏：余韻の間隔（30秒、1層ごとに −1、下限22）・見える時間・鐘守の数・割れ鐘の数
  YOIN_BASE: 30, YOIN_STEP: 1, YOIN_MIN: 22, YOIN_UTSUSHIMI: 40, YOIN_BRIGHT_UTSUSHIMI: 0.6,
  // 写し身：似姿の遅れ（20秒、1層ごとに −0.5、下限15）、口真似の数
  NISU_DELAY: 20, NISU_STEP: 0.5, NISU_MIN: 15,
  // 還らず：灯喰いの速さ（1.2、+0.02/層、上限2.4）、水面の幻（40層1 → 5層ごとに +1、上限4）
  HIGUI_SPEED: 1.2, HIGUI_STEP: 0.02, HIGUI_MAX: 2.4, MIRAGE_MAX: 4,
};
// 詩：seed で選び、前の層と同じ詩は続けない
function deepPoem(band, n, seed) {
  const L = band.poems.length;
  const at = k => { const r = makeRng(((seed >>> 0) ^ Math.imul(k, 0x85ebca6b) ^ 0x9e37) >>> 0); r(); return Math.floor(r() * L) % L; };
  const p = at(n), q = n > band.from ? at(n - 1) : -1;
  return band.poems[p === q ? (p + 1) % L : p];
}
function deepDef(n, band, common, seed) {
  const rng = makeRng(((seed >>> 0) ^ Math.imul(n, 0x9E3779B1)) >>> 0);
  const ri = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const mu = mumyoNumbers(Math.min(n, 25));   // 無明の数値の上限（25層あたり）はそのまま
  const hint = (t) => ({ hint: t, hintTouch: t });
  if (n === BELL_DEPTH) {
    // 大鐘の間（1-1）：鳴り貝・異変・遺り鈴・割れ壁・水晶なし。苔と気泡は generateBellCave が道の上に置く
    return { ...common, w: 104, h: 76, initRock: 0.47, steps: 5, bubbles: 4, bubbleReach: 0, moss: 0, cracks: 0, relic: 0, weeping: 0, crystals: 0,
      stonePickups: 3, creatures: 6, utsuro: 2, chaseSpeed: mu.chaseSpeed, echoLife: mu.echoLife, breathMult: mu.breathMult,
      bell: true, name: '大鐘の間', place: '', poem: band.poems[0], ...hint('鐘は、そばで打たなければ鳴らない。'), anomalyChance: 0, genRetry: 16 };
  }
  const k = n - KANEURA_FROM;
  const d = { ...common, w: 96, h: 72, initRock: 0.48, bubbles: 3, weeping: 1, moss: ri(3, 5), cracks: ri(2, 3), crystals: ri(2, 4),
    creatures: 4, utsuro: 2, chaseSpeed: CHASE_SPEED_CAP, echoLife: MUMYO_ECHO_MIN,
    breathMult: +Math.max(0.8, 0.85 - 0.00625 * k).toFixed(3), name: band.name, place: '', poem: deepPoem(band, n, seed) };
  if (band.id === 'kaneura') {
    Object.assign(d, { yoin: Math.max(DEEP3.YOIN_MIN, DEEP3.YOIN_BASE - DEEP3.YOIN_STEP * k), yoinBright: 1,
      crackedBells: ri(2, 3), kanemori: n >= 27 ? 3 : n >= 24 ? 2 : 1 });
    if (n === KANEURA_FROM) Object.assign(d, hint('鐘が鳴るあいだ、鈴は聞かれない。'));
  } else if (band.id === 'utsushimi') {
    Object.assign(d, { breathMult: 0.8, yoin: DEEP3.YOIN_UTSUSHIMI, yoinBright: DEEP3.YOIN_BRIGHT_UTSUSHIMI, crackedBells: 0, kanemori: 2,
      nisugata: 1, nisuDelay: Math.max(DEEP3.NISU_MIN, DEEP3.NISU_DELAY - DEEP3.NISU_STEP * (n - UTSUSHIMI_FROM)),
      kuchimane: n >= 35 ? 2 : 1, falseBubbles: ri(1, 2) });
    if (n === UTSUSHIMI_FROM) Object.assign(d, hint('止まれば、自分に追いつかれる。'));
  } else {
    // 還らず（40〜）。50・60層で灯喰い +1（上限3）。70層より先は何も増えない
    const m = Math.min(n, 70);
    Object.assign(d, { breathMult: 0.8, nisugata: 1, nisuDelay: DEEP3.NISU_MIN,
      higui: m >= 60 ? 3 : m >= 50 ? 2 : 1, higuiSpeed: +Math.min(DEEP3.HIGUI_MAX, DEEP3.HIGUI_SPEED + DEEP3.HIGUI_STEP * (m - KAERAZU_FROM)).toFixed(3),
      mirages: Math.min(DEEP3.MIRAGE_MAX, 1 + Math.floor((m - KAERAZU_FROM) / 5)), stage: m >= 60 ? 2 : m >= 50 ? 1 : 0 });
    if (n === KAERAZU_FROM) Object.assign(d, hint('水面の光は、本物とは限らない。'));
  }
  return d;
}
