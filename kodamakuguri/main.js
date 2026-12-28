// main.js — ループ、入力、状態遷移（タイトル／潜行／結果）、描画
// 色と文言は DESIGN.md、数値は TUNING.md の定数名のまま
import { generateCave, generateRestCave, generateBellCave, makeRng, ROCK, MOSS } from './cave.js';
import { castRays, EchoField, distanceField, groupEchoes } from './echo.js';
import { Mimi, Utsuro, UTSURO, STATE_LABEL } from './creature.js';   // Utsuro：ウツロ（TUNING 15-4）
import * as FX from './features.js';   // 割れ壁・泣き貝・遺り鈴・恵み（TUNING 12〜14章・15-5）
import { BANDS, bandOf, floorDef as makeFloorDef, CHASE_SPEED_CAP, BELL_DEPTH, KANEURA_FROM, UTSUSHIMI_FROM, KAERAZU_FROM } from './floors.js';   // 層帯と深さ n の層（TUNING 15-1・15-2）
import * as AN from './anomalies.js';   // 異変（TUNING 15-6。柏木担当）
import { settings, markSeen } from './settings.js';   // 設定（音量・ゆれ/点滅を弱める settings.calm）と用語画面の「出会った」記録（柏木担当）
const { FEAT, FEAT_TEXT } = FX;

// ---------- 音（audio.js は鈴森担当。無くても・読み込みに失敗しても動く） ----------
let snd = {};
import('./audio.js').then(m => { snd = (m && m.snd) || {}; }).catch(() => { snd = {}; });
function S(name, ...args) { try { return snd[name]?.(...args); } catch (e) { /* 音の失敗で遊びを止めない */ } }

// ---------- 数値（TUNING.md） ----------
// 2. 鈴
const PING_CHARGE_MAX = 1.2, PING_MIN_STRENGTH = 0.15, PING_RADIUS_MIN = 4, PING_RADIUS_MAX = 20;
const RAY_COUNT = 360, RAY_COUNT_LOW = 180, REFLECT_RANGE = 0.5, REFLECT_BRIGHT = 0.5, WAVE_SPEED = 40;
const PING_COOLDOWN = 0.35, CHARGE_MOVE_MULT = 0.6, AUTO_PING_STRENGTH = 0.35, HINT_ARROW_TIME = 2.0;
// 3. 残響と見え方
// AMBIENT_RADIUS・CREATURE_REVEAL_TIME は層帯（深淵×0.85・無明×0.8）・異変・恵みで層ごとに変わるので let（buildFloor で決め直す）
const AMBIENT_RADIUS_BASE = 2.5, CREATURE_REVEAL_BASE = 1.5;
let AMBIENT_RADIUS = AMBIENT_RADIUS_BASE, CREATURE_REVEAL_TIME = CREATURE_REVEAL_BASE;
const SHELL_REVEAL_TIME = 3.0, TRAIL_INTERVAL = 0.25, TRAIL_MAX_POINTS = 2000;
// 4. コダマの動き
const SWIM_ACCEL = 18, SWIM_MAX_SPEED = 4.5, SWIM_DRAG = 2.5, HUSH_SPEED_MULT = 0.4, PLAYER_RADIUS = 0.35;
const SWIM_NOISE_RADIUS = 2.5, SWIM_NOISE_INTERVAL = 0.2, SWIM_NOISE_STRENGTH = 0.15, STICK_HUSH_THRESHOLD = 0.45;
// 5. 息・気泡・灯籠
const BREATH_MAX = 50, BREATH_DRAIN = 1.0, BREATH_SWIM_EXTRA = 0.25, PING_BREATH_BASE = 0.5, PING_BREATH_PER_STRENGTH = 2.5;
const BREATH_LOW = 0.3, BUBBLE_COOLDOWN = 10, LANTERNS = 3, RESPAWN_INVULN = 2.0;
// 6. ミミナリ
const CREATURE = { CREATURE_RADIUS: 0.45, WANDER_SPEED: 1.2, LISTEN_TIME: 0.4, MEMORY_BASE: 3.0, MEMORY_PER_STRENGTH: 4.0,
  ARRIVE_DIST: 1.0, LOST_TIME: 4.0, LOST_SEARCH_R: 4, LOST_SPEED: 1.6, WANDER_REPATH: [3.0, 6.0] };
const CATCH_DIST = 0.6, PRESENCE_RANGE = 16;
// 7. 鳴り石
const STONE_START = 3, STONE_MAX = 5, STONE_RANGE = 9, STONE_FLIGHT_TIME = 0.5, STONE_STRENGTH = 0.55, STONE_COOLDOWN = 0.5, STONE_PICKUP_R = 0.8;
// 8. 鳴り貝
const SHELL_PICKUP_R = 0.8, GATE_ENTER_R = 1.0;
// 9. スコア
const SCORE_DEPTH = 1000, SCORE_SHELL = 100, QUIET_MAX = 500, QUIET_FREE = 2.0, QUIET_SCALE = 8.0, UNNOTICED_BONUS = 300;
const WHISPER_MAX_STRENGTH = 0.35, WHISPER_STEP = 20, WHISPER_CAP = 100, BREATH_BONUS_RATE = 5;
// ランクの境目は TUNING 15-8（深さの倍率込みの合計。潮での目安）。一言は DESIGN 7章が出るまで仮（無明だけ新しい）
const RANKS = [[60000, '無明', '光のない所で、音だけを頼りに。'], [30000, '深海', '音もなく、底へ。'], [12000, '淵', '静かに、深く。'], [3000, '潮', '流れを読めてきた。'], [0, '波', 'まだ水面のさざめき。']];
// 15-8 深さの倍率：その層で得た点に 1 + 0.1 ×（層 − 1）、上限 3.0
// 第3便（design8 4-1）：22層から +0.05/層、上限 4.0（41層）
const DEPTH_MULT_STEP = 0.1, DEPTH_MULT_MAX = 3.0, DEPTH_MULT_STEP2 = 0.05, DEPTH_MULT_MAX2 = 4.0;
const depthMult = n => n <= 21 ? Math.min(DEPTH_MULT_MAX, 1 + DEPTH_MULT_STEP * (n - 1)) : Math.min(DEPTH_MULT_MAX2, DEPTH_MULT_MAX + DEPTH_MULT_STEP2 * (n - 21));
// 10. 難易度
const DIFFICULTY = {
  nagi: { name: '凪', creatureSpeed: 0.8, memory: 0.8, lostTime: 0.8, breath: 1.4, echoLife: 1.2, score: 0.8, desc: '凪：ミミナリはゆっくり。息は長く続く。' },
  shio: { name: '潮', creatureSpeed: 1.0, memory: 1.0, lostTime: 1.0, breath: 1.0, echoLife: 1.0, score: 1.0, desc: '潮：ふつうの潜行。' },
  arashi: { name: '嵐', creatureSpeed: 1.1, memory: 1.5, lostTime: 1.3, breath: 0.9, echoLife: 0.75, score: 1.3, desc: '嵐：残響はすぐ消え、ミミナリは音をよく覚えている。' },
};
// 階層（TUNING 1・3・5・6・7章、DESIGN 2-3・4-3）
// cracks・relic・weeping は TUNING 12〜14章、bubbleReach・breathMult は TUNING 5章（苔の間は気泡4つ・どこからでも45セル以内・息×1.1）
const FLOORS = [
  { name: '浅瀬', num: '一', w: 64, h: 48, initRock: 0.44, steps: 5, moss: 0, mossR: [2, 3], bubbles: 4, stonePickups: 0, creatures: 0, chaseSpeed: 0, echoLife: 6.0, cracks: 0, relic: 1, weeping: 0, breathMult: 1.0,
    wall: '#7fe8ff', particle: '#9ff5d0', edge: '#071a1f', poem: '闇の中で、貝が呼んでいる。', hint: 'Space を長く押すほど、遠くまで見える。', hintTouch: '鈴のボタンを長く押すほど、遠くまで見える。' },
  { name: '細道', num: '二', w: 80, h: 60, initRock: 0.48, steps: 4, moss: 0, mossR: [2, 3], bubbles: 4, stonePickups: 3, creatures: 1, chaseSpeed: 2.6, echoLife: 5.0, cracks: 2, relic: 1, weeping: 0, breathMult: 1.0,
    wall: '#5fb8ff', particle: '#7fe8ff', edge: '#06121f', poem: '何かが、音を聞いている。', hint: '鳴り石を投げると、そちらへ誘える。' },
  { name: '苔の間', num: '三', w: 80, h: 60, initRock: 0.46, steps: 5, moss: 6, mossR: [2, 3], bubbles: 4, bubbleReach: 45, stonePickups: 3, creatures: 2, chaseSpeed: 3.0, echoLife: 4.5, cracks: 2, relic: 1, weeping: 1, breathMult: 1.1,
    wall: '#4f8cff', particle: '#6fd49a', edge: '#061019', poem: '苔の上では、音が消える。', hint: '苔の上に隠れれば、聞かれない。' },
];
// 深さ n（1から）の層の定義。1〜3層は FLOORS のまま、4層から下は floors.js の表と無明の式（seed で「〜」を決める）
const floorDef = (n, seed = run ? run.seed : 0) => makeFloorDef(n, FLOORS, seed);
const DEPTH_MAX_DEBUG = 999;
// 凪の間（TUNING 15-7）：3・6・9層を抜けた後と、無明では14・19・24…層を抜けた後に1回。層には数えない
const REST_BOON_CHOICES = 3, REST_BREATH_DRAIN = 0, REST_LAMP_SCORE = 300, REST_LAMP_R = 0.9, REST_SURFACE_R = 1.0;
const SLUMBER_TIP = '小さな音なら、起きない。';   // 眠りの告知に足す一行（仮。星野さん待ち）
const UTSURO_CUE_R = 8;                            // ウツロの接近の画面の合図を出し始める距離（セル。目黒 中-1）
const OVERLAY_GUARD = 0.45;                        // 浮上の確かめ・恵みの札：出てからこの秒数はボタンの click を無視（千早 M-4）
const SURFACE_LANTERN_SCORE = 500;   // 浮上：残りの灯籠1つにつき（×深さの倍率）。program3 の案
// 凪の間の位置（design8 0章）：3・6・9・14・19・20・24・29・34・39、そのあとは10層ごと（49・59・69…）
const restAfter = n => [3, 6, 9, 14, 19, 20, 24, 29, 34, 39].includes(n) || (n >= 49 && (n - 49) % 10 === 0);
// ---------- 第3便（design8）：大鐘の間 ----------
const BELL_SCORE = 5000;                              // 大鐘を鳴らした（素点、×深さの倍率）
const DEEP_FLOOR_SCORE = 500;                         // 還らず（40層から）の層を抜けた（素点、×深さの倍率）
const BELL_STRIKE_R = 1.5, BELL_STRIKE_STR = 0.6;     // 鐘を打てる距離（セル）と鈴の強さ
const BELL_CHASE_MULT = 1.1, BELL_ARRIVE_R = 3;       // 鳴った後の追う速さ、鐘に着いたとみなす距離
const BELL_RES_LEN = 15, BELL_RES_EVERY = 2.5, BELL_RES_STR = 0.25, BELL_RES_HEAR = 10, BELL_RES_RING = 1.5;   // 鐘の残り音
const BELL_WAVE_TIME = 1.2, BELL_GLOW_TIME = 4.0;    // 鐘の波が層全体へ広がる時間、壁が淡く見えている時間
const BELL_GATE_ARROW = 2.0;   // 鐘を鳴らした直後、底門の方へ出す矢印の秒
const BELL_TEXT = {
  weak: 'もっと、強く。',
  seen: '大鐘。そばで、強く鳴らせ。', far: '遠くの音では、鐘は鳴らない。', gate: '底門は、鐘が鳴るまで開かない。',
  rung: '大鐘が鳴った', after: '体に、鐘の音が残っている。', end: '鐘の音が、体から抜けた。', mark: '釣鐘の印を、身に付けた。',
  restPoem: '鐘の音が、上へ昇っていく。',
};
// 凪の間の定義（FLOORS と同じ形。色は青緑と灯籠の色＝DESIGN 7-8・design5。白石が BAND_LOOK.rest と合わせて仕上げる）
const REST_DEF = { rest: true, band: 'rest', bgm: 'rest', name: '凪の間', num: '', place: '', creatures: 0, chaseSpeed: 0, echoLife: 6.0, breathMult: 1, bubbles: 1,
  wall: '#6fe0d0', particle: '#ffd8a0', edge: '#04141a', poem: '灯籠が、まだ温かい。', hint: 'ここでは、何も聞いていない。', hintTouch: 'ここでは、何も聞いていない。', anomaly: null, utsuro: 0 };
// 色（DESIGN 2章）
const COL = {
  BG: '#05070f', PLAYER: '#e8f6ff', AMBIENT: '#2c3f6b', TRAIL: '#7fe8ff', REFLECT_A: '#5560d8', REFLECT_B: '#8a5cd6',
  SHELL: '#ffd166', SHELL_NEAR: '#fff1c1', CREATURE: '#ff4d5e', BUBBLE: '#f4fbff', MOSS: '#3f7a4a', STONE: '#b8c4d6', STONE_RING: '#c9d6ff',
  GATE_CLOSED: '#6a7bd0', GATE_OPEN: '#fff3c4', HINT_ARROW: '#ffd166', SINK: '#3a4fb0', SINK_END: '#1c2350',
  TEXT: '#d8e6f5', TEXT_DIM: '#7d8fae', BREATH: '#9fe7ff', BREATH_LOW: '#ff8a5b', LANTERN: '#ffb547', LANTERN_OFF: '#3a3326',
};
const FONT_MINCHO = '"Shippori Mincho", "Yu Mincho", "YuMincho", "Hiragino Mincho ProN", serif';
const FONT_GOTHIC = '"Zen Kaku Gothic New", "Yu Gothic", "YuGothic", "Hiragino Sans", "Meiryo", sans-serif';

const STORE_KEY = 'kodamakuguri-v1';
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
// ---------- 潜行の要約（ランキング。program6・program8：今日の洞窟はなくした） ----------
const GAME_VERSION = 'kodamakuguri-2027.01a';   // 要約の version。層の作り方・点の式・恵みや異変の数値・送る形を変えたら必ず上げる（PMO 決定。worker の version.js と同じ値）
let isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const N_RAYS = isTouch ? RAY_COUNT_LOW : RAY_COUNT;

// ---------- 色の計算 ----------
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const C = Object.fromEntries(Object.entries(COL).map(([k, v]) => [k, hex(v)]));
const FCOL = Object.fromEntries(Object.entries(FX.FEAT_COL).map(([k, v]) => [k, hex(v)]));   // 割れ壁・泣き貝・遺り鈴の色（DESIGN 2-1）

// 残響の段階（DESIGN 2-2）。f = 経過 / ECHO_LIFE
const ECHO_BINS = 24;
function echoStyle(f, refl, wallHex) {
  const wall = hex(wallHex), white = [255, 255, 255];
  const base = refl ? mix(C.REFLECT_A, C.REFLECT_B, Math.min(1, f / 0.25)) : wall;
  let col, width, dash = false, glow = 0;
  if (f < 0.04) { col = mix(base, white, 0.7); width = 2.4; glow = 1; }
  else if (f < 0.25) { col = base; width = 2.0; glow = 0.6; }
  else if (f < 0.7) { const t = (f - 0.25) / 0.45; col = mix(base, C.SINK, t); width = 2.0 - 0.7 * t; glow = 0.4 * (1 - t); }
  else { const t = (f - 0.7) / 0.3; col = mix(C.SINK, C.SINK_END, t); width = 1.0; dash = true; }
  return { col, width, dash, glow, alpha: refl ? REFLECT_BRIGHT : 1 };
}

// ---------- 画面 ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1, SC = 20;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  SC = Math.max(15, Math.min(34, Math.min(W / 38, H / 24)));   // スマホ縦でも約25セル幅

}
window.addEventListener('resize', resize);
resize();
const $ = id => document.getElementById(id);

// ---------- 保存（localStorage は kodamakuguri-v1 だけ） ----------
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; } }
function saveStore(o) { try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) { } }

// ---------- 状態 ----------
let mode = 'title';   // title / howto / play / pause / result
let run = null, F = null;
let now = 0;
const later = [];
const floaters = [];
let diffKey = loadStore().diff in DIFFICULTY ? loadStore().diff : 'shio';

function D() { return DIFFICULTY[run ? run.diff : diffKey]; }

function newRun() {
  // 毎回ちがう洞窟（?seed で固定。層の形・異変・恵みの候補はすべてこの seed から）
  const seed = params.has('seed') ? (parseInt(params.get('seed'), 10) >>> 0) : ((Math.random() * 1e9) >>> 0);
  run = { mode: 'normal', seed, diff: diffKey,
    startNow: now, segAt: now, segScore: 0, segs: [], tainted: DEBUG || params.has('seed'),   // 要約用：遊んだ時間（now はひと休み中に進まない）・層ごとの区切り・デバッグを使ったか
    lanterns: LANTERNS, stones: 0, depth: 0, shells: 0,
    quiet: 0, unnoticed: 0, unnoticedFloors: 0, whisper: 0, whisperCombo: 0, breathBonus: 0, floorLog: [], cleared: false,
    boons: [], relics: 0, hints: {},   // boons：持っている恵み（TUNING 14-2・15-5。重ねがけは同じ id が2つ）、relics：持ち帰った遺り鈴、hints：初めて見たときのヒント（1回の潜行で各1回）
    multExtra: 0, anomalies: 0, filler: 0, lastAnomaly: null, band: 'asase',   // multExtra：深さの倍率などで増えた点（15-8）、anomalies：異変のある層を抜けた数、filler：息の泡の点
    lamp: 0, surface: 0, rests: 0, voiceLost: 0,
    bellPts: 0, bellMark: false, deepPts: 0 };   // 第3便：bellPts 大鐘の素点、bellMark 釣鐘の印（20層の底門を抜けた）、deepPts 還らずの層の素点   // 凪の間（15-7）：lamp 古い灯籠の点（灯籠が足りていたとき）、surface 浮上の点、rests 通った凪の間の数、voiceLost 声を喰われた回数
  let start = 0;
  if (DEBUG && params.has('floor')) start = Math.max(0, Math.min(DEPTH_MAX_DEBUG - 1, (parseInt(params.get('floor'), 10) || 1) - 1));
  if (start >= 1) run.stones = STONE_START;
  S('descend', start);   // 新しい潜行の頭で BGM をその層帯へ戻す（前の潜行の深い層帯が残らないように。sound4.md）
  // デバッグ：?debug&floor=n&rest で「第n層を抜けた後の凪の間」から始める
  if (DEBUG && params.has('rest')) { run.depth = start + 1; buildRest(start + 1); }
  else buildFloor(start);
}

// その層で得た点にかける倍率（15-8 深さの倍率 × 異変「群れ」× 恵み「欲の鈴」）
function floorMult() { return depthMult(F.idx + 1) * (F.def.scoreMult || 1) * (F.bm.scoreMult || 1); }
// 点を足すときに、倍率で増えた分を multExtra に入れる（内訳の行は今までどおり素の点）
function addMultExtra(pts) { run.multExtra += pts * (floorMult() - 1); }
// 要約の区切り：今いる層（凪の間）の所要秒と、そこで増えた点（難易度の倍率込みの合計の差）を1行に。和は最後の合計と一致する
function closeSeg() {
  if (!run || !F) return;
  const tot = totalScore();
  const row = { depth: F.idx + 1, sec: +(now - run.segAt).toFixed(2), score: tot - run.segScore };
  if (F.rest) row.rest = true;
  run.segs.push(row);
  run.segAt = now; run.segScore = tot;
}
// 潜行の要約（ランキングへ送る材料。サーバーが時間と深さ・点の和を確かめる）
function makeRunSummary(surfaced, total) {
  const s = { mode: run.mode, diff: run.diff, seed: run.seed, score: total, depth: run.depth, surfaced: !!surfaced,
    lanternsLeft: run.lanterns, durationSec: +((run.endNow ?? now) - run.startNow).toFixed(2),
    floors: run.segs.map(r => ({ ...r })), boons: run.boons.slice(), anomalies: run.floorLog.filter(f => f.anomaly).map(f => f.anomaly),
    version: GAME_VERSION, bell: !!run.bellMark };   // bell：20層の底門を抜けた（釣鐘の印）
  if (run.tainted) s.debug = true;
  return s;
}
let lastSummary = null;
function emitRunEnd(summary) {
  lastSummary = summary;
  try { if (typeof window.onRunEnd === 'function') window.onRunEnd(summary); } catch (e) { console.warn(e); }
  try { window.dispatchEvent(new CustomEvent('kodama:runend', { detail: summary })); } catch (e) { console.warn(e); }
}

function buildFloor(idx) {
  run.prevF = null;   // 凪の間で残しておいた前の層は、もう要らない
  // 層の定義：floorDef（15-2）→ 異変（15-6。4層から、seed で決める）
  const seed = (run.seed + idx * 1013) >>> 0;
  const base = floorDef(idx + 1);
  let anomId = idx + 1 >= KANEURA_FROM ? pickDeepAnomaly(idx + 1, base, seed, run.lastAnomaly) : AN.pickAnomaly(idx + 1, base.band, seed, run.lastAnomaly);
  // デバッグ：?debug&anom=slumber などで異変を強制（4層から。ready でないものも試せる）
  if (DEBUG && params.has('anom') && idx + 1 >= 4) anomId = anomInfo(params.get('anom')) ? params.get('anom') : null;
  if (base.bell) anomId = null;   // 大鐘の間は決まった形の層（異変なし）
  const def = applyDeepAnomaly(anomDefaults(AN.applyAnomaly(base, DEEP_ANOM[anomId] ? null : anomId)), anomId);
  run.lastAnomaly = def.anomaly; run.band = def.band;
  if (def.anomaly) markSeen('anomaly', def.anomaly);   // 用語画面の「異変」
  if (def.stoneGift) def.stonePickups = (def.stonePickups || 0) + def.stoneGift;
  const cave = def.bell ? generateBellCave(seed, def) : generateCave(seed, def);
  const rng = makeRng(seed ^ 0x5eed);
  if (idx >= 1) run.stones = Math.max(run.stones, idx === 1 ? STONE_START : 0);
  later.length = 0;
  const d = D();
  const bm = FX.boonMods(run.boons);   // 恵みの倍率は難易度の倍率の後にかける（TUNING 14-2）
  // 層帯・異変・恵みで変わる見え方（15-2・15-5・15-6）
  AMBIENT_RADIUS = AMBIENT_RADIUS_BASE * (def.ambientMult || 1);
  CREATURE_REVEAL_TIME = CREATURE_REVEAL_BASE * bm.revealMult;
  // 追跡の速さは難易度の倍率の後でも CHASE_SPEED_CAP で止める（15-2：嵐でも逃げ切れる）
  const cm = def.creatureSpeedMult || 1;
  const ccfg = { ...CREATURE,
    WANDER_SPEED: CREATURE.WANDER_SPEED * d.creatureSpeed * cm, CHASE_SPEED: Math.min(CHASE_SPEED_CAP, def.chaseSpeed * d.creatureSpeed), LOST_SPEED: CREATURE.LOST_SPEED * d.creatureSpeed * cm,
    MEMORY_BASE: CREATURE.MEMORY_BASE * d.memory * (def.memoryMult || 1), MEMORY_PER_STRENGTH: CREATURE.MEMORY_PER_STRENGTH * d.memory * (def.memoryMult || 1),   // 異変「眠り」で記憶 ×1.5
    LOST_TIME: CREATURE.LOST_TIME * d.lostTime };
  F = {
    idx, def, cave, rng,
    echoLife: def.echoLife * d.echoLife * bm.echoLife, breathMax: BREATH_MAX * d.breath * (def.breathMult || 1) * bm.breath, bm,
    echo: new EchoField(cave),
    p: { x: cave.start.x, y: cave.start.y, vx: 0, vy: 0, face: 0 },
    shells: cave.shells.map((s, i) => ({ ...s, i, got: false, revealAt: -1e9, flashAt: -1e9, seen: false, lastStr: Infinity })),
    bubbles: cave.bubbles.map(b => ({ ...b, flashAt: -1e9, usedAt: -1e9, seen: false })),
    picks: cave.stones.map(s => ({ ...s, got: false, flashAt: -1e9 })),
    gate: { ...cave.gate, open: false, flashAt: -1e9, seen: false },
    mimis: cave.creatures.map(c => new Mimi(cave, c.x, c.y, ccfg, rng)),
    flying: [], rings: [],
    checkpoint: { x: cave.start.x, y: cave.start.y },
    breath: BREATH_MAX * d.breath * (def.breathMult || 1) * bm.breath, breathWarned: false, loudSum: 0, chased: false, got: 0,
    trail: [], trailT: 0, senseT: 0, near: 0, nearChasing: false,
    arrows: [], invuln: 0, hush: false,
    charging: false, chargeT: 0, cool: 0, stoneCool: 0, preview: null,
    startedAt: now, intro: 2.6, ending: 0, finale: 0, dying: 0, redAt: -1e9,
    hintUntil: now + 8, pinged: false,
    fhint: null, fhintQ: [],   // 割れ壁・泣き貝・遺り鈴の初めてのヒント（DESIGN 4-10）
    // 深い層（15章）：異変の id と状態、鈴の半径の倍率（異変×恵み「大きな鈴」）、響き水晶
    anomaly: def.anomaly, anomState: null, radiusMult: (def.pingRadiusMult || 1) * bm.pingRadius,
    crystals: (cave.crystals || []).map((c, k) => ({ ...c, k, readyAt: 0, flashAt: -1e9, rangAt: -1e9, seen: false })),
    // 第2便：ウツロ（15-4）、声を喰われた時刻、異変「眠り」「先人の灯」（15-6）
    utsuros: [], uNear: 0, muteUntil: -1e9, voiceAt: -1e9, utsuroHitAt: -1e9,
    slumber: def.slumber ? { wake: def.slumberWake ?? 0.5, awake: false } : null, glow: null,
  };
  FX.initFloorFeatures(F, cave);
  spawnUtsuros(def, cave, rng, bm);
  if (F.slumber) F.mimis.forEach(m => m.sleep());
  if (def.bell) initBellFloor(cave, ccfg);   // 大鐘の間（design8 1章）
  initDeepFloor(def, cave, ccfg);             // 鐘裏・写し身・還らずの仕掛けと敵（無い層では何もしない）
  if (def.afterglowLen) {
    // 先人の灯：入口→底門の最短の道の前半に沿った壁を、最初から残響の最後の段階で光らせる（消えない）。セル番号は柏木の afterglowCells
    F.glow = new Uint8Array(cave.w * cave.h);
    try { for (const i of AN.afterglowCells(cave, def.afterglowLen)) F.glow[i] = 1; } catch (e) { if (DEBUG) console.error(e); }
  }
  S('setLayers', 0);
  S('biome', def.bgm, idx);   // 層帯の BGM（audio.js 鈴森。depth は0始まり）
  later.push({ t: now + 0.8, fn: () => doPing(F.p.x, F.p.y, AUTO_PING_STRENGTH, 'auto') });
}

// 異変（第2便の3つ）の値。柏木の applyAnomaly が入れる値と同じ。入っていないとき（古い anomalies.js）だけ main.js で足す
function anomDefaults(def) {
  if (def.anomaly === 'slumber' && def.slumber === undefined) Object.assign(def, { slumber: true, slumberWake: 0.5, memoryMult: (def.memoryMult || 1) * 1.5 });
  if (def.anomaly === 'afterglow' && def.afterglowLen === undefined) Object.assign(def, { afterglowLen: 0.5, quietMult: (def.quietMult || 1) * 0.5 });
  if (def.anomaly === 'hunger' && def.utsuroSpeedMult === undefined) Object.assign(def, { utsuro: (def.utsuro || 0) + 1, utsuroSpeedMult: 1.2 });
  return def;
}

// ウツロを置く（15-4）：入口から BFS で UTSURO_SPAWN_MIN_DIST 以上の水のセル。ウツロどうしは10セル以上離す
function spawnUtsuros(def, cave, rng, bm) {
  const n = def.utsuro || 0;
  if (!n) return;
  const df = distanceField(cave, cave.start.x, cave.start.y);
  const cand = [];
  for (let i = 0; i < df.length; i++) if (df[i] >= UTSURO.UTSURO_SPAWN_MIN_DIST && df[i] < Infinity && cave.grid[i] !== ROCK) cand.push(i);
  const opts = { speedMult: (def.utsuroSpeedMult || 1) * bm.utsuroSpeed, eatMult: bm.utsuroEat };   // 飢え ×1.2・影縫い ×0.8／食べる速さ ×0.5
  for (let k = 0; k < n && cand.length; k++) {
    let pick = -1;
    for (let t = 0; t < 40 && pick < 0; t++) {
      const i = cand[Math.floor(rng() * cand.length)];
      const x = i % cave.w + 0.5, y = Math.floor(i / cave.w) + 0.5;
      if (F.utsuros.every(u => Math.hypot(u.x - x, u.y - y) >= 10)) pick = i;
    }
    if (pick < 0) pick = cand[Math.floor(rng() * cand.length)];
    F.utsuros.push(new Utsuro(cave, pick % cave.w + 0.5, Math.floor(pick / cave.w) + 0.5, rng, opts));
  }
}

// 凪の間（15-7）：nextIdx＝この後に入る層（0始まり）。F.idx は抜けた層のまま（深さの倍率・結果の到達層はそのまま）
function buildRest(nextIdx) {
  const seed = (run.seed + nextIdx * 1013 + 0x7e57) >>> 0;
  const cave = generateRestCave(seed);
  const rng = makeRng(seed ^ 0x5eed);
  later.length = 0;
  const d = D(), bm = FX.boonMods(run.boons);
  const def = { ...REST_DEF, depth: nextIdx, floorIdx: nextIdx - 1 };
  if (nextIdx === BELL_DEPTH) def.poem = BELL_TEXT.restPoem;   // 20層の後の凪の間（この回だけ）
  const cold = nextIdx >= KAERAZU_FROM;   // 還らず（40層から）の凪の間は冷えている（design8 2-3）
  if (cold) Object.assign(def, { poem: DEEP_TEXT.coldPoem, hint: DEEP_TEXT.coldHint, hintTouch: DEEP_TEXT.coldHint, cold: true });
  AMBIENT_RADIUS = AMBIENT_RADIUS_BASE;
  CREATURE_REVEAL_TIME = CREATURE_REVEAL_BASE * bm.revealMult;
  run.rests++;
  const breathMax = BREATH_MAX * d.breath * bm.breath;
  F = {
    idx: nextIdx - 1, nextIdx, rest: true, def, cave, rng,
    echoLife: def.echoLife * d.echoLife * bm.echoLife, breathMax, bm,
    echo: new EchoField(cave),
    p: { x: cave.start.x, y: cave.start.y, vx: 0, vy: 0, face: 0 },
    shells: [], bubbles: cave.bubbles.map(b => ({ ...b, flashAt: -1e9, usedAt: -1e9, seen: false })), picks: [],
    gate: { ...cave.gate, open: true, flashAt: -1e9, seen: true },
    surface: { ...cave.surface, flashAt: -1e9 }, lamp: { ...cave.lamp, got: false, flashAt: -1e9, warmAt: cold ? now + COLD_REST_WAIT : 0 },
    mimis: [], flying: [], rings: [],
    checkpoint: { x: cave.start.x, y: cave.start.y },
    breath: breathMax, breathWarned: false, loudSum: 0, chased: false, got: 3,
    trail: [], trailT: 0, senseT: 0, near: 0, nearChasing: false,
    arrows: [], invuln: 0, hush: false,
    charging: false, chargeT: 0, cool: 0, stoneCool: 0, preview: null,
    startedAt: now, intro: 2.6, ending: 0, finale: 0, dying: 0, redAt: -1e9,
    hintUntil: now + 8, pinged: false, fhint: null, fhintQ: [],
    anomaly: null, anomState: null, radiusMult: bm.pingRadius, crystals: [],
    utsuros: [], uNear: 0, muteUntil: -1e9, voiceAt: -1e9, utsuroHitAt: -1e9, slumber: null, glow: null,
    fromDescend: true,
  };
  FX.initFloorFeatures(F, cave);
  S('setLayers', 0); S('creature', 0, false);
  S('biome', 'rest');   // 凪の間の BGM（sound4.md。層に数えない）
  if (cold) markSeen('term', 'hietanagi');
  // 恵み「帰り道の灯」：取ってから最初の凪の間だけ効く（PMO 決定。目黒 中3）
  F.homeLight = F.bm.homeLantern > 0 && !run.homeSpent;
  later.push({ t: now + 0.8, fn: () => doPing(F.p.x, F.p.y, AUTO_PING_STRENGTH, 'auto') });
}

// ---------- 鳴らす ----------
// PING_RADIUS_MAX に層の倍率（異変「枯れ響き」「濁り」・恵み「大きな鈴」）をかける
function radiusFor(str) { return PING_RADIUS_MIN + (PING_RADIUS_MAX * (F ? F.radiusMult : 1) - PING_RADIUS_MIN) * str; }
function inMoss(x, y) { const c = F.cave; return c.grid[Math.floor(y) * c.w + Math.floor(x)] === MOSS; }
// 聞かれる範囲：通路に沿った距離（BFS）。吸音苔の上で鳴らすと外に漏れない
function hearField(x, y, r) {
  if (inMoss(x, y)) r = Math.min(r, 0.5);
  return { r, field: distanceField(F.cave, x, y, { maxDist: r, mossBlocks: true }) };
}

// source: 'player'（鈴）/ 'auto'（階層の入りの鈴）/ 'stone'（鳴り石）/ 'crack'（割れ壁が崩れる音）/ 'weep'（泣き貝の鳴き声）
//   深い層（15章）：'crystal'（響き水晶の鳴り）/ 'stonefall'（異変「落石」。光線なし）/ 'shellsong'（異変「貝の歌」）
//   opts.chain：水晶の連鎖の段（自分の鈴=0 → 水晶A=1 → 水晶B=2）、opts.root：連鎖の元の source（鳴り石からの連鎖は1段まで）
function doPing(x, y, str, source, opts = {}) {
  const cave = F.cave;
  const radius = radiusFor(str);
  // 響き水晶：恵み「水晶の芯」で見える範囲 ×1.3・聞こえる範囲 ×0.7（15-5）
  const visR = source === 'crystal' ? radius * F.bm.crystalRadius : radius;
  const hearR = source === 'crystal' ? radius * F.bm.crystalHear : radius;
  // 恵み「二度の木霊」：反射の回数が2回に（見た目だけ。聞こえる範囲は変えない）
  const cast = source === 'stonefall'
    ? { hits: [], rays: [], cellDist: new Float32Array(cave.w * cave.h).fill(Infinity) }   // 落石は光線を出さない（15-6）
    : castRays(cave, x, y, visR, N_RAYS, REFLECT_RANGE, F.bm.reflections);
  if (source !== 'stonefall') F.echo.add(cast, now, source === 'weep' ? str * FEAT.WEEP_RAY_BRIGHT : str, WAVE_SPEED);
  const { r: hr, field: hf } = hearField(x, y, hearR);
  ringCrystals(hf, hr, source, opts);
  const ci = (ex, ey) => Math.floor(ey) * cave.w + Math.floor(ex);
  const pan = Math.max(-1, Math.min(1, (x - F.p.x) / 12));

  if (source === 'player') {
    F.loudSum += str;
    if (!F.rest) F.breath -= PING_BREATH_BASE + PING_BREATH_PER_STRENGTH * str;   // 凪の間では息が減らない（15-7）
    F.pinged = true;
  }
  if (source === 'stone') {
    S('stoneLand', str, pan);
    F.rings.push({ x, y, t0: now, col: C.STONE_RING, speed: WAVE_SPEED * 0.5, max: 3, a: 0.6 });
  } else if (source === 'crack') {
    S('crackBreak', str, pan);
    F.rings.push({ x, y, t0: now, col: FCOL.CRACK, speed: WAVE_SPEED * 0.4, max: 4, a: 0.55 });
  } else if (source === 'weep') {
    S('weep', 1);
    F.rings.push({ x, y, t0: now, col: FCOL.WEEP, speed: WAVE_SPEED * 0.25, max: radius * 0.5, a: 0.5 });
  } else if (source === 'crystal') {
    S('crystal', 0, pan, opts.self ? opts.self.k : 0);   // 0.6秒はもう待ってから呼んでいるので delay 0。pitch は水晶の番号（sound4.md）
    F.rings.push({ x, y, t0: now, col: FCOL.CRYSTAL, speed: WAVE_SPEED * 0.35, max: 5, a: 0.6 });
  } else if (source === 'stonefall') {
    S('stoneLand', str, pan);
  } else if (source === 'shellsong') {
    S('shellSong', pan);      // 鈴森へ依頼（無ければ鳴らない）
  } else {
    S('ping', str);
    S('echoes', groupEchoes(cast, str, WAVE_SPEED));
  }

  // 割れ壁：初めて照らされたらヒント。強く溜めた鈴が届いたら、一呼吸おいて崩れる（TUNING 12章）
  if (F.cracks.length) {
    for (const h of cast.hits) {
      const k = h.cell >= 0 ? FX.crackAt(cave, h.cell) : -1;
      if (k < 0 || F.cracks[k].seen) continue;
      const c = F.cracks[k]; c.seen = true;
      later.push({ t: now + h.d / WAVE_SPEED, fn: () => featHint('crack', FEAT_TEXT.hintCrack) });
    }
    for (const { crack, delay } of FX.cracksReached(F, hf, hr, str, source, WAVE_SPEED)) {
      later.push({ t: now + delay, fn: () => collapseCrack(crack) });
    }
  }

  // ミミナリ：BFSで聞こえたら、音が届く時刻に反応（自動の鈴は聞かれない）。光線が当たった瞬間だけ赤く光る
  for (const m of F.mimis) {
    const i = ci(m.x, m.y);
    const hd = hf[i];
    if (source !== 'auto' && hd <= hr && !(source === 'player' && yoinMask())) {   // 余韻の2秒に鳴らした鈴は聞かれない（design8 2-1）
      later.push({ t: now + hd / WAVE_SPEED, fn: () => {
        const evt = source === 'stone' ? { x, y, strength: str, memMult: F.bm.stoneMemory, lostMult: F.bm.stoneLost } : { x, y, strength: str };   // 恵み「響く石」
        // 異変「眠り」：眠っている間は弱い音を聞かない。強さ slumberWake 以上が誰か1体に聞こえたら全員が起きてその音へ（15-6）
        if (m.state === 'sleep') { if (F.slumber && str >= F.slumber.wake) wakeAll(evt); else return; }
        else m.hear(evt);
        if (source === 'player' || source === 'weep') F.chased = true;   // 泣き貝の声で始まった追跡も「気づかれた」（TUNING 13章）
      } });
    }
    const vd = cast.cellDist[i];
    if (vd < Infinity) later.push({ t: now + vd / WAVE_SPEED, fn: () => { m.flashAt = now; markSeen('foe', 'miminari'); } });
  }
  // 鳴り貝：聞こえる範囲（BFS）で答える。光線が当たっても光る
  // 恵み「貝の耳」：貝が答える範囲だけ radius×1.5 に（ミミナリの聞こえる範囲は変えない）
  let sf = hf, sr = hr;
  if (F.bm.shellEar > 1 && F.shells.some(s => !s.got)) ({ r: sr, field: sf } = hearField(x, y, radius * F.bm.shellEar));
  for (const s of F.shells) {
    if (s.got) continue;
    const i = ci(s.x, s.y);
    if (sf[i] <= sr) {
      const delay = sf[i] / WAVE_SPEED;
      S('shellAnswer', s.i, delay);
      if (source === 'player') s.lastStr = str;
      later.push({ t: now + delay, fn: () => {
        s.revealAt = now; s.seen = true;
        if (s.weeping) featHint('weep', FEAT_TEXT.hintWeep);
      } });
    }
    // 階層の入りの自動の鈴：範囲に関係なく、まだ取っていない貝すべてに方向の矢印（範囲外はかすかに）
    if (source === 'auto') {
      const inRange = hf[i] <= hr;
      const delay = (inRange ? hf[i] : Math.hypot(s.x - x, s.y - y)) / WAVE_SPEED;
      later.push({ t: now + delay, fn: () => { if (!s.got) addArrow(s.x, s.y, C.HINT_ARROW, HINT_ARROW_TIME, !inRange); } });
    }
    const vd = cast.cellDist[i];
    if (vd < Infinity) later.push({ t: now + vd / WAVE_SPEED, fn: () => { s.flashAt = now; s.seen = true; if (s.weeping) featHint('weep', FEAT_TEXT.hintWeep); } });
  }
  // 遺り鈴：鳴り貝と同じく BFS の範囲で答える（貝の耳は効かない）。光線が当たっても光る
  const r = F.relic;
  if (r && !r.got) {
    const i = ci(r.x, r.y);
    if (hf[i] <= hr) {
      const delay = hf[i] / WAVE_SPEED;
      S('relicAnswer', delay, pan);   // 低くくすんだ答え（鈴森へ依頼中。無ければ鳴らない）
      later.push({ t: now + delay, fn: () => { r.revealAt = now; r.seen = true; featHint('relic', FEAT_TEXT.hintRelic); } });
    }
    const vd = cast.cellDist[i];
    if (vd < Infinity) later.push({ t: now + vd / WAVE_SPEED, fn: () => { r.flashAt = now; r.seen = true; featHint('relic', FEAT_TEXT.hintRelic); } });
  }
  const lightAt = (o) => {
    const d = cast.cellDist[ci(o.x, o.y)];
    if (d < Infinity) later.push({ t: now + d / WAVE_SPEED, fn: () => { o.flashAt = now; o.seen = true; } });
  };
  if (F.bell) bellHeard(x, y, str, source, hf, hr, cast);   // 大鐘の間（design8 1-3）
  if (F.deep) deepHeard(x, y, str, source, hf, hr, cast);   // 鐘裏・写し身・還らず（design8 2章）
  // 本物の気泡は、照らされると小さく泡の音がする（徒泡はしない。design8 2-2・目黒 中2。音の口は鈴森さん）
  for (const b of F.bubbles) { const d = cast.cellDist[ci(b.x, b.y)]; if (d < Infinity && source !== 'auto') S('bubbleLit', Math.max(-1, Math.min(1, (b.x - F.p.x) / 12)), d / WAVE_SPEED); }
  F.bubbles.forEach(lightAt);
  F.crystals.forEach(lightAt);
  F.picks.forEach(p => { if (!p.got) lightAt(p); });
  lightAt(F.gate);
}

// 割れ壁が崩れる：グリッドを水にしてから、中心から崩れる音（光線も）を出す。ミミナリの道しるべを作り直す
// 崩れる音で始まった追跡は「気づかれた」に数えず、静けさの合計にも入れない（doPing の source='crack'）
function collapseCrack(c) {
  if (!F || c.broken) return;
  const o = FX.breakCrack(F, c, now, F.rng);
  doPing(o.x, o.y, FEAT.CRACK_COLLAPSE_STRENGTH, 'crack');
  FX.refreshMimiFields(F.mimis);
  F.preview = null;
  clearHint('crack');
}

// 響き水晶（TUNING 15-3）：音の BFS 範囲に入った水晶が、波が届いてから CRYSTAL_DELAY 後に鳴る
// 自動の鈴・落石では鳴らない。連鎖は CRYSTAL_CHAIN_MAX 段まで（鳴り石から始まった連鎖は1段まで）
function ringCrystals(hf, hr, source, opts) {
  if (!F.crystals.length || source === 'auto' || source === 'stonefall') return;
  const chain = opts.chain || 0, root = opts.root || source;
  const maxChain = root === 'stone' ? 1 : FEAT.CRYSTAL_CHAIN_MAX;
  if (chain >= maxChain) return;
  for (const c of F.crystals) {
    const i = Math.floor(c.y) * F.cave.w + Math.floor(c.x);
    const d = hf[i];
    if (!(d <= hr) || now < c.readyAt) continue;
    if (source === 'crystal' && opts.self === c) continue;
    c.readyAt = now + d / WAVE_SPEED + FEAT.CRYSTAL_DELAY + FEAT.CRYSTAL_COOLDOWN;
    later.push({ t: now + d / WAVE_SPEED + FEAT.CRYSTAL_DELAY, fn: () => {
      c.rangAt = now; c.flashAt = now; c.seen = true;
      featHint('crystal', FEAT_TEXT.hintCrystal);
      doPing(c.x, c.y, FEAT.CRYSTAL_STRENGTH, 'crystal', { chain: chain + 1, root, self: c });
    } });
  }
}

// 異変「眠り」（15-6）：眠っているミミナリ全員を起こし、その音へ向かわせる
function wakeAll(evt) {
  if (!F.slumber || F.slumber.awake) return;
  F.slumber.awake = true;
  for (const m of F.mimis) if (m.state === 'sleep') { m.forget(); m.hear(evt); m.flashAt = now; }
  S('creature', 1, true);
}

// 初めて見たときのヒント（DESIGN 4-10）：1回の潜行で各1回。階層の入りのヒントが出ている間は待つ
function featHint(key, text) {
  if (!run || run.hints[key]) return;
  run.hints[key] = true;
  F.fhintQ.push({ key, text });
}
function clearHint(key) {
  if (F.fhint && F.fhint.key === key) F.fhint.until = Math.min(F.fhint.until, now + 0.4);
  F.fhintQ = F.fhintQ.filter(h => h.key !== key);
}

function addArrow(x, y, col, dur, faint = false) { F.arrows.push({ x, y, col, until: now + dur, dur, faint }); }

// 0.2秒ごと：水を掻く音をミミナリへ／気配（BFS距離）
function sense(speed01) {
  const p = F.p;
  if (!F.mimis.length && !F.utsuros.length) { F.near = 0; F.uNear = 0; return; }
  const r = F.hush ? 0 : SWIM_NOISE_RADIUS * F.bm.swimNoise * speed01;   // 恵み「静かな鰭」で半分
  if (r >= 0.5 && !inMoss(p.x, p.y) && F.mimis.length) {
    const hf = distanceField(F.cave, p.x, p.y, { maxDist: r, mossBlocks: true });
    for (const m of F.mimis) {
      if (m.state === 'sleep') continue;   // 眠っている間は水を掻く音（0.15）では起きない
      if (hf[m.cell()] <= r) { m.hear({ x: p.x, y: p.y, strength: SWIM_NOISE_STRENGTH }); F.chased = true; }
    }
  }
  const pf = distanceField(F.cave, p.x, p.y, { maxDist: PRESENCE_RANGE });
  // ウツロの気配（15-4）：UTSURO_PRESENCE_RANGE の中を 0〜1 に（通路に沿った距離）
  let ub = Infinity;
  for (const u of F.utsuros) ub = Math.min(ub, pf[u.cell()]);
  F.uNear = 1 - Math.max(0, Math.min(1, ub / UTSURO.UTSURO_PRESENCE_RANGE));
  if (!F.mimis.length) { F.near = 0; return; }
  let best = Infinity, chasing = false;
  for (const m of F.mimis) {
    const d = pf[m.cell()];
    if (d < best) { best = d; chasing = m.state === 'chase' || m.state === 'listen'; }
  }
  F.near = 1 - Math.max(0, Math.min(1, best / PRESENCE_RANGE));
  F.nearChasing = chasing && F.near > 0;
}

function throwStone(wx, wy) {
  if (!F || F.intro > 1.6 || F.ending > 0 || F.finale > 0 || F.dying > 0) return;
  if (F.idx === 0 && run.stones <= 0) return;
  if (run.stones <= 0) { msg('鳴り石がない', 1.5); return; }
  if (F.stoneCool > 0) return;
  const p = F.p;
  let dx = wx - p.x, dy = wy - p.y;
  let len = Math.hypot(dx, dy);
  if (len < 0.3) return;
  dx /= len; dy /= len;
  len = Math.min(len, STONE_RANGE);
  let lx = p.x, ly = p.y;
  for (let t = 0; t <= len; t += 0.1) {
    const x = p.x + dx * t, y = p.y + dy * t;
    if (F.cave.grid[Math.floor(y) * F.cave.w + Math.floor(x)] === ROCK) break;
    lx = x; ly = y;
  }
  run.stones--;
  F.stoneCool = STONE_COOLDOWN;
  F.flying.push({ sx: p.x, sy: p.y, tx: lx, ty: ly, t0: now, dur: STONE_FLIGHT_TIME });
  S('stoneThrow');
}

// ---------- 入力 ----------
const keys = new Set();
const stick = { id: null, ox: 0, oy: 0, vx: 0, vy: 0 };
const bellTouch = { id: null };
let audioInited = false;
function initAudio() {
  if (audioInited) return;
  audioInited = true; S('init');
  $('tapStart').style.visibility = 'hidden';   // 場所は残す（display:none だと下のボタンが押している最中に上へずれて空振りする。千早 M-1）
  const t = $('titleText'); t.classList.add('lit'); setTimeout(() => t.classList.remove('lit'), 600);
}
window.addEventListener('pointerdown', () => initAudio(), true);

// セーフエリア（index.html の --sat などの CSS 変数。px）。HUD と鈴ボタンをこの内側に置く（QA）
const SAFE = { t: 0, r: 0, b: 0, l: 0 };
function readSafe() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['t', 'r', 'b', 'l']) SAFE[k] = parseFloat(cs.getPropertyValue('--sa' + k)) || 0;
}
readSafe();
window.addEventListener('resize', readSafe);
function bellButton() {
  const r = Math.max(40, Math.min(60, Math.min(W, H) * 0.11));
  return { x: W - SAFE.r - r - 24, y: H - SAFE.b - r - 28, r };
}
// スティックを受け付けるのは画面の左下だけ（左上や右側のタップは鳴り石。QA：左へも投げられるように）
function inStickZone(x, y) { return x < W * 0.5 && y > H * 0.42; }

window.addEventListener('keydown', e => {
  initAudio();
  if (mode === 'howto') { e.preventDefault(); closeHowto(); return; }
  if (mode === 'play' && F && F.finale > 0.5) { e.preventDefault(); F.finale = 0.5; return; }   // 一枚の絵を飛ばす（暗くなって結果へ）
  if (mode === 'surface') {   // 浮上の確かめ：Enter／1 で浮上、Esc／2 でやめる
    e.preventDefault();
    if (e.code === 'Enter' || e.code === 'Digit1' || e.code === 'Numpad1') surfaceRun();
    else if (e.code === 'Escape' || e.code === 'Digit2' || e.code === 'Numpad2') closeSurface();
    return;
  }
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space' && mode === 'play') startCharge();
  if (e.code === 'Escape') { if (mode === 'play') pauseGame(); else if (mode === 'pause') resumeGame(); }
  if (DEBUG && mode === 'play') debugKey(e.code);
});
window.addEventListener('keyup', e => {
  keys.delete(e.code);
  if (e.code === 'Space' && mode === 'play') releaseCharge();
});
window.addEventListener('blur', () => { keys.clear(); if (mode === 'play') pauseGame(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pauseGame(); });

function screenToWorld(sx, sy) { return { x: cam.x + (sx - W / 2) / SC, y: cam.y + (sy - H / 2) / SC }; }

canvas.addEventListener('pointerdown', e => {
  if (mode !== 'play') return;
  e.preventDefault();
  if (F && F.finale > 0.5) { F.finale = 0.5; return; }   // 一枚の絵を飛ばす
  if (e.pointerType === 'touch') {
    if (!isTouch) { isTouch = true; document.body.classList.add('touch'); }
    const b = bellButton();
    if (Math.hypot(e.clientX - b.x, e.clientY - b.y) < b.r * 1.3) {
      if (bellTouch.id === null) { bellTouch.id = e.pointerId; startCharge(); }
    } else if (inStickZone(e.clientX, e.clientY)) {
      if (stick.id === null) { stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.vx = stick.vy = 0; }
    } else {
      const w = screenToWorld(e.clientX, e.clientY); throwStone(w.x, w.y);
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
  } else if (e.button === 0) {
    const w = screenToWorld(e.clientX, e.clientY); throwStone(w.x, w.y);
  }
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== stick.id) return;
  const R = 60;
  let dx = (e.clientX - stick.ox) / R, dy = (e.clientY - stick.oy) / R;
  const l = Math.hypot(dx, dy);
  if (l > 1) { dx /= l; dy /= l; }
  stick.vx = dx; stick.vy = dy;
});
const endPointer = e => {
  if (e.pointerId === stick.id) { stick.id = null; stick.vx = stick.vy = 0; }
  if (e.pointerId === bellTouch.id) { bellTouch.id = null; if (mode === 'play') releaseCharge(); }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', e => e.preventDefault());

function canAct() { return F && F.intro <= 1.6 && F.ending <= 0 && F.finale <= 0 && F.dying <= 0; }
function startCharge() {
  if (!canAct() || F.charging || F.cool > 0) return;
  if (now < F.muteUntil) { S('ui'); return; }   // 声を喰われている間は鈴を鳴らせない（溜めも不可。15-4）
  F.charging = true; F.chargeT = 0;
}
function releaseCharge() {
  if (!F || !F.charging) return;
  F.charging = false; S('charge', 0);
  const str = chargeStr();
  F.cool = PING_COOLDOWN;
  F.preview = null;
  if (canAct()) doPing(F.p.x, F.p.y, str, 'player');
}
// 眠りの層で、まだ誰も起きていず、溜めが起こす強さ（slumberWake）を越えている
function slumberLoud() { return !!(F && F.slumber && !F.slumber.awake && F.charging && chargeStr() >= F.slumber.wake) && !bellNear(); }   // 鐘のそばでは「起こす」を出さない（千早 M-1）
// 大鐘の間：鐘のそば（まだ鳴らしていない）／そばで溜めが打てる強さに届いた（描画は輪を金色に。千早 M-1）
function bellNear() { return !!(F && F.bell && !F.bell.rung && Math.hypot(F.p.x - F.bell.x, F.p.y - F.bell.y) <= BELL_STRIKE_R); }
function bellReady() { return bellNear() && F.charging && chargeStr() >= BELL_STRIKE_STR; }
function chargeRingCol(t) { return slumberLoud() ? C.CREATURE : C.SHELL_NEAR; }
function chargeStr() { return Math.max(PING_MIN_STRENGTH, Math.min(1, F.chargeT / PING_CHARGE_MAX)); }

// ---------- 画面遷移 ----------
const OVERLAYS = ['title', 'howto', 'pause', 'result', 'boon', 'surface'];
function showOverlay(id) { OVERLAYS.forEach(o => $(o).classList.toggle('show', o === id)); }
function silence() { S('swim', 0); S('creature', 0, false); S('breath', 0); S('charge', 0); }
function startGame() {
  initAudio(); S('ui');
  const st = loadStore();
  if (!st.howtoSeen) { mode = 'howto'; showOverlay('howto'); return; }
  beginRun();
}
function closeHowto() {
  const st = loadStore(); st.howtoSeen = true; saveStore(st);
  S('ui'); beginRun();
}
function beginRun() {
  keys.clear();
  newRun();
  mode = 'play'; document.body.classList.add('playing');
  showOverlay(null);
}
function resetPointers() { stick.id = null; stick.vx = stick.vy = 0; bellTouch.id = null; keys.clear(); }
// ひと休みでは指とキーの状態も消す（戻ったときに勝手に泳ぎ続けない。QA）
function pauseGame() { if (F) { F.charging = false; F.preview = null; } resetPointers(); silence(); mode = 'pause'; showOverlay('pause'); }
function resumeGame() { S('ui'); keys.clear(); mode = 'play'; showOverlay(null); }
function toTitle() {
  S('ui'); S('setLayers', 0); silence();
  mode = 'title'; F = null; run = null; document.body.classList.remove('playing');
  refreshTitle(); showOverlay('title');
}
$('startBtn').onclick = () => startGame();
// 「タップして始める／画面をクリックして始める」：タイトルの何もない所のタップで、音を有効にしていつもの潜行を始める（千早 M-2）
// ボタンとその並び（難易度・ランキング・設定/用語）の上は除く（押し間違いで始まらないように）
$('title').addEventListener('click', e => {
  if (mode !== 'title' || !$('title').classList.contains('show')) return;
  if (e.target.closest('button, a, input, select, textarea, label, .diff, .rk-open, .pnl-open')) return;
  initAudio(); startGame();
});
// 潜行を始める口（柏木の ranking.js などから）：window.kodama.startRun({ mode: 'normal' })。今日の洞窟はなくした（program8）ので 'normal' 以外は false
function startRun({ mode: m = 'normal' } = {}) {
  if (m !== 'normal' || (mode !== 'title' && mode !== 'result')) return false;
  startGame();
  return true;
}
window.kodama = Object.assign(window.kodama || {}, { startRun });
// lastSummary は getter のまま置く（Object.assign だと作った時点の null が写るだけになる）
Object.defineProperty(window.kodama, 'lastSummary', { get: () => lastSummary, enumerable: true, configurable: true });
$('diveBtn').onclick = e => { e.stopPropagation(); closeHowto(); };
$('howto').addEventListener('pointerdown', e => { if (mode === 'howto' && e.target.id !== 'diveBtn') closeHowto(); });
$('againBtn').onclick = () => { S('ui'); beginRun(); };
$('resumeBtn').onclick = resumeGame;
$('restartBtn').onclick = () => { S('ui'); S('setLayers', 0); beginRun(); };
$('quitBtn').onclick = toTitle;
$('toTitleBtn').onclick = toTitle;
$('surfYesBtn').onclick = e => { if (mode === 'surface' && !surfaceGuarded(e)) surfaceRun(); };
$('surfNoBtn').onclick = e => { if (mode === 'surface' && !surfaceGuarded(e)) closeSurface(); };
$('pauseBtn').onclick =() => { if (mode === 'play') pauseGame(); else if (mode === 'pause') resumeGame(); };
document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
  diffKey = b.dataset.diff; S('ui');
  const st = loadStore(); st.diff = diffKey; saveStore(st);
  refreshTitle();
});

function rankOf(score) { for (const r of RANKS) if (score >= r[0]) return r; return RANKS[RANKS.length - 1]; }
function refreshTitle() {
  const st = loadStore();
  // 難易度ごとの記録（15-8）。無ければ前からある best を出す（互換）
  const bd = (st.bestDepth || {})[diffKey], bs = (st.bestScore || {})[diffKey], bb = (st.bestBand || {})[diffKey];
  $('bestLine').textContent = bd ? `${DIFFICULTY[diffKey].name}の記録　最深 第${bd}層${bb ? '（' + bb + '）' : ''}　${bs || 0}点`
    : st.best ? `自己ベスト　${st.best.score}点　最深 第${st.best.depth}層` : 'まだ潜ったことがない';
  document.querySelectorAll('[data-diff]').forEach(b => b.classList.toggle('sel', b.dataset.diff === diffKey));
  $('diffDesc').textContent = DIFFICULTY[diffKey].desc;
}
refreshTitle();

function rawScore() {
  return SCORE_DEPTH * run.depth + SCORE_SHELL * run.shells + run.quiet + run.unnoticed + run.whisper + run.breathBonus + FEAT.RELIC_SCORE * run.relics
    + AN.ANOMALY_BONUS * run.anomalies + run.filler + run.lamp + run.surface + run.bellPts + run.deepPts + Math.round(run.multExtra);
}
function totalScore() { return Math.round(rawScore() * DIFFICULTY[run.diff].score); }

// 記録（15-8）：kodamakuguri-v1 の中に bestDepth・bestScore（難易度ごと）を足す。
// 前からある best（{score, depth, rank}）・plays・diff・howtoSeen はそのまま残し、best も今までどおり更新する（互換）
function recordRun(total, reached, band, rank) {
  const st = loadStore();
  const dk = run.diff;
  st.bestDepth = st.bestDepth && typeof st.bestDepth === 'object' ? st.bestDepth : {};
  st.bestScore = st.bestScore && typeof st.bestScore === 'object' ? st.bestScore : {};
  st.bestBand = st.bestBand && typeof st.bestBand === 'object' ? st.bestBand : {};
  const newDepth = reached > (st.bestDepth[dk] || 0);
  const newScore = total > (st.bestScore[dk] || 0);
  if (newDepth) { st.bestDepth[dk] = reached; st.bestBand[dk] = band; }
  if (newScore) st.bestScore[dk] = total;
  const isBest = !st.best || total > st.best.score;
  st.plays = (st.plays || 0) + 1;
  if (isBest) st.best = { score: total, depth: Math.max(reached, st.best ? st.best.depth : 0), rank };
  else st.best.depth = Math.max(st.best.depth || 0, reached);
  delete st.daily;   // 今日の洞窟（なくした。program8）の記録が残っていたら消す
  saveStore(st);
  return { newDepth, newScore, isBest };
}

// surfaced：凪の間の「浮上の口」から浮上して終えた（15-7・program3 の案）
function endRun(surfaced) {
  run.cleared = !!surfaced;
  mode = 'result'; document.body.classList.remove('playing');
  silence();
  S(surfaced ? 'clear' : 'gameOver');
  if (!run.segClosed) closeSeg();   // 要約：最後の層（または凪の間。浮上の点はここ。一枚の絵を見せたときは surfaceRun で閉じた）
  const total = totalScore();
  const [, rank, word] = rankOf(total);
  const reached = F.idx + 1;   // 到達した層（灯籠が尽きた層。凪の間なら、その前に抜けた層）
  const band = bandOf(reached);
  const rdef = F.rest ? floorDef(reached) : F.def;
  const rec = recordRun(total, reached, band.name, rank);
  $('resTitle').textContent = surfaced ? '水面へ、帰ってきた' : `${band.name}で、潜行を終えた`;   // 文：星野 design6
  $('resLine').textContent = `第${rdef.num}層　${rdef.name}${band.id === 'asase' ? '（' + band.name + '）' : ''}${surfaced ? 'から戻った。' : 'まで潜った。'}`;
  $('resRank').textContent = rank;
  $('resRankWord').textContent = reached > 60 ? DEEP_TEXT.deepRank : word;   // 60層より下で終えたとき（design8 3-1）
  const dd = DIFFICULTY[run.diff];
  const surfPts = Math.round(run.surface * (run.surfaceMult || 1));
  const deepExtra = Math.round(run.multExtra - (surfPts - run.surface));
  const rows = [
    [`抜けた層　${run.depth}`, SCORE_DEPTH * run.depth],   // 「着いた層（第N層）」と食い違って見えないよう言い換え（目黒 軽微2。点は同じ）
    [`鳴り貝　${run.shells}個`, SCORE_SHELL * run.shells],
    ['静けさ', run.quiet],
    [`気づかれず　${run.unnoticedFloors}層`, run.unnoticed],
    ['ささやき拾い', run.whisper],
    ['息の余り', run.breathBonus],
    [`${FEAT_TEXT.resRelic}　${run.relics}個`, FEAT.RELIC_SCORE * run.relics],
    ...(run.anomalies ? [[`異変　${run.anomalies}層`, AN.ANOMALY_BONUS * run.anomalies]] : []),
    ...(run.filler ? [['息の泡', run.filler]] : []),
    ...(run.lamp ? [['古い灯籠', run.lamp]] : []),
    ...(run.bellPts ? [['大鐘　鳴らした', run.bellPts]] : []),
    ...(run.deepPts ? [[`還らず　${run.deepPts / DEEP_FLOOR_SCORE}層`, run.deepPts]] : []),
    // art11（千早 L-5）：点の欄が空に見えないよう、HUD と同じ金の釣鐘の小さな絵を置く
    ...(run.bellMark ? [['釣鐘の印', '<svg viewBox="0 0 12 12" width="14" height="14" role="img" aria-label="釣鐘の印" style="vertical-align:-2px;color:#c9a46a"><path d="M6 1.2c.5 0 .8.3.8.7v.4c1.6.4 2.6 1.8 2.6 3.6v2.3l1 1.1v.6H1.6v-.6l1-1.1V5.9c0-1.8 1-3.2 2.6-3.6v-.4c0-.4.3-.7.8-.7z" fill="currentColor"/><circle cx="6" cy="10.6" r="1" fill="currentColor"/></svg>']] : []),
    // 浮上は倍率込みの数で出す（確かめ画面の点とそろえる。目黒 軽微4）。その分は「深さの倍率」の行から除く
    ...(run.surface ? [[`浮上　灯籠${Math.round(run.surface / SURFACE_LANTERN_SCORE)}つ ×${(run.surfaceMult || 1).toFixed(1)}`, surfPts]] : []),
    ...(deepExtra >= 1 ? [['深さの倍率', '+' + deepExtra]] : []),
    ...(run.boons.length ? [[`${FEAT_TEXT.resBoons}　${FX.boonNames(run.boons).join('・')}`, '']] : []),
    [`難易度　${dd.name}　×${dd.score.toFixed(1)}`, ''],
  ];
  $('resTable').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('') +
    `<tr class="total"><td>合計</td><td>${total}</td></tr>`;
  // 浮上で終えたとき：一行の下に「鐘の音は、まだ下から聞こえる。」（DESIGN 7-11 #17）
  // 釣鐘の印を持って浮上したときは「鐘は、まだ呼んでいる。」（星野 design9 案1）
  if (surfaced) $('resLine').insertAdjacentHTML('beforeend', `<br><span style="font-size:0.85em;opacity:0.7">${run.bellMark ? '鐘は、まだ呼んでいる。' : '鐘の音は、まだ下から聞こえる。'}</span>`);
  const st = loadStore();
  // 最深記録と点の自己ベストは行を分ける（目黒 軽微5）
  const bestLines = [rec.newDepth ? `最深記録更新　第${reached}層` : `最深記録　第${(st.bestDepth || {})[run.diff] || reached}層`];
  if (rec.newScore) bestLines.push(`点の自己ベスト更新　${total}点`);
  $('resBest').innerHTML = bestLines.join('<br>');
  floaters.length = 0;   // 結果画面の後ろに、できごとの文字を残さない（目黒 軽微3）
  showOverlay('result');
  emitRunEnd(makeRunSummary(surfaced, total));   // ランキングへ送る材料（送るかどうか・debug の扱いは柏木の側）
}

function msg(text, dur = 1.5, col = COL.TEXT) { floaters.push({ text, t0: now, dur, col }); }

// ---------- 階層の進行 ----------
function completeFloor() {
  if (F.rest) { completeRest(); return; }
  // 静けさ：異変「先人の灯」の層は ×0.5（15-6）
  const quiet = Math.round(QUIET_MAX * Math.max(0, Math.min(1, 1 - (F.loudSum - QUIET_FREE) / QUIET_SCALE)) * (F.def.quietMult || 1));
  const unnoticed = F.def.creatures > 0 && !F.chased ? UNNOTICED_BONUS : 0;
  const bb = Math.round(Math.max(0, F.breath) * BREATH_BONUS_RATE);
  run.quiet += quiet; run.unnoticed += unnoticed; run.breathBonus += bb; if (unnoticed) run.unnoticedFloors++;
  run.depth++;
  run.floorLog.push({ floor: F.idx + 1, band: F.def.band, anomaly: F.anomaly || null, quiet, unnoticed, breath: bb, loud: +F.loudSum.toFixed(2), time: +(now - F.startedAt).toFixed(1) });
  F.charging = false; S('charge', 0);
  // 遺り鈴を持って底門を抜けた：点が入り、沈む白い演出の途中で恵みを選ぶ（15-5：第3層も選ぶ。終わりは無いので全層）
  const relicHome = !!(F.relic && F.relic.got);
  if (relicHome) run.relics++;
  const anom = F.anomaly ? AN.ANOMALY_BONUS : 0;   // 異変のある層を抜けた（15-6）
  if (anom) run.anomalies++;
  // 深さの倍率など（15-8）：この層で得た点（深さ・静けさ・気づかれず・息の余り・遺り鈴・異変）に倍率
  addMultExtra(SCORE_DEPTH + quiet + unnoticed + bb + (relicHome ? FEAT.RELIC_SCORE : 0) + anom);
  run.floorLog[run.floorLog.length - 1].relic = relicHome;
  run.floorLog[run.floorLog.length - 1].mult = +floorMult().toFixed(2);
  // 第3便：20層の底門を抜けたら釣鐘の印。40層から（還らず）は層を抜けるごとに素点 +500（design8 1-5・4-1）
  if (F.def.bell && !run.bellMark) { run.bellMark = true; markSeen('term', 'tsurigane'); later.push({ t: now + 0.3, fn: () => msg(BELL_TEXT.mark, 2.4, COL.LANTERN) }); }
  if (F.idx + 1 >= KAERAZU_FROM) { run.deepPts += DEEP_FLOOR_SCORE; addMultExtra(DEEP_FLOOR_SCORE); }
  closeSeg();   // 要約：この層の所要秒と点（遺り鈴の恵み「息の泡」の点は次の区切りに入る）
  // 潜行に終わりは無い（15-8）。底門を抜けると、次の層へ続く
  F.ending = 0.9;
  // 層帯の切れ目（3・6・9層）と無明の5層ごと（14・19…層）の後は、凪の間を挟む（15-7）
  const toRest = restAfter(F.idx + 1);
  if (!toRest) S('descend', F.idx + 1);   // 0始まりの次の層の番号（audio.js の約束）。凪の間へは biome('rest')
  if (relicHome) later.push({ t: now + 0.5, fn: () => openBoon() });
  // 凪の間へ入るときは、この層（通った道・見た壁）を残しておく：そこで浮上したら、この層の全体像を見せる（一枚の絵）
  later.push({ t: now + 0.9, fn: () => { if (toRest) { run.prevF = F; buildRest(F.idx + 1); } else { buildFloor(F.idx + 1); F.fromDescend = true; } } });
}

// 凪の間の底門（さらに潜る）：恵みを3つから選び（遺り鈴が無くても）、次の層へ（15-7）
function completeRest() {
  F.charging = false; S('charge', 0);
  if (F.homeLight) run.homeSpent = true;   // 帰り道の灯：浮上せずに潜ったら、もう効かない
  closeSeg();   // 要約：凪の間（古い灯籠の点など）
  F.ending = 0.9;
  const next = F.nextIdx;
  S('descend', next);   // 凪の間から出たら、次の層の番号で descend（sound4.md）
  later.push({ t: now + 0.5, fn: () => openBoon(REST_BOON_CHOICES, '灯籠の火が、三つの道を照らした。') });   // 文：星野 design6
  later.push({ t: now + 0.9, fn: () => { buildFloor(next); F.fromDescend = true; } });
}

// 凪の間の「浮上の口」に触れた：確かめの画面（灯籠を抱えて浮上するか、点のために潜るか）
function openSurface() {
  if (mode !== 'play') return;
  const pts = Math.round(SURFACE_LANTERN_SCORE * (run.lanterns + (F.homeLight ? FEAT.BOON_HOME_LANTERN : 0)) * floorMult());   // 結果の内訳と同じ倍率（floorMult）で
  $('surfNote').innerHTML = `灯籠${run.lanterns}つを抱えて帰る。${F.homeLight ? '（帰り道の灯で、もう一つ）' : ''}　+${pts}点<br>潜行は、ここで終わる。`;
  mode = 'surface'; silence(); resetPointers();
  F.charging = false; F.preview = null;
  floaters.length = 0;   // 確かめ画面の後ろに、できごとの文字を残さない
  surfaceOpenedAt = performance.now();
  showOverlay('surface'); S('ui');
}
let surfaceOpenedAt = -1e9;
// 出てから OVERLAY_GUARD 秒は確かめ画面のボタンを無視（出た瞬間のタップで潜行が終わらないように。千早 M-4）
const surfaceGuarded = e => !!(e && e.isTrusted) && performance.now() - surfaceOpenedAt < OVERLAY_GUARD * 1000;   // 人の click だけ（プログラムの click は通す）
function closeSurface() {
  S('ui'); keys.clear(); mode = 'play'; showOverlay(null);
  // 口から少し押し戻す（すぐにまた開かないように）
  F.p.y += 2.0; F.p.vx = F.p.vy = 0; F.surfaceCool = now + 1.0;
}
function surfaceRun() {
  run.surface = SURFACE_LANTERN_SCORE * (run.lanterns + (F.homeLight ? FEAT.BOON_HOME_LANTERN : 0));   // 恵み「帰り道の灯」：次の凪の間だけ、灯籠を1つ多く数える
  run.surfaceMult = floorMult();
  addMultExtra(run.surface);   // ×深さの倍率（15-8 と同じ入れ方）
  showOverlay(null);
  mode = 'play';
  // 一枚の絵：凪の間の直前の層の全体像（通った道・見た壁が層の色で光る）を3秒見せてから結果へ。
  // 要約の区切りと時間はここで閉じる（絵の3秒は数えない）。タップ／キーで飛ばせる。灯籠が尽きたときは出さない
  const pv = run.prevF;
  if (!pv) { endRun(true); return; }
  closeSeg(); run.segClosed = true; run.endNow = now;
  silence(); resetPointers(); floaters.length = 0; later.length = 0;
  F = pv; run.prevF = null;
  Object.assign(F, { finale: FINALE_TIME, ending: 0, dying: 0, intro: 0, charging: false, preview: null, fhint: null, fhintQ: [] });
  cam.x = F.p.x; cam.y = F.p.y;
}
const FINALE_TIME = 3;   // 一枚の絵の長さ（秒。draw の引き方はこの値を前提にしている）

// 持てる鳴り石の数（恵み「石の袋」で +2）
function stoneMax() { return STONE_MAX + FX.boonMods(run.boons).stoneMaxAdd; }

// 恵みの選択画面（DESIGN 4-10）。開いている間は時間が止まる（mode = 'boon'）。選ぶまで閉じない
// count：札の数（遺り鈴は BOON_CHOICES=2、凪の間は REST_BOON_CHOICES=3）。line：見出しの下の一行
function openBoon(count = FEAT.BOON_CHOICES, line = FEAT_TEXT.boonLine) {
  const rng = makeRng((run.seed ^ Math.imul(F.idx + 1, 0x9E3779B1) ^ (F.rest ? 0x3e57 : 0)) >>> 0);
  const choices = FX.pickBoonChoices(run.boons, rng, F.idx + 2, count);   // これから入る層で解禁された段から（15-5）
  if (!choices.length) return;
  choices.forEach(b => markSeen('boon', b && b.id || b));   // 札に出た恵みは「出会った」（用語画面）
  $('boonLine').textContent = line;
  $('boonHowPc').textContent = 'クリック、または ' + choices.map((_, k) => k + 1).join('／');
  mode = 'boon'; silence(); resetPointers();
  FX.openBoonChoice(choices, (id) => {
    applyBoon(id);
    if (mode === 'boon') mode = 'play';
  }, (kind, i) => { if (kind === 'show') S('boonShow'); else if (kind === 'pick') S('boonPick', i); else S('ui'); });
}
// 選んだ瞬間に今の値にも反映（倍率は次の buildFloor でもかけ直す）
function applyBoon(id) {
  if (!id) return;
  // 埋め草「息の泡」：持ち物に入れず、息を満たして点だけ（倍率はその層のもの）
  if (id === FX.FILLER_BOON.id) {
    run.filler += FEAT.BOON_FILLER_SCORE; addMultExtra(FEAT.BOON_FILLER_SCORE);
    F.breath = F.breathMax; return;
  }
  const b = FX.boonById(id);
  if (!b || FX.boonCount(run.boons, id) >= (b.stack ? FEAT.BOON_STACK_MAX : 1)) return;
  run.boons.push(id);
  F.bm = FX.boonMods(run.boons);
  if (id === 'stones') run.stones = Math.min(stoneMax(), run.stones + FEAT.BOON_STONE_GIFT);
  if (id === 'lung') { F.breathMax *= FEAT.BOON_BREATH_MULT; F.breath = F.breathMax; }
  if (id === 'greed') { F.breathMax *= FEAT.BOON_GREED_BREATH_MULT; F.breath = Math.min(F.breath, F.breathMax); }
  if (id === 'echo') F.echoLife *= FEAT.BOON_ECHO_LIFE_MULT;
  if (id === 'lantern') run.lanterns = Math.min(FEAT.BOON_LANTERN_MAX, run.lanterns + FEAT.BOON_LANTERN_ADD);
  if (id === 'bigbell') F.radiusMult *= FEAT.BOON_PING_RADIUS_MULT;
  if (id === 'clearear') CREATURE_REVEAL_TIME = CREATURE_REVEAL_BASE * F.bm.revealMult;
  if (id === 'shadowstitch') for (const u of F.utsuros || []) { u.speedMult *= FEAT.BOON_UTSURO_SPEED_MULT; u.eatMult *= FEAT.BOON_UTSURO_EAT_MULT; }   // 影縫い（15-5）
}

function loseLantern(reason) {
  run.lanterns--;
  S('caught');
  F.redAt = now;
  F.charging = false; F.preview = null; S('charge', 0);
  if (run.lanterns <= 0) {
    msg(reason, 1.5, '#ff8a9a');
    F.dying = 1.4; silence();
    return;
  }
  msg(reason, 1.5, '#ff8a9a');
  later.push({ t: now + 0.9, fn: () => msg('灯籠が消えた。気泡だまりから、もう一度。', 2.0) });
  F.p.x = F.checkpoint.x; F.p.y = F.checkpoint.y; F.p.vx = F.p.vy = 0;
  F.breath = F.breathMax; F.breathWarned = false;
  F.invuln = RESPAWN_INVULN;
  FX.weepRespawn(F);   // 泣き貝は持ったまま、鳴くまでの間は最初から
  for (const m of F.mimis) {
    if (Math.hypot(m.x - F.checkpoint.x, m.y - F.checkpoint.y) < 8) m.reset(m.spawn.x, m.spawn.y);
    else if (m.caughtNow) m.forget();
    m.caughtNow = false;
  }
  if (F.slumber && !F.slumber.awake) F.mimis.forEach(m => { if (!F.bell || m.sleeper) m.sleep(); });   // 眠りの層でまだ誰も起きていなければ、眠ったまま（大鐘の間は眠る4体だけ）
  deepRespawn();
  if (F.bellRes) F.bellRes.left = 0;   // 大鐘の間：灯籠を失ったら残り音は止まる（底門は開いたまま。design8 1-4）
}

// ウツロに触れた：「声を喰われる」（15-4）。灯籠は奪わない。鈴が UTSURO_VOICE_LOSS 秒鳴らせず、息 −UTSURO_BREATH_DRAIN 秒
function voiceEaten(u) {
  F.utsuroHitAt = now; F.voiceAt = now;
  markSeen('foe', 'utsuro');   // 用語画面の「棲むもの」（かわし方 utsuro_tip もこれで見える）
  F.muteUntil = now + UTSURO.UTSURO_VOICE_LOSS;
  F.breath -= UTSURO.UTSURO_BREATH_DRAIN;
  run.voiceLost++;
  if (F.charging) { F.charging = false; F.preview = null; S('charge', 0); }
  S('utsuroEat', Math.max(-1, Math.min(1, (u.x - F.p.x) / 12)));
  msg('声を、喰われた。', 2.0, '#c9b8d8');   // DESIGN 7-5（4-5 と同じ場所）。色は白石が仕上げる
}

// ---------- 第3便（design8）：大鐘の間と、その下の層 ----------
// 帯ごとの異変（anomalies.js の表に無いもの。名前・告知は anomInfo で一緒に引く）
const DEEP_ANOM = {
  stillbell: { name: '止んだ鐘', line: '鐘が、鳴らない。', band: 'kaneura', from: 22 },
  second: { name: '二人目', line: '後ろに、もう一人いる。', band: 'utsushimi', from: 31 },
  straygate: { name: '迷い門', line: '底門が、落ち着かない。', band: 'kaerazu', from: 41 },
};
const DEEP_ANOM_SHARE = 0.3;    // 21層から：異変の出る層のうち、帯の異変になる割合（初期値）
const MAYOIMON_EVERY = 40;      // 迷い門：開いた底門が移る間隔（秒）
function anomInfo(id) { return id ? (AN.ANOMALIES[id] || DEEP_ANOM[id] || null) : null; }
// 21層から：出るかどうかと無明の異変は anomalies.js（無明の確率）、そのうち DEEP_ANOM_SHARE を帯の異変に（seed で決まる）
function pickDeepAnomaly(n, base, seed, prev) {
  const id = AN.pickAnomaly(n, 'mumyo', seed, prev);
  if (!id) return null;
  const r = makeRng((seed ^ 0xdee9 ^ Math.imul(n, 0x27d4eb2d)) >>> 0); r(); r();
  const own = Object.keys(DEEP_ANOM).find(k => DEEP_ANOM[k].band === base.band && n >= DEEP_ANOM[k].from);
  return own && own !== prev && r() < DEEP_ANOM_SHARE ? own : id;
}
function applyDeepAnomaly(def, id) {
  if (!DEEP_ANOM[id]) return def;
  const d = { ...def, anomaly: id };
  if (id === 'stillbell') d.yoin = 0;             // 余韻が来ない（鐘守も動かない）
  if (id === 'second') d.nisugata2 = true;      // 似姿がもう1体（10秒前をなぞる）
  if (id === 'straygate') d.mayoimon = MAYOIMON_EVERY;
  return d;
}
// 層じゅうの壁を、(cx,cy) から waveTime 秒で広がる波のように一度だけ照らす（残響の仕組みをそのまま使う。点滅ではない）
function lightAllWalls(cx, cy, waveTime, str) {
  const { w, h, grid } = F.cave, ec = F.echo, maxR = Math.hypot(w, h);
  for (let i = 0; i < w * h; i++) {
    if (grid[i] !== ROCK) continue;
    const x = i % w, y = (i / w) | 0;
    if (!((x > 0 && grid[i - 1] !== ROCK) || (x < w - 1 && grid[i + 1] !== ROCK) || (y > 0 && grid[i - w] !== ROCK) || (y < h - 1 && grid[i + w] !== ROCK))) continue;
    const t = now + Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / maxR * waveTime;
    if (ec.litAt[i] < t) { ec.litAt[i] = t; ec.litStr[i] = str; ec.litB[i] = 0; }
  }
}

// ---- 大鐘の間（1章） ----
function initBellFloor(cave, ccfg) {
  F.bell = { x: cave.bell.x, y: cave.bell.y, rung: false, rungAt: -1e9, flashAt: -1e9, seen: false, farHinted: false, gateHinted: false };
  F.bellCfg = { ...ccfg, CHASE_SPEED: Math.min(CHASE_SPEED_CAP, ccfg.CHASE_SPEED * BELL_CHASE_MULT) };   // 上限 4.0 は変えない
  F.bellRes = null;
  // 眠る4体は異変「眠り」と同じ（強さ0.5以上が誰かに届けば、眠っている皆が起きる）。起きている2体はふつうに聞く
  F.slumber = { wake: 0.5, awake: false };
  for (const k of cave.sleepers || []) { const m = F.mimis[k]; if (m) { m.sleeper = true; m.sleep(); } }
}
// doPing から：鐘を照らした／遠くの音が届いた／そばで強く打った
function bellHeard(x, y, str, source, hf, hr, cast) {
  const b = F.bell;
  if (!b) return;
  const i = Math.floor(b.y) * F.cave.w + Math.floor(b.x);
  const vd = cast.cellDist[i];
  if (vd < Infinity) later.push({ t: now + vd / WAVE_SPEED, fn: () => { b.flashAt = now; if (!b.seen) { b.seen = true; featHint('bell', BELL_TEXT.seen); } markSeen('term', 'oogane'); } });
  if (b.rung || source === 'auto') return;
  if (source === 'player' && Math.hypot(x - b.x, y - b.y) <= BELL_STRIKE_R) {
    if (str >= BELL_STRIKE_STR) { ringBell(); return; }
    msg(BELL_TEXT.weak, 2.0); return;   // そばでも弱いと鳴らない：理由を一言（千早 M-1）
  }
  if (hf[i] <= hr) {
    S('bellHum', Math.max(0, 1 - hf[i] / Math.max(1, hr)));
    if (!b.farHinted && Math.hypot(x - b.x, y - b.y) > BELL_STRIKE_R) { b.farHinted = true; later.push({ t: now + hf[i] / WAVE_SPEED, fn: () => msg(BELL_TEXT.far, 2.4) }); }
  }
}
function ringBell() {
  const b = F.bell;
  b.rung = true; b.rungAt = now; b.flashAt = now; b.seen = true;
  run.bellPts += BELL_SCORE; addMultExtra(BELL_SCORE);
  S('greatBell');
  clearHint('bell');
  // 鐘の波：層全体へ BELL_WAVE_TIME 秒で広がる輪と、壁を一度だけ淡く照らす光（calm では明るさ ×0.6）
  const maxR = Math.hypot(F.cave.w, F.cave.h), k = settings.calm ? 0.6 : 1;
  F.rings.push({ x: b.x, y: b.y, t0: now, col: FCOL.RELIC, speed: maxR / BELL_WAVE_TIME, max: maxR, a: 0.5 * k });
  lightAllWalls(b.x, b.y, BELL_WAVE_TIME, 0.6 * k);
  // 底門が開く（層の端。開いた光と音が届く）
  F.gate.open = true; F.gate.seen = true;
  later.push({ t: now + BELL_WAVE_TIME, fn: () => { S('gateOpen'); F.rings.push({ x: F.gate.x, y: F.gate.y, t0: now, col: C.SHELL, speed: 30, max: 90, a: 0.5 * k }); } });
  // 全員が起きて鐘へ（追う速さ ×1.1。着くまで覚えている）
  if (F.slumber) F.slumber.awake = true;
  for (const m of F.mimis) { m.cfg = F.bellCfg; m.forget(); m.hear({ x: b.x, y: b.y, strength: 1 }); m.memory = 60; m.atBell = false; m.flashAt = now; }
  F.chased = true;
  F.bellRes = { next: now + BELL_RES_EVERY, left: Math.round(BELL_RES_LEN / BELL_RES_EVERY) };
  markSeen('term', 'nokorioto');
  msg(BELL_TEXT.rung, 2.2, COL.LANTERN);
  addArrow(F.gate.x, F.gate.y, C.HINT_ARROW, BELL_GATE_ARROW);   // 底門の向き（画面の外でも分かるように。千早 M-2）
  later.push({ t: now + 1.8, fn: () => msg(BELL_TEXT.after, 2.6) });
}
// 毎フレーム：閉じた底門のひとこと、鐘に着いたミミナリ、残り音（2.5秒ごと。苔の上では漏れない。Shift は効かない）
function updateBell() {
  const b = F.bell, p = F.p;
  if (!b.rung) {
    if (!b.gateHinted && Math.hypot(F.gate.x - p.x, F.gate.y - p.y) < 4) { b.gateHinted = true; msg(BELL_TEXT.gate, 2.6); }
    return;
  }
  for (const m of F.mimis) if (!m.atBell && Math.hypot(m.x - b.x, m.y - b.y) < BELL_ARRIVE_R) m.atBell = true;
  const R = F.bellRes;
  if (!R || R.left <= 0 || now < R.next) return;
  R.left--; R.next += BELL_RES_EVERY;
  if (inMoss(p.x, p.y)) {
    F.rings.push({ x: p.x, y: p.y, t0: now, col: FCOL.RELIC, speed: 0.8, max: 0.7, a: 0.3 });   // 苔に吸われる（外へ漏れない）
  } else {
    S('bellResidue', false);
    F.rings.push({ x: p.x, y: p.y, t0: now, col: FCOL.RELIC, speed: 2.4, max: BELL_RES_RING * 1.6, a: 0.55 });
    const hf = distanceField(F.cave, p.x, p.y, { maxDist: BELL_RES_HEAR, mossBlocks: true });
    // 鐘に着いたものは、残り音をたどる（距離に関係なく）。まだ着いていないものは、聞こえる距離なら向かう
    for (const m of F.mimis) if (m.state !== 'sleep' && (m.atBell || hf[m.cell()] <= BELL_RES_HEAR)) m.hear({ x: p.x, y: p.y, strength: BELL_RES_STR });
  }
  if (R.left === 0) { S('bellResidueEnd'); msg(BELL_TEXT.end, 2.4); }
}
function bellResidueOn() { return !!(F && F.bellRes && F.bellRes.left > 0); }

// ---- 鐘裏・写し身・還らず（design8 2章・3章）。描画が見るのは F.deep と F.yoin（drawDeep） ----
const YOIN_MASK = 2.0, YOIN_RISE = 0.4, YOIN_STR = 0.45;     // 余韻：鈴が聞かれない秒、壁が明けるまで、明るさ
const KANEMORI_STEP = 6, KANEMORI_TIME = 2.0, KANEMORI_FIELD = 48;   // 鐘守：余韻の間に進む最大セル・秒・音をたどる最大距離
const CBELL_R = 8, CBELL_COOL = 4, CBELL_STR = 0.5;            // 割れ鐘：見える範囲・鳴り直すまで・明るさ
const NISU_SAMPLE = 0.1, NISU_CUE = 3, NISU_SAFE = 5;            // 似姿：通り道を覚える間隔・湧く前ぶれの秒・湧くとき自分から離れている距離                                       // 似姿：通り道を覚える間隔（秒）
const KUCHI_DELAY = 1.5, KUCHI_MIN = 12, KUCHI_MAX = 20, KUCHI_COOL = 3, KUCHI_STR = 0.5, KUCHI_DOTS = 40;   // 口真似
const FALSE_BUBBLE_BREATH = 6;                                 // 徒泡：触れると息 −6秒
const HIGUI_NEAR = 4, HIGUI_COLD_TIME = 5, HIGUI_REPATH = 0.4;  // 灯喰い：近い距離、灯籠が消えるまで、道を引き直す間隔
const COLD_REST_WAIT = 30;                                     // 冷えた凪の間：古い灯籠に火が移るまで（秒）
const GLITCH_CHAR = 3, GLITCH_BLANK = 5;                       // 3章：文字が一つ違う秒、層の数字が空白の秒
const DEEP_TEXT = {
  waregane: '欠けた鐘。鳴らせば、何かが来る。', falseBubble: '泡ではなかった。', higui: '灯籠が、冷えていく。', higuiLost: '灯籠が、冷えきった。',
  coldPoem: '灯籠は、もう冷たい。', coldHint: 'ここでは、何も聞いていない。たぶん。', coldLamp: '灯籠は、まだ冷たい。',
  mirage: n => n >= 60 ? 'どこへ行くの。' : n >= 50 ? 'まだ、帰さない。' : '光は、消えた。',
  deepRank: 'まだ、そこにいるの。',
  shellsongYoin: '貝の声は、鐘にまぎれない。',
};
// 置き場所：入口から BFS で minD 以上の水のセル。edge なら岩に接するセルだけ。ほかの物から sep 以上離して n 個
function deepSpots(cave, n, rng, minD, sep, avoid, edge = false) {
  if (!n) return [];
  const { w, grid } = cave, df = distanceField(cave, cave.start.x, cave.start.y);
  let cand = [];
  for (let i = 0; i < df.length; i++) {
    if (grid[i] === ROCK || !(df[i] >= minD && df[i] < Infinity)) continue;
    if (edge && !(grid[i - 1] === ROCK || grid[i + 1] === ROCK || grid[i - w] === ROCK || grid[i + w] === ROCK)) continue;
    cand.push(i);
  }
  if (!cand.length) for (let i = 0; i < df.length; i++) if (grid[i] !== ROCK && df[i] >= 6 && df[i] < Infinity) cand.push(i);
  const out = [];
  for (let k = 0; k < n && cand.length; k++) {
    let pick = null;
    for (let t = 0; t < 60 && !pick; t++) {
      const i = cand[Math.floor(rng() * cand.length)];
      const o = { x: i % w + 0.5, y: Math.floor(i / w) + 0.5 };
      if ([...avoid, ...out].every(a => Math.hypot(a.x - o.x, a.y - o.y) >= (t < 40 ? sep : sep / 2))) pick = o;
    }
    if (pick) out.push(pick);
  }
  return out;
}
// 距離の場をたどって1歩（4近傍で値の小さい方のセルの中心へ）。動けなければ false
function stepDown(o, field, step) {
  const { w, h } = F.cave, cx = Math.floor(o.x), cy = Math.floor(o.y);
  let best = cy * w + cx, bv = field[best];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const j = y * w + x;
    if (field[j] < bv) { bv = field[j]; best = j; }
  }
  const tx = best % w + 0.5, ty = Math.floor(best / w) + 0.5, dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy);
  if (d < 1e-3) return false;
  const s = Math.min(step, d); o.x += dx / d * s; o.y += dy / d * s;
  return true;
}
function initDeepFloor(def, cave, ccfg) {
  F.deep = null; F.yoin = null;
  if ((F.idx + 1) < KANEURA_FROM) return;
  const rng = makeRng(((run.seed + (F.idx + 1) * 7919) ^ 0xdeeb) >>> 0);
  const bm = F.bm, n = F.idx + 1;
  const avoid = [cave.start, cave.gate, ...cave.shells, ...cave.bubbles];
  const D3 = F.deep = { kanemori: [], cbells: [], nisu: [], hist: [], histStart: now, histT: 0, kuchi: [], fakeDots: [], falseB: [], higui: [], coldT: 0,
    pf: null, pfT: 0, mirages: [], sg: null, glitches: [], yoinSeen: false, higuiHinted: false };
  // 余韻（鐘裏・写し身）。止んだ鐘では来ない＝鐘守も出さない
  if (def.yoin > 0) {
    const every = Math.max(8, def.yoin - bm.yoinMinus);
    F.yoin = { every, next: now + every, at: -1e9, bright: def.yoinBright || 1, far: def.band === 'utsushimi' };
    D3.kanemori = deepSpots(cave, def.kanemori || 0, rng, 20, 12, avoid).map(o => ({ ...o, hx: o.x, hy: o.y, target: null, field: null, left: 0, moveUntil: -1e9, moveAt: -1e9, flashAt: -1e9 }));
  }
  D3.cbells = deepSpots(cave, def.crackedBells || 0, rng, 10, 10, avoid, true).map(o => ({ ...o, rangAt: -1e9, flashAt: -1e9, seen: false }));
  // 写し身・還らず：似姿（20秒前の通り道をなぞる。異変「二人目」は10秒前をもう1体）
  if (def.nisugata) {
    const mk = delay => ({ delay, k: 0, x: cave.start.x, y: cave.start.y, cx: cave.start.x, cy: cave.start.y, on: false, spawnIn: Infinity, flashAt: -1e9 });
    D3.nisu.push(mk(def.nisuDelay + bm.shadowDelay));
    if (def.nisugata2) D3.nisu.push(mk(10 + bm.shadowDelay));
  }
  D3.kuchi = Array.from({ length: def.kuchimane || 0 }, () => ({ cool: 0 }));
  D3.falseB = deepSpots(cave, def.falseBubbles || 0, rng, 15, 8, avoid).map(o => ({ ...o, flashAt: -1e9, seen: false, gone: false }));
  // 還らず：灯喰い・水面の幻・迷い門
  D3.higui = deepSpots(cave, def.higui || 0, rng, 30, 14, avoid).map(o => ({ ...o, hx: o.x, hy: o.y, flashAt: -1e9 }));
  D3.mirages = deepSpots(cave, def.mirages || 0, rng, 15, 10, [...avoid, ...D3.falseB]).map(o => ({ ...o, gone: false }));
  if (def.mayoimon) D3.sg = { every: def.mayoimon, next: null, spots: deepSpots(cave, 6, rng, 25, 12, [cave.start]) };
  // 3章：写し身から HUD の文字が一つ違う（1層に1〜2回）、50層から層の数字が空白に（1層に1回）
  if (n >= UTSUSHIMI_FROM) {
    const c = 1 + (rng() < 0.5 ? 1 : 0);
    for (let k = 0; k < c; k++) D3.glitches.push({ kind: 'char', t: now + 20 + rng() * 90, dur: GLITCH_CHAR });
  }
  if (n >= 50) D3.glitches.push({ kind: 'blank', t: now + 15 + rng() * 80, dur: GLITCH_BLANK });
  // 余韻のある層に異変「貝の歌」：貝の声は余韻の2秒でも聞かれるので一言（目黒 軽微2）
  if (F.yoin && def.anomaly === 'shellsong') later.push({ t: now + 6, fn: () => featHint('shellsongYoin', DEEP_TEXT.shellsongYoin) });
}
function glitchOn(kind) { return !!(F && F.deep && F.deep.glitches.some(g => g.kind === kind && now >= g.t && now < g.t + g.dur)); }
function yoinMask() { return !!(F && F.yoin && now - F.yoin.at < YOIN_MASK); }
// doPing から：深い層のものに音と光が届いた
function deepHeard(x, y, str, source, hf, hr, cast) {
  const D3 = F.deep;
  if (!D3) return;
  const ci = o => Math.floor(o.y) * F.cave.w + Math.floor(o.x);
  const litAt = (o, fn) => { const d = cast.cellDist[ci(o)]; if (d < Infinity) later.push({ t: now + d / WAVE_SPEED, fn: () => { o.flashAt = now; if (fn) fn(o); } }); };
  const masked = source === 'player' && yoinMask();   // 余韻の2秒に鳴らした鈴は、誰にも聞かれない
  // 鐘守：余韻までの間に聞いた最後の音の場所を覚える
  for (const k of D3.kanemori) {
    if (source !== 'auto' && !masked && hf[ci(k)] <= hr) later.push({ t: now + hf[ci(k)] / WAVE_SPEED, fn: () => { k.target = { x, y }; } });
    litAt(k, () => markSeen('foe', 'kanemori'));
  }
  // 割れ鐘：音が届くと小さな余韻（鐘守を呼ぶ）
  for (const cb of D3.cbells) {
    if (source !== 'auto' && source !== 'cbell' && hf[ci(cb)] <= hr && now - cb.rangAt > CBELL_COOL) {
      cb.rangAt = now;
      later.push({ t: now + hf[ci(cb)] / WAVE_SPEED, fn: () => ringCrackedBell(cb) });
    }
    litAt(cb, o => { if (!o.seen) { o.seen = true; featHint('waregane', DEEP_TEXT.waregane); markSeen('term', 'waregane'); } });
  }
  for (const n of D3.nisu) if (n.on) litAt(n, () => markSeen('foe', 'nisugata'));   // 似姿を照らしても何も言わない
  for (const b of D3.falseB) if (!b.gone) litAt(b, o => { o.seen = true; });         // 徒泡：照らしても泡の音はしない
  for (const g of D3.higui) litAt(g, () => markSeen('foe', 'higui'));
  // 口真似：自分の鈴の1.5秒後に、別の場所から偽の鈴
  if (source === 'player') {
    const px = x, py = y;
    for (const q of D3.kuchi) {
      if (now < q.cool) continue;
      q.cool = now + KUCHI_COOL;
      later.push({ t: now + KUCHI_DELAY, fn: () => mimicBell(px, py) });
      break;   // 1回の鈴に1つ（2体いるときは、鳴らす間隔が詰まる）
    }
  }
}
function ringCrackedBell(cb) {
  cb.rangAt = now; cb.flashAt = now;
  const dist01 = Math.max(0, 1 - Math.hypot(cb.x - F.p.x, cb.y - F.p.y) / 24), pan = Math.max(-1, Math.min(1, (cb.x - F.p.x) / 12));
  S('crackedBell', pan, dist01);
  F.echo.add(castRays(F.cave, cb.x, cb.y, CBELL_R, Math.max(90, N_RAYS >> 1), REFLECT_RANGE, 1), now, CBELL_STR, WAVE_SPEED);
  F.rings.push({ x: cb.x, y: cb.y, t0: now, col: FCOL.RELIC, speed: WAVE_SPEED * 0.3, max: 3, a: 0.45 });
  for (const k of F.deep.kanemori) k.target = { x: cb.x, y: cb.y };
}
function mimicBell(px, py) {
  if (!F || !F.deep) return;
  const cave = F.cave, df = distanceField(cave, px, py, { maxDist: KUCHI_MAX });
  const cand = [];
  for (let i = 0; i < df.length; i++) if (df[i] >= KUCHI_MIN && df[i] <= KUCHI_MAX && cave.grid[i] !== ROCK) cand.push(i);
  if (!cand.length) return;
  const i = cand[Math.floor(F.rng() * cand.length)], fx = i % cave.w + 0.5, fy = Math.floor(i / cave.w) + 0.5;
  const pan = Math.max(-1, Math.min(1, (fx - F.p.x) / 12));
  S('mimicBell', pan, Math.max(0, 1 - Math.hypot(fx - F.p.x, fy - F.p.y) / 24));
  markSeen('foe', 'kuchimane');
  // 偽の残響：そこに無い壁（水のセル）に、線を結ばない点だけ
  for (let k = 0; k < KUCHI_DOTS; k++) {
    const a = (k / KUCHI_DOTS) * Math.PI * 2 + F.rng() * 0.1, r = 3 + F.rng() * 3.5;
    const x = fx + Math.cos(a) * r, y = fy + Math.sin(a) * r;
    if (x < 0 || y < 0 || x >= cave.w || y >= cave.h || cave.grid[Math.floor(y) * cave.w + Math.floor(x)] === ROCK) continue;
    F.deep.fakeDots.push({ x, y, t0: now + r / WAVE_SPEED });
  }
  // ミミナリと鐘守は偽の鈴にも向かう
  const { r: hr, field: hf } = hearField(fx, fy, radiusFor(KUCHI_STR));
  for (const m of F.mimis) { const d = hf[m.cell()]; if (m.state !== 'sleep' && d <= hr) later.push({ t: now + d / WAVE_SPEED, fn: () => m.hear({ x: fx, y: fy, strength: KUCHI_STR }) }); }
  for (const k of F.deep.kanemori) if (hf[Math.floor(k.y) * cave.w + Math.floor(k.x)] <= hr) k.target = { x: fx, y: fy };
}
function caughtBy(o, r = CATCH_DIST) { return Math.hypot(o.x - F.p.x, o.y - F.p.y) < r && F.invuln <= 0 && !(DEBUG && dbg.inv); }
function updateDeep(dt) {
  const D3 = F.deep;
  if (!D3 || F.ending > 0 || F.dying > 0) return;
  const p = F.p;
  // 余韻
  const Y = F.yoin;
  if (Y && now >= Y.next && F.intro <= 0) {
    Y.at = now; Y.next = now + Y.every;
    S('yoin', Y.far);
    lightAllWalls(p.x, p.y, YOIN_RISE, YOIN_STR * Y.bright * (settings.calm ? 0.6 : 1));   // calm では ×0.6（千早 L-7）
    if (!D3.yoinSeen) { D3.yoinSeen = true; markSeen('term', 'yoin'); }
    for (const k of D3.kanemori) {
      k.flashAt = now + KANEMORI_TIME * 0.5;   // 余韻の光で姿（もや）が見える
      if (!k.target) continue;
      k.field = distanceField(F.cave, k.target.x, k.target.y, { maxDist: KANEMORI_FIELD });
      k.left = KANEMORI_STEP; k.moveUntil = now + KANEMORI_TIME; k.moveAt = now; k.target = null;
    }
  }
  let kd = Infinity, kMoving = false;
  for (const k of D3.kanemori) {
    if (now < k.moveUntil && k.left > 0 && k.field) {
      const step = Math.min(k.left, KANEMORI_STEP / KANEMORI_TIME * dt);
      if (stepDown(k, k.field, step)) { k.left -= step; kMoving = true; } else k.left = 0;
    }
    kd = Math.min(kd, Math.hypot(k.x - p.x, k.y - p.y));
    if (caughtBy(k)) { loseLantern('捕まった'); return; }
  }
  if (D3.kanemori.length) S('kanemori', Math.max(0, 1 - kd / 16), kMoving);
  // 似姿：通り道を覚えて、delay 秒前の場所へ
  D3.histT -= dt;
  if (D3.histT <= 0) { D3.histT = NISU_SAMPLE; D3.hist.push({ t: now, x: p.x, y: p.y }); }
  let nd = Infinity, npan = 0;
  for (const n of D3.nisu) {
    const tt = now - n.delay;
    if (!n.on) {
      // 湧く前（目黒 中1）：湧く点は delay 秒前の自分の場所。3秒前から spawnIn が 3→0（白石さんの前ぶれの絵・小さな音）。
      // 湧く時刻になっても自分がその点の近くにいる間は湧かずに待つ（見えないまま湧いて捕まる、をなくす）
      const left = D3.histStart - tt;
      if (D3.hist.length) while (n.k + 1 < D3.hist.length && D3.hist[n.k + 1].t <= tt) n.k++;
      const h = D3.hist[n.k] || { x: F.checkpoint.x, y: F.checkpoint.y };
      n.cx = h.x; n.cy = h.y;
      n.spawnIn = left > NISU_CUE ? Infinity : Math.max(0, left);
      if (n.spawnIn <= NISU_CUE) S('nisugata', 0.12 * (1 - n.spawnIn / NISU_CUE), Math.max(-1, Math.min(1, (h.x - p.x) / 12)));
      if (left > 0 || !D3.hist.length || Math.hypot(h.x - p.x, h.y - p.y) < NISU_SAFE) continue;
      n.on = true; n.spawnIn = null;
    }
    while (n.k + 1 < D3.hist.length && D3.hist[n.k + 1].t <= tt) n.k++;
    n.x = D3.hist[n.k].x; n.y = D3.hist[n.k].y;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < nd) { nd = d; npan = Math.max(-1, Math.min(1, (n.x - p.x) / 12)); }
    if (caughtBy(n)) { loseLantern('捕まった'); return; }
  }
  if (D3.nisu.length) S('nisugata', nd < Infinity ? Math.max(0, 1 - nd / 12) : 0, npan);
  D3.fakeDots = D3.fakeDots.filter(d => now - d.t0 < F.echoLife);
  // 徒泡
  for (const b of D3.falseB) {
    if (b.gone || Math.hypot(b.x - p.x, b.y - p.y) >= 1.0) continue;
    b.gone = true; F.breath -= FALSE_BUBBLE_BREATH;
    S('falseBubble'); markSeen('foe', 'adaawa'); msg(DEEP_TEXT.falseBubble, 2.0);
    F.rings.push({ x: b.x, y: b.y, t0: now, col: C.SINK, speed: 2, max: 1.2, a: 0.5 });
  }
  // 灯喰い：いつも自分へゆっくり寄る（苔の上では見失う）。4セル以内に5秒いられると灯籠が1つ消える
  if (D3.higui.length) {
    const lost = inMoss(p.x, p.y);
    D3.pfT -= dt;
    if (!lost && (D3.pfT <= 0 || !D3.pf)) { D3.pfT = HIGUI_REPATH; D3.pf = distanceField(F.cave, p.x, p.y, { maxDist: 400 }); }
    let hd = Infinity;
    for (const g of D3.higui) {
      if (!lost && D3.pf) stepDown(g, D3.pf, F.def.higuiSpeed * dt);
      hd = Math.min(hd, Math.hypot(g.x - p.x, g.y - p.y));
    }
    S('higui', Math.max(0, 1 - hd / 12));
    if (hd <= HIGUI_NEAR && !(DEBUG && dbg.inv) && F.invuln <= 0) {
      markSeen('foe', 'higui');
      if (!D3.higuiHinted) { D3.higuiHinted = true; featHint('higui', DEEP_TEXT.higui); }
      D3.coldT += dt / HIGUI_COLD_TIME;
      if (D3.coldT >= 1) { D3.coldT = 0; loseLantern(DEEP_TEXT.higuiLost); return; }
    } else D3.coldT = Math.max(0, D3.coldT - dt / HIGUI_COLD_TIME);
  }
  // 水面の幻：触れると消えて、言葉だけ
  for (const m of D3.mirages) {
    if (m.gone || Math.hypot(m.x - p.x, m.y - p.y) >= REST_SURFACE_R) continue;
    m.gone = true; S('mirage'); markSeen('foe', 'minamo'); msg(DEEP_TEXT.mirage(F.idx + 1), 2.4);
  }
  // 迷い門：開いた底門が40秒ごとに移る（2秒前から光がゆっくり薄くなる）
  const sg = D3.sg;
  if (sg && F.gate.open) {
    if (sg.next === null) sg.next = now + sg.every;
    F.gate.fade = Math.max(0, Math.min(1, (sg.next - now) / 2));
    if (now >= sg.next) {
      const to = sg.spots.filter(o => Math.hypot(o.x - F.gate.x, o.y - F.gate.y) >= 12 && Math.hypot(o.x - p.x, o.y - p.y) >= 8);
      if (to.length) { const o = to[Math.floor(F.rng() * to.length)]; F.gate.x = o.x; F.gate.y = o.y; F.gate.flashAt = now; }
      sg.next = now + sg.every; F.gate.fade = 1;
    }
  }
}
// 灯籠を失ったとき：似姿は覚えた道を捨てて、delay 秒後にまた現れる。灯喰いは元の場所へ
function deepRespawn() {
  const D3 = F.deep;
  if (!D3) return;
  D3.hist = []; D3.histStart = now; D3.histT = 0;
  for (const n of D3.nisu) { n.k = 0; n.on = false; n.spawnIn = Infinity; }
  for (const g of D3.higui) { g.x = g.hx; g.y = g.hy; }
  D3.coldT = 0;
  for (const k of D3.kanemori) { k.moveUntil = -1e9; k.target = null; if (Math.hypot(k.x - F.checkpoint.x, k.y - F.checkpoint.y) < 8) { k.x = k.hx; k.y = k.hy; } }
}
// 鐘裏・写し身・還らずの見た目（白石 art10。design8 3章。判定や数値には触れない。点滅はしない）
function drawDeep(px1) {
  const D3 = F.deep;
  if (!D3 || F.finale > 0) return;
  const p = F.p, full = DEBUG && dbg.full, calm = settings.calm;
  const vis = (t0, dur) => { const a = now - t0; return a >= -1 && a < dur ? Math.min(1, 1 - a / dur) : 0; };
  const near = (o, r) => { const d = Math.hypot(o.x - p.x, o.y - p.y); return d < r ? 1 - d / r : 0; };
  const gco = ctx.globalCompositeOperation;
  // 割れ鐘：小さな釣鐘。ふちが一か所欠け、胴にジグザグのひび。鈴が届いて鳴った後は、ひびから鈍い金がにじむ
  for (const cb of D3.cbells) {
    const rv = vis(cb.rangAt, 4);
    const a = Math.max(vis(cb.flashAt, F.echoLife), near(cb, 4) * 0.7, rv, full ? 0.5 : 0);
    if (a <= 0.01) continue;
    const x = cb.x, y = cb.y, R = 0.8;
    ctx.globalCompositeOperation = 'lighter';
    if (rv > 0) { soft(softSprite(...FCOL.RELIC), x, y, 1.8, 0.35 * rv); ctx.globalAlpha = 1; }
    bellPath(x, y, R);
    ctx.fillStyle = rgba(FCOL.RELIC, 0.08 * a); ctx.fill();
    ctx.strokeStyle = rgba(mix(FCOL.RELIC, [120, 110, 90], 0.35), 0.8 * a); ctx.lineWidth = 1.5 * px1; ctx.lineJoin = 'round'; ctx.stroke();
    // ひび（上から下へ、胴を斜めに走る）
    ctx.beginPath(); ctx.moveTo(x + 0.06, y - R * 0.62); ctx.lineTo(x - 0.1, y - R * 0.2); ctx.lineTo(x + 0.08, y + R * 0.05); ctx.lineTo(x - 0.05, y + R * 0.3); ctx.lineTo(x + 0.12, y + R * 0.6);
    ctx.strokeStyle = rgba(mix(FCOL.RELIC, [255, 240, 205], 0.4), (0.55 + 0.4 * rv) * a); ctx.lineWidth = 1.1 * px1; ctx.stroke();
    // 欠けたふち：右下の角を闇の色で削る
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath(); ctx.moveTo(x + R * 0.38, y + R * 0.64); ctx.lineTo(x + R * 0.72, y + R * 0.64); ctx.lineTo(x + R * 0.62, y + R * 0.38); ctx.closePath();
    ctx.fillStyle = 'rgba(3,3,3,0.95)'; ctx.fill();
    ctx.lineJoin = 'miter';
  }
  ctx.globalCompositeOperation = gco;
  // 鐘守：余韻の光の間だけ見える、くすんだ青銅色のもや。ゆっくり回る3つのふくらみと、光を吸う暗い芯。
  // 進んでいる間（moveUntil まで）は、来た方へ淡い尾を引く
  for (const k of D3.kanemori) {
    const a = Math.max(vis(k.flashAt, 1.6), full ? 0.4 : 0);
    if (a <= 0.01) continue;
    const t = now * 0.35 + k.hx * 1.7;
    ctx.globalCompositeOperation = 'lighter';
    for (let j = 0; j < 5; j++) {
      const an = t * (j % 2 ? -1 : 1) + j * 1.26, rr = 0.8 + 0.35 * Math.sin(now * 0.5 + j * 1.7);
      soft(softSprite(128, 122, 100), k.x + Math.cos(an) * rr, k.y + Math.sin(an) * rr * 0.75, 1.0 + 0.3 * (j % 3), a * 0.26);
    }
    // 進む向き（見た目用に前の位置を覚えておく。_lx/_ly/_ang は描画だけが使う）
    if (k._lx != null && Math.hypot(k.x - k._lx, k.y - k._ly) > 0.005) k._ang = Math.atan2(k.y - k._ly, k.x - k._lx);
    k._lx = k.x; k._ly = k.y;
    if (now < k.moveUntil && k.moveAt != null && k._ang != null) {
      const mf = Math.max(0, Math.min(1, (now - k.moveAt) / KANEMORI_TIME));
      const ang = k._ang + Math.PI;
      for (let j = 1; j <= 3; j++) soft(softSprite(150, 136, 100), k.x + Math.cos(ang) * 0.5 * j, k.y + Math.sin(ang) * 0.5 * j, 0.8, a * 0.18 * (1 - j / 4) * (1 - mf * 0.5));
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    soft(softSprite(0, 0, 0), k.x, k.y, 0.6, a * 0.55); ctx.globalAlpha = 1;
    // もやの中に、ほんのかすかな釣鐘の輪郭（気のせいかと思うくらい）
    ctx.globalCompositeOperation = 'lighter';
    bellPath(k.x, k.y + 0.05, 0.7); ctx.strokeStyle = rgba([150, 136, 100], 0.1 * a); ctx.lineWidth = 1 * px1; ctx.stroke();
  }
  ctx.globalCompositeOperation = gco;
  // 似姿：コダマと同じ丸い体。ただし灰色で、目もほっぺも口もない。ほんの少し透けて、体のにじみは冷たい
  for (const n of D3.nisu) {
    // art11（目黒 中1）：湧く前の合図。湧く予定の点（n.cx, n.cy）に、3秒前から冷たい灰のもやが濃くなり、
    // 細い輪が内へゆっくり縮んでいく（点滅しない）。自分が近くて湧くのを待っている間（spawnIn が 0）は、濃いままゆっくり息づく
    if (!n.on && n.spawnIn != null && isFinite(n.spawnIn) && n.cx != null) {
      const w = Math.max(0, Math.min(1, 1 - n.spawnIn / 3)), br = n.spawnIn <= 0 ? 0.85 + 0.15 * Math.sin(now * 1.6) : 1;
      ctx.globalCompositeOperation = 'lighter';
      soft(softSprite(120, 130, 150), n.cx, n.cy, 1.6, 0.28 * w * br);
      soft(softSprite(150, 170, 200), n.cx, n.cy, 0.6, 0.22 * w * br); ctx.globalAlpha = 1;
      const rr = calm ? 0.9 : 0.5 + 1.2 * (1 - ((now * 0.5) % 1));
      ctx.beginPath(); ctx.arc(n.cx, n.cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(150,190,230,${0.35 * w * br})`; ctx.lineWidth = 1.2 * px1; ctx.stroke();
      ctx.globalCompositeOperation = gco;
    }
    if (!n.on) continue;
    const a = Math.max(vis(n.flashAt, CREATURE_REVEAL_TIME * 1.5), near(n, AMBIENT_RADIUS + 1) * 0.8, full ? 0.5 : 0);
    // art11（千早 M-3）：暗い小さな画面でも気づけるよう、ふちに冷たい色の細い縁。体より少し遠くからごく淡く見え始める（見えすぎない程度）
    const ra = Math.max(a, near(n, AMBIENT_RADIUS + 4) * 0.45);
    if (ra <= 0.01) continue;
    const r = Math.max(0.3, 5.5 * px1), jig = calm ? 0 : Math.sin(now * 2.1 + 1.3) * 0.025;
    ctx.globalCompositeOperation = 'lighter';
    soft(softSprite(120, 126, 140), n.x, n.y, r * 3.2, 0.16 * a);
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.ellipse(n.x, n.y, r * 1.25 * (1 + jig), r * 1.25 * (1 - jig), 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(150,190,230,${0.6 * ra})`; ctx.lineWidth = Math.max(1.6 * px1, r * 0.16); ctx.stroke();
    ctx.strokeStyle = `rgba(150,190,230,${0.12 * ra})`; ctx.lineWidth = Math.max(4 * px1, r * 0.5); ctx.stroke();
    if (a <= 0.01) continue;
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createRadialGradient(n.x - r * 0.25, n.y - r * 0.3, r * 0.1, n.x, n.y, r * 1.05);
    g.addColorStop(0, `rgba(196,198,206,${0.85 * a})`); g.addColorStop(0.6, `rgba(150,152,162,${0.75 * a})`); g.addColorStop(1, `rgba(110,114,128,${0.12 * a})`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(n.x, n.y, r * 1.05 * (1 + jig), r * 1.05 * (1 - jig), 0, 0, Math.PI * 2); ctx.fill();
    // 目のあるはずの所が、わずかにくぼんで見えるだけ
    ctx.fillStyle = `rgba(90,92,104,${0.18 * a})`;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(n.x + sd * r * 0.36, n.y + r * 0.06, r * 0.16, r * 0.12, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalCompositeOperation = gco;
  // 口真似の偽の残響：そこに無い壁の「点だけ」（線は結ばない）。本物の当たり点と同じ色の小さな点
  if (D3.fakeDots.length) {
    const wc = mix(hex(bandWall(F.def)), [255, 255, 255], 0.3);
    ctx.globalCompositeOperation = 'lighter';
    for (const d of D3.fakeDots) {
      const age = now - d.t0; if (age < 0 || age > F.echoLife) continue;
      const f = 1 - age / F.echoLife;
      ctx.fillStyle = rgba(wc, 0.75 * f);
      ctx.beginPath(); ctx.arc(d.x, d.y, Math.max(0.05, 1.7 * px1), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = gco;
  }
  // 徒泡：本物の気泡と同じ形（見分けられないのが仕様）
  for (const b of D3.falseB) {
    if (b.gone) continue;
    const a = Math.max(vis(b.flashAt, F.echoLife), near(b, AMBIENT_RADIUS + 1), full ? 0.6 : 0);
    if (a > 0.01) drawBubble(b.x, b.y, a, px1);
  }
  // 灯喰い：光を吸う暗い穴。まわりから小さな火の粉がゆっくり吸い込まれていく。
  // 近くにいて灯籠が冷えていく間（coldT）は、コダマから火の粉が細く引き寄せられる
  for (const g of D3.higui) {
    const a = Math.max(vis(g.flashAt, CREATURE_REVEAL_TIME * 1.5), near(g, HIGUI_NEAR + 2) * 0.7, full ? 0.5 : 0);
    if (a <= 0.01) continue;
    // 闇の中では黒い穴は見えないので、まわりに吸い寄せられた灯のくすんだ暈をつくり、その真ん中を黒く抜く
    ctx.globalCompositeOperation = 'lighter';
    soft(softSprite(...C.LANTERN), g.x, g.y, 2.2, a * 0.16);
    ctx.globalCompositeOperation = 'source-over';
    soft(softSprite(0, 0, 0), g.x, g.y, 1.4, a * 0.95);
    soft(softSprite(0, 0, 0), g.x, g.y, 0.8, a); ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    // 縁のくすんだ残り火の輪（ゆがんだ輪。ゆっくり形が変わる）
    wobbleRing(g.x, g.y, 0.95, 0.05, (g.hx || 0) + (calm ? 0 : now * 0.4));
    ctx.strokeStyle = rgba(C.LANTERN, 0.3 * a); ctx.lineWidth = 1 * px1; ctx.stroke();
    // 吸い込まれる火の粉（ゆっくり内へ。calm では止めて置くだけ）
    const N = 7;
    for (let j = 0; j < N; j++) {
      const ph = calm ? 0.5 : ((now * 0.25 + j / N) % 1);
      const an = j * 2.4 + (calm ? 0 : now * 0.3), rr = 1.8 * (1 - ph) + 0.2;
      ctx.fillStyle = rgba(C.LANTERN, 0.5 * a * Math.sin(ph * Math.PI));
      ctx.beginPath(); ctx.arc(g.x + Math.cos(an) * rr, g.y + Math.sin(an) * rr, Math.max(0.03, 1.2 * px1), 0, Math.PI * 2); ctx.fill();
    }
    const ct = D3.coldT || 0;
    if (ct > 0.02 && Math.hypot(g.x - p.x, g.y - p.y) < HIGUI_NEAR + 0.5) {
      for (let j = 0; j < 5; j++) {
        const ph = calm ? j / 5 : ((now * 0.5 + j / 5) % 1);
        const qx = p.x + (g.x - p.x) * ph, qy = p.y + (g.y - p.y) * ph + Math.sin(ph * 6 + j) * 0.08;
        ctx.fillStyle = rgba(C.LANTERN, 0.55 * ct * Math.sin(ph * Math.PI));
        ctx.beginPath(); ctx.arc(qx, qy, Math.max(0.03, 1.3 * px1), 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.globalCompositeOperation = gco;
  // 水面の幻：凪の間の浮上の口と同じ光（見分けられないのが仕様）
  for (const m of D3.mirages) if (!m.gone) drawSurfaceExit(m.x, m.y, px1);
}

// ---------- 更新 ----------
const cam = { x: 0, y: 0 };
function update(dt) {
  if (!F) return;
  for (let i = 0; i < later.length; i++) {
    if (later[i].t <= now) {
      const fn = later[i].fn; later.splice(i, 1); i--;
      fn();
      if (mode !== 'play' || !F) return;
    }
  }
  F.echo.update(now);
  // 60層から：自分のまわりの明るさが灯籠の数に合わせて小さくなる（灯籠1つで ×0.85。design8 3章）
  if (F.def.stage >= 2) AMBIENT_RADIUS = AMBIENT_RADIUS_BASE * (F.def.ambientMult || 1) * (run.lanterns <= 1 ? 0.85 : run.lanterns === 2 ? 0.93 : 1);
  F.intro = Math.max(0, F.intro - dt);
  F.cool = Math.max(0, F.cool - dt);
  F.stoneCool = Math.max(0, F.stoneCool - dt);
  F.invuln = Math.max(0, F.invuln - dt);
  if (F.ending > 0) { F.ending -= dt; return; }
  if (F.finale > 0) { F.finale -= dt; if (F.finale <= 0) endRun(true); return; }
  if (F.dying > 0) { F.dying -= dt; if (F.dying <= 0) endRun(false); return; }

  // 異変（落石・貝の歌）の音のイベント（anomalies.js。柏木担当）
  if (F.anomaly && F.intro <= 1.6) { try { AN.updateAnomaly(F, dt, { ping: (x, y, s, kind) => doPing(x, y, s, kind), rng: F.rng, now }); } catch (e) { if (DEBUG) console.error(e); } }

  // 入力 → 慣性のある水中移動
  const p = F.p;
  let ix = 0, iy = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
  let il = Math.hypot(ix, iy);
  if (il > 0) { ix /= il; iy /= il; il = 1; }
  let hush = keys.has('ShiftLeft') || keys.has('ShiftRight');
  if (stick.id !== null) {
    const sl = Math.hypot(stick.vx, stick.vy);
    if (sl > 0.12) { ix = stick.vx / sl; iy = stick.vy / sl; il = 1; hush = sl < STICK_HUSH_THRESHOLD; }
  }
  if (F.intro > 1.6) il = 0;
  if (hush !== F.hush) { F.hush = hush; S('hush', hush); }
  const swimMax = SWIM_MAX_SPEED * (F.def.swimSpeedMult || 1);   // 異変「重い水」×0.85
  let maxV = swimMax * (hush ? HUSH_SPEED_MULT : 1);
  if (F.charging) maxV = Math.min(maxV, swimMax * CHARGE_MOVE_MULT);
  p.vx += ix * il * SWIM_ACCEL * dt; p.vy += iy * il * SWIM_ACCEL * dt;
  const drag = Math.exp(-SWIM_DRAG * dt);
  p.vx *= drag; p.vy *= drag;
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > maxV) { p.vx *= maxV / sp; p.vy *= maxV / sp; }
  movePlayer(p.vx * dt, p.vy * dt);
  if (sp > 0.3) p.face = Math.atan2(p.vy, p.vx);
  const speed01 = Math.min(1, Math.hypot(p.vx, p.vy) / SWIM_MAX_SPEED);
  S('swim', hush ? 0 : speed01);

  F.senseT -= dt;
  if (F.senseT <= 0) { F.senseT = SWIM_NOISE_INTERVAL; sense(speed01); }

  F.trailT -= dt;
  if (F.trailT <= 0) { F.trailT = TRAIL_INTERVAL; F.trail.push(p.x, p.y); if (F.trail.length > TRAIL_MAX_POINTS * 2) F.trail.splice(0, 2); }

  if (F.charging) {
    F.chargeT += dt;
    S('charge', Math.min(1, F.chargeT / PING_CHARGE_MAX));
    updatePreview();
  }

  // 泣き貝：持っている間、一定の間隔で鳴く。Shift の間はタイマーが止まる。苔の上では外へ漏れない（TUNING 13章）
  const wr = FX.updateWeep(F, dt, { hush, inMoss: inMoss(p.x, p.y), rng: F.rng });
  if (wr === 'cry') doPing(p.x, p.y, FEAT.WEEP_STRENGTH, 'weep');
  else if (wr === 'muffled') { S('weep', 0.25); F.rings.push({ x: p.x, y: p.y, t0: now, col: FCOL.WEEP, speed: 1.2, max: 1.1, a: 0.45 }); }
  if (F.weep && hush) clearHint('weepGot');

  // 息（階層名と詩が出ている間は減らさない。TUNING 5章。泣き貝を包んでいる間は2倍）
  if (now - F.startedAt >= 3.0) F.breath -= (BREATH_DRAIN * FX.weepBreathMult(F, hush) + BREATH_SWIM_EXTRA * speed01) * dt * (F.rest ? REST_BREATH_DRAIN : 1);   // 凪の間では減らない（15-7）
  const lowLine = F.breathMax * BREATH_LOW;
  const low = F.breath < lowLine ? Math.max(0, Math.min(1, 1 - F.breath / lowLine)) : 0;
  S('breath', low);
  if (low > 0 && !F.breathWarned) { F.breathWarned = true; msg('息が苦しい'); }
  if (F.breath <= 0) {
    if (DEBUG && dbg.inv) F.breath = 0;
    else { S('breath', 1); loseLantern('息が尽きた'); return; }
  }

  // 拾う・触れる
  for (const s of F.shells) {
    if (!s.got && Math.hypot(s.x - p.x, s.y - p.y) < SHELL_PICKUP_R) {
      s.got = true; F.got++; run.shells++;
      S('pickup', F.got); S('setLayers', F.got);
      F.rings.push({ x: s.x, y: s.y, t0: now, col: C.SHELL, speed: 3, max: 1.2, a: 0.8 });
      addMultExtra(SCORE_SHELL);   // 深さの倍率（15-8）
      if (s.lastStr <= WHISPER_MAX_STRENGTH) { run.whisperCombo++; const wp = Math.min(WHISPER_STEP * run.whisperCombo, WHISPER_CAP); run.whisper += wp; addMultExtra(wp); }
      else run.whisperCombo = 0;
      if (s.weeping) {
        // 泣き貝を拾った：鳴き続ける（「鳴り貝 k／3」は出さず、HUD の記号だけ更新。DESIGN 4-10）
        FX.weepPickup(F); F.weepSlot = F.got - 1;
        msg(FEAT_TEXT.gotWeep, 2.0);
        clearHint('weep');
        featHint('weepGot', isTouch ? FEAT_TEXT.hintWeepGotTouch : FEAT_TEXT.hintWeepGot);
      }
      if (F.got >= 3 && !F.gate.open) {
        F.gate.open = true; F.gate.seen = true; S('gateOpen');
        F.rings.push({ x: F.gate.x, y: F.gate.y, t0: now, col: C.SHELL, speed: 30, max: 90, a: 0.7 });
        msg('底門が開いた');
      } else if (!s.weeping) {
        msg(`鳴り貝　${F.got}／3`);
        // 写し身から：まれに一瞬「／4」に見える（design8 3章。遊ぶのに要る数ではない）
        if (F.idx + 1 >= UTSUSHIMI_FROM && F.rng() < 0.25) { const f = floaters[floaters.length - 1]; f.alt = { text: `鳴り貝　${F.got}／4`, until: now + 0.35 }; }
      }
    }
  }
  for (const b of F.bubbles) {
    if (Math.hypot(b.x - p.x, b.y - p.y) < 1.0) {
      F.checkpoint = { x: b.x, y: b.y };
      if (now - b.usedAt >= BUBBLE_COOLDOWN && F.breath < F.breathMax - 0.5) {
        b.usedAt = now; b.flashAt = now; F.breath = F.breathMax; F.breathWarned = false; S('bubble');
      }
    }
  }
  for (const k of F.picks) {
    if (!k.got && run.stones < stoneMax() && Math.hypot(k.x - p.x, k.y - p.y) < STONE_PICKUP_R) { k.got = true; run.stones++; S('ui'); }
  }
  // 遺り鈴：拾うときは無音（ミミナリには聞かれない）。自分にだけ古い鈴の音
  if (FX.relicPickup(F, p)) {
    S('relic'); msg(FEAT_TEXT.gotRelic); clearHint('relic');
    F.rings.push({ x: F.relic.x, y: F.relic.y, t0: now, col: FCOL.RELIC, speed: 3, max: 1.2, a: 0.8 });
  }
  // 凪の間（15-7）：古い灯籠（灯籠 +1、足りていれば +300点）と浮上の口
  if (F.rest) {
    const L = F.lamp;
    const nearLamp = Math.hypot(L.x - p.x, L.y - p.y) < REST_LAMP_R;
    if (!L.got && nearLamp && now < L.warmAt) { if (!L.coldMsg) { L.coldMsg = true; msg(DEEP_TEXT.coldLamp, 2.0); } }   // 冷えた凪の間：30秒いるまで火が移らない
    else if (!L.got && nearLamp) {
      L.got = true; L.flashAt = now;
      if (run.lanterns < LANTERNS) { run.lanterns++; msg('誰かの灯が、移ってきた。', 2.0, COL.LANTERN); }   // 文：星野 design6
      else { run.lamp += REST_LAMP_SCORE; addMultExtra(REST_LAMP_SCORE); msg(`灯は、もう抱えきれない。　+${REST_LAMP_SCORE}`, 2.0, COL.LANTERN); }
      S('bubble');
      F.rings.push({ x: L.x, y: L.y, t0: now, col: C.LANTERN, speed: 3, max: 1.6, a: 0.8 });
    }
    if (Math.hypot(F.surface.x - p.x, F.surface.y - p.y) < REST_SURFACE_R && !(now < (F.surfaceCool || 0)) && F.intro <= 1.6) { openSurface(); return; }
  }
  if (F.gate.open && Math.hypot(F.gate.x - p.x, F.gate.y - p.y) < GATE_ENTER_R) { completeFloor(); return; }

  for (let i = F.flying.length - 1; i >= 0; i--) {
    const s = F.flying[i];
    if (now - s.t0 >= s.dur) { F.flying.splice(i, 1); doPing(s.tx, s.ty, STONE_STRENGTH, 'stone'); }
  }

  if (F.bell) updateBell();   // 大鐘の間：残り音など（design8 1-4）
  updateDeep(dt);
  if (mode !== 'play' || !F) return;
  for (const m of F.mimis) {
    m.update(dt, now);
    if (Math.hypot(m.x - p.x, m.y - p.y) < CATCH_DIST && F.invuln <= 0 && !(DEBUG && dbg.inv)) {
      m.caughtNow = true; loseLantern('捕まった'); return;
    }
  }
  // ウツロ（15-4）：残響を追って食べる。触れると声を喰われる（UTSURO_HIT_COOLDOWN の間はすり抜ける）
  for (const u of F.utsuros) {
    u.update(dt, now, F.echo, F.echoLife);
    if (Math.hypot(u.x - p.x, u.y - p.y) < UTSURO.UTSURO_CATCH_DIST && now - F.utsuroHitAt >= UTSURO.UTSURO_HIT_COOLDOWN && F.invuln <= 0 && !(DEBUG && dbg.inv)) voiceEaten(u);
  }
  if (F.utsuros.length) S('utsuro', F.uNear);
  S('creature', F.near, F.nearChasing);
  FX.updateDebris(F, dt, now);
  // 初めてのヒント：階層の入りのヒントが出ている間は待ち、その後 HINT_TIME 秒（DESIGN 4-10）
  if (F.fhint && now > F.fhint.until) F.fhint = null;
  if (!F.fhint && F.fhintQ.length && (F.pinged || now >= F.hintUntil) && now - F.startedAt > 3.0) F.fhint = { ...F.fhintQ.shift(), t0: now, until: now + FEAT.HINT_TIME };
  F.arrows = F.arrows.filter(a => a.until > now);
  F.rings = F.rings.filter(r => (now - r.t0) * r.speed < r.max);
}

function movePlayer(mx, my) {
  const r = PLAYER_RADIUS, cave = F.cave, p = F.p;
  const solidAt = (x, y) => {
    const cx = Math.floor(x), cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= cave.w || cy >= cave.h) return true;
    return cave.grid[cy * cave.w + cx] === ROCK;
  };
  const blocked = (x, y) => solidAt(x - r, y - r) || solidAt(x + r, y - r) || solidAt(x - r, y + r) || solidAt(x + r, y + r);
  if (!blocked(p.x + mx, p.y)) p.x += mx; else p.vx *= -0.15;
  if (!blocked(p.x, p.y + my)) p.y += my; else p.vy *= -0.15;
}

function updatePreview() {
  const str = chargeStr();
  const cx = Math.floor(F.p.x), cy = Math.floor(F.p.y);
  const pv = F.preview;
  if (pv && Math.abs(pv.str - str) < 0.03 && pv.cx === cx && pv.cy === cy) return;
  const h = hearField(F.p.x, F.p.y, radiusFor(str));
  F.preview = { str, cx, cy, r: h.r, field: h.field };
}

// ---------- デバッグ（?debug） ----------
const dbg = { full: true, inv: false, fps: 0 };
function debugKey(code) {
  if (run) run.tainted = true;   // デバッグのキー（無敵・層とばしなど）を使った潜行は送らない
  if (code === 'KeyV') dbg.full = !dbg.full;
  if (code === 'KeyI') dbg.inv = !dbg.inv;
  if (code === 'KeyB') F.breath = F.breathMax;
  if (code === 'KeyK') { const s = F.shells.find(s => !s.got); if (s) { F.p.x = s.x; F.p.y = s.y; } }
  if (code === 'KeyG') { F.p.x = F.gate.x; F.p.y = F.gate.y; }
  if (code === 'KeyR' && F.relic && !F.relic.got) { F.p.x = F.relic.x; F.p.y = F.relic.y; }
  if (code === 'KeyC') { const c = F.cracks.find(c => !c.broken); if (c) { F.p.x = c.a.x; F.p.y = c.a.y; } }
  if (code === 'KeyH' && F.rest) { F.p.x = F.surface.x; F.p.y = F.surface.y + 0.3; }   // 凪の間：浮上の口へ
  if (code === 'KeyJ' && F.rest) { F.p.x = F.lamp.x; F.p.y = F.lamp.y; }               // 凪の間：古い灯籠へ
  if (code === 'KeyU' && F.utsuros.length) { F.p.x = F.utsuros[0].x; F.p.y = F.utsuros[0].y; }   // ウツロへ（声を喰われる確認）
  if (code === 'KeyL' && F.bell) { F.p.x = F.bell.x + 0.8; F.p.y = F.bell.y; }   // 大鐘のそばへ
  // 深い層へ飛ぶ：7 → 20層、8 → 21層、9 → 30層、0 → 40層（design8）
  const jump = { Digit7: BELL_DEPTH, Digit8: KANEURA_FROM, Digit9: UTSUSHIMI_FROM, Digit0: KAERAZU_FROM }[code];
  if (jump && F.ending <= 0 && F.dying <= 0 && mode === 'play') {
    run.depth = jump - 1; run.stones = Math.max(run.stones, STONE_START); later.length = 0;
    S('descend', jump - 1); buildFloor(jump - 1); F.fromDescend = true; return;
  }
  if (code === 'KeyN') {
    if (F.ending > 0 || F.dying > 0 || mode !== 'play') return;   // 沈む途中で押しても2回抜けない
    F.shells.forEach(s => { if (!s.got) { s.got = true; F.got++; run.shells++; } });
    F.gate.open = true; completeFloor();
  }
}

// ---------- 描画 ----------
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const look = bandLook();   // 層帯ごとの見た目（art4）
  ctx.fillStyle = F ? look.bg : COL.BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!F) { drawTitleBg(); return; }

  const p = F.p, cave = F.cave, def = F.def, life = F.echoLife;
  const wallHex = bandWall(def), tex = look.tex;
  wallJit = look.jit; wallBump = tex !== 'crystal';
  wallHall = F.bell && look.hallR ? { x: F.bell.x, y: F.bell.y, r: look.hallR } : null;   // 大鐘の広間だけなめらかな壁（art10）
  updateUneasy();   // 不穏さ（art3）：近さ F.near を、ゆっくりなじませた値にする
  let sc = SC;
  if (F.finale > 0) {
    // 一枚の絵：洞窟全体へ引いていく
    const fit = Math.min(W / (cave.w + 4), H / (cave.h + 4));
    const t = Math.min(1, (3 - F.finale) / 1.2);
    const e = t * t * (3 - 2 * t);
    sc = SC + (fit - SC) * e;
    // 描画の回数によらず、時間で中央へ寄せる（遅い端末でも3秒でそろう。目黒 軽微6）
    const f0 = F.finaleFrom || (F.finaleFrom = { x: cam.x, y: cam.y });
    cam.x = f0.x + (cave.w / 2 - f0.x) * e; cam.y = f0.y + (cave.h / 2 - f0.y) * e;
  } else {
    cam.x += (p.x - cam.x) * 0.12; cam.y += (p.y - cam.y) * 0.12;
    if (Math.abs(cam.x - p.x) > 20 || Math.abs(cam.y - p.y) > 20) { cam.x = p.x; cam.y = p.y; }
  }
  // 追跡されているときだけ、ごく小さく震える（画面0.8px＋コダマの怯え1.2px＝コダマは最大2px。酔わない程度）
  const dread = F.nearChasing && F.finale <= 0 ? Math.max(0, Math.min(1, (F.near - 0.2) / 0.8)) : 0;
  const shx0 = dread * 0.8 * (Math.sin(now * 37) * 0.6 + Math.sin(now * 23.3) * 0.4);
  const shy0 = dread * 0.8 * (Math.sin(now * 31.7) * 0.6 + Math.sin(now * 19.1) * 0.4);
  // 割れ壁が崩れたときの揺れ（0.3秒、1.5px。追跡の揺れと同じ上限）
  const [ckx, cky] = FX.shakeOffset(F, now);
  const calmK = settings.calm ? 0 : 1;   // 設定「画面のゆれ・点滅を弱める」：画面のゆれは止める
  const shx = calmK * Math.max(-1.5, Math.min(1.5, shx0 + ckx)), shy = calmK * Math.max(-1.5, Math.min(1.5, shy0 + cky));
  ctx.setTransform(DPR * sc, 0, 0, DPR * sc, DPR * (W / 2 - cam.x * sc + shx), DPR * (H / 2 - cam.y * sc + shy));
  const px1 = 1 / sc; // 1px をセル単位で
  const x0 = Math.max(0, Math.floor(cam.x - W / 2 / sc) - 1), x1 = Math.min(cave.w - 1, Math.ceil(cam.x + W / 2 / sc) + 1);
  const y0 = Math.max(0, Math.floor(cam.y - H / 2 / sc) - 1), y1 = Math.min(cave.h - 1, Math.ceil(cam.y + H / 2 / sc) + 1);
  const full = DEBUG && dbg.full;
  const g = cave.grid, w = cave.w;
  const ec = F.echo;

  // 吸音苔（光らない。照らされると、もこもこした苔の塊と、水に揺れる短い毛足が見える）
  // 濃さを6段に分け、段ごとにまとめて塗る（マスごとに塗ると重いため）
  const MOSS_LV = 6, mossBins = [];
  for (let k = 0; k < MOSS_LV; k++) mossBins.push([]);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x;
    if (g[i] !== MOSS) continue;
    const age = now - ec.mossAt[i];
    let a = age >= 0 && age < 2.0 ? (1 - age / 2.0) * 0.9 : 0;
    const dn = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y);
    if (dn < AMBIENT_RADIUS) a = Math.max(a, 0.6 * (1 - dn / AMBIENT_RADIUS));
    if (full) a = Math.max(a, 0.35);
    if (a <= 0.02) continue;
    mossBins[Math.min(MOSS_LV - 1, Math.floor(a / 0.9 * MOSS_LV))].push(x, y, i);
  }
  ctx.lineCap = 'round';
  for (let lv = 0; lv < MOSS_LV; lv++) {
    const cells = mossBins[lv];
    if (!cells.length) continue;
    const a = (lv + 0.5) / MOSS_LV * 0.9;
    // 苔の敷物：マスにうっすら緑を敷く（ここが苔の場所と分かるように）
    ctx.beginPath();
    for (let j = 0; j < cells.length; j += 3) ctx.rect(cells[j] + 0.04, cells[j + 1] + 0.04, 0.92, 0.92);
    ctx.globalAlpha = a * 0.22; ctx.fillStyle = '#1d3a24'; ctx.fill();
    // 2つの濃さの丸い粒（もこもこした塊）
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let j = 0; j < cells.length; j += 3) {
        const x = cells[j], y = cells[j + 1], i = cells[j + 2];
        for (let k = pass; k < 8; k += 2) {
          const hx = ((i * 73 + k * 37) % 97) / 97, hy = ((i * 41 + k * 59) % 89) / 89, hs = ((i * 29 + k * 83) % 61) / 61;
          const cx = x + 0.06 + hx * 0.88, cy = y + 0.06 + hy * 0.88, r = 0.05 + hs * 0.07;
          ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        }
      }
      ctx.globalAlpha = a * (pass ? 0.55 : 1);
      ctx.fillStyle = pass ? '#2a5233' : COL.MOSS; ctx.fill();
    }
    // 毛足：短い糸が水にそよぐ（先がほのかに明るい）
    ctx.beginPath();
    for (let j = 0; j < cells.length; j += 3) {
      const x = cells[j], y = cells[j + 1], i = cells[j + 2];
      for (let k = 0; k < 4; k++) {
        const hx = ((i * 53 + k * 31) % 83) / 83, hy = ((i * 37 + k * 71) % 79) / 79;
        const bx = x + 0.1 + hx * 0.8, by = y + 0.25 + hy * 0.7, L = 0.16 + 0.12 * (((i + k * 7) % 5) / 5);
        const sw = Math.sin(now * 1.6 + bx * 2.3 + by) * 0.07;
        ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + sw * 0.5, by - L * 0.6, bx + sw, by - L);
      }
    }
    ctx.globalAlpha = a * 0.6; ctx.strokeStyle = '#6fb57c'; ctx.lineWidth = Math.max(0.035, 1 * px1); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';

  // 壁の残響（DESIGN 2-2 の段階）
  const buckets = Array.from({ length: ECHO_BINS * 2 + 2 }, () => []);
  const rockCells = Array.from({ length: ECHO_BINS * 2 + 2 }, () => []);
  const AMB = ECHO_BINS * 2, GLOW = ECHO_BINS * 2 + 1;   // GLOW：異変「先人の灯」の道（art8。残響とは別の色・形で描く）
  const finaleT = F.finale > 0 ? Math.min(1, (3 - F.finale) / 0.8) : 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x;
    if (g[i] !== ROCK) continue;
    let bucket = -1;
    const age = now - ec.litAt[i];
    if (finaleT > 0 && ec.seen[i]) bucket = Math.floor(ECHO_BINS * 0.1);
    else if (age >= 0 && age < life) bucket = Math.min(ECHO_BINS - 1, Math.floor(age / life * ECHO_BINS)) + (ec.litB[i] ? ECHO_BINS : 0);
    else if (full) bucket = Math.floor(ECHO_BINS * 0.5);
    else if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) < AMBIENT_RADIUS + 0.5) bucket = AMB;
    // 異変「先人の灯」：最短の道の前半に沿った壁は、光っていない間もずっと見える（15-6）
    else if (F.glow && F.glow[i]) bucket = GLOW;   // art8：残響の青い点線と見分けがつくよう、淡い金の丸い点の列で描く（下の k === GLOW）
    // 凪の間：安心できる部屋なので、壁はいつも淡く見えている（色は青緑寄り。下の ambC）
    else if (F.rest) bucket = AMB;
    if (bucket < 0) continue;
    const segs = buckets[bucket];
    // 格子の角を頂点ごとにわずかにずらし、階段状の線を岩肌らしく（隣どうしで同じ頂点を共有するので線は切れない）
    // 6つ組：線の両端＋岩の内側へ向く向き（厚み・グラデーション・ざらつきを内側へ描くため）
    let open = 0;
    if (x > 0 && g[i - 1] !== ROCK) { wallEdge(segs, x, y, x, y + 1, 1, 0); open |= 1; }
    if (x < w - 1 && g[i + 1] !== ROCK) { wallEdge(segs, x + 1, y, x + 1, y + 1, -1, 0); open |= 2; }
    if (y > 0 && g[i - w] !== ROCK) { wallEdge(segs, x, y, x + 1, y, 0, 1); open |= 4; }
    if (y < cave.h - 1 && g[i + w] !== ROCK) { wallEdge(segs, x, y + 1, x + 1, y + 1, 0, -1); open |= 8; }
    if (open) rockCells[bucket].push(x, y, open);
  }
  ctx.lineCap = 'round';
  // 内側へずらした線の道筋（d：ずらす量）
  const offPath = (segs, d) => {
    ctx.beginPath();
    for (let j = 0; j < segs.length; j += 6) {
      const ox = segs[j + 4] * d, oy = segs[j + 5] * d;
      ctx.moveTo(segs[j] + ox, segs[j + 1] + oy); ctx.lineTo(segs[j + 2] + ox, segs[j + 3] + oy);
    }
  };
  // 岩の厚み：内側へ向かう淡いグラデーション（幅の違う線を重ねる）と、厚みを感じる2本目の切れ切れの線
  const rockBody = (segs, col, a) => {
    ctx.lineCap = 'butt';
    offPath(segs, 0.22); ctx.strokeStyle = rgba(col, 0.11 * a); ctx.lineWidth = 0.42; ctx.stroke();
    // 2本目の線は、場所ごとに決まった所だけ抜いて切れ切れに（破線指定より軽い）
    ctx.beginPath();
    for (let j = 0; j < segs.length; j += 6) {
      if (nh(segs[j] * 13 | 0, segs[j + 1] * 13 | 0) < 0.3) continue;
      const ox = segs[j + 4] * 0.17, oy = segs[j + 5] * 0.17;
      ctx.moveTo(segs[j] + ox, segs[j + 1] + oy); ctx.lineTo(segs[j + 2] + ox, segs[j + 3] + oy);
    }
    ctx.strokeStyle = rgba(col, 0.38 * a); ctx.lineWidth = 0.8 * px1; ctx.stroke();
    ctx.lineCap = 'round';
  };
  // ざらつき：照らされた岩の縁に、細かな点と短いひび（場所ごとに決まった形）
  const rockGrain = (cells, col, a) => {
    ctx.beginPath();
    const s = 0.9 * px1;
    for (let j = 0; j < cells.length; j += 3) {
      const cx = cells[j], cy = cells[j + 1], o = cells[j + 2];
      for (let q = 0; q < 4; q++) {
        let u = nh(cx * 7 + q, cy * 13 - q), v = nh(cy * 5 + q * 3, cx * 11 + q);
        // 開いている辺の近く（＝照らされる面）に寄せる
        if (o & 1) u *= 0.55; else if (o & 2) u = 1 - u * 0.55;
        if (o & 4) v *= 0.55; else if (o & 8) v = 1 - v * 0.55;
        ctx.rect(cx + u - s, cy + v - s, s * 2, s * 2);
      }
    }
    ctx.fillStyle = rgba(col, 0.42 * a); ctx.fill();
    ctx.beginPath();
    for (let j = 0; j < cells.length; j += 3) {
      const cx = cells[j], cy = cells[j + 1], o = cells[j + 2];
      if (nh(cx * 3 + 1, cy * 17 + 5) > 0.3) continue;
      // ひび：開いた辺から内側へ折れ曲がる短い線
      const nx = o & 1 ? 1 : o & 2 ? -1 : 0, ny = o & 4 ? 1 : o & 8 ? -1 : 0;
      const sx = nx ? (nx > 0 ? cx : cx + 1) : cx + 0.2 + 0.6 * nh(cx, cy + 3), sy = ny ? (ny > 0 ? cy : cy + 1) : cy + 0.2 + 0.6 * nh(cy, cx + 9);
      const bx = sx + nx * 0.3 + (nh(cx + 2, cy) - 0.5) * 0.3, by = sy + ny * 0.3 + (nh(cx, cy + 2) - 0.5) * 0.3;
      ctx.moveTo(sx, sy); ctx.lineTo(bx, by); ctx.lineTo(bx + nx * 0.25 + (nh(cx + 5, cy) - 0.5) * 0.35, by + ny * 0.25 + (nh(cx, cy + 5) - 0.5) * 0.35);
    }
    ctx.strokeStyle = rgba(col, 0.3 * a); ctx.lineWidth = 0.8 * px1; ctx.stroke();
  };
  // ---- 層帯ごとの壁の質感（art4。DESIGN 7-1）----
  // 線の道筋：bleed は場所ごとに決まった所を抜いて途切れがちに（part 0/1 で明るさを2段に）
  const linePath = (segs, part) => {
    ctx.beginPath();
    for (let j = 0; j < segs.length; j += 6) {
      const h = nh(segs[j] * 7 | 0, segs[j + 1] * 11 | 0);
      if (h < 0.18 || (h < 0.55 ? 0 : 1) !== part) continue;
      ctx.moveTo(segs[j], segs[j + 1]); ctx.lineTo(segs[j + 2], segs[j + 3]);
    }
  };
  // 点描：線を結ばず、辺の上に点だけ置く（無明。寂しく、空っぽに）
  const stipple = (segs, col, a, s) => {
    ctx.beginPath();
    for (let j = 0; j < segs.length; j += 6) {
      for (let q = 0; q < 2; q++) {
        const t = (q + 0.2 + 0.6 * nh(segs[j] * 9 + q | 0, segs[j + 1] * 5 | 0)) / 2;
        const x = segs[j] + (segs[j + 2] - segs[j]) * t, y = segs[j + 1] + (segs[j + 3] - segs[j + 1]) * t;
        ctx.rect(x - s, y - s, s * 2, s * 2);
      }
    }
    ctx.fillStyle = rgba(col, a); ctx.fill();
  };
  // 結晶の柱：照らされた岩の縁から内側へ伸びる、細い六角の柱（線だけ。場所ごとに決まった形）
  const crystalShards = (cells, col, a) => {
    ctx.beginPath();
    for (let j = 0; j < cells.length; j += 3) {
      const cx = cells[j], cy = cells[j + 1], o = cells[j + 2];
      if (nh(cx * 5 + 3, cy * 7 + 1) > 0.55) continue;
      const nx = o & 1 ? 1 : o & 2 ? -1 : 0, ny = o & 4 ? 1 : o & 8 ? -1 : 0;
      const sx = nx ? (nx > 0 ? cx : cx + 1) : cx + 0.25 + 0.5 * nh(cx, cy + 3), sy = ny ? (ny > 0 ? cy : cy + 1) : cy + 0.25 + 0.5 * nh(cy, cx + 9);
      const tilt = (nh(cx + 4, cy + 8) - 0.5) * 0.9, L = 0.6 + 0.55 * nh(cx + 1, cy + 6), wd = 0.11 + 0.07 * nh(cx + 7, cy);
      const ang = Math.atan2(ny, nx) + tilt, ux = Math.cos(ang), uy = Math.sin(ang), vx = -uy, vy = ux;
      // 根元 → 胴 → とがった先 → 胴 → 根元（六角の柱を横から見た形）
      ctx.moveTo(sx + vx * wd, sy + vy * wd);
      ctx.lineTo(sx + ux * L * 0.75 + vx * wd, sy + uy * L * 0.75 + vy * wd);
      ctx.lineTo(sx + ux * L, sy + uy * L);
      ctx.lineTo(sx + ux * L * 0.75 - vx * wd, sy + uy * L * 0.75 - vy * wd);
      ctx.lineTo(sx - vx * wd, sy - vy * wd);
      ctx.moveTo(sx, sy); ctx.lineTo(sx + ux * L * 0.75, sy + uy * L * 0.75);   // 中央の稜線
    }
    ctx.fillStyle = rgba(col, 0.08 * a); ctx.fill();
    ctx.strokeStyle = rgba(col, 0.7 * a); ctx.lineWidth = 0.9 * px1; ctx.stroke();
  };
  // 質感ごとの「厚み・ざらつき」
  const rockTex = (segs, cells, col, a) => {
    if (tex === 'stipple') {
      // 無明：内側に、まばらな点だけ
      ctx.beginPath();
      const s = 0.7 * px1;
      for (let j = 0; j < cells.length; j += 3) {
        if (nh(cells[j] * 3, cells[j + 1] * 5) > 0.5) continue;
        ctx.rect(cells[j] + nh(cells[j], cells[j + 1] + 1) - s, cells[j + 1] + nh(cells[j] + 2, cells[j + 1]) - s, s * 2, s * 2);
      }
      ctx.fillStyle = rgba(col, 0.3 * a); ctx.fill();
      return;
    }
    if (tex === 'bleed') {
      // 深淵：線が内側へにじむ。濡れたやわらかい帯だけで、ひびや粒は描かない
      ctx.lineCap = 'butt';
      offPath(segs, 0.18); ctx.strokeStyle = rgba(col, 0.12 * a); ctx.lineWidth = 0.36; ctx.stroke();
      offPath(segs, 0.08); ctx.strokeStyle = rgba(col, 0.1 * a); ctx.lineWidth = 0.16; ctx.stroke();
      ctx.lineCap = 'round';
      return;
    }
    rockBody(segs, col, a);
    if (tex === 'crystal') crystalShards(cells, col, a); else rockGrain(cells, col, a);
  };
  // 質感ごとの「主の線」
  const mainLine = (segs, col, a, width, glow) => {
    if (tex === 'stipple') { stipple(segs, mix(col, [255, 255, 255], 0.15), Math.min(1, a * 1.1), Math.min(1.5, Math.max(0.7, width * 0.45)) * px1); return; }
    if (tex === 'bleed') {
      // 太さ0.8倍、いつも少しにじむ光。途切れがちで、明るさが場所ごとに揺れる
      offPath(segs, 0); ctx.strokeStyle = rgba(col, 0.1 * a); ctx.lineWidth = width * 5 * px1; ctx.stroke();
      linePath(segs, 1); ctx.strokeStyle = rgba(col, a); ctx.lineWidth = width * 0.8 * px1; ctx.stroke();
      linePath(segs, 0); ctx.strokeStyle = rgba(col, a * 0.55); ctx.lineWidth = width * 0.8 * px1; ctx.stroke();
      return;
    }
    offPath(segs, 0);
    if (glow > 0) { ctx.strokeStyle = rgba(col, 0.16 * glow * a); ctx.lineWidth = width * 3.5 * px1; ctx.stroke(); }
    ctx.strokeStyle = rgba(col, a); ctx.lineWidth = width * px1; ctx.stroke();
  };
  // 自分のまわりの淡い壁の色：浅瀬帯は今のまま、深い帯は壁の色へ少し寄せる
  // 凪の間はやわらかい青緑（壁の色へ多めに寄せる。art8）
  const ambC = def.band === 'asase' ? C.AMBIENT : mix(C.AMBIENT, hex(wallHex), def.rest ? 0.62 : 0.35);
  for (let k = 0; k < buckets.length; k++) {
    const segs = buckets[k];
    if (!segs.length) continue;
    if (k === GLOW) {
      // 先人の灯（art8）：昔の誰かの灯籠の名残。淡い金の丸い点が並ぶ道＋ごく淡い下地の線。ゆっくり息づく（明滅はしない）
      const gc = mix(C.LANTERN, [255, 255, 255], 0.3), br = 0.85 + 0.15 * Math.sin(now * 0.8);
      offPath(segs, 0.03); ctx.setLineDash([]);
      ctx.strokeStyle = rgba(gc, 0.07 * br); ctx.lineWidth = 3 * px1; ctx.stroke();
      ctx.setLineDash([0.001, 5 * px1]);
      ctx.strokeStyle = rgba(gc, 0.5 * br); ctx.lineWidth = 2.2 * px1; ctx.stroke();
      ctx.setLineDash([]);
      continue;
    }
    if (k === AMB) {
      ctx.setLineDash([]);
      rockTex(segs, rockCells[k], ambC, 0.7);
      mainLine(segs, ambC, 0.9, 1.5, 0);
      continue;
    }
    const refl = k >= ECHO_BINS;
    const f = ((k % ECHO_BINS) + 0.5) / ECHO_BINS;
    const st = echoStyle(f, refl, wallHex);
    const a = st.alpha * (finaleT > 0 ? finaleT : 1);
    // 光が新しいうちだけ、岩の厚みとざらつきを描く（沈みかけたら線だけ。暗い所は暗いまま）
    if (f < 0.55) {
      const ka = a * (f < 0.25 ? 1 : 1 - (f - 0.25) / 0.3);
      rockTex(segs, rockCells[k], st.col, ka);
    }
    ctx.setLineDash(st.dash && tex !== 'stipple' ? [2 * px1, 4 * px1] : []);
    mainLine(segs, st.col, a * (1 - 0.15 * uneasy), st.width, st.glow);
    // 鐘裏（art10。design8 3章）：光で見える壁の輪郭が、0.1セルだけずれて二重に見える（止まったずれ。calm ではなくす）
    if (def.band === 'kaneura' && !settings.calm) {
      ctx.save(); ctx.translate(0.1, 0.05);
      offPath(segs, 0); ctx.setLineDash([]);
      ctx.strokeStyle = rgba(st.col, a * 0.42); ctx.lineWidth = Math.max(0.8, st.width * 0.6) * px1; ctx.stroke();
      ctx.restore();
    }
    // 還らず（art10）：残響が呼吸のようにゆっくり膨らんで縮む（外側へ最大0.1セル、4秒周期。calm ではなくす）
    if (def.band === 'kaerazu' && !settings.calm) {
      const br = 0.5 - 0.5 * Math.cos(now * Math.PI / 2);
      offPath(segs, 0); ctx.setLineDash([]);
      ctx.strokeStyle = rgba(st.col, a * 0.16 * br); ctx.lineWidth = Math.max(st.width * px1, 0.2 * br); ctx.stroke();
    }
    // 不穏さ（art3）：ミミナリが近いと、壁の線がかすかに揺らいでにじむ（ずれた淡い影の線。ゆっくり漂う）
    if (uneasy > 0.08 && tex !== 'stipple') {
      const gd = (0.6 + 1.2 * uneasy) * px1, ga = now * 0.9 + k * 0.4;
      ctx.save(); ctx.translate(Math.cos(ga) * gd, Math.sin(ga * 1.3) * gd);
      offPath(segs, 0); ctx.strokeStyle = rgba(st.col, a * 0.35 * uneasy); ctx.lineWidth = st.width * 2.2 * px1; ctx.stroke();
      ctx.restore();
    }
  }
  ctx.setLineDash([]);
  drawCracks(x0, x1, y0, y1, life, full, px1);

  // 当たり点の粒
  const wallC = hex(wallHex);
  for (let k = 0; k < ec.cap; k++) {
    const age = now - ec.pt[k];
    if (age < 0 || age > 1.2) continue;
    if (ec.px[k] < x0 || ec.px[k] > x1 + 1 || ec.py[k] < y0 || ec.py[k] > y1 + 1) continue;
    const q = wjPoint(ec.px[k], ec.py[k]), x = q[0], y = q[1];
    const a = (1 - age / 1.2) * (ec.pb[k] ? (ec.pb[k] > 1 ? REFLECT_BRIGHT * REFLECT_BRIGHT : REFLECT_BRIGHT) : 1);   // 2回目の反射（恵み「二度の木霊」）はさらに淡く
    ctx.fillStyle = rgba(ec.pb[k] ? C.REFLECT_B : mix(wallC, [255, 255, 255], 0.5), a);
    const s = 1.6 * px1;
    ctx.fillRect(x - s, y - s, s * 2, s * 2);
  }
  // ウツロ（15-4・DESIGN 7-5）：形は描かない。食べている光が吸い込まれて消える所だけ（白石が仕上げる場所）
  for (const u of F.utsuros) drawUtsuroEat(u, wallC, life, px1, full);

  // 波頭（光線の束）
  for (const wv of ec.waves) {
    const d = (now - wv.t0) * wv.speed;
    const fade = Math.max(0, 1 - d / (wv.radius + 1));
    const s = 1.3 * px1;
    for (const pts of wv.rays) {
      let rem = d, bounce = 0, qx = -1, qy = -1;
      for (let j = 0; j + 3 < pts.length; j += 2) {
        const sl = Math.hypot(pts[j + 2] - pts[j], pts[j + 3] - pts[j + 1]);
        if (rem <= sl) { const t = sl > 0 ? rem / sl : 0; qx = pts[j] + (pts[j + 2] - pts[j]) * t; qy = pts[j + 1] + (pts[j + 3] - pts[j + 1]) * t; break; }
        rem -= sl; bounce++;
      }
      if (qx < 0) continue;
      const a = fade * (bounce ? 0.5 * REFLECT_BRIGHT : 0.8) * (0.5 + 0.5 * wv.strength);
      ctx.fillStyle = rgba(bounce ? C.REFLECT_A : wallC, a);
      // 不穏さ（art3）：ミミナリが近いと、波頭の粒がかすかに揺らぐ（最大約1.5px、ゆっくり）
      if (uneasy > 0.05) { const wq = uneasy * 1.5 * px1; qx += Math.sin(now * 3.1 + qy * 4) * wq; qy += Math.sin(now * 2.7 + qx * 4) * wq; }
      ctx.fillRect(qx - s, qy - s, s * 2, s * 2);
    }
  }

  // 輪（底門が開いた／鳴り石の着地／貝を拾った）
  for (const r of F.rings) {
    const rr = (now - r.t0) * r.speed;
    const a = r.a * (1 - rr / r.max);
    if (a <= 0) continue;
    // 水の中の波紋：主の輪と、少し遅れて追う淡い輪。わずかに揺らぐ
    wobbleRing(r.x, r.y, Math.max(0.01, rr), 0.025, r.t0 * 7);
    ctx.strokeStyle = rgba(r.col, a); ctx.lineWidth = 1.6 * px1; ctx.stroke();
    if (rr > 0.4) {
      wobbleRing(r.x, r.y, rr * 0.82, 0.03, r.t0 * 7 + 2);
      ctx.strokeStyle = rgba(r.col, a * 0.35); ctx.lineWidth = 1 * px1; ctx.stroke();
    }
  }

  // 「ここまで響く」の目安（溜め中）。地形は見せず、壁を通り抜けるぼんやりした揺らぐ輪だけ。
  // 半径は聞かれる範囲の半径（radiusFor(str)。苔の上では漏れないので小さくなる）
  let heard = false;
  const noWarn = !!(F.bm && F.bm.noWarn);   // 恵み「澄んだ耳」（代償つき）：溜め中の予告（輪・「！」・「聞かれる」）を出さない
  if (F.charging && F.preview && !noWarn) {
    const R = Math.max(0.6, F.preview.r);
    const t = Math.min(1, F.chargeT / PING_CHARGE_MAX);
    const hg = ctx.createRadialGradient(p.x, p.y, R * 0.55, p.x, p.y, R * 1.04);
    hg.addColorStop(0, 'rgba(255,255,255,0)');
    hg.addColorStop(0.85, `rgba(255,255,255,${0.025 + 0.02 * t})`);
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(p.x, p.y, R * 1.04, 0, Math.PI * 2); ctx.fill();
    wobbleRing(p.x, p.y, R, 0.018, now * 3);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 6 * px1; ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${0.15 + 0.05 * t})`; ctx.lineWidth = 1.2 * px1; ctx.stroke();
    // 輪へ向かってゆっくり広がる、ごく淡いさざ波（溜めている「音の気配」）
    for (let k = 0; k < 2; k++) {
      const ph = (now * 0.7 + k / 2) % 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.01, R * ph), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${0.06 * Math.sin(ph * Math.PI)})`; ctx.lineWidth = 1 * px1; ctx.stroke();
    }
  }

  // 泳いだ跡
  if (F.trail.length > 4) {
    ctx.beginPath(); ctx.moveTo(F.trail[0], F.trail[1]);
    for (let j = 2; j < F.trail.length; j += 2) ctx.lineTo(F.trail[j], F.trail[j + 1]);
    ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = rgba(def.band === "asase" ? C.TRAIL : hex(wallHex), finaleT > 0 ? 0.08 + 0.5 * finaleT : 0.08); ctx.lineWidth = 2 * px1; ctx.stroke();
  }

  // 水の粒（漂う微生物）
  const pc = hex(def.particle);
  for (let k = 0; k < look.motes; k++) {   // 粒の数は層帯で（無明は少なく、空っぽに）
    const span = 40;
    const bx = (k * 12.9898 * 7) % span, by = (k * 78.233 * 3) % span;
    let mx = (bx + now * (0.15 + (k % 5) * 0.04) - cam.x) % span; if (mx < 0) mx += span;
    let my = (by - now * (0.1 + (k % 3) * 0.05) - cam.y) % span; if (my < 0) my += span;
    const x = cam.x + mx - span / 2, y = cam.y + my - span / 2;
    const a = 0.12 + 0.1 * Math.sin(now * 1.3 + k);
    ctx.fillStyle = rgba(pc, a * (finaleT > 0 ? 1 - finaleT : 1));
    ctx.fillRect(x, y, 1.5 * px1, 1.5 * px1);
  }

  const vis = (t0, dur) => { const a = now - t0; return a >= 0 && a < dur ? 1 - a / dur : 0; };
  const nearA = (o, r) => { const d = Math.hypot(o.x - p.x, o.y - p.y); return d < r ? 1 - d / r : 0; };
  const memMark = (o, fn) => { ctx.globalAlpha = 0.35; fn(o.x, o.y, rgba(C.SINK, 1)); ctx.globalAlpha = 1; };

  // 気泡だまり（丸）
  for (const b of F.bubbles) {
    const a = Math.max(0.12 + 0.04 * Math.sin(now * 2 + b.x), vis(b.flashAt, life) * 0.9, nearA(b, 4) * 0.8, full ? 0.6 : 0);
    drawBubble(b.x, b.y, a, px1);
  }
  // 鳴り石（ひし形）
  for (const k of F.picks) {
    if (k.got) continue;
    const a = Math.max(vis(k.flashAt, life) * 0.9, nearA(k, AMBIENT_RADIUS + 0.5) * 0.9, full ? 0.6 : 0);
    if (a > 0.01) drawStone(k.x, k.y, a, px1);
  }
  // 底門
  {
    const gt = F.gate;
    if (gt.open) drawGateOpen(gt.x, gt.y, (0.55 + 0.25 * Math.sin(now * 2.5)) * (gt.fade ?? 1), px1);   // 迷い門：移る前に薄くなる
    else {
      const a = Math.max(vis(gt.flashAt, life) * 0.95, nearA(gt, 3.5) * 0.9, full ? 0.6 : 0);
      if (a > 0.01) drawGateClosed(gt.x, gt.y, rgba(C.GATE_CLOSED, a), px1);
      else if (gt.seen) memMark(gt, (x, y, c) => drawGateClosed(x, y, c, px1));
    }
  }
  // 大鐘（design8 1章。白石 art10：drawBigBell）と、鐘の残り音（自分から漏れる金の輪：drawBellResidue）
  if (F.bell) {
    const b = F.bell;
    const a = Math.max(vis(b.flashAt, life) * 0.95, nearA(b, 6) * 0.8, b.rung ? 0.25 + 0.5 * vis(b.rungAt, 8) : 0, full ? 0.6 : 0);
    if (a > 0.01) drawBigBell(b, a, px1);
    else if (b.seen) memMark(b, (x, y, c) => { bellPath(x, y, 2.2); ctx.strokeStyle = c; ctx.lineWidth = 2 * px1; ctx.stroke(); });
    drawBellWave(b, px1);
  }
  if (bellResidueOn()) drawBellResidue(p, px1);
  drawDeep(px1);   // 鐘裏・写し身・還らず（仮の見た目。design8 2章）
  // 凪の間（15-7）：古い灯籠・浮上の口・出口の言葉（仮の見た目。白石が仕上げる場所：drawRestLamp・drawSurfaceExit・drawRestLabels）
  if (F.rest) {
    if (!F.lamp.got) {   // 冷えた凪の間：火が移るまでは暗く、30秒かけてゆっくり明るく（仮。白石が仕上げる）
      const warm = F.lamp.warmAt ? Math.max(0, Math.min(1, 1 - (F.lamp.warmAt - now) / COLD_REST_WAIT)) : 1;
      drawRestLamp(F.lamp.x, F.lamp.y, px1);
      // art10：冷えた灯籠。drawRestLamp の中で globalAlpha が戻るので、上から冷たい闇をかぶせて暗くする（火が移るにつれ晴れる）
      if (warm < 1) {
        const gco = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'source-over';
        soft(softSprite(2, 8, 14), F.lamp.x, F.lamp.y - 0.4, 2.6, 0.8 * (1 - warm));
        soft(softSprite(2, 8, 14), F.lamp.x, F.lamp.y - 0.4, 1.3, 0.6 * (1 - warm));
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = gco;
      }
    }
    drawSurfaceExit(F.surface.x, F.surface.y, px1);
    if (mode === 'play' || mode === 'pause') drawRestLabels(px1);   // 確かめ・結果の画面の後ろには出さない
  }
  // 響き水晶（DESIGN 7-4、白石 art4）：六本の細い放射線。溜め→白く光って鳴る→冷めている間は短く暗い
  for (const c of F.crystals) {
    const rung = vis(c.rangAt, FEAT.CRYSTAL_REVEAL_TIME);
    const tRing = c.readyAt - FEAT.CRYSTAL_COOLDOWN;                       // 次に鳴る時刻（予約されているとき）
    const charge = now < tRing && now > tRing - FEAT.CRYSTAL_DELAY ? 1 - (tRing - now) / FEAT.CRYSTAL_DELAY : 0;
    const a = Math.max(rung, charge, vis(c.flashAt, FEAT.CRYSTAL_REVEAL_TIME), nearA(c, AMBIENT_RADIUS + 0.5), full ? 0.6 : 0);
    if (a <= 0.01) continue;
    const cool = now >= c.rangAt && now < c.readyAt && !charge;
    drawCrystal(c.x, c.y, a, px1, charge, now - c.rangAt, cool, c.k);
  }
  // 遺り鈴（コダマの鈴と同じ丸い鈴の形。くすんだ古い青銅。答えたとき・照らされたとき・そばにいるときだけ。art10）
  if (F.relic && !F.relic.got) {
    const r = F.relic, ans = vis(r.revealAt, FEAT.RELIC_REVEAL_TIME);
    const a = Math.max(ans, vis(r.flashAt, life), nearA(r, AMBIENT_RADIUS + 0.5), full ? 0.6 : 0);
    if (a > 0.01) drawRelic(r.x, r.y, a, px1, ans, Math.hypot(r.x - p.x, r.y - p.y) < FEAT.RELIC_PICKUP_R + 0.6);
    else if (r.seen) memMark(r, (x, y, c) => { suzuPath(x, y, 0.3); ctx.fillStyle = c; ctx.fill(); });
  }
  // 鳴り貝（金のホタテ）と泣き貝（月色の傾いた巻き貝。art9：形で見分ける）
  for (const s of F.shells) {
    if (s.got) continue;
    const ans = vis(s.revealAt, SHELL_REVEAL_TIME);
    const a = Math.max(ans, vis(s.flashAt, life), nearA(s, AMBIENT_RADIUS + 0.5), full ? 0.6 : 0);
    if (a > 0.01) {
      const puff = 1 + 0.3 * Math.max(0, 1 - (now - s.revealAt) / 0.3);
      const near = Math.hypot(s.x - p.x, s.y - p.y) < SHELL_PICKUP_R + 0.6;
      if (s.weeping) drawWeepShell(s.x, s.y, 0.42 * puff, a, near, px1, ans);
      else drawShell(s.x, s.y, 0.42 * puff, a, near, px1, ans);
      const ra = now - s.revealAt;
      if (ra >= 0 && ra < 0.9) {
        if (s.weeping) {
          // 泣き貝が答えた瞬間：巻き貝の形の光が広がらずに、下へ垂れて落ちる（しずくの輪が2つ、貝の下へ沈む）
          conchPath(s.x, s.y, 0.45 + ra * 0.5);
          ctx.strokeStyle = rgba(FCOL.WEEP, 0.45 * (1 - ra / 0.9)); ctx.lineWidth = 1 * px1; ctx.stroke();
          for (let k = 0; k < 2; k++) {
            const t = Math.max(0, ra - k * 0.2);
            ctx.beginPath(); ctx.ellipse(s.x + 0.1, s.y + 0.5 + t * 1.6, 0.12 + t * 0.6, 0.05 + t * 0.2, 0, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(FCOL.WEEP, 0.4 * Math.max(0, 1 - t / 0.7)); ctx.stroke();
          }
        } else {
          // 鳴り貝が答えた瞬間の「チリン」：ホタテの形の光が1つだけ広がる
          shellPath(s.x, s.y, 0.45 + ra * 1.4);
          ctx.strokeStyle = rgba(C.SHELL, 0.45 * (1 - ra / 0.9)); ctx.lineWidth = 1 * px1; ctx.stroke();
        }
      }
    } else if (s.seen) memMark(s, (x, y, c) => { if (s.weeping) conchPath(x, y, 0.3); else shellPath(x, y, 0.3); ctx.fillStyle = c; ctx.fill(); });
  }
  const offHeard = [];
  // ミミナリ（光線が当たった瞬間だけ。光を吸う黒いもや）
  for (const m of F.mimis) {
    let a = vis(m.flashAt, CREATURE_REVEAL_TIME);
    // 明滅は1秒に2回。眠っている間は4秒に1回のゆっくりした息づき（art8）
    a *= m.state === 'sleep' ? 0.72 + 0.28 * Math.cos(now * Math.PI * 0.5 + m.spawn.x) : 0.8 + 0.2 * Math.cos(now * Math.PI * 4);
    if (full) a = Math.max(a, 0.5);
    if (a > 0.01) drawMimi(m, a, px1);
    if (F.charging && F.preview && !noWarn && F.preview.field[m.cell()] < Infinity) {
      heard = true;
      offHeard.push(m);
      // 予告印：中抜きの輪（切れ目が回る）＋「！」
      // スマホでも見えるよう、輪は半径16px・「！」は20px以上に
      const rot = now * 1.2, mr = Math.max(0.72, 16 * px1);
      ctx.strokeStyle = rgba(C.CREATURE, 0.75); ctx.lineWidth = 2 * px1;
      for (let k = 0; k < 6; k++) {
        ctx.beginPath(); ctx.arc(m.x, m.y, mr + 0.04 * Math.sin(now * 5 + k), rot + k * Math.PI / 3, rot + k * Math.PI / 3 + 0.78); ctx.stroke();
      }
      ctx.save(); ctx.translate(m.x, m.y - mr - Math.max(0.4, 9 * px1)); ctx.scale(px1, px1);
      const fs = Math.max(15, Math.round(20 * Math.min(1, 15 * px1 * 1.33)));
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(5,7,15,0.7)'; ctx.beginPath(); ctx.arc(0, -fs * 0.05, fs * 0.62, 0, Math.PI * 2); ctx.fill();
      ctx.font = `900 ${fs}px ${FONT_GOTHIC}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = rgba(C.CREATURE, 0.95); ctx.fillText('！', 0, 0);
      ctx.restore();
    }
  }
  // 飛んでいる鳴り石（放物線の影）
  for (const s of F.flying) {
    const t = Math.min(1, (now - s.t0) / s.dur);
    const x = s.sx + (s.tx - s.sx) * t, y = s.sy + (s.ty - s.sy) * t;
    ctx.fillStyle = rgba(C.STONE, 0.2); ctx.beginPath(); ctx.ellipse(x, y, 0.09, 0.04, 0, 0, Math.PI * 2); ctx.fill();
    drawStone(x, y - Math.sin(t * Math.PI) * 0.9, 0.95, px1);
  }
  // コダマ
  if (F.finale <= 0) {
    if (F.weep) drawWeepHalo(p, px1);
    drawKodama(p, px1);
    drawUtsuroCue(p, px1);   // ウツロの接近（光の輪が引かれて欠ける）
    drawMutedRing(p, px1);
    if (F.charging) {
      const t = Math.min(1, F.chargeT / PING_CHARGE_MAX);
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.55, 10 * px1), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t);
      const loud = slumberLoud();   // 眠りの層：起こす強さを越えたら、輪をミミナリの赤に・太く（目黒 中-2）
      // art11（千早 M-1）：鐘のそばで打てる強さ（0.6）に届いたら、輪を金色・太くして「打てる」を知らせる（その間は「起こす」は出ない：堅田さん側で slumberLoud が false）
      const ready = typeof bellReady === 'function' && bellReady();
      if (ready) {
        ctx.strokeStyle = rgba(FCOL.RELIC, 0.3); ctx.lineWidth = 6 * px1; ctx.stroke();
        ctx.strokeStyle = rgba(mix(FCOL.RELIC, [255, 240, 205], 0.3), 0.95); ctx.lineWidth = 2.6 * px1; ctx.stroke();
      } else
      ctx.strokeStyle = rgba(loud ? C.CREATURE : t >= 1 ? C.SHELL_NEAR : wallC, loud ? 0.9 : 0.7), ctx.lineWidth = (loud ? 2.2 : 1.2) * px1, ctx.stroke();
      if (loud && !ready) {
        ctx.save(); ctx.translate(p.x, p.y + Math.max(1.2, 26 * px1)); ctx.scale(px1, px1);
        ctx.globalCompositeOperation = 'source-over';
        ctx.font = `700 12px ${FONT_GOTHIC}`; ctx.textAlign = 'center'; ctx.fillStyle = rgba(C.CREATURE, 0.9); ctx.fillText('起こす', 0, 0);
        ctx.restore();
      }
    }
    if (heard) {
      ctx.save(); ctx.translate(p.x, p.y - 1.0); ctx.scale(px1, px1);
      ctx.globalCompositeOperation = 'source-over';
      ctx.font = `700 13px ${FONT_GOTHIC}`; ctx.textAlign = 'center'; ctx.fillStyle = rgba(C.CREATURE, 0.95); ctx.fillText('聞かれる', 0, 0);
      ctx.restore();
    }
  }

  // ---- 画面座標 ----
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  {
    const charge = F.charging ? Math.min(1, F.chargeT / PING_CHARGE_MAX) : 0;
    const low = F.breath < F.breathMax * BREATH_LOW ? 1 - F.breath / (F.breathMax * BREATH_LOW) : 0;
    const inner = Math.min(W, H) * (0.45 - 0.15 * low - 0.08 * charge);
    const outer = Math.hypot(W, H) * 0.55;
    const grd = ctx.createRadialGradient(W / 2, H / 2, inner, W / 2, H / 2, outer);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, rgba(hex(def.edge), 0.9));
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    if (charge > 0 || low > 0) {
      const g2 = ctx.createRadialGradient(W / 2, H / 2, inner, W / 2, H / 2, outer);
      g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, `rgba(0,0,0,${Math.min(0.75, 0.35 * charge + 0.5 * low)})`);
      ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    }
    // 不穏さ（art3）：色抜け・沈むビネット・端から這い入る黒いもや（前の赤いふちと、毎コマ乱数のざらつき・横すじは
    // 細かく明滅して見えるのでやめた。光過敏への配慮）
    drawUneasy();
    // 深淵・無明：敵が近くなくても、四隅をうっすら暗くしておく（DESIGN 7-2。動かない）
    if (look.vig > 0) {
      const gq = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, outer);
      gq.addColorStop(0, 'rgba(0,0,0,0)'); gq.addColorStop(1, `rgba(0,0,0,${look.vig})`);
      ctx.fillStyle = gq; ctx.fillRect(0, 0, W, H);
    }
    // 還らず（art10。design8 3章）：画面の色が深さにつれて褪せる（彩度 40層 −10% → 70層 −40%。動かないので calm でも残す）
    if (def.band === 'kaerazu') {
      const fadeK = 0.1 + 0.3 * Math.max(0, Math.min(1, (def.depth - 40) / 30));
      ctx.save(); ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = `rgba(128,128,128,${fadeK})`; ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    drawVoiceLoss();   // 声を喰われた（ウツロ）
    // 追跡中だけ、ふちにごく弱い赤のにごり（ゆっくり。色はミミナリの既存の色）
    if (uneasyChase * uneasy > 0.02) {
      const g3 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, outer);
      g3.addColorStop(0, rgba(C.CREATURE, 0)); g3.addColorStop(1, rgba(C.CREATURE, 0.12 * uneasyChase * uneasy));
      ctx.fillStyle = g3; ctx.fillRect(0, 0, W, H);
    }
    const ra = now - F.redAt;
    if (ra >= 0 && ra < 0.6) { ctx.fillStyle = `rgba(110,10,25,${(settings.calm ? 0.15 : 0.45) * (ra < 0.3 ? ra / 0.3 : (0.6 - ra) / 0.3)})`; ctx.fillRect(0, 0, W, H); }
  }
  drawEdgeAlerts(offHeard);
  drawArrows();
  // 結果・浮上の確かめの画面の後ろには、HUD と鈴ボタンを描かない（透けて重なるため。千早 M-6）
  const behind = mode === 'result' || mode === 'surface';
  if (F.finale <= 0 && !behind) drawHUD();
  if (isTouch && F.finale <= 0 && !behind) drawTouch();
  drawTexts();
  // 底門を抜ける白（弱める設定では白くせず、暗い色へ沈める）
  if (F.ending !== 0) { ctx.fillStyle = `rgba(${settings.calm ? '5,7,15' : '232,246,255'},${Math.min(1, (0.9 - F.ending) / 0.6) * 0.85})`; ctx.fillRect(0, 0, W, H); }
  if (F.intro > 2.0) {
    // 底門から来たときは、白（0.85）から暗い色へ0.3秒かけて色を移し、そのあと0.3秒で明ける（1コマで白→黒に切り替えない。光過敏への配慮。QA）
    const t = (2.6 - F.intro) / 0.6;
    // 層帯が変わる層（4・7・10層）では、暗い色の代わりに新しい帯の差し色へ染めてから明ける（DESIGN 7-1。art4）
    const bandIn = (BANDS.find(b => b.id === def.band) || {}).from === def.depth && def.depth > 1;
    const dk = bandIn ? mix(hex(look.bg), hex(wallHex), 0.28) : [5, 7, 15];
    if (F.fromDescend && !settings.calm && t < 0.5) { const u = t / 0.5, c = mix([232, 246, 255], dk, u * u * (3 - 2 * u)); ctx.fillStyle = rgba(c, 0.85 + 0.15 * u); }
    else ctx.fillStyle = rgba(F.fromDescend ? dk : [5, 7, 15], F.fromDescend ? (1 - t) / 0.5 : (F.intro - 2.0) / 0.6);
    ctx.fillRect(0, 0, W, H);
  }
  if (F.dying > 0) { ctx.fillStyle = `rgba(5,7,15,${Math.min(1, (1.4 - F.dying) / 1.2)})`; ctx.fillRect(0, 0, W, H); }
  if (F.finale > 0 && F.finale < 0.5) { ctx.fillStyle = `rgba(5,7,15,${(0.5 - F.finale) / 0.5})`; ctx.fillRect(0, 0, W, H); }
  if (DEBUG) drawDebug();
}

function drawTexts() {
  if (F.finale > 0) return;   // 一枚の絵の間は、ヒントもできごとの文も出さない（目黒 軽微5）
  const def = F.def;
  const since = now - F.startedAt;
  // 層帯が変わる層（4・7・10層）：階層名の上に帯の名前を一回り大きく「― 深淵 ―」（3秒、詩より0.5秒先に出す。DESIGN 7-8）
  const bandIn = !def.rest && def.depth > 1 && (BANDS.find(b => b.id === def.band) || {}).from === def.depth;
  const lead = bandIn ? 0.5 : 0, ts = since - lead;
  // 文字のかたまりは画面の上寄りに置く（真ん中のコダマに重ねない。千早 M-2）
  // 上は右上の HUD（灯籠・鳴り貝・鳴り石・異変）より下から。下は真ん中のコダマより上で終わる
  const y0 = Math.max(H * (bandIn ? 0.2 : 0.22), SAFE.t + (bandIn ? 146 : 120));
  if (bandIn && since < 3.0) {
    const a = since < 0.5 ? since / 0.5 : since > 2.0 ? Math.max(0, (3.0 - since) / 1.0) : 1;
    ctx.globalAlpha = a; ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff'; ctx.shadowColor = bandWall(def); ctx.shadowBlur = 18;
    ctx.font = `600 ${Math.min(42, W / 9)}px ${FONT_MINCHO}`;
    ctx.fillText(`―　${def.bandName}　―`, W / 2, y0);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  if (ts >= 0 && ts < 3.0) {
    const a = ts < 0.5 ? ts / 0.5 : ts > 2.0 ? Math.max(0, (3.0 - ts) / 1.0) : 1;
    let y = y0 + (bandIn ? Math.min(48, W / 8) : 0);
    ctx.globalAlpha = a; ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff'; ctx.shadowColor = COL.TRAIL; ctx.shadowBlur = 14;
    ctx.font = `600 ${Math.min(34, W / 11)}px ${FONT_MINCHO}`;
    ctx.fillText((def.rest ? def.name : `第${def.num}層　${def.name}`), W / 2, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = COL.TEXT; ctx.font = `400 ${Math.min(17, W / 22)}px ${FONT_MINCHO}`;
    y += 36; ctx.fillText(def.poem, W / 2, y);
    // 異変の告知：詩の下に1行（15-6・DESIGN 7-7。色と書体は白石が整える）
    const an = anomInfo(F.anomaly);
    if (an) { ctx.fillStyle = '#ffb3c0'; ctx.font = `400 ${Math.min(15, W / 25)}px ${FONT_MINCHO}`;
      const parts = an.line.length > 18 ? an.line.split(/(?<=。)/).filter(Boolean) : [an.line];   // 長い一行は句点で2行に（星野 design6）
      // 眠り：起きる強さが伝わる一行を足す（目黒 中-2。言葉は仮、星野さん待ち）
      if (F.anomaly === 'slumber') parts.push(SLUMBER_TIP);
      y += 28; parts.forEach((t, k) => ctx.fillText(t, W / 2, y + k * 22)); }
    ctx.globalAlpha = 1;
  }
  if (!F.pinged && now < F.hintUntil && since > 1.0) {
    const a = Math.min(1, (since - 1.0) / 0.6, (F.hintUntil - now) / 0.6);
    ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.fillStyle = COL.TEXT_DIM;
    ctx.font = `400 ${Math.min(15, W / 26)}px ${FONT_GOTHIC}`;
    ctx.fillText(isTouch && def.hintTouch ? def.hintTouch : def.hint, W / 2, H - SAFE.b - (isTouch ? 150 : 40));
    ctx.globalAlpha = 1;
  }
  // 割れ壁・泣き貝・遺り鈴の初めてのヒント（同じ場所に1行。DESIGN 4-10）
  if (F.fhint) {
    const h = F.fhint, a = Math.max(0, Math.min(1, (now - h.t0) / 0.5, (h.until - now) / 0.6));
    ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.fillStyle = COL.TEXT_DIM;
    ctx.font = `400 ${Math.min(15, W / 26)}px ${FONT_GOTHIC}`;
    ctx.fillText(h.text, W / 2, H - SAFE.b - (isTouch ? 150 : 40));
    ctx.globalAlpha = 1;
  }
  let row = 0;
  for (let i = floaters.length - 1; i >= 0; i--) if (now - floaters[i].t0 > floaters[i].dur) floaters.splice(i, 1);
  for (const f of floaters) {
    const t = (now - f.t0) / f.dur;
    const a = t < 0.12 ? t / 0.12 : t > 0.7 ? (1 - t) / 0.3 : 1;
    ctx.globalAlpha = Math.max(0, a); ctx.textAlign = 'center'; ctx.fillStyle = f.col;
    ctx.font = `500 ${Math.min(18, W / 22)}px ${FONT_GOTHIC}`;
    ctx.fillText(f.alt && now < f.alt.until ? f.alt.text : f.text, W / 2, H * 0.3 + row * 30); row++;
  }
  ctx.globalAlpha = 1;
}

// ---- 描画の小道具（すべて見た目だけ。判定や数値には触れない） ----
// 決まった値のハッシュ（0〜1）
function nh(a, b) { let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) & 1023) / 1023; }
// 壁の頂点のずれ（格子の角を岩肌らしく揺らす。当たり判定とずれて見えないよう、最大±0.11セル）
const WALL_JIT = 0.22;
let wallJit = WALL_JIT, wallBump = true;   // 層帯で変える（響き堂は真ん中の出し入れをせず、まっすぐな面の角ばった結晶に）
// 大鐘の広間（art10）：wallHall = { x, y, r }（r は広間の縁の半径）のとき、縁の近くの格子の頂点を円の上へ寄せて、
// 階段状ではなく丸くなめらかな壁に見せる（見た目だけ。当たり判定は格子のまま）。縁から 1.2 セルで元の位置になじませる
let wallHall = null;
function hallW(x, y) {
  if (!wallHall) return 0;
  const d = Math.hypot(x - wallHall.x, y - wallHall.y);
  return Math.max(0, 1 - Math.abs(d - wallHall.r) / 1.2);
}
function hallPull(v, c, x, y) {
  const d = Math.hypot(x - wallHall.x, y - wallHall.y) || 1;
  return c + (v - c) * (wallHall.r / d);
}
function wjx(x, y) {
  const j = x + (nh(x, y) - 0.5) * wallJit, w = hallW(x, y);
  return w ? j + (hallPull(x, wallHall.x, x, y) - j) * w : j;
}
function wjy(x, y) {
  const j = y + (nh(y + 7919, x + 104729) - 0.5) * wallJit, w = hallW(x, y);
  return w ? j + (hallPull(y, wallHall.y, x, y) - j) * w : j;
}

// ---- 層帯ごとの見た目（art4。DESIGN 7-1・7-2。色の組みは floors.js の BANDS から F.def に入る）----
// bg：背景／tex：壁の質感（smooth 磨かれた岩・crystal 結晶の柱・bleed にじむ肉・stipple 点描）
// uneasy：敵が近いときの不穏さの倍率／vig：敵がいなくても四隅を暗くする不透明度／jit：壁の頂点のずれ／motes：漂う粒の数
// wallDeep・deepTo：無明は深くなるほど壁の色を wallDeep へ寄せる（deepTo 層で寄せ切る）
const BAND_LOOK = {
  asase: { bg: '#05070f', tex: 'smooth', uneasy: 1.0, vig: 0, jit: WALL_JIT, motes: 40 },
  hibiki: { bg: '#06050f', tex: 'crystal', uneasy: 1.1, vig: 0, jit: 0.28, motes: 40 },
  shinen: { bg: '#070308', tex: 'bleed', uneasy: 1.25, vig: 0.15, jit: WALL_JIT, motes: 30 },
  mumyo: { bg: '#020203', tex: 'stipple', uneasy: 1.4, vig: 0.25, jit: WALL_JIT, motes: 16, wallDeep: '#6e7388', deepTo: 20 },
  // 凪の間（15-7・DESIGN 7-8。art8）：青緑の安心する部屋。敵がいないので不穏さは弱く、四隅も暗くしない。
  // 背景はわずかに青緑へ。漂う粒（灯籠の色 #ffd8a0）を少し多めにして、灯の舞う温かさを出す
  rest: { bg: '#04131a', tex: 'smooth', uneasy: 0.6, vig: 0, jit: WALL_JIT, motes: 52 },
  // 第3便（design8）：仮の見た目（無明の続き。白石が仕上げる）
  // 大鐘の間（art10）：わずかに古い青銅の色が差した闇。壁は磨かれた岩（smooth）。鐘の広間の縁（hallR＝cave.js の BELL.ROOM_R 6 の縁）は丸くなめらかに
  okane: { bg: '#050403', tex: 'smooth', uneasy: 1.4, vig: 0.22, jit: WALL_JIT, motes: 14, hallR: 6.55 },
  kaneura: { bg: '#030303', tex: 'stipple', uneasy: 1.5, vig: 0.3, jit: WALL_JIT, motes: 12 },
  utsushimi: { bg: '#020203', tex: 'stipple', uneasy: 1.6, vig: 0.32, jit: WALL_JIT, motes: 10 },
  kaerazu: { bg: '#020202', tex: 'stipple', uneasy: 1.7, vig: 0.35, jit: WALL_JIT, motes: 8 },
};
function bandLook() { return (F && BAND_LOOK[F.def.band]) || BAND_LOOK.asase; }
// その層の壁の色（無明だけ、深さで少しずつ暗くする）
function bandWall(def) {
  const L = BAND_LOOK[def.band];
  if (!L || !L.wallDeep) return def.wall;
  const t = Math.max(0, Math.min(1, (def.depth - 10) / (L.deepTo - 10)));
  const c = mix(hex(def.wall), hex(L.wallDeep), t);
  return '#' + c.map(v => (v | 0).toString(16).padStart(2, '0')).join('');
}
// 壁の1辺を、真ん中の点をわずかに出し入れした2本の線にして積む（6つ組：両端＋岩の内側の向き）。
// 真ん中の出し入れは最大±0.06セルで、当たり判定とずれて見えない程度
function wallEdge(segs, ax, ay, bx, by, nx, ny) {
  const x0 = wjx(ax, ay), y0 = wjy(ax, ay), x2 = wjx(bx, by), y2 = wjy(bx, by);
  const h = nh(ax * 2 + bx + 31, ay * 2 + by + 17) - 0.5, h2 = nh(ay * 3 + by, ax * 3 + bx + 5) - 0.5;
  if (h2 > 0.1 || !wallBump) { segs.push(x0, y0, x2, y2, nx, ny); return; }   // 3辺に1辺ほどだけ真ん中を出し入れ（線の数を増やしすぎない）
  const mx = (x0 + x2) / 2 + nx * h * 0.12, my = (y0 + y2) / 2 + ny * h * 0.12;
  segs.push(x0, y0, mx, my, nx, ny, mx, my, x2, y2, nx, ny);
}
// 格子の辺の上の点（光線の当たり点）を、ずらした壁の線の上へ移す
const WJP = [0, 0];
function wjPoint(x, y) {
  const fx = Math.abs(x - Math.round(x)), fy = Math.abs(y - Math.round(y));
  if (fx <= fy) { const X = Math.round(x), Y = Math.floor(y), t = y - Y; WJP[0] = wjx(X, Y) * (1 - t) + wjx(X, Y + 1) * t; WJP[1] = wjy(X, Y) * (1 - t) + wjy(X, Y + 1) * t; }
  else { const Y = Math.round(y), X = Math.floor(x), t = x - X; WJP[0] = wjx(X, Y) * (1 - t) + wjx(X + 1, Y) * t; WJP[1] = wjy(X, Y) * (1 - t) + wjy(X + 1, Y) * t; }
  return WJP;
}
// 少し揺らいだ輪の道筋だけ作る（塗り・線は呼び出し側）
function wobbleRing(x, y, r, amp, ph) {
  ctx.beginPath();
  const n = r > 6 ? 80 : 40;
  for (let k = 0; k <= n; k++) {
    const t = k / n * Math.PI * 2;
    const rr = r * (1 + amp * (Math.sin(t * 5 + ph) + 0.6 * Math.sin(t * 9 - ph * 1.3)));
    const xx = x + Math.cos(t) * rr, yy = y + Math.sin(t) * rr;
    k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
  }
}

// やわらかな丸い光の型（色ごとに一度だけ作って使い回す。drawImage で重ねると、グラデーションを毎回作るより軽い）
const SOFT = {};
function softSprite(r, g, b) {
  const key = r + ',' + g + ',' + b;
  if (SOFT[key]) return SOFT[key];
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const c2 = cv.getContext('2d'), gr = c2.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.4, `rgba(${r},${g},${b},0.55)`);
  gr.addColorStop(0.75, `rgba(${r},${g},${b},0.15)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  c2.fillStyle = gr; c2.fillRect(0, 0, 64, 64);
  return (SOFT[key] = cv);
}
function soft(spr, x, y, r, a) { if (a <= 0.003) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(spr, x - r, y - r, r * 2, r * 2); }

// コダマの体（ゲーム中もタイトルも同じ絵）。x,y,r は今の座標系での位置と半径。
// o = { I:明るさ, look:[x,y] 目の向き, sp:泳ぐ速さ0〜1, hush:縮こまり0〜1, low:息苦しさ0〜1, blink:0〜1, px1 }
function kodamaBody(x, y, r, o) {
  const { I, sp, hush, low, px1 } = o;
  const prev = ctx.globalCompositeOperation;
  // ぷるん：泳ぐと体がやわらかく伸び縮みする（止まっていても、呼吸でごくわずかに）
  const jig = Math.sin(now * 9.5) * (0.025 + 0.09 * sp) + Math.sin(now * 2.1) * 0.025;
  const sx = (1 + jig) * (1 + 0.06 * hush), sy = (1 - jig) * (1 - 0.12 * hush);
  // まわりのにじみ（光る体）
  ctx.globalCompositeOperation = 'lighter';
  soft(softSprite(127, 232, 255), x, y, r * 3.4, 0.22 * I);
  soft(softSprite(232, 246, 255), x, y, r * 1.9, 0.45 * I);
  // 羽・ひれは付けない（art3：プロデューサー「主人公に羽はいらない」）。まんまるの光の体と点の目だけ
  ctx.globalCompositeOperation = 'source-over';
  // まんまるの体：中心が白く、ふちは水色にとける
  const bg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.1, x, y, r * 1.05);
  bg.addColorStop(0, `rgba(255,255,255,${0.97 * I})`); bg.addColorStop(0.55, `rgba(226,245,255,${0.9 * I})`);
  bg.addColorStop(0.85, `rgba(170,226,250,${0.7 * I})`); bg.addColorStop(1, `rgba(127,232,255,${0.15 * I})`);
  ctx.fillStyle = bg; ctx.beginPath(); ctx.ellipse(x, y, r * 1.05 * sx, r * 1.05 * sy, 0, 0, Math.PI * 2); ctx.fill();
  // 顔：小さな点の目2つ（向く方へ少し寄る）とほっぺ
  const lx = o.look[0] * r * 0.22, ly = o.look[1] * r * 0.16 + r * 0.06 + hush * r * 0.08;
  const fear = o.fear || 0;   // 怯え0〜1：目が少し見開かれ、口は小さな「o」
  const eg = r * 0.36, er = Math.max(r * 0.1, 0.75 * px1) * (1 + 0.22 * fear), tiny = r < 8 * px1;
  ctx.fillStyle = `rgba(255,170,190,${(tiny ? 0.2 : 0.35) * I})`;
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + lx + sd * r * 0.58, y + ly + r * 0.26, r * 0.16, r * 0.09, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = ctx.strokeStyle = `rgba(16,34,58,${Math.min(1, 1.15 * I)})`;
  ctx.lineCap = 'round'; ctx.lineWidth = Math.max(er * 0.7, 0.9 * px1);
  const shut = Math.max(o.blink, hush > 0.5 ? 1 : 0);
  for (const sd of [-1, 1]) {
    const ex = x + lx + sd * eg, ey = y + ly;
    if (shut > 0.5) {
      // 閉じた目（潜むときはぎゅっと「> <」）
      ctx.beginPath();
      if (hush > 0.5) { ctx.moveTo(ex - sd * er, ey - er); ctx.lineTo(ex + sd * er * 0.6, ey); ctx.lineTo(ex - sd * er, ey + er); }
      else { ctx.moveTo(ex - er, ey); ctx.lineTo(ex + er, ey); }
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.ellipse(ex, ey, er, er * (1.15 - 0.45 * low), 0, 0, Math.PI * 2); ctx.fill();
      // 目の光
      ctx.fillStyle = `rgba(255,255,255,${0.9 * I})`;
      ctx.beginPath(); ctx.arc(ex - er * 0.35, ey - er * 0.4, er * 0.38, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(16,34,58,${Math.min(1, 1.15 * I)})`;
      // しょんぼり眉（息が少ないとき、外側へ下がる）
      if (low > 0.15) {
        ctx.globalAlpha = Math.min(1, low * 1.5);
        ctx.lineWidth = Math.max(er * 0.45, 0.8 * px1);
        ctx.beginPath(); ctx.moveTo(ex - sd * er * 1.1, ey - er * 1.5); ctx.lineTo(ex + sd * er * 1.1, ey - er * 2.3); ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = Math.max(er * 0.7, 0.9 * px1);
      }
    }
  }
  // ちいさな口（ふだんは小さな「ω」、苦しいと「へ」）。小さく映るときは描かない（顔がつぶれるため）
  if (!tiny) {
  ctx.lineWidth = Math.max(er * 0.4, 0.7 * px1);
  ctx.beginPath();
  const my = y + ly + r * 0.3, mw = r * 0.13;
  if (fear > 0.45 && low <= 0.3) { ctx.moveTo(x + lx + mw * 0.55, my + mw * 0.2); ctx.arc(x + lx, my + mw * 0.2, mw * 0.55, 0, Math.PI * 2); }
  else if (low > 0.3) { ctx.moveTo(x + lx - mw, my + mw * 0.6); ctx.quadraticCurveTo(x + lx, my - mw * 0.6, x + lx + mw, my + mw * 0.6); }
  else { ctx.arc(x + lx - mw * 0.5, my, mw * 0.5, 0.2, Math.PI - 0.2); ctx.moveTo(x + lx + mw, my); ctx.arc(x + lx + mw * 0.5, my, mw * 0.5, 0.2, Math.PI - 0.2); }
  ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prev;
}

// ---- 不穏さ（art3）：ミミナリが近いほど画面が沈み、端から黒いもやが入り込む ----
// 層帯の色に依らないよう、黒・灰・色抜けだけで作る（層帯の色を決め打ちしない）
// 光過敏への配慮：明滅しない。脈打ちは約3秒周期。震えは最大2px。変化はゆっくり（近づく約1秒／離れて約3秒で戻る）
const UNEASY = { RISE: 0.9, FALL: 3.0, NEAR0: 0.15, CALM: 0.75, CHASE_ADD: 0.25, SHAKE_PX: 0.6, SHAKE_CHASE_PX: 1.2, TENDRILS: 12, TENDRIL_BLOBS: 8 };
const UNEASY_COL = { MIST: [2, 1, 6], VEIL: [3, 4, 10], GRAY: [24, 24, 28] };
let uneasy = 0, uneasyChase = 0, uneasyAt = 0;
function updateUneasy() {
  const dt = Math.max(0, Math.min(5, now - uneasyAt)); uneasyAt = now;
  const base = Math.max(0, Math.min(1, (F.near - UNEASY.NEAR0) / (1 - UNEASY.NEAR0)));
  const ch = F.nearChasing && F.finale <= 0;
  const tgt = F.finale > 0 || F.dying > 0 ? 0 : ch ? Math.min(1, base + UNEASY.CHASE_ADD * (base > 0 ? 1 : 0)) : base * UNEASY.CALM;
  const ease = (v, t) => v + (t - v) * (1 - Math.exp(-dt / (t > v ? UNEASY.RISE : UNEASY.FALL)));
  uneasy = ease(uneasy, tgt); uneasyChase = ease(uneasyChase, ch ? 1 : 0);
  if (uneasy < 0.002) uneasy = 0;
}
// 画面座標で描く：色抜け＋沈むビネット＋端から這い入る黒いもやの触手・しみ
function drawUneasy() {
  const u = Math.min(1, uneasy * bandLook().uneasy);   // 層帯で強さを上げる（DESIGN 7-2）
  if (u <= 0.01) return;
  const t = now, m = Math.min(W, H), outer = Math.hypot(W, H) * 0.55;
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.1);              // 約3秒でゆっくり脈打つ
  const prev = ctx.globalCompositeOperation;
  // 1) 周辺の色が抜ける（くすんだ灰を重ねて色を灰へ寄せる。saturation 合成は重いので使わない。中心は残す）
  ctx.globalCompositeOperation = 'source-over';
  const gs = ctx.createRadialGradient(W / 2, H / 2, m * (0.42 - 0.22 * u), W / 2, H / 2, outer);
  gs.addColorStop(0, rgba(UNEASY_COL.GRAY, 0)); gs.addColorStop(1, rgba(UNEASY_COL.GRAY, Math.min(0.5, 0.5 * u)));
  ctx.fillStyle = gs; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  // 2) 暗く沈むビネット（近いほど内側へ。ゆっくり脈打つ）
  const gv = ctx.createRadialGradient(W / 2, H / 2, m * (0.5 - 0.3 * u), W / 2, H / 2, outer);
  gv.addColorStop(0, rgba(UNEASY_COL.VEIL, 0));
  gv.addColorStop(1, rgba(UNEASY_COL.VEIL, Math.min(0.85, u * (0.55 + 0.18 * pulse))));
  ctx.fillStyle = gv; ctx.fillRect(0, 0, W, H);
  // 3) 端から這い入る黒いもやの触手・四隅のしみ。置き場所を先に決める
  const NT = UNEASY.TENDRILS, NB = UNEASY.TENDRIL_BLOBS, per = 2 * (W + H), bl = [];
  for (let k = 0; k < NT; k++) {
    const h1 = nh(k, 17), h2 = nh(k + 31, 5);
    let s = ((k + 0.5) / NT + 0.04 * Math.sin(t * 0.13 + k)) * per; s = ((s % per) + per) % per;
    let ex, ey, nx, ny;
    if (s < W) { ex = s; ey = 0; nx = 0; ny = 1; }
    else if (s < W + H) { ex = W; ey = s - W; nx = -1; ny = 0; }
    else if (s < 2 * W + H) { ex = 2 * W + H - s; ey = H; nx = 0; ny = -1; }
    else { ex = 0; ey = per - s; nx = 1; ny = 0; }
    // 伸びる長さ：近いほど長く。1本ずつ伸び縮みの拍がずれる（0.15Hz以下）
    const reach = m * (0.12 + 0.4 * u) * (0.6 + 0.4 * h1) * (0.75 + 0.25 * Math.sin(t * (0.5 + 0.4 * h2) + k * 1.7));
    const tx = -ny, ty = nx;
    for (let j = 0; j < NB; j++) {
      const f = j / (NB - 1);
      const wig = Math.sin(t * (0.7 + 0.3 * h1) + f * 3.2 + k) * m * 0.035 * (0.3 + f);
      bl.push(ex + nx * reach * f + tx * wig, ey + ny * reach * f + ty * wig, m * (0.1 - 0.075 * f) * (0.7 + 0.3 * u), 0.95 - 0.5 * f);
    }
  }
  for (let k = 0; k < 4; k++) {
    const cx = k & 1 ? W : 0, cy = k & 2 ? H : 0, sx = k & 1 ? -1 : 1, sy = k & 2 ? -1 : 1;
    for (let j = 0; j < 3; j++) {
      const a = t * 0.11 * (j & 1 ? 1 : -1) + k * 1.3 + j * 2.1, d = m * (0.08 + 0.06 * j) * (0.5 + u);
      bl.push(cx + Math.abs(Math.cos(a)) * d * sx, cy + Math.abs(Math.sin(a)) * d * sy, m * (0.15 + 0.13 * u), 0.75);
    }
  }
  // 4) 濁った煙のふち：もやのまわりだけ、ごく淡く灰紫ににごる（真っ暗な所でも黒いもやの形が浮かぶように）
  ctx.globalCompositeOperation = 'lighter';
  const rim = softSprite(...MIMI_SPR_RIM), blk = softSprite(...UNEASY_COL.MIST);
  for (let j = 0; j < bl.length; j += 4) soft(rim, bl[j], bl[j + 1], bl[j + 2] * 1.9, u * 0.32 * bl[j + 3]);
  // 5) 黒いもやそのもの（上塗りの黒。にごりの真ん中を食う）
  ctx.globalCompositeOperation = 'source-over';
  for (let j = 0; j < bl.length; j += 4) soft(blk, bl[j], bl[j + 1], bl[j + 2], Math.min(1, u * 1.2 * bl[j + 3]));
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prev;
}

// コダマ：まんまるでふわっとした、小さな光の生き物。点の目でまばたきし、泳ぐとぷるんと揺れる
let kodHush = 0, kodLook = [1, 0];
function drawKodama(p, px1) {
  const br = Math.max(0, Math.min(1, F.breath / F.breathMax));
  const low = br < BREATH_LOW ? 1 - br / BREATH_LOW : 0;          // 息が減るほど 0→1
  kodHush += ((F.hush ? 1 : 0) - kodHush) * 0.15;                 // 潜ると丸く縮こまる（なめらかに）
  const breathe = 0.5 + 0.5 * Math.sin(now * 2.1);                // 呼吸（約3秒）
  const shiver = low * (0.55 + 0.45 * Math.sin(now * 23) * Math.sin(now * 7.3)); // 息が苦しいと光が震える
  const inv = F.invuln > 0 ? 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(now * 10)) : 1;
  const fear = uneasy;                                              // ミミナリが近いと怯える（光が弱まり、小さく縮み、震える）
  const I = (0.82 + 0.18 * breathe) * (1 - 0.3 * low) * (1 - 0.2 * kodHush) * (1 - 0.2 * shiver) * (1 - 0.22 * fear) * inv;
  const jx = low ? Math.sin(now * 41) * 0.03 * low : 0, jy = low ? Math.sin(now * 37 + 1) * 0.03 * low : 0;
  // 怯えの震え：ふだん最大0.6px、追跡中は最大1.2px（画面の震え0.8pxと合わせて2px以内）
  const fs = (settings.calm ? 0 : 1) * Math.min(UNEASY.SHAKE_CHASE_PX, fear * (UNEASY.SHAKE_PX + (UNEASY.SHAKE_CHASE_PX - UNEASY.SHAKE_PX) * uneasyChase)) * px1;
  const x = p.x + jx + Math.sin(now * 29) * fs, y = p.y + jy + Math.sin(now * 33 + 2) * fs;
  // 大きさ：画面が小さくても約5px以上（スマホで見失わない）
  const r = Math.max(0.3, 5.5 * px1) * (1 - 0.2 * kodHush) * (1 - 0.12 * fear);
  // 見失わないための、ごく淡い輪（スマホほど少し濃く）
  const mob = Math.max(0, Math.min(1, (24 - 1 / px1) / 9));
  ctx.beginPath(); ctx.arc(x, y, Math.max(0.95, r * 3.2) + 0.05 * breathe, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(C.PLAYER, (0.06 + 0.04 * breathe + 0.07 * mob) * inv); ctx.lineWidth = 1 * px1; ctx.stroke();
  const sp = Math.min(1, Math.hypot(p.vx, p.vy) / 2);
  // 目の向き：泳ぐ向きへゆっくり向く
  const fx = Math.cos(p.face), fy = Math.sin(p.face);
  kodLook[0] += (fx - kodLook[0]) * 0.12; kodLook[1] += (fy - kodLook[1]) * 0.12;
  // まばたき：約3.7秒ごとに0.13秒。ときどき2回続ける
  let bc = now % 3.7, blink = bc < 0.13 || (Math.floor(now / 3.7) % 3 === 1 && bc > 0.25 && bc < 0.37) ? 1 : 0;
  // 写し身から（art10。design8 3章）：ときどき、閉じたまま長くなる（約18秒に1回、0.9秒。calm でも残す）
  if (F && F.def && (F.def.band === 'utsushimi' || F.def.band === 'kaerazu') && Math.floor(now / 3.7) % 5 === 3 && bc < 0.9) blink = 1;
  kodamaBody(x, y + Math.sin(now * 2.1) * 0.03, r, { I, look: kodLook, sp, hush: kodHush, low, blink, px1, fear });
}

// ミミナリ：輪郭のはっきりしない黒いもや。ゆらゆら揺れて形が少しずつ変わり、まわりの光を吸うように暗く沈む。
// 追跡＝濃く速く、進む向きの後ろへたなびく／見失い＝薄く散る／聞き耳＝きゅっと寄り集まり小刻みに震える
const MIMI_SPR_RIM = [96, 92, 124], MIMI_SPR_RED = [90, 18, 32];
function drawMimi(m, a, px1) {
  const st = m.state, seed = m.spawn.x * 3.7 + m.spawn.y * 1.3, t = now + seed;
  const dir = Math.atan2(m.vy, m.vx), cd = Math.cos(dir), sd = Math.sin(dir);
  // 小さな画面でも分かる大きさ（スマホで半径約12px以上）
  const R0 = Math.max(0.6, 12 * px1);
  let dens = 0.85, spd = 1, spread = 1, drag = 0, quiver = 0;
  if (st === 'listen') { dens = 0.95; spread = 0.72; quiver = 1; spd = 0.6; }
  else if (st === 'chase') { dens = 1.15; spd = 2.6; drag = 1; spread = 1.05; }
  else if (st === 'lost') { dens = 0.5; spd = 0.5; spread = 1.55; }
  else if (st === 'sleep') { dens = 0.62; spd = 0.22; spread = 0.78; }   // 眠り（art8）：小さく丸まり、ほとんど揺れない
  // コダマに近いほど、もやが大きく濃くなる（見た目だけ。当たり判定は CATCH_DIST のまま）
  const cl = F && F.p ? Math.max(0, Math.min(1, 1 - Math.hypot(m.x - F.p.x, m.y - F.p.y) / 8)) : 0;
  dens *= 1 + 0.3 * cl; spread *= 1 + 0.15 * cl;
  const R = R0 * (1 + 0.06 * Math.sin(t * 1.3)) * (1 + 0.45 * cl);
  const qx = quiver ? Math.sin(now * 33) * 0.03 : 0, qy = quiver ? Math.cos(now * 29) * 0.03 : 0;
  const cx = m.x + qx, cy = m.y + qy;
  const black = softSprite(0, 0, 2), rim = softSprite(...MIMI_SPR_RIM), red = softSprite(...MIMI_SPR_RED);
  // 1) うっすら浮かぶ煙のふち（暗い背景の上でも、もやの形が分かるように）
  ctx.globalCompositeOperation = 'lighter';
  const NB = 9, bx = new Array(NB), by = new Array(NB), brr = new Array(NB);
  for (let k = 0; k < NB; k++) {
    const ph = seed * 2 + k * 2.39996;
    const ang = ph + t * 0.25 * spd * (k & 1 ? 1 : -1) + 0.6 * Math.sin(t * 0.37 * spd + k);
    const d = R * spread * (0.15 + 0.5 * (0.5 + 0.5 * Math.sin(t * 0.53 * spd + k * 1.7)));
    let ox = Math.cos(ang) * d, oy = Math.sin(ang) * d;
    if (drag) { const back = 0.35 + 0.65 * ((k * 0.37) % 1); ox -= cd * R * 0.9 * back; oy -= sd * R * 0.9 * back; }   // 後ろへたなびく
    bx[k] = cx + ox; by[k] = cy + oy;
    brr[k] = R * (0.65 + 0.35 * Math.sin(t * 0.8 * spd + k * 2.3)) * (st === 'lost' ? 1.2 : 1);
    soft(rim, bx[k], by[k], brr[k] * 2.4, a * 0.38 * dens);
  }
  soft(rim, cx, cy, R * 3.2 * spread, a * 0.22 * dens);
  if (st === 'chase') soft(red, cx, cy, R * 2.6, a * 0.16);   // 追うときだけ、ごく弱い赤のにごり
  // 2) 光を吸う黒（上塗り。照らされた壁や水の光を食う）
  ctx.globalCompositeOperation = 'source-over';
  soft(black, cx, cy, R * 2.4 * spread, a * 0.7 * dens);
  for (let k = 0; k < NB; k++) soft(black, bx[k], by[k], brr[k] * 1.6, a * 0.7 * dens);
  soft(black, cx, cy, R * 1.5, a * 0.95 * dens);
  // 3) 体の後ろに残る、ちぎれた煙
  const n = m.tail.length;
  for (let j = 0; j < n; j++) {
    const k = (j + 1) / n, tp = m.tail[j];
    const wx = Math.sin(t * 1.1 + j * 1.9) * 0.15, wy = Math.cos(t * 0.9 + j * 1.3) * 0.15;
    soft(black, tp.x + wx, tp.y + wy, R * (0.6 + 0.7 * k), a * 0.28 * k * dens);
  }
  // 4) 縁から立ちのぼって散る小さな煙のかけら（見失い中は多く、遠くへ）
  const NP = st === 'lost' ? 10 : 6;
  for (let k = 0; k < NP; k++) {
    const life = 2.2 / spd, u = ((t / life) + k / NP) % 1;
    const ang = seed + k * 2.1 + Math.floor((t / life) + k / NP) * 1.3;
    const d = R * (0.6 + 1.4 * u * spread);
    const px = cx + Math.cos(ang) * d - (drag ? cd * u * R * 1.5 : 0), py = cy + Math.sin(ang) * d - u * R * 0.5 - (drag ? sd * u * R * 1.5 : 0);
    soft(black, px, py, R * (0.25 + 0.35 * u), a * 0.4 * Math.sin(u * Math.PI) * dens);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  // 5) 眠り（art8）：寝息の泡が、ゆっくり上へのぼって消える（3つ。中抜きの丸）
  if (st === 'sleep') {
    // 寝息に合わせて、ふちの淡い光がゆっくりふくらむ（4秒で1呼吸）
    const br = 0.5 + 0.5 * Math.sin(now * Math.PI * 0.5 + seed);
    soft(rim, cx, cy, R * (2.2 + 0.5 * br), a * (0.18 + 0.22 * br));
    ctx.globalAlpha = 1;
    for (let k = 0; k < 3; k++) {
      const u = (now * 0.22 + k / 3 + seed * 0.13) % 1;
      const bxx = cx + Math.sin(u * 5 + k * 2.1 + seed) * R * 0.35, byy = cy - R * 0.6 - u * R * 2.8;
      ctx.beginPath(); ctx.arc(bxx, byy, Math.max(0.05, (2 + 2.6 * u) * px1), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(185,185,225,${Math.min(1, a * 0.95 * Math.sin(u * Math.PI))})`; ctx.lineWidth = 1.2 * px1; ctx.stroke();
    }
  }
}

function star(x, y, R, r, col, fill = true) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r : R;
    k ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  if (fill) { ctx.fillStyle = col; ctx.fill(); } else { ctx.strokeStyle = col; ctx.stroke(); }
}
// ホタテ貝の形の道筋（x,y が貝の中心。R は大きさ）。縁は筋ごとに波打つ。ちょうつがいの耳つき
const SHELL_RIBS = 9;
function shellPath(x, y, R) {
  const hx = x, hy = y + R * 0.62, L = R * 1.25, a0 = -Math.PI / 2 - 1.05, a1 = -Math.PI / 2 + 1.05;
  ctx.beginPath();
  // 耳（ちょうつがいの両側の小さな台形）
  ctx.moveTo(hx - R * 0.42, hy + R * 0.05); ctx.lineTo(hx - R * 0.36, hy - R * 0.24);
  ctx.lineTo(hx + Math.cos(a0) * L * 0.3, hy + Math.sin(a0) * L * 0.3);
  // 波打つ縁
  const N = SHELL_RIBS * 6;
  for (let k = 0; k <= N; k++) {
    const u = k / N, ang = a0 + (a1 - a0) * u;
    const rr = L * (1 - 0.05 * (0.5 - 0.5 * Math.cos(u * SHELL_RIBS * Math.PI * 2)));
    ctx.lineTo(hx + Math.cos(ang) * rr, hy + Math.sin(ang) * rr);
  }
  ctx.lineTo(hx + Math.cos(a1) * L * 0.3, hy + Math.sin(a1) * L * 0.3);
  ctx.lineTo(hx + R * 0.36, hy - R * 0.24); ctx.lineTo(hx + R * 0.42, hy + R * 0.05);
  ctx.closePath();
}
// 鳴り貝：淡い金の光のホタテ貝。放射状の筋とちょうつがい。答えたときは貝の形がふわっと光る
function drawShell(x, y, R, a, near, px1, ans = 0) {
  R = Math.max(R, 7 * px1);
  ctx.globalCompositeOperation = 'lighter';
  soft(softSprite(...C.SHELL), x, y, R * (2.2 + 1.6 * ans), (0.16 + 0.4 * ans) * a);
  shellPath(x, y, R);
  ctx.fillStyle = rgba(ans > 0.05 ? C.SHELL_NEAR : C.SHELL, (0.16 + 0.35 * ans) * a); ctx.fill();
  ctx.lineJoin = 'round'; ctx.lineWidth = (1.1 + 0.6 * ans) * px1;
  ctx.strokeStyle = rgba(ans > 0.05 ? C.SHELL_NEAR : C.SHELL, a); ctx.stroke();
  // 放射状の筋
  const hx = x, hy = y + R * 0.62, L = R * 1.25, a0 = -Math.PI / 2 - 1.05, a1 = -Math.PI / 2 + 1.05;
  ctx.beginPath();
  for (let k = 1; k < SHELL_RIBS; k++) {
    const ang = a0 + (a1 - a0) * k / SHELL_RIBS;
    ctx.moveTo(hx + Math.cos(ang) * L * 0.22, hy + Math.sin(ang) * L * 0.22); ctx.lineTo(hx + Math.cos(ang) * L * 0.93, hy + Math.sin(ang) * L * 0.93);
  }
  ctx.strokeStyle = rgba(C.SHELL_NEAR, (0.4 + 0.5 * ans) * a); ctx.lineWidth = 0.8 * px1; ctx.stroke();
  // 弧の育ち線（同心の淡い弧）
  ctx.beginPath(); ctx.arc(hx, hy, L * 0.6, a0 + 0.1, a1 - 0.1);
  ctx.strokeStyle = rgba(C.SHELL, 0.3 * a); ctx.stroke();
  // 縁のきらめき（ゆっくり縁をなぞって動く）
  const g = a0 + (a1 - a0) * (0.5 + 0.5 * Math.sin(now * 0.9 + x));
  ctx.fillStyle = `rgba(255,255,255,${a * (0.5 + 0.5 * ans)})`;
  ctx.fillRect(hx + Math.cos(g) * L * 0.9 - px1, hy + Math.sin(g) * L * 0.9 - px1, 2 * px1, 2 * px1);
  if (near) {
    shellPath(x, y - R * 0.05, R * (1.18 + 0.05 * Math.sin(now * 3)));
    ctx.lineWidth = 1 * px1; ctx.strokeStyle = rgba(C.SHELL_NEAR, a * 0.6); ctx.stroke();
  }
  ctx.lineJoin = 'miter';
}
function diamond(x, y, r, col, fill) {
  ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.75, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.75, y); ctx.closePath();
  if (fill) { ctx.fillStyle = col; ctx.fill(); } else { ctx.strokeStyle = col; ctx.stroke(); }
}
// 鳴り石：半透明のひし形に縁と面の境目、小さなきらめき
function drawStone(x, y, a, px1) {
  const r = 0.2;
  diamond(x, y, r, rgba(C.STONE, a * 0.45), true);
  ctx.lineWidth = 1 * px1; diamond(x, y, r, rgba(C.STONE, a), false);
  ctx.beginPath(); ctx.moveTo(x - r * 0.75, y); ctx.lineTo(x, y - r * 0.25); ctx.lineTo(x + r * 0.75, y);
  ctx.strokeStyle = rgba(C.STONE_RING, a * 0.5); ctx.stroke();
  ctx.fillStyle = `rgba(255,255,255,${a * 0.6 * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(now * 2 + x * 3)))})`;
  ctx.fillRect(x - r * 0.25 - px1, y - r * 0.5 - px1, 2 * px1, 2 * px1);
}
// 気泡だまり：ゆらぐ膜の丸に、光の映り込みの弧。小さな丸が寄り添い、泡が昇る
function drawBubble(x, y, a, px1) {
  const r0 = 0.42;
  const bg = ctx.createRadialGradient(x - 0.1, y - 0.12, 0, x, y, r0);
  bg.addColorStop(0, rgba(C.BUBBLE, 0.1 * a)); bg.addColorStop(1, rgba(C.BUBBLE, 0.02 * a));
  ctx.beginPath();
  for (let k = 0; k <= 28; k++) {
    const t = k / 28 * Math.PI * 2, rr = r0 * (1 + 0.022 * Math.sin(t * 3 + now * 1.7) + 0.012 * Math.sin(t * 5 - now * 2.3));
    const xx = x + Math.cos(t) * rr, yy = y + Math.sin(t) * rr * 0.93;
    k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
  }
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = rgba(C.BUBBLE, a * 0.8); ctx.lineWidth = 1.1 * px1; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r0 * 0.7, -2.6, -1.6); ctx.strokeStyle = rgba(C.BUBBLE, a * 0.9); ctx.lineWidth = 1.6 * px1; ctx.stroke();
  ctx.lineWidth = 1 * px1; ctx.strokeStyle = rgba(C.BUBBLE, a * 0.7);
  ctx.beginPath(); ctx.arc(x + 0.5, y - 0.28 + 0.03 * Math.sin(now * 1.5), 0.11, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x - 0.46, y + 0.24 + 0.03 * Math.sin(now * 1.9 + 1), 0.08, 0, Math.PI * 2); ctx.stroke();
  for (let k = 0; k < 3; k++) {
    const t = (now * 0.5 + k / 3) % 1;
    ctx.beginPath(); ctx.arc(x + Math.sin(k * 2.1 + now) * 0.15, y - 0.25 - t * 0.9, 0.04 + 0.025 * k, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(C.BUBBLE, a * (1 - t) * 0.8); ctx.stroke();
  }
}
// 底門（閉）：石を組んだような、切れ目のある二重の弧。要石と、下へ沈む点
function drawGateClosed(x, y, col, px1) {
  ctx.strokeStyle = col; ctx.fillStyle = col;
  const cy = y + 0.2;
  for (const [r, n, lw] of [[0.95, 9, 2.0], [0.6, 6, 1.3]]) {
    ctx.lineWidth = lw * px1;
    for (let i = 0; i < n; i++) {
      ctx.beginPath(); ctx.arc(x, cy, r, Math.PI + i * Math.PI / n + 0.05, Math.PI + (i + 1) * Math.PI / n - 0.05); ctx.stroke();
    }
  }
  ctx.fillRect(x - 1.5 * px1, cy - 1.13 - 1.5 * px1, 3 * px1, 3 * px1);
  for (let k = 0; k < 3; k++) ctx.fillRect(x - px1 * 0.75, cy - 0.35 + k * 0.17, 1.5 * px1, 1.5 * px1);
}
// 底門（開）：奥に光のたまる井戸。逆向きに回る二重の円と、渦を巻いて吸い込まれる粒
function drawGateOpen(x, y, a, px1) {
  const gg = ctx.createRadialGradient(x, y, 0, x, y, 2.2);
  gg.addColorStop(0, rgba(C.GATE_OPEN, 0.6 * a)); gg.addColorStop(0.12, rgba(C.GATE_OPEN, 0.3 * a)); gg.addColorStop(0.45, rgba(C.GATE_OPEN, 0.06 * a)); gg.addColorStop(1, rgba(C.GATE_OPEN, 0));
  ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = rgba(C.GATE_OPEN, a);
  for (const [r, sp, lw, n] of [[0.95, 0.45, 2.0, 5], [0.6, -0.7, 1.5, 3]]) {
    ctx.lineWidth = lw * px1;
    for (let i = 0; i < n; i++) { const a0 = now * sp + i * Math.PI * 2 / n; ctx.beginPath(); ctx.arc(x, y, r, a0, a0 + Math.PI * 2 / n * 0.8); ctx.stroke(); }
  }
  for (let k = 0; k < 12; k++) {
    const t = (now * 0.45 + k / 12) % 1, ang = k * 2.4 + t * 2.2, rr = 1.5 * (1 - t), s = (0.6 + t) * 1.5 * px1;
    ctx.fillStyle = rgba(C.GATE_OPEN, a * Math.sin(t * Math.PI));
    ctx.fillRect(x + Math.cos(ang) * rr - s / 2, y + Math.sin(ang) * rr - s / 2, s, s);
  }
}

// ---- 割れ壁・遺り鈴・泣き貝の絵（堅田。白石の作風に合わせて、細い光の線と soft のにじみだけで描く） ----
// 割れ壁：岩の線は階層の壁色のまま、ひびの線だけ淡い砂色でかすかに光る（照らされたとき・そばにいるときだけ。DESIGN 2-1）
// 強く溜めていて波が届くときは、ひびが脈打つ（崩れる予告）。崩れたかけらは同じ色で沈む
function drawCracks(x0, x1, y0, y1, life, full, px1) {
  if (!F.cracks.length && !F.debris.length) return;
  const ec = F.echo, w = F.cave.w, p = F.p;
  const pv = F.charging ? F.preview : null, ready0 = pv && pv.str >= FEAT.CRACK_BREAK_STRENGTH;
  const gco = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const c of F.cracks) {
    if (c.broken || c.x < x0 - 2 || c.x > x1 + 2 || c.y < y0 - 2 || c.y > y1 + 2) continue;
    let a = 0;
    for (const i of c.cells) { const age = now - ec.litAt[i]; if (age >= 0 && age < life) a = Math.max(a, 1 - age / life); }
    const dn = Math.hypot(c.x - p.x, c.y - p.y);
    if (dn < AMBIENT_RADIUS + 1) a = Math.max(a, 0.45 * (1 - dn / (AMBIENT_RADIUS + 1)));
    if (full) a = Math.max(a, 0.6);
    let ready = false;
    if (ready0) for (const i of c.cells) { for (const j of [i - 1, i + 1, i - w, i + w]) if (pv.field[j] <= pv.r) { ready = true; break; } if (ready) break; }
    if (ready) a = Math.max(a, 0.6 + 0.3 * Math.sin(now * 9));
    if (a <= 0.02) continue;
    ctx.beginPath();
    const vert = c.dir === 'h';   // 左右に抜ける壁は縦向き：主のひびも縦に走る
    for (const i of c.cells) {
      const cx = i % w, cy = (i / w) | 0;
      let lx = 0, ly = 0;
      for (let k = 0; k <= 4; k++) {
        const u = k / 4, o = (nh(cx * 7 + k, cy * 3 + k) - 0.5) * 0.42;
        const x = vert ? cx + 0.5 + o : cx + u, y = vert ? cy + u : cy + 0.5 + o;
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        // 枝分かれ：主のひびの途中から、短く折れた線
        if (k > 0 && k < 4 && nh(cx + k * 11, cy - k * 5) < 0.55) {
          const s = nh(cx * 3 - k, cy * 5 + k) < 0.5 ? -1 : 1, L = 0.18 + 0.16 * nh(cx + k, cy + k * 3);
          const bx = vert ? x + s * L : x + (nh(cx, cy + k) - 0.5) * 0.2, by = vert ? y + (nh(cx + k, cy) - 0.5) * 0.2 : y + s * L;
          ctx.moveTo(x, y); ctx.lineTo(bx, by); ctx.lineTo(bx + (vert ? s * 0.1 : 0.08), by + (vert ? 0.08 : s * 0.1));
          ctx.moveTo(x, y);
        }
        lx = x; ly = y;
      }
    }
    ctx.strokeStyle = rgba(FCOL.CRACK, 0.18 * a); ctx.lineWidth = 4 * px1; ctx.stroke();
    ctx.strokeStyle = rgba(FCOL.CRACK, 0.9 * a); ctx.lineWidth = 1.4 * px1; ctx.stroke();
  }
  // 崩れたかけら：小さな角ばった欠片が、回りながらゆっくり沈んで消える
  if (F.debris.length) {
    ctx.beginPath();
    for (const d of F.debris) {
      const t = (now - d.t0) / FEAT.CRACK_DEBRIS_TIME;
      if (t < 0 || t >= 1) continue;
      const r = d.r * (1 - 0.4 * t), c = Math.cos(d.rot), s = Math.sin(d.rot);
      ctx.moveTo(d.x + c * r, d.y + s * r);
      ctx.lineTo(d.x - s * r * 0.8, d.y + c * r * 0.8);
      ctx.lineTo(d.x - c * r * 0.7, d.y - s * r * 0.7);
      ctx.closePath();
    }
    const t0 = F.debris.length ? Math.min(1, (now - F.debris[0].t0) / FEAT.CRACK_DEBRIS_TIME) : 1;
    ctx.fillStyle = rgba(FCOL.CRACK, 0.55 * (1 - t0)); ctx.fill();
    ctx.strokeStyle = rgba(FCOL.CRACK, 0.8 * (1 - t0)); ctx.lineWidth = 0.8 * px1; ctx.stroke();
  }
  ctx.lineJoin = 'miter';
  ctx.globalCompositeOperation = gco;
}

// 鈴（すず）の形（art10）：コダマの鈴の記号。丸い胴と上の吊り輪。遺り鈴もこの形（design9 案1：先に潜った誰かも、コダマだった）。
// 釣鐘（bellPath：大鐘・釣鐘の印）とは「丸い／裾がひらく」で見分ける。x,y が中心、R は大きさ
function suzuPath(x, y, R) {
  const cy = y + R * 0.12, r = R * 0.62;
  ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2);
  ctx.moveTo(x + R * 0.15, y - R * 0.66); ctx.arc(x, y - R * 0.66, R * 0.15, 0, Math.PI * 2);
}
// 鈴の筋：胴の帯と、下の半分の横向きの口（両端に小さな穴）
function suzuDetail(x, y, R) {
  const cy = y + R * 0.12;
  ctx.beginPath();
  ctx.moveTo(x - R * 0.6, cy - R * 0.06); ctx.quadraticCurveTo(x, cy + R * 0.08, x + R * 0.6, cy - R * 0.06);
  ctx.moveTo(x - R * 0.3, cy + R * 0.34); ctx.lineTo(x + R * 0.3, cy + R * 0.34);
  ctx.moveTo(x - R * 0.3 + R * 0.06, cy + R * 0.34); ctx.arc(x - R * 0.3, cy + R * 0.34, R * 0.06, 0, Math.PI * 2);
  ctx.moveTo(x + R * 0.3 + R * 0.06, cy + R * 0.34); ctx.arc(x + R * 0.3, cy + R * 0.34, R * 0.06, 0, Math.PI * 2);
}
// 釣鐘の形：丸い肩、裾がひらく、吊り手の輪。大鐘・釣鐘の印（HUD・結果）に使う
function bellPath(x, y, R) {
  ctx.beginPath();
  ctx.moveTo(x - R * 0.72, y + R * 0.55);
  ctx.quadraticCurveTo(x - R * 0.5, y + R * 0.42, x - R * 0.48, y);
  ctx.bezierCurveTo(x - R * 0.48, y - R * 0.6, x - R * 0.26, y - R * 0.8, x, y - R * 0.8);
  ctx.bezierCurveTo(x + R * 0.26, y - R * 0.8, x + R * 0.48, y - R * 0.6, x + R * 0.48, y);
  ctx.quadraticCurveTo(x + R * 0.5, y + R * 0.42, x + R * 0.72, y + R * 0.55);
  ctx.closePath();
  ctx.moveTo(x + R * 0.13, y - R * 0.93); ctx.arc(x, y - R * 0.93, R * 0.13, 0, Math.PI * 2);
}
// 響き水晶：中心から外へ六本の細い放射線（長さ0.5セル）。輪郭線は描かない（灯籠の六角とかぶらないように）
// charge：鳴る前の溜め0〜1（線がゆっくり伸びて明るく）／since：鳴ってからの秒（0.25秒だけ白く光る）／cool：冷めている間（短く暗く）
function drawCrystal(x, y, a, px1, charge, since, cool, k) {
  const L0 = 0.5, rot = k * 0.37 + now * 0.05;
  const L = cool ? L0 * 0.55 : L0 * (0.8 + 0.35 * charge);
  const ca = a * (cool ? 0.45 : 0.85 + 0.15 * charge);
  // 芯のにじみ（光るのは芯のまわりだけ。画面の広い範囲は明るくしない）
  soft(softSprite(...FCOL.CRYSTAL), x, y, L * (1.1 + 0.8 * charge), ca * (cool ? 0.15 : 0.5 + 0.35 * charge));
  ctx.beginPath();
  for (let j = 0; j < 6; j++) {
    const an = rot + j * Math.PI / 3, l = L * (j & 1 ? 0.82 : 1);
    ctx.moveTo(x + Math.cos(an) * L * 0.12, y + Math.sin(an) * L * 0.12); ctx.lineTo(x + Math.cos(an) * l, y + Math.sin(an) * l);
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba(FCOL.CRYSTAL, ca); ctx.lineWidth = Math.max(0.05, 1.8 * px1); ctx.stroke();
  // 鳴った瞬間：白く一瞬（0.25秒でなめらかに消える。1回きりで明滅しない）
  if (since >= 0 && since < 0.25) {
    const f = 1 - since / 0.25;
    ctx.strokeStyle = `rgba(255,255,255,${0.9 * f})`; ctx.lineWidth = Math.max(0.05, 2 * px1); ctx.stroke();
    soft(softSprite(255, 255, 255), x, y, L * 1.6, 0.5 * f);
  }
  ctx.fillStyle = rgba(mix(FCOL.CRYSTAL, [255, 255, 255], 0.5), ca);
  ctx.beginPath(); ctx.arc(x, y, Math.max(0.05, 1.6 * px1), 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}
// ==== ウツロ・凪の間の見た目（堅田の仮。★白石さんが仕上げる場所はこの区切りの中だけ。判定や数値には触れない） ====
// ウツロ（DESIGN 7-5）：形・輪郭・目は描かない。
//  ・食べている半径（UTSURO_EAT_R）の中の、まだ光っている壁の光が、粒になって渦を巻きながら中心へ吸い込まれる（中心へ近づくほど消えていく）
//  ・食べている光が多いほど、中心のまわりだけ闇が濃くなり、ゆっくり回る渦の腕がかすかに見える（光を食べていない間は何も見えない）
//  ・食べられて消えた壁の所に、背景より暗い点を0.2秒（echo.sinks）。その直前に光の輪が一点へ縮む
//  ・近いときの画面の縁（暗さ・内へ吸われる輪）は drawVoiceLoss の中（画面座標）
//  ・?debug の全体表示のときだけ、居場所を細い×で示す（確認用。本番では出ない）
function drawUtsuroEat(u, wallC, life, px1, full) {
  const ec = F.echo, cave = F.cave, w = cave.w, R = UTSURO.UTSURO_EAT_R;
  const lc = mix(wallC, [255, 255, 255], 0.4);
  const x0 = Math.max(0, Math.floor(u.x - R)), x1 = Math.min(w - 1, Math.floor(u.x + R));
  const y0 = Math.max(0, Math.floor(u.y - R)), y1 = Math.min(cave.h - 1, Math.floor(u.y + R));
  // 渦の粒は、中心までの道のりで3つに分けて描く（外ほど明るく、中心ほど消える）
  const P = [[], [], []];
  let amt = 0;
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    const i = cy * w + cx, age = now - ec.litAt[i];
    if (age < 0 || age >= life) continue;
    const ex = cx + 0.5, ey = cy + 0.5, d = Math.hypot(ex - u.x, ey - u.y);
    if (d > R + 0.5 || d < 0.1) continue;
    amt += 1 - age / life;
    const base = Math.atan2(ey - u.y, ex - u.x), h = nh(cx, cy);
    // 渦の道すじ：ph 0＝壁 → 1＝中心。中心へ近づくほど速く回る
    const sp = ph => { const rr = d * (1 - ph) * (1 - 0.2 * ph) + 0.04, an = base + ph * 0.9 + ph * ph * 2.8; return [u.x + Math.cos(an) * rr, u.y + Math.sin(an) * rr]; };
    for (let j = 0; j < 3; j++) {
      const ph = (now * 0.7 + h + j / 3) % 1;
      const a = sp(Math.max(0, ph - 0.12)), b = sp(Math.max(0, ph - 0.06)), c = sp(ph);
      P[ph < 0.4 ? 0 : ph < 0.75 ? 1 : 2].push(a[0], a[1], b[0], b[1], c[0], c[1]);
    }
  }
  // 見えている強さは、なめらかに上げ下げする（点いたり消えたりしない）
  const tgt = Math.min(1, amt / 5), dtv = Math.min(0.1, Math.max(0, now - (u._eatT || now)));
  u._eatT = now; u._eatV = (u._eatV || 0) + (tgt - (u._eatV || 0)) * (1 - Math.exp(-dtv * 3));
  const ev = u._eatV;
  // 食べている様子が画面内で見えたら「出会った」（用語画面。喰われずにかわした人も図鑑が埋まるように。PMO 決定）
  if (ev > 0.15 && Math.abs(u.x - cam.x) < W / 2 * px1 + R && Math.abs(u.y - cam.y) < H / 2 * px1 + R) markSeen('foe', 'utsuro');
  if (ev > 0.01) {
    // 1) 中心のまわりだけ、背景より深い闇（照らされた壁の光も、ここでは呑まれる）
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    const blk = softSprite(0, 0, 0);
    soft(blk, u.x, u.y, R * 1.7, 0.7 * ev);
    soft(blk, u.x, u.y, R * 1.05, 0.9 * ev);
    soft(blk, u.x, u.y, R * 0.6, 1.0 * ev);
    ctx.restore();
    // 闇のふち：吸い寄せられた光が溜まる、ごく淡い輪（中の闇が背景より深いと分かるように）
    wobbleRing(u.x, u.y, R * 0.85, 0.06, now * 1.5);
    ctx.strokeStyle = rgba(lc, 0.07 * ev); ctx.lineWidth = 7 * px1; ctx.stroke();
    ctx.strokeStyle = rgba(lc, 0.12 * ev); ctx.lineWidth = 1 * px1; ctx.stroke();
    // 2) ゆっくり回る渦の腕（3本。外は淡く、中ほどで少し見え、中心で消える）
    const rot = now * 0.9;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let s = 0; s <= 18; s++) {
        const q = s / 18, r = R * 1.15 * (1 - q) + 0.12, an = rot + arm * Math.PI * 2 / 3 + q * q * 3.2;
        s ? ctx.lineTo(u.x + Math.cos(an) * r, u.y + Math.sin(an) * r) : ctx.moveTo(u.x + Math.cos(an) * r, u.y + Math.sin(an) * r);
      }
      ctx.strokeStyle = rgba(lc, 0.13 * ev); ctx.lineWidth = 1.4 * px1; ctx.stroke();
    }
    // 3) 外から一点へ縮んでいく淡い輪（吸い込む息。2秒に1つ）
    const ph = (now * 0.5) % 1;
    wobbleRing(u.x, u.y, Math.max(0.05, R * 1.2 * (1 - ph)), 0.05, now * 2);
    ctx.strokeStyle = rgba(lc, 0.16 * ev * Math.sin(ph * Math.PI)); ctx.lineWidth = 1.2 * px1; ctx.stroke();
  }
  // 4) 渦を巻いて吸い込まれる光の粒（短い尾を引く）
  const PA = [0.75, 0.45, 0.18];
  for (let b = 0; b < 3; b++) {
    const q = P[b];
    if (!q.length) continue;
    ctx.beginPath();
    for (let j = 0; j < q.length; j += 6) { ctx.moveTo(q[j], q[j + 1]); ctx.quadraticCurveTo(q[j + 2], q[j + 3], q[j + 4], q[j + 5]); }
    ctx.strokeStyle = rgba(lc, PA[b]); ctx.lineWidth = (1.5 - 0.35 * b) * px1; ctx.stroke();
    // 粒の頭（小さな光の点）
    ctx.fillStyle = rgba(lc, Math.min(1, PA[b] * 1.2));
    const hs = (1.5 - 0.3 * b) * px1;
    for (let j = 0; j < q.length; j += 6) ctx.fillRect(q[j + 4] - hs, q[j + 5] - hs, hs * 2, hs * 2);
  }
  // 5) 消えた瞬間：光の輪が一点へ縮み、黒い点を0.2秒（lighter では黒が出ないので、点だけ普通の重ね方）
  if (ec.sinks && ec.sinks.length) {
    for (const s of ec.sinks) {
      const a = now - s.t;
      if (a < 0 || a > 0.25) continue;
      ctx.beginPath(); ctx.arc(s.x + (u.x - s.x) * 0.15, s.y + (u.y - s.y) * 0.15, Math.max(0.02, 0.45 * (1 - a / 0.25)), 0, Math.PI * 2);
      ctx.strokeStyle = rgba(lc, 0.5 * (1 - a / 0.25)); ctx.lineWidth = 1 * px1; ctx.stroke();
    }
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000000';
    for (const s of ec.sinks) {
      const a = now - s.t;
      if (a < 0 || a > 0.2) continue;
      ctx.globalAlpha = 1 - a / 0.2;
      ctx.beginPath(); ctx.arc(s.x + (u.x - s.x) * 0.15, s.y + (u.y - s.y) * 0.15, 0.16, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  if (full) {
    const s = 0.35;
    ctx.beginPath(); ctx.moveTo(u.x - s, u.y - s); ctx.lineTo(u.x + s, u.y + s); ctx.moveTo(u.x + s, u.y - s); ctx.lineTo(u.x - s, u.y + s);
    ctx.strokeStyle = 'rgba(200,160,255,0.6)'; ctx.lineWidth = 1 * px1; ctx.stroke();
  }
}
// 画面座標で呼ぶ（HUD より前）。2つを受け持つ
//  ・ウツロが近いとき（通路に沿った近さ F.uNear）：画面の縁がうっすら暗くなり、縁から内へゆっくり縮む暗い輪（吸われる歪み）
//  ・声を喰われたとき（DESIGN 7-5）：四隅が0.3秒で暗くなり（0.6）、2.5秒かけて戻る。その間、世界の色が抜ける（声と一緒に色も呑まれる）
function drawVoiceLoss() {
  const mn = Math.min(W, H), outer = Math.hypot(W, H) * 0.55;
  const un = F.utsuros && F.utsuros.length ? F.uNear : 0;
  if (un > 0.02) {
    const g = ctx.createRadialGradient(W / 2, H / 2, mn * (0.42 - 0.1 * un), W / 2, H / 2, outer);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.45 * un})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 縁から内へ縮む暗い輪（4秒で1周。形はわずかに歪む。明滅はしない）
    for (let k = 0; k < 3; k++) {
      const ph = (now * 0.25 + k / 3) % 1, sc = 1 - 0.3 * ph;
      ctx.beginPath();
      for (let s = 0; s <= 48; s++) {
        const t = s / 48 * Math.PI * 2, wv = 1 + 0.035 * Math.sin(t * 3 + now * 0.8 + k * 2) + 0.02 * Math.sin(t * 7 - now * 0.5);
        const xx = W / 2 + Math.cos(t) * W * 0.62 * sc * wv, yy = H / 2 + Math.sin(t) * H * 0.62 * sc * wv;
        s ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
      }
      ctx.strokeStyle = `rgba(0,0,0,${0.22 * un * Math.sin(ph * Math.PI)})`; ctx.lineWidth = mn * 0.09; ctx.stroke();
    }
  }
  const t = now - F.voiceAt, L = UTSURO.UTSURO_VOICE_LOSS;
  if (t < 0 || t > 0.3 + L) return;
  const e = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / L;
  // 色が抜ける（灰色を「彩度」で重ねる。HUD はこの後に描くので色のまま）
  ctx.save(); ctx.globalCompositeOperation = 'saturation';
  ctx.fillStyle = `rgba(128,128,128,${0.8 * e})`; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  // 四隅：縁から内へ閉じる闇（いちばん暗い所で0.6）
  const g = ctx.createRadialGradient(W / 2, H / 2, mn * (0.3 - 0.06 * e), W / 2, H / 2, outer);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, `rgba(0,0,0,${0.22 * e})`); g.addColorStop(1, `rgba(0,0,0,${0.6 * e})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
// ウツロの接近（目黒 中-1）：暗くする合図は黒い画面で見えないので、「光る物」の側を変える。
//  ウツロが UTSURO_CUE_R（8セル）以内（かつ通路に沿って気配の届く所）にいると、コダマのまわりに淡い光の輪が出て、
//  ウツロの方向へ引っぱられて伸び、その向きが欠ける。輪の上の光の粒が欠け目へ吸われていく。近いほど濃く・大きく欠ける。
//  世界座標・コダマを描いた後に呼ぶ。★白石さんが仕上げる場所（判定には触れない）
function drawUtsuroCue(p, px1) {
  if (!F.utsuros.length || !(F.uNear > 0)) return;
  let best = null, bd = Infinity;
  for (const u of F.utsuros) { const d = Math.hypot(u.x - p.x, u.y - p.y); if (d < bd) { bd = d; best = u; } }
  if (!best || bd >= UTSURO_CUE_R) return;
  const k = 1 - bd / UTSURO_CUE_R;                       // 0（8セル）〜1（すぐそば）
  const ang = Math.atan2(best.y - p.y, best.x - p.x);
  const R = Math.max(1.2, 26 * px1), pull = (0.25 + 0.9 * k) * R, gap = 0.25 + 1.1 * k;   // 欠け目の半分の角度（ラジアン）
  const col = mix(hex(bandWall(F.def)), [255, 255, 255], 0.55);
  const rAt = th => { const c = Math.cos(th - ang); return R + pull * Math.pow(Math.max(0, c), 4); };
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  // 輪（欠け目を除いて、ウツロの向きへ引かれた形）
  ctx.beginPath();
  const N = 72;
  for (let j = 0; j <= N; j++) {
    const th = ang + gap + (Math.PI * 2 - gap * 2) * j / N, r = rAt(th);
    const x = p.x + Math.cos(th) * r, y = p.y + Math.sin(th) * r;
    j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.strokeStyle = rgba(col, 0.12 + 0.4 * k); ctx.lineWidth = (1 + 1.2 * k) * px1; ctx.stroke();
  // 欠け目へ吸われていく光の粒（両側から。近いほど速く・多く）
  const n = 4 + Math.round(6 * k), sp = 0.25 + 0.9 * k;
  for (let j = 0; j < n; j++) {
    const u = (now * sp + j / n) % 1, side = j % 2 ? 1 : -1;
    const th = ang + side * (gap + (Math.PI - gap) * (1 - u)), r = rAt(th) + u * u * pull * 0.6;
    ctx.fillStyle = rgba(col, (0.25 + 0.6 * k) * Math.sin(u * Math.PI));
    const s = (1.2 + 1.2 * k) * px1;
    ctx.fillRect(p.x + Math.cos(th) * r - s, p.y + Math.sin(th) * r - s, s * 2, s * 2);
  }
  ctx.restore();
}
// 声を喰われたとき、コダマのまわり（世界座標で呼ぶ。PC の「鈴の HUD 記号の中抜き」の代わり）
//  ・喰われた瞬間：コダマのまわりの光が、外から一点へ吸われる輪（0.45秒）
//  ・声が出ない間：頭の上に中抜きの鈴（点線の輪郭だけ）と、残り時間ぶんの丸い点の輪（時計回りに減る）
function drawMutedRing(p, px1) {
  const t = now - F.voiceAt, r0 = Math.max(0.55, 10 * px1);
  if (t >= 0 && t < 0.45) {
    const k = t / 0.45;
    wobbleRing(p.x, p.y, r0 + 2.6 * (1 - k) * (1 - k), 0.04, now * 6);
    ctx.strokeStyle = rgba(C.PLAYER, 0.55 * (1 - k)); ctx.lineWidth = 2 * px1; ctx.stroke();
  }
  if (!(now < F.muteUntil)) return;
  const left = (F.muteUntil - now) / UTSURO.UTSURO_VOICE_LOSS;
  const fadeIn = Math.min(1, Math.max(0, t) / 0.3);
  ctx.lineCap = 'round';
  // 残り時間：丸い点の輪
  ctx.setLineDash([0.001, 4 * px1]);
  ctx.beginPath(); ctx.arc(p.x, p.y, r0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
  ctx.strokeStyle = `rgba(200,184,216,${0.75 * fadeIn})`; ctx.lineWidth = 2 * px1; ctx.stroke();
  // 中抜きの鈴（声が出ない印。art10：コダマの鈴の形＝丸い鈴に）
  const bs = Math.max(0.42, 11 * px1), bx = p.x, by = p.y - r0 - bs * 1.05 + Math.sin(now * 1.5) * 0.03;
  ctx.setLineDash([2 * px1, 2 * px1]);
  suzuPath(bx, by, bs);
  ctx.strokeStyle = `rgba(214,200,230,${0.9 * fadeIn})`; ctx.lineWidth = 1.3 * px1; ctx.stroke();
  ctx.setLineDash([]);
}
// 凪の間の空気（lighter で重ねる）：灯籠のまわりの温かい灯だまりと、縦穴から降りる青緑の光。取った後も灯籠の灯はほのかに残る
function drawRestAmbience(px1) {
  const fl = 0.9 + 0.06 * Math.sin(now * 1.3) + 0.04 * Math.sin(now * 3.7);
  soft(softSprite(...C.LANTERN), F.lamp.x, F.lamp.y, 6.5, (F.lamp.got ? 0.07 : 0.16) * fl);
  soft(softSprite(111, 224, 208), F.surface.x, F.surface.y + 3, 6, 0.1);
  ctx.globalAlpha = 1;
}
// 凪の間：古い灯籠（触れると灯籠 +1）。石灯籠の形（笠・火袋・竿・台）。火袋は HUD と同じ六角形で、灯がゆらぎ、火の粉がのぼる
function drawRestLamp(x, y, px1) {
  drawRestAmbience(px1);
  const fl = 0.85 + 0.1 * Math.sin(now * 3.1) + 0.05 * Math.sin(now * 7.7);
  soft(softSprite(...C.LANTERN), x, y, 2.4, 0.42 * fl); ctx.globalAlpha = 1;
  // 石の部分（青緑にわずかに灯の色が差した、くすんだ石の色）
  const stone = mix([111, 224, 208], C.LANTERN, 0.35);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  // 笠：両端が少し反り上がる
  ctx.moveTo(x - 0.68, y - 0.5); ctx.quadraticCurveTo(x - 0.5, y - 0.55, x - 0.35, y - 0.72);
  ctx.lineTo(x, y - 0.92); ctx.lineTo(x + 0.35, y - 0.72); ctx.quadraticCurveTo(x + 0.5, y - 0.55, x + 0.68, y - 0.5);
  ctx.moveTo(x - 0.5, y - 0.52); ctx.lineTo(x + 0.5, y - 0.52);
  // 宝珠
  ctx.moveTo(x + 0.08, y - 1.0); ctx.arc(x, y - 1.0, 0.08, 0, Math.PI * 2);
  // 竿と台
  ctx.moveTo(x - 0.12, y + 0.46); ctx.lineTo(x - 0.1, y + 0.9); ctx.moveTo(x + 0.12, y + 0.46); ctx.lineTo(x + 0.1, y + 0.9);
  ctx.moveTo(x - 0.42, y + 0.98); ctx.lineTo(x + 0.42, y + 0.98); ctx.moveTo(x - 0.3, y + 0.9); ctx.lineTo(x + 0.3, y + 0.9);
  ctx.strokeStyle = rgba(stone, 0.7); ctx.lineWidth = 1.4 * px1; ctx.stroke();
  // 火袋（HUD の灯籠と同じ六角形）
  ctx.beginPath();
  for (let j = 0; j < 6; j++) { const a = Math.PI / 6 + j * Math.PI / 3; const xx = x + Math.cos(a) * 0.3, yy = y + Math.sin(a) * 0.42; j ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
  ctx.closePath(); ctx.strokeStyle = rgba(C.LANTERN, 0.9); ctx.lineWidth = 1.4 * px1; ctx.stroke();
  ctx.lineJoin = 'miter';
  ctx.fillStyle = rgba(C.LANTERN, fl); ctx.beginPath(); ctx.ellipse(x, y + 0.03, 0.1 * fl, 0.16 * fl, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(255,240,210,${0.8 * fl})`; ctx.beginPath(); ctx.arc(x, y + 0.06, 0.05, 0, Math.PI * 2); ctx.fill();
  // 火の粉：笠の上へゆっくりのぼって消える（3つ）
  for (let k = 0; k < 3; k++) {
    const u = (now * 0.3 + k / 3) % 1;
    const ex = x + Math.sin(u * 5 + k * 2) * 0.25, ey = y - 1.05 - u * 1.4;
    ctx.fillStyle = rgba(C.LANTERN, 0.6 * Math.sin(u * Math.PI));
    ctx.beginPath(); ctx.arc(ex, ey, Math.max(0.03, 1.4 * px1), 0, Math.PI * 2); ctx.fill();
  }
  // 誘いの輪：3秒に1つ、灯からやわらかく広がる
  const ph = (now / 3) % 1;
  wobbleRing(x, y, 0.5 + 1.6 * ph, 0.03, now);
  ctx.strokeStyle = rgba(C.LANTERN, 0.3 * (1 - ph)); ctx.lineWidth = 1 * px1; ctx.stroke();
}
// 凪の間：浮上の口（縦穴の上の水面から差す光。光の筋が上へ昇っていく）
function drawSurfaceExit(x, y, px1) {
  if (F.lamp && F.lamp.got) drawRestAmbience(px1);   // 灯籠を取った後も部屋の空気は残す（灯籠側で描けないため）
  const top = y - 1.6, bot = y + 5.5;
  // 上から差す光の柱（3本。ゆっくり揺れる）
  for (let k = 0; k < 3; k++) {
    const sx = x + (k - 1) * 0.55 + Math.sin(now * 0.5 + k * 1.7) * 0.12, wd = 0.22 + 0.06 * Math.sin(now * 0.9 + k);
    const g = ctx.createLinearGradient(sx, top, sx, bot);
    g.addColorStop(0, 'rgba(220,250,245,0.42)'); g.addColorStop(0.35, 'rgba(160,240,225,0.16)'); g.addColorStop(1, 'rgba(160,240,225,0)');
    ctx.fillStyle = g; ctx.fillRect(sx - wd, top, wd * 2, bot - top);
  }
  // 水面の明るみ
  soft(softSprite(220, 250, 245), x, top + 0.3, 1.8, 0.4); ctx.globalAlpha = 1;
  // 昇る光の筋（下から上へ。上に近づくほど明るく、口で消える）
  ctx.lineCap = 'round';
  for (let k = 0; k < 8; k++) {
    const u = (now * 0.32 + k / 8 + nh(k, 3) * 0.3) % 1;
    const sx = x + (nh(k, 7) - 0.5) * 1.8 + Math.sin(now * 0.8 + k) * 0.08;
    const yy = bot - u * (bot - top), L = 0.35 + 0.4 * u;
    ctx.beginPath(); ctx.moveTo(sx, yy); ctx.lineTo(sx, yy + L);
    ctx.strokeStyle = `rgba(225,252,248,${0.85 * Math.sin(u * Math.PI) * (0.45 + 0.55 * u)})`; ctx.lineWidth = 2 * px1; ctx.stroke();
  }
  wobbleRing(x, y, 0.7 + 0.05 * Math.sin(now * 2), 0.03, now);
  ctx.strokeStyle = 'rgba(220,250,245,0.6)'; ctx.lineWidth = 1.2 * px1; ctx.stroke();
}
// 凪の間：2つの出口の言葉（「さらに潜る」「浮上する」）と「古い灯籠」。言葉は仮（星野さん待ち）
//  ・文字の後ろに、左右へ溶ける闇の帯を敷く（壁の線や光と重なっても読める）。向きの印（細い山形）を添える
//  ・「浮上する」は縦穴の横の岩に重なっていたので、縦穴が部屋へ開く所の右（水の上）へ置く
function restSurfaceLabelPos() {
  if (F._surfLab && F._surfLab.cave === F.cave) return F._surfLab;
  const g = F.cave.grid, w = F.cave.w, sx = Math.floor(F.surface.x);
  let pos = { x: F.surface.x + 2.6, y: F.surface.y + 0.5 };
  for (let y = Math.floor(F.surface.y) + 1; y < Math.min(F.cave.h - 1, F.surface.y + 12); y++) {
    let ok = true;
    for (let yy = y; yy <= y + 1 && ok; yy++) for (let x = sx + 2; x <= sx + 5; x++) if (g[yy * w + x] === ROCK) { ok = false; break; }
    if (ok) { pos = { x: sx + 4.0, y: y + 1.0 }; break; }
  }
  return (F._surfLab = { cave: F.cave, x: pos.x, y: pos.y });
}
function drawRestLabels(px1) {
  ctx.save(); ctx.globalCompositeOperation = 'source-over';
  const bg = hex(bandLook().bg);
  const lab = (x, y, t, col, dir) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(px1, px1);
    ctx.font = `700 15px ${FONT_MINCHO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(t).width, ox = dir ? 7 : 0, bw = tw + (dir ? 44 : 32), bh = 24;
    // 画面の左右の端で切れないよう、帯ごと画面の内側へ寄せる（目黒 軽微2。出口が画面の外でも、そちらにあると分かる）
    const scx = (x - cam.x) / px1 + W / 2, m = 8 + SAFE.l, mr = 8 + SAFE.r;
    const lo = m + bw / 2 + ox, hi = W - mr - bw / 2 + ox;
    if (lo < hi) ctx.translate(Math.max(lo, Math.min(hi, scx)) - scx, 0);
    const g = ctx.createLinearGradient(-bw / 2 - ox, 0, bw / 2 - ox, 0);
    g.addColorStop(0, rgba(bg, 0)); g.addColorStop(0.2, rgba(bg, 0.85)); g.addColorStop(0.8, rgba(bg, 0.85)); g.addColorStop(1, rgba(bg, 0));
    ctx.fillStyle = g; ctx.fillRect(-bw / 2 - ox, -bh / 2, bw, bh);
    ctx.globalAlpha = 0.45; ctx.fillRect(-bw / 2 - ox, -bh / 2 - 4, bw, 4); ctx.fillRect(-bw / 2 - ox, bh / 2, bw, 4); ctx.globalAlpha = 1;
    ctx.fillStyle = col; ctx.fillText(t, ox, 1);
    if (dir) {
      const ax = -tw / 2 + ox - 11, s = dir < 0 ? -1 : 1;
      ctx.beginPath(); ctx.moveTo(ax - 4.5, -2.5 * s); ctx.lineTo(ax, 2.5 * s); ctx.lineTo(ax + 4.5, -2.5 * s);
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineJoin = 'miter';
    }
    ctx.restore();
  };
  // 文字の帯の高さは画面の px で決まるので、スマホ（1セルが小さい）では少し上へ離す（灯籠の笠・底門の輪にかぶらない）
  lab(F.gate.x, F.gate.y - 1.1 - 14 * px1, 'さらに、下へ', 'rgba(255,243,196,0.92)', 1);
  const sp = restSurfaceLabelPos();
  lab(sp.x, sp.y, '水面へ帰る', 'rgba(220,250,245,0.92)', -1);
  if (!F.lamp.got) lab(F.lamp.x, F.lamp.y - 1.15 - 14 * px1, '古い灯籠', 'rgba(255,190,95,0.9)', 0);
  ctx.restore();
}
// ==== ここまで（ウツロ・凪の間の見た目） ====

function drawRelic(x, y, a, px1, ans, near) {
  const R = Math.max(0.36, 8 * px1);
  const gco = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  soft(softSprite(...FCOL.RELIC), x, y, R * (2 + 1.4 * ans), (0.13 + 0.32 * ans) * a);
  const col = ans > 0.05 ? mix(FCOL.RELIC, [255, 238, 205], 0.35 * ans) : FCOL.RELIC;
  // art10：遺り鈴はコダマの鈴と同じ形（丸い胴と吊り輪）。色は COL_RELIC のまま。ゆっくり小さく揺れる（吊られている）
  const sw = Math.sin(now * 1.1 + x) * 0.08;
  ctx.save(); ctx.translate(x, y - R * 0.66); ctx.rotate(sw); ctx.translate(-x, -(y - R * 0.66));
  suzuPath(x, y, R);
  ctx.fillStyle = rgba(FCOL.RELIC, (0.12 + 0.28 * ans) * a); ctx.fill();
  ctx.lineJoin = 'round'; ctx.lineWidth = (1.1 + 0.5 * ans) * px1; ctx.strokeStyle = rgba(col, a); ctx.stroke();
  // 胴の帯と口
  suzuDetail(x, y, R);
  ctx.strokeStyle = rgba(FCOL.RELIC, 0.55 * a); ctx.lineWidth = 0.8 * px1; ctx.stroke();
  // 胴の照り（左上の小さな光）
  ctx.beginPath(); ctx.arc(x - R * 0.22, y - R * 0.12, R * 0.09, 0, Math.PI * 2); ctx.fillStyle = rgba(col, 0.7 * a); ctx.fill();
  ctx.restore();
  // 答えた瞬間：鈴の丸い形の光が1つ広がる
  const ra = now - F.relic.revealAt;
  if (ra >= 0 && ra < 1.0) { suzuPath(x, y, R * (1.05 + ra * 1.6)); ctx.strokeStyle = rgba(FCOL.RELIC, 0.4 * (1 - ra)); ctx.lineWidth = 1 * px1; ctx.stroke(); }
  if (near) { suzuPath(x, y - R * 0.04, R * (1.22 + 0.05 * Math.sin(now * 3))); ctx.strokeStyle = rgba(FCOL.RELIC, 0.55 * a); ctx.lineWidth = 1 * px1; ctx.stroke(); }
  ctx.lineJoin = 'miter';
  ctx.globalCompositeOperation = gco;
}

// ==== 大鐘の間の見た目（白石 art10。判定や数値には触れない） ====
// 大鐘：梵鐘の形（bellPath を大きく）。上の梁から吊られ、袈裟襷の帯（横3本・縦2本）、上の段に乳（小さな粒の並び）、
// 下の段に撞座（丸い座）。まだ鳴らしていない間は、そばに来ると「ここで打つ」点線の輪（打てる距離 BELL_STRIKE_R）。
// 鳴った後8秒は、鐘の形の光がゆっくり外へ3重にひろがる（震えの余韻。点滅しない。calm では弱く）
function drawBigBell(b, a, px1) {
  const x = b.x, y = b.y, R = 2.2, gco = ctx.globalCompositeOperation;
  // art11（千早 L-1）：コダマが鐘の胴に重なったら、鐘を透かしてコダマ・溜めの輪が見えるように（床の円や波はそのまま）
  if (F.p) { const pd = Math.hypot(F.p.x - x, F.p.y - y); if (pd < R * 1.2) a *= 0.3 + 0.7 * Math.max(0, Math.min(1, (pd - R * 0.4) / (R * 0.8))); }
  ctx.globalCompositeOperation = 'lighter';
  const ta = now - b.rungAt, rv = b.rung && ta >= 0 && ta < 8 ? 1 - ta / 8 : 0, k = settings.calm ? 0.6 : 1;
  const col = mix(FCOL.RELIC, [255, 240, 205], 0.45 * rv);
  soft(softSprite(...FCOL.RELIC), x, y, R * (2.2 + 1.2 * rv), (0.12 + 0.35 * rv * k) * a); ctx.globalAlpha = 1;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // 広間の床に刻まれた二重の円（ここが鐘の間だと分かる。ほかの層には無い形）
  for (const [rr, al] of [[BELL_STRIKE_R + 4.3, 0.1], [BELL_STRIKE_R + 4.6, 0.06]]) {
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(FCOL.RELIC, al * a * (1 + rv)); ctx.lineWidth = 1 * px1; ctx.stroke();
  }
  // 梁と吊り紐
  ctx.beginPath();
  ctx.moveTo(x, y - R * 1.06); ctx.lineTo(x, y - R * 1.75);
  ctx.moveTo(x - R * 0.9, y - R * 1.75); ctx.lineTo(x + R * 0.9, y - R * 1.75);
  ctx.strokeStyle = rgba(FCOL.RELIC, 0.45 * a); ctx.lineWidth = 1.4 * px1; ctx.stroke();
  // 胴
  bellPath(x, y, R);
  ctx.fillStyle = rgba(FCOL.RELIC, (0.1 + 0.2 * rv) * a); ctx.fill();
  ctx.strokeStyle = rgba(col, 0.95 * a); ctx.lineWidth = 2.2 * px1; ctx.stroke();
  // 袈裟襷：横の帯3本と、縦の帯2本
  ctx.beginPath();
  for (const [yy, hw] of [[-0.5, 0.42], [0.2, 0.5], [0.4, 0.62]]) { ctx.moveTo(x - R * hw, y + R * yy); ctx.lineTo(x + R * hw, y + R * yy); }
  ctx.moveTo(x - R * 0.13, y - R * 0.5); ctx.lineTo(x - R * 0.13, y + R * 0.2);
  ctx.moveTo(x + R * 0.13, y - R * 0.5); ctx.lineTo(x + R * 0.13, y + R * 0.2);
  ctx.strokeStyle = rgba(col, 0.5 * a); ctx.lineWidth = 1 * px1; ctx.stroke();
  // 乳（左右に3×3の小さな粒）と撞座（下の段の丸い座）
  ctx.fillStyle = rgba(col, 0.6 * a);
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    ctx.beginPath(); ctx.arc(x + sx * R * (0.21 + 0.075 * i), y - R * (0.4 - 0.11 * j), Math.max(0.035, 1.2 * px1), 0, Math.PI * 2); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x - R * 0.3, y + R * 0.3, R * 0.07, 0, Math.PI * 2); ctx.moveTo(x + R * 0.37, y + R * 0.3); ctx.arc(x + R * 0.3, y + R * 0.3, R * 0.07, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(col, 0.55 * a); ctx.stroke();
  // まだ鳴らしていない：そばに来たら「ここで打つ」点線の輪（打てる距離）
  if (!b.rung && F.p) {
    const d = Math.hypot(F.p.x - x, F.p.y - y), na = Math.max(0, Math.min(1, 1 - (d - BELL_STRIKE_R) / 4));
    if (na > 0) {
      ctx.setLineDash([2 * px1, 5 * px1]);
      ctx.beginPath(); ctx.arc(x, y, BELL_STRIKE_R, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(FCOL.RELIC, (d <= BELL_STRIKE_R ? 0.6 : 0.3) * na * a); ctx.lineWidth = 1.4 * px1; ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // 鳴った後：鐘の形の光が3重にゆっくりひろがって消える（2.4秒ごと。8秒で静まる）
  if (rv > 0) {
    for (let i = 0; i < 3; i++) {
      const ph = ((now - b.rungAt) / 2.4 + i / 3) % 1;
      bellPath(x, y, R * (1.05 + 0.9 * ph));
      ctx.strokeStyle = rgba(FCOL.RELIC, 0.28 * rv * k * (1 - ph)); ctx.lineWidth = 1.2 * px1; ctx.stroke();
    }
  }
  ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
  ctx.globalCompositeOperation = gco;
}
// 鐘の波：打った瞬間から BELL_WAVE_TIME 秒で層全体へひろがる、幅の広いやわらかな光の帯。4秒でゆっくり消える（点滅しない。calm で明るさ ×0.6）
function drawBellWave(b, px1) {
  const t = now - b.rungAt;
  if (!b.rung || t < 0 || t > BELL_GLOW_TIME) return;
  const maxR = Math.hypot(F.cave.w, F.cave.h), k = settings.calm ? 0.6 : 1;
  const r = Math.min(maxR, t / BELL_WAVE_TIME * maxR), f = 1 - t / BELL_GLOW_TIME;
  const gco = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath(); ctx.arc(b.x, b.y, Math.max(0.1, r), 0, Math.PI * 2);
  ctx.strokeStyle = rgba(FCOL.RELIC, 0.07 * f * k); ctx.lineWidth = Math.max(0.5, 2.5 + r * 0.06); ctx.stroke();
  ctx.strokeStyle = rgba(mix(FCOL.RELIC, [255, 240, 205], 0.4), 0.3 * f * k); ctx.lineWidth = 1.6 * px1; ctx.stroke();
  // 波の内側を、ごく淡く金色に満たす（鐘の音が洞窟に満ちている。ゆっくり引く）
  if (r > 1) {
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
    g.addColorStop(0, rgba(FCOL.RELIC, 0.05 * f * k)); g.addColorStop(1, rgba(FCOL.RELIC, 0.015 * f * k));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = gco;
}
// 鐘の残り音：体から漏れる金の輪。6つの弧が残りの回数（使った分は暗く）。次の音へ向けて体の金がゆっくり満ち、
// 音が漏れる瞬間の輪はルール側の F.rings（ここでは描かない）。苔の上では漏れないので、全体をごく淡く
function drawBellResidue(p, px1) {
  const R = F.bellRes, N = Math.round(BELL_RES_LEN / BELL_RES_EVERY), left = R.left;
  const ph = Math.max(0, Math.min(1, 1 - (R.next - now) / BELL_RES_EVERY));
  const m = inMoss(p.x, p.y) ? 0.3 : 1, gco = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  soft(softSprite(...FCOL.RELIC), p.x, p.y, BELL_RES_RING * 1.2, (0.06 + 0.12 * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2))) * m); ctx.globalAlpha = 1;
  ctx.lineCap = 'round';
  // art11（千早 L-2）：残りの弧だけを太く（2.6px）描き、使った弧は消す（スマホでも数が読めるように）。回転はやめて上から時計回りに並べる
  const gap = 0.2, rot = -Math.PI / 2;
  for (let i = 0; i < Math.min(N, left); i++) {
    const a0 = rot + i / N * Math.PI * 2 + gap, a1 = rot + (i + 1) / N * Math.PI * 2 - gap;
    ctx.beginPath(); ctx.arc(p.x, p.y, BELL_RES_RING, a0, a1);
    ctx.strokeStyle = rgba(FCOL.RELIC, 0.18 * m); ctx.lineWidth = 6 * px1; ctx.stroke();
    ctx.strokeStyle = rgba(FCOL.RELIC, 0.75 * m); ctx.lineWidth = 2.6 * px1; ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.globalCompositeOperation = gco;
}
// HUD の釣鐘の記号（大鐘の欄・釣鐘の印）：釣鐘の形に、帯の線を2本。filled で塗る
function hudBellIcon(x, y, s, filled, alpha = 0.9) {
  bellPath(x, y, s); ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
  if (filled) { ctx.fillStyle = rgba(FCOL.RELIC, alpha); ctx.fill(); } else { ctx.strokeStyle = rgba(FCOL.RELIC, alpha * 0.7); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(x - s * 0.44, y - s * 0.3); ctx.lineTo(x + s * 0.44, y - s * 0.3); ctx.moveTo(x - s * 0.5, y + s * 0.25); ctx.lineTo(x + s * 0.5, y + s * 0.25);
  ctx.strokeStyle = filled ? 'rgba(5,7,15,0.55)' : rgba(FCOL.RELIC, alpha * 0.45); ctx.lineWidth = 1; ctx.stroke();
  ctx.lineJoin = 'miter';
}
// HUD の鈴の記号（遺り鈴を持っている間）：コダマの鈴と同じ丸い鈴
function hudSuzuIcon(x, y, s) {
  suzuPath(x, y, s); ctx.fillStyle = rgba(FCOL.RELIC, 0.3); ctx.fill(); ctx.strokeStyle = rgba(FCOL.RELIC, 0.95); ctx.lineWidth = 1.1; ctx.stroke();
  suzuDetail(x, y, s); ctx.strokeStyle = rgba(FCOL.RELIC, 0.8); ctx.lineWidth = 1; ctx.stroke();
}
// ==== ここまで（大鐘の間の見た目） ====

// 涙のしずく
function tearPath(x, y, s) {
  ctx.beginPath(); ctx.moveTo(x, y - s * 1.5);
  ctx.quadraticCurveTo(x + s, y - s * 0.1, x, y + s); ctx.quadraticCurveTo(x - s, y - s * 0.1, x, y - s * 1.5); ctx.closePath();
}
// 泣き貝の形（art9）：鳴り貝（扇形のホタテ・金）と形で見分けられるよう、右へ傾いた細長い巻き貝にする。
// とがった螺塔（段のついた巻き）→ふくらんだ体層→下の細い水管の先。釣鐘（遺り鈴）と違って左右非対称で傾いている。
// x,y が貝の中心、R は大きさ（ホタテと同じ R で、高さはほぼ同じ・幅は細い）
const CONCH_TILT = 0.42;
const CONCH_OUT = [[0, -1.18], [0.17, -0.86], [0.11, -0.8], [0.33, -0.5], [0.25, -0.43], [0.52, -0.12], [0.58, 0.12], [0.5, 0.42], [0.3, 0.72], [0.07, 1.0],
  [-0.05, 0.8], [-0.3, 0.52], [-0.48, 0.18], [-0.46, -0.08], [-0.26, -0.38], [-0.3, -0.44], [-0.12, -0.72], [-0.15, -0.78]];
function conchPt(x, y, R, u, v) {
  const c = Math.cos(CONCH_TILT), s = Math.sin(CONCH_TILT);
  return [x + (u * c - v * s) * R, y + (u * s + v * c) * R];
}
function conchPath(x, y, R) {
  ctx.beginPath();
  CONCH_OUT.forEach(([u, v], k) => { const q = conchPt(x, y, R, u, v); k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
  ctx.closePath();
}
// 巻きの筋（縫合線）と、体層の右下に開いた細長い口
function conchDetail(x, y, R) {
  ctx.beginPath();
  for (const [u0, v0, u1, v1, cu, cv] of [[-0.13, -0.74, 0.14, -0.83, 0.02, -0.72], [-0.27, -0.4, 0.29, -0.47, 0.02, -0.35], [-0.45, -0.06, 0.52, -0.12, 0.05, 0.02]]) {
    const a = conchPt(x, y, R, u0, v0), b = conchPt(x, y, R, u1, v1), c = conchPt(x, y, R, cu, cv);
    ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
  }
}
function conchMouth(x, y, R) {
  const q = conchPt(x, y, R, 0.2, 0.36);
  ctx.beginPath(); ctx.ellipse(q[0], q[1], R * 0.14, R * 0.34, CONCH_TILT + 0.28, 0, Math.PI * 2);
}
// 泣き貝（拾う前）：月色の傾いた巻き貝。口から涙のしずくが1つずつ、ゆっくりしたたって消える（震え・点滅はしない）
function drawWeepShell(x, y, R, a, near, px1, ans = 0) {
  R = Math.max(R * 1.08, 8 * px1);   // 細長い形なので、ホタテより少しだけ大きく（スマホでも巻きの段が見えるように）
  const gco = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  const W = FCOL.WEEP, Wn = mix(FCOL.WEEP, [255, 255, 255], 0.5);
  soft(softSprite(...W), x, y, R * (2.2 + 1.6 * ans), (0.18 + 0.36 * ans) * a);
  conchPath(x, y, R);
  ctx.fillStyle = rgba(ans > 0.05 ? Wn : W, (0.2 + 0.33 * ans) * a); ctx.fill();
  ctx.lineJoin = 'round'; ctx.lineWidth = (1.4 + 0.6 * ans) * px1;
  ctx.strokeStyle = rgba(ans > 0.05 ? Wn : W, a); ctx.stroke();
  conchDetail(x, y, R);
  ctx.strokeStyle = rgba(Wn, (0.55 + 0.4 * ans) * a); ctx.lineWidth = 1.1 * px1; ctx.stroke();
  conchMouth(x, y, R);
  ctx.strokeStyle = rgba(Wn, 0.7 * a); ctx.lineWidth = 1 * px1; ctx.stroke();
  // 涙：口の下（水管の先の手前）から、ゆっくり落ちて消える
  drawWeepMark(x, y, R, a, px1);
  if (near) {
    conchPath(x, y - R * 0.04, R * (1.2 + 0.05 * Math.sin(now * 3)));
    ctx.lineWidth = 1 * px1; ctx.strokeStyle = rgba(Wn, a * 0.6); ctx.stroke();
  }
  ctx.lineJoin = 'miter';
  ctx.globalCompositeOperation = gco;
}
// 泣き貝の涙のしずく（口からしたたる。2.2秒に1粒）
function drawWeepMark(x, y, R, a, px1) {
  const t = (now * 0.45 + x * 0.37) % 1;
  const q = conchPt(x, y, R, 0.24, 0.66);
  tearPath(q[0], q[1] + t * R * 1.0, Math.max(0.07, 2.4 * px1));
  ctx.fillStyle = rgba(FCOL.WEEP, 0.9 * a * (1 - t)); ctx.fill();
}
// 泣き貝を持っている間：コダマのそばに月色の淡い光と涙の点。鳴く0.6秒前から光が震える（Shift が間に合うように）
function drawWeepHalo(p, px1) {
  const warn = FX.weepWarn(F, F.hush);
  const r = Math.max(0.5, 12 * px1);
  const j = warn * 1.6 * px1;
  const gco = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  soft(softSprite(...FCOL.WEEP), p.x + Math.sin(now * 53) * j, p.y + Math.cos(now * 47) * j, r * (1.5 + 0.35 * warn), (F.hush ? 0.05 : 0.09 + 0.3 * warn));
  tearPath(p.x + r * 0.75 + Math.sin(now * 53) * j, p.y + r * 0.45, Math.max(0.05, 1.8 * px1));
  ctx.fillStyle = rgba(FCOL.WEEP, F.hush ? 0.35 : 0.75); ctx.fill();
  ctx.globalCompositeOperation = gco;
}

// 溜め中、聞かれる範囲にいるミミナリが画面の外なら、画面の端にその向きの「！」（QA：スマホ縦横）
function drawEdgeAlerts(list) {
  const m = 30 + Math.max(SAFE.t, SAFE.b, SAFE.l, SAFE.r);
  for (const mm of list) {
    const sx = W / 2 + (mm.x - cam.x) * SC, sy = H / 2 + (mm.y - cam.y) * SC;
    if (sx > m && sx < W - m && sy > m && sy < H - m) continue;
    const ang = Math.atan2(sy - H / 2, sx - W / 2);
    const kx = (W / 2 - m) / Math.max(1e-6, Math.abs(Math.cos(ang))), ky = (H / 2 - m) / Math.max(1e-6, Math.abs(Math.sin(ang)));
    const k = Math.min(kx, ky), ex = W / 2 + Math.cos(ang) * k, ey = H / 2 + Math.sin(ang) * k;
    const pulse = 0.8 + 0.2 * Math.sin(now * 8);
    ctx.fillStyle = 'rgba(5,7,15,0.75)'; ctx.beginPath(); ctx.arc(ex, ey, 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(C.CREATURE, 0.8 * pulse); ctx.lineWidth = 2; ctx.stroke();
    // 外へ向く小さな三角（どちらにいるか）
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(ang) * 22, ey + Math.sin(ang) * 22);
    ctx.lineTo(ex + Math.cos(ang + 0.5) * 15, ey + Math.sin(ang + 0.5) * 15);
    ctx.lineTo(ex + Math.cos(ang - 0.5) * 15, ey + Math.sin(ang - 0.5) * 15);
    ctx.closePath(); ctx.fillStyle = rgba(C.CREATURE, 0.85 * pulse); ctx.fill();
    ctx.font = `900 ${isTouch ? 20 : 17}px ${FONT_GOTHIC}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(C.CREATURE, 0.95); ctx.fillText('！', ex, ey + 1);
    ctx.textBaseline = 'alphabetic';
  }
}

function drawArrows() {
  for (const a of F.arrows) {
    const sx = W / 2 + (a.x - cam.x) * SC, sy = H / 2 + (a.y - cam.y) * SC;
    const m = 34;
    if (sx > m && sx < W - m && sy > m && sy < H - m) {
      // 画面の中でも暗くて見えない貝：その場所にかすかな輪と、上から指す小さな印（QA）
      const al = 0.7 * Math.min(1, (a.until - now) / 0.5) * (a.faint ? 0.6 : 1), ph = (now * 1.2) % 1;
      ctx.strokeStyle = rgba(a.col, al * (1 - ph)); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(sx, sy, 8 + ph * 14, 0, Math.PI * 2); ctx.stroke();
      const yy = sy - 20 - 3 * Math.sin(now * 4);
      ctx.beginPath(); ctx.moveTo(sx - 6, yy - 6); ctx.lineTo(sx, yy); ctx.lineTo(sx + 6, yy - 6);
      ctx.strokeStyle = rgba(a.col, al); ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineJoin = 'miter';
      continue;
    }
    const ang = Math.atan2(sy - H / 2, sx - W / 2);
    const kx = (W / 2 - m) / Math.max(1e-6, Math.abs(Math.cos(ang))), ky = (H / 2 - m) / Math.max(1e-6, Math.abs(Math.sin(ang)));
    const k = Math.min(kx, ky);
    ctx.save(); ctx.translate(W / 2 + Math.cos(ang) * k, H / 2 + Math.sin(ang) * k); ctx.rotate(ang);
    ctx.translate(3 * Math.sin(now * 4), 0);   // 遠くの貝の呼び声のように、外へ向かってゆっくり脈打つ
    const al = 0.8 * Math.min(1, (a.until - now) / 0.5) * (a.faint ? 0.55 : 1);
    ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-7, -9); ctx.lineTo(-4, 0); ctx.lineTo(-7, 9); ctx.closePath();
    ctx.shadowColor = rgba(a.col, 1); ctx.shadowBlur = 12;
    ctx.globalAlpha = al * 0.3; ctx.fillStyle = rgba(a.col, 1); ctx.fill();
    ctx.globalAlpha = al; ctx.strokeStyle = rgba(a.col, 1); ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();
  }
}

function drawHUD() {
  const top = 16 + SAFE.t, left = 16 + SAFE.l;   // セーフエリアの内側（QA）
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.font = `600 16px ${FONT_MINCHO}`; ctx.fillStyle = '#ffffff';
  ctx.shadowColor = F.def.band === 'asase' ? COL.TRAIL : bandWall(F.def); ctx.shadowBlur = 8;
  const hudName = F.def.rest ? F.def.name : `第${glitchOn('blank') ? '　'.repeat(String(F.def.num).length) : F.def.num}層　${F.def.name}`;   // 50層から：ときどき数字が空白（design8 3章）
  ctx.fillText(hudName, left, top + 6);
  ctx.shadowBlur = 0;
  // 釣鐘の印（20層を越えた）：層の表示の横に小さな釣鐘。金に塗り、ほのかな光を添える（design8 1-5。art10）
  if (run.bellMark) {
    const mx = left + ctx.measureText(hudName).width + 14;
    ctx.shadowColor = rgba(FCOL.RELIC, 0.8); ctx.shadowBlur = 6;
    hudBellIcon(mx, top + 6, 13, true, 0.95);
    ctx.shadowBlur = 0;
  }
  const bw = Math.min(180, W * 0.36), by = top + 24;
  const r = Math.max(0, F.breath / F.breathMax);
  // 息：細い光の糸。端に小さな泡の粒。少ないときは橙でゆっくり明滅
  const lowB = r < BREATH_LOW;
  const bc = lowB ? C.BREATH_LOW : C.BREATH, ba = lowB ? 0.65 + 0.35 * Math.sin(now * 3) : 1;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(left, by + 3); ctx.lineTo(left + bw, by + 3);
  ctx.strokeStyle = F.def.band === 'asase' ? 'rgba(159,231,255,0.1)' : rgba(hex(bandWall(F.def)), 0.12); ctx.lineWidth = 3; ctx.stroke();
  if (r > 0.005) {
    ctx.beginPath(); ctx.moveTo(left, by + 3); ctx.lineTo(left + bw * r, by + 3);
    ctx.shadowColor = rgba(bc, 1); ctx.shadowBlur = 6;
    ctx.strokeStyle = rgba(bc, 0.9 * ba); ctx.lineWidth = 3; ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(left + bw * r + 5, by + 3 + Math.sin(now * 2) * 1.2, 2, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(bc, 0.6 * ba); ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.font = `400 11px ${FONT_GOTHIC}`; ctx.fillStyle = COL.TEXT_DIM; ctx.fillText('息', left + bw + 14, by + 3);
  // 恵み（1つ以上持っているとき。息の下に、弱い文字の色で小さく。DESIGN 4-4）
  if (run.boons.length) { ctx.font = `400 11px ${FONT_GOTHIC}`; ctx.fillStyle = COL.TEXT_DIM; ctx.fillText(`${FEAT_TEXT.hudBoons}　${FX.boonNames(run.boons).join('・')}`, left, by + 20); }
  const right = W - 16 - SAFE.r;
  // 灯籠：縦長の六角形の中で、灯がほのかに揺らぐ
  const NL = Math.max(LANTERNS, run.lanterns);   // 恵み「灯の継ぎ」で最大5つ
  for (let k = 0; k < NL; k++) {
    const x = right - 8 - (NL - 1 - k) * 22, y = top + 6;
    ctx.beginPath();
    for (let j = 0; j < 6; j++) { const a = Math.PI / 6 + j * Math.PI / 3; const xx = x + Math.cos(a) * 6.5, yy = y + Math.sin(a) * 9; j ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
    ctx.closePath();
    if (k < run.lanterns) {
      // 灯喰いが近い間、最後の灯籠の火がゆっくり暗くなる（点滅ではない。輪郭は残すので数は読める。design8 2-3）
      const fl = (0.85 + 0.1 * Math.sin(now * 3.1 + k * 2) + 0.05 * Math.sin(now * 7.7 + k)) * (k === run.lanterns - 1 && F.deep ? 1 - 0.8 * F.deep.coldT : 1);
      const lg = ctx.createRadialGradient(x, y + 1, 0, x, y + 1, 9);
      lg.addColorStop(0, rgba(C.LANTERN, 0.35 * fl)); lg.addColorStop(1, rgba(C.LANTERN, 0));
      ctx.fillStyle = lg; ctx.fill();
      ctx.strokeStyle = rgba(C.LANTERN, 0.85); ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = rgba(C.LANTERN, fl);
      ctx.beginPath(); ctx.ellipse(x, y + 0.5, 2.2 * fl, 3.2 * fl, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,240,210,${0.8 * fl})`; ctx.beginPath(); ctx.arc(x, y + 1, 1, 0, Math.PI * 2); ctx.fill();
    } else { ctx.strokeStyle = COL.LANTERN_OFF; ctx.lineWidth = 1.2; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]); }
  }
  ctx.textAlign = 'right'; ctx.font = `400 12px ${FONT_GOTHIC}`; ctx.fillStyle = COL.TEXT;
  const sy = top + 32;
  // 鳴り貝：ホタテ形の記号を3つ（拾った分を金色に。DESIGN 4-4）。泣き貝を持っている間は、その1つを月色の巻き貝に。鳴く0.6秒前から震える
  const warn = FX.weepWarn(F, F.hush);
  for (let k = 0; k < (F.rest || F.bell ? 0 : 3); k++) {   // 凪の間・大鐘の間には鳴り貝が無いので出さない
    const isWeep = F.weep && k === F.weepSlot;
    const jx = isWeep ? Math.sin(now * 53) * 1.6 * warn : 0;
    const x = right - 8 - (2 - k) * 20 + jx;
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    if (isWeep) {
      // 泣き貝を持っている間：その1つを月色の巻き貝の記号にして、口から涙（art9。形で見分ける）
      conchPath(x, sy, 6.6); ctx.fillStyle = rgba(FCOL.WEEP, 0.85); ctx.fill();
      conchDetail(x, sy, 6.6); ctx.strokeStyle = 'rgba(5,7,15,0.55)'; ctx.lineWidth = 1; ctx.stroke();
      const q = conchPt(x, sy, 6.6, 0.24, 0.7);
      tearPath(q[0] + 1, q[1] + 4, 2.2); ctx.fillStyle = rgba(FCOL.WEEP, 0.75 + 0.25 * warn); ctx.fill();
    } else {
      shellPath(x, sy, 6.2);
      if (k < F.got) { ctx.fillStyle = COL.SHELL; ctx.fill(); } else { ctx.strokeStyle = 'rgba(255,209,102,0.45)'; ctx.stroke(); }
    }
    ctx.lineJoin = 'miter';
  }
  ctx.fillStyle = COL.TEXT;
  if (F.bell) {
    // 大鐘の間：貝の欄は「大鐘」の記号1つ（鳴らしたら金色に。design8 1-1）
    hudBellIcon(right - 8, sy, 13, F.bell.rung);   // art10：まだ＝輪郭だけ、鳴らした＝金に塗る
    ctx.fillStyle = COL.TEXT; ctx.fillText('大鐘', right - 24, sy);
  } else if (!F.rest) ctx.fillText('鳴り貝', right - 60, sy);
  let ry = sy + 24;
  if (F.idx >= 1) { ctx.fillText(`${glitchOn('char') ? '鳴り右' : '鳴り石'}　×${run.stones}`, right, ry); ry += 24; }   // 写し身から：ごくまれに一文字違う（3章）
  // 余韻の目盛り（文字なし）：輪が上から満ちていく（design8 2-1。art11 で釣鐘から輪に）
  if (F.yoin) {
    // art11（千早 L-3）：釣鐘の形は大鐘と釣鐘の印だけに使うので、目盛りは時計のように上から満ちていく輪に。
    // 余韻が来た直後の2秒（鈴が聞かれない間）は、輪全体がやわらかく明るい（点滅しない）
    const Y = F.yoin, f = Math.max(0, Math.min(1, 1 - (Y.next - now) / Y.every)), bx = right - 9, R = 8;
    const mask = Math.max(0, 1 - (now - Y.at) / YOIN_MASK);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(bx, ry, R, 0, Math.PI * 2); ctx.strokeStyle = rgba(FCOL.RELIC, 0.22 + 0.5 * mask); ctx.lineWidth = 2; ctx.stroke();
    if (f > 0.01) { ctx.beginPath(); ctx.arc(bx, ry, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.strokeStyle = rgba(FCOL.RELIC, 0.85); ctx.lineWidth = 3; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(bx, ry, 2 + 1.5 * mask, 0, Math.PI * 2); ctx.fillStyle = rgba(FCOL.RELIC, 0.35 + 0.5 * mask); ctx.fill();
    ctx.lineCap = 'butt';
    ry += 24;
  }
  // 遺り鈴（持っている間。その階層の底門を抜けるまで。丸い鈴の記号を1つ＝釣鐘の印と見分ける。art10）
  if (F.relic && F.relic.got) {
    hudSuzuIcon(right - 6, ry, 12);
    ctx.fillStyle = COL.TEXT; ctx.fillText(FEAT_TEXT.resRelic, right - 18, ry);
    ry += 24;
  }
  // 異変の名前：右上に小さく「異変　眠り」（DESIGN 7-7。告知が消えたあとも出し続ける。千早 M-1）
  const an = anomInfo(F.anomaly);
  if (an) {
    ctx.font = `400 12px ${FONT_MINCHO}`;
    ctx.fillStyle = rgba(mix(hex(bandWall(F.def)), [255, 255, 255], 0.45), 0.85);
    ctx.fillText(`異変　${an.name}`, right, ry);
  }
  ctx.textBaseline = 'alphabetic';
}

function drawTouch() {
  const b = bellButton();
  const t = F.charging ? Math.min(1, F.chargeT / PING_CHARGE_MAX) : 0;
  ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
  const bwc = F.def.band === "asase" ? [127, 232, 255] : hex(bandWall(F.def));   // 鈴のボタンも層帯の色（art4）
  const muted = now < F.muteUntil;   // 声を喰われている間は中抜き（輪だけ。DESIGN 7-5）
  if (!muted) { ctx.fillStyle = rgba(bwc, 0.06 + 0.15 * t); ctx.fill(); }
  ctx.strokeStyle = rgba(bwc, muted ? 0.3 : 0.6); ctx.lineWidth = 1; if (muted) ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
  // art11（千早 M-1）：スマホでは指で自分の輪が隠れるので、鈴ボタンの輪も「打てる」で金色・太く
  if (t > 0) { const rdy = bellReady(); ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t); ctx.strokeStyle = rdy ? rgba(FCOL.RELIC, 0.95) : rgba(chargeRingCol(t), 0.9); ctx.lineWidth = rdy ? 4.5 : 3; ctx.stroke(); }
  // 声を喰われている間：残り時間の弧（時計回りに減る）。千早 M-3
  if (muted) {
    const left = Math.max(0, (F.muteUntil - now) / UTSURO.UTSURO_VOICE_LOSS);
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
    ctx.strokeStyle = 'rgba(200,184,216,0.7)'; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.fillStyle = muted ? 'rgba(216,230,245,0.3)' : COL.TEXT;   // 「鈴」の文字も薄く
  ctx.font = `600 ${Math.round(b.r * 0.42)}px ${FONT_MINCHO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('鈴', b.x, b.y + b.r * 0.08); ctx.textBaseline = 'alphabetic';
  // コダマの鈴の記号（丸い鈴。遺り鈴と同じ形。art10）を文字の上に小さく
  suzuPath(b.x, b.y - b.r * 0.5, b.r * 0.2); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; if (muted) ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]);
  if (stick.id !== null) {
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 60, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(216,230,245,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 60 * STICK_HUSH_THRESHOLD, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(216,230,245,0.1)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(stick.ox + stick.vx * 60, stick.oy + stick.vy * 60, 20, 0, Math.PI * 2); ctx.fillStyle = 'rgba(216,230,245,0.28)'; ctx.fill();
  }
}

function drawDebug() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.font = '11px monospace'; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,170,0.85)';
  const q = F.cave.quality;
  const lines = [
    `DEBUG  seed ${run.seed}  floor ${F.idx + 1}  fps ${dbg.fps}`,
    `try ${F.cave.attempts}${F.cave.fallback ? '(fallback)' : ''} gate ${q.gateDist} water ${q.waterRatio} dead ${q.deadEnds} | breath ${F.breath.toFixed(1)} loud ${F.loudSum.toFixed(2)} chased ${F.chased} inv ${dbg.inv}`,
    ...F.mimis.map((m, i) => `mimi${i} ${STATE_LABEL[m.state]} (${m.x.toFixed(1)},${m.y.toFixed(1)})`),
    `cracks ${F.cracks.map(c => (c.broken ? 'x' : 'o') + c.gain).join(' ')}  relic ${F.relic ? (F.relic.got ? 'got' : F.relic.kind) : '-'}  weep ${F.weep ? F.weep.left.toFixed(1) : '-'}  boons ${run.boons.join(',') || '-'}`,
    `utsuro ${F.utsuros.map(u => (u.seeking ? 'seek' : 'drift') + '(' + u.x.toFixed(0) + ',' + u.y.toFixed(0) + ')').join(' ') || '-'}  anom ${F.anomaly || '-'}${F.slumber ? (F.slumber.awake ? ' awake' : ' asleep') : ''}${F.rest ? '  REST' : ''}`,
    'V:全体表示 I:無敵 B:息 K:貝へ G:門へ N:次の層 R:遺り鈴へ C:割れ壁へ U:ウツロへ　凪の間 H:浮上の口へ J:灯籠へ',
  ];
  lines.forEach((l, i) => ctx.fillText(l, 10, H - (isTouch ? 130 : 12) - (lines.length - 1 - i) * 14));
}

function drawTitleBg() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const t = performance.now() / 1000;
  // 下へいくほど深い水の色
  const dg = ctx.createLinearGradient(0, 0, 0, H);
  dg.addColorStop(0, 'rgba(7,26,31,0)'); dg.addColorStop(1, 'rgba(7,26,31,0.9)');
  ctx.fillStyle = dg; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  // 画面の下のほうに、小さなコダマがひとつ。そこから鈴の波紋が広がり、見えない壁に当たった所だけ切れ切れに光る
  const kx = W / 2 + Math.sin(t * 0.37) * W * 0.06, ky = H - 22 + Math.sin(t * 0.53) * 4;
  const R = Math.max(W, H) * 0.75;
  for (let k = 0; k < 4; k++) {
    const u = t * 0.12 + k / 4, ph = u % 1, cyc = Math.floor(u);
    const rr = ph * R, a = 0.28 * (1 - ph) * Math.min(1, ph * 6);
    const n = 48;
    ctx.lineWidth = 1.2;
    for (let i = 0; i < n; i++) {
      const h = nh(i + k * 101, cyc);
      if (h < 0.45) continue;
      const a0 = i / n * Math.PI * 2, a1 = a0 + Math.PI * 2 / n * 0.9;
      ctx.beginPath(); ctx.arc(kx, ky, rr * (1 + 0.02 * Math.sin(i * 1.7 + t)), a0, a1);
      ctx.strokeStyle = h > 0.85 ? `rgba(138,92,214,${a * 0.8})` : `rgba(127,232,255,${a * h})`; ctx.stroke();
    }
  }
  // 漂う微生物
  for (let k = 0; k < 46; k++) {
    const x = ((k * 97.3 + t * (4 + (k % 5) * 2)) % (W + 40)) - 20;
    const y = H - (((k * 61.7 + t * (6 + (k % 3) * 3)) % (H + 40)) - 20);
    const a = 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(t * 1.3 + k * 2.1));
    ctx.fillStyle = k % 4 ? `rgba(159,245,208,${a})` : `rgba(127,232,255,${a})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  // コダマ（ゲーム中と同じ、まんまるの小さな生き物。ゆっくり漂い、まばたきする）
  const br = 0.5 + 0.5 * Math.sin(t * 2.1), bc = t % 4.1;
  const prevNow = now; now = t;
  kodamaBody(kx, ky, 9, { I: 0.85 + 0.15 * br, look: [Math.cos(t * 0.37) * 0.6, -0.3], sp: 0.15, hush: 0, low: 0, blink: bc < 0.13 ? 1 : 0, px1: 1 });
  now = prevNow;
  ctx.globalCompositeOperation = 'source-over';
}

// ---------- ループ ----------
let last = performance.now(), fpsAcc = 0, fpsN = 0;
function frame(t) {
  const dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
  last = t;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { dbg.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
  try {
    if (mode === 'play') { now += dt; update(dt); }
    draw();
  } catch (e) {
    console.error(e);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 確認用（柏木の smoke.html などから）。?debug か localhost / 127.0.0.1 のときだけ出す（本番では出さない。千早 M-4）
// 状態に触れる口（run・F・step など）を使ったら、その潜行は run.tainted（要約の debug:true）にする
const DEV_HOST = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const TAINT_KEYS = new Set(['run', 'F', 'dbg', 'start', 'ping', 'debugKey', 'step', 'key']);
if (DEBUG || DEV_HOST) window.__kodama = new Proxy({
  FLOORS, BANDS, floorDef, DIFFICULTY, get run() { return run; }, get F() { return F; }, get mode() { return mode; }, dbg,
  start: () => beginRun(), startRun, get lastSummary() { return lastSummary; },
  // 同じ seed で層 n（1から）の洞窟・異変を作る（seed から同じ洞窟が再現できるかの確かめ用。run は触らない）
  floorSig: (seed, n, lastAnomaly = null) => {
    const sd = (seed + (n - 1) * 1013) >>> 0, base = makeFloorDef(n, FLOORS, seed);
    const anomaly = AN.pickAnomaly(n, base.band, sd, lastAnomaly), def = anomDefaults(AN.applyAnomaly(base, anomaly));
    if (def.stoneGift) def.stonePickups = (def.stonePickups || 0) + def.stoneGift;
    const cave = generateCave(sd, def);
    let h = 0x811c9dc5; for (let i = 0; i < cave.grid.length; i++) { h ^= cave.grid[i]; h = Math.imul(h, 0x01000193); }
    return { n, name: def.name, place: def.place || '', anomaly: def.anomaly || null, w: cave.w, h: cave.h, grid: (h >>> 0).toString(16),
      start: [cave.start.x, cave.start.y], gate: [cave.gate.x, cave.gate.y], shells: cave.shells.length, creatures: cave.creatures.map(c => [c.x, c.y]) };
  },
  ping: (s = 0.5) => F && doPing(F.p.x, F.p.y, s, 'player'), debugKey: c => F && debugKey(c),
  // 裏のタブでは requestAnimationFrame が止まるので、確認用に時間を進める（sec 秒ぶん、1/60 刻み）
  step: (sec = 1, input = {}) => {
    const n = Math.round(sec * 60);
    for (const k of input.keys || []) keys.add(k);
    for (let i = 0; i < n && mode === 'play'; i++) { now += 1 / 60; update(1 / 60); }
    for (const k of input.keys || []) keys.delete(k);
    draw();
    return mode;
  },
  key: (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code })),
}, { get(t, p) { if (run && TAINT_KEYS.has(p)) run.tainted = true; return Reflect.get(t, p); } });
