// features.js — 推薦セット「割れ壁＋泣き貝＋恵み（簡易版）」の中身（堅田担当）
// main.js から呼ぶ関数の形にしてある。描画と音の呼び出しは main.js 側（音は snd.x?.() なので無くても動く）
// 数値は TUNING.md 12〜14章、言葉は DESIGN.md 4-4・4-10 のまま
import { WATER, MOSS } from './cave.js';

// ---------- 数値（TUNING.md 12〜14章） ----------
export const FEAT = {
  // 第3便（design8）の恵み：鐘の欠片（余韻の間隔 −6秒）・影送り（似姿の遅れ +8秒）・帰り道の灯（浮上で灯籠を1つ多く数える）
  BOON_YOIN_MINUS: 6, BOON_SHADOW_DELAY: 8, BOON_HOME_LANTERN: 1,
  // 12. 割れ壁
  CRACK_BREAK_STRENGTH: 0.75,     // コダマの鈴だけ。これ以上で、割れ壁に接する水のセルがBFSで radius 以内なら崩れる
  CRACK_BREAK_DELAY_EXTRA: 0.15,  // 波が届いてから崩れるまでの一呼吸（秒）
  CRACK_COLLAPSE_STRENGTH: 0.6,   // 崩れる音の強さ（光線もこの強さ）
  CRACK_DEBRIS_TIME: 1.2,         // かけらが沈んで消えるまで（秒）
  CRACK_SHAKE_PX: 1.5,            // カメラの揺れ
  CRACK_SHAKE_TIME: 0.3,
  // 13. 泣き貝
  WEEP_INTERVAL: 5.0,
  WEEP_JITTER: 0.5,
  WEEP_FIRST_DELAY: 2.0,
  WEEP_STRENGTH: 0.25,
  WEEP_RAY_BRIGHT: 0.6,
  WEEP_WARN_TIME: 0.6,
  WEEP_HUSH_BREATH_MULT: 2.0,
  // 14. 遺り鈴と恵み
  RELIC_PICKUP_R: 0.8,
  RELIC_REVEAL_TIME: 3.0,
  RELIC_SCORE: 200,
  BOON_CHOICES: 2,
  BOON_ECHO_LIFE_MULT: 1.3,
  BOON_REFLECT_MAX: 2,
  BOON_SWIM_NOISE_MULT: 0.5,
  BOON_BREATH_MULT: 1.2,
  BOON_STONE_GIFT: 2,
  BOON_STONE_MAX_ADD: 2,
  BOON_SHELL_EAR_MULT: 1.5,
  HINT_TIME: 5.0,                 // 初めて見たときのヒントの長さ（DESIGN 4-10）
  // 15-3 響き水晶
  CRYSTAL_DELAY: 0.6, CRYSTAL_STRENGTH: 0.5, CRYSTAL_CHAIN_MAX: 2, CRYSTAL_COOLDOWN: 4.0, CRYSTAL_REVEAL_TIME: 2.0,
  // 15-5 恵みの追加
  BOON_STACK_MAX: 2,
  BOON_STONE_MEMORY_MULT: 1.6, BOON_STONE_LOST_MULT: 1.5,   // 響く石（15-5 決め直し）
  BOON_CRYSTAL_RADIUS_MULT: 1.3, BOON_CRYSTAL_HEAR_MULT: 0.7,
  BOON_LANTERN_ADD: 1, BOON_LANTERN_MAX: 5,
  BOON_PING_RADIUS_MULT: 1.25,
  BOON_CREATURE_REVEAL_MULT: 2.0,
  BOON_UTSURO_EAT_MULT: 0.5, BOON_UTSURO_SPEED_MULT: 0.8,
  BOON_SCORE_MULT_ADD: 0.25, BOON_GREED_BREATH_MULT: 0.85,
  BOON_FILLER_SCORE: 150,
};
// 色（DESIGN 2-1）。CRYSTAL は DESIGN 7-4 の #c58cff（白石、art4）
export const FEAT_COL = { CRACK: '#e6d3a8', WEEP: '#bcd4ff', RELIC: '#c9a46a', CRYSTAL: '#c58cff' };

// ---------- 言葉（DESIGN 4-10） ----------
export const FEAT_TEXT = {
  hintCrack: 'ひびの入った岩。強く鳴らせば、崩れる。',
  hintWeep: '泣き貝。拾えば、鳴き止まない。',
  hintRelic: '遺り鈴。持ち帰れば、恵みを一つ。',
  hintCrystal: '響き水晶。音を受けて、少し遅れて歌う。',   // 仮（DESIGN 7-4 待ち）
  hintWeepGot: 'Shift で包めば、鳴き止む。息は早く減る。',
  hintWeepGotTouch: 'ゆっくり泳げば、鳴き止む。息は早く減る。',
  gotWeep: '泣き貝を拾った。鳴き止まない。',
  gotRelic: '遺り鈴を拾った',
  boonHead: '恵みを一つ',
  boonLine: '遺り鈴が、昔の誰かの声で鳴った。',
  boonNote: 'この潜行のあいだ、ずっと続く。',
  boonHow: 'クリック、または 1／2',
  boonHowTouch: '札をタップ',
  hudBoons: '恵み',
  resRelic: '遺り鈴',
  resBoons: '恵み',
};

// ---------- 恵み6種（id と数値は TUNING 14-3、名前と札の一行は DESIGN 4-10） ----------
// 15-5：tier＝段（1★ 浅瀬帯から／2★★ 4層から／3★★★ 7層から）、stack＝重ねがけ（2回まで）。
// 札の一行（desc）は DESIGN 7-6 が出るまで堅田の仮。ready:false はまだ出さない（下の注を参照）
export const BOONS = [
  { id: 'echo', name: '長き残響', desc: '壁の光が、長く残る。', tier: 1, stack: true },
  { id: 'reflect', name: '二度の木霊', desc: '音が、もう一度はね返る。', tier: 1 },
  { id: 'fin', name: '静かな鰭', desc: '水を掻く音が、小さくなる。', tier: 1, stack: true },
  { id: 'lung', name: '深い肺', desc: '息が、長く続く。', tier: 1, stack: true },
  { id: 'stones', name: '石の袋', desc: '鳴り石を二つ。もっと持てる。', tier: 1, stack: true },
  { id: 'ear', name: '貝の耳', desc: '鳴り貝が、遠くから答える。', tier: 1 },
  // 響く石（15-5 決め直し）：石の音で追ったミミナリだけ、記憶時間 ×1.6・石の辺りをうろつく時間 ×1.5
  { id: 'stoneglow', name: '響く石', desc: '鳴り石の音が、長く耳に残る。', tier: 1 },
  { id: 'crystalheart', name: '水晶の芯', desc: '水晶の歌は遠くまで照らし、耳には届きにくい。', tier: 2 },
  { id: 'lantern', name: '灯の継ぎ', desc: '灯籠に、火を一つ。', tier: 2, stack: true },
  { id: 'bigbell', name: '大きな鈴', desc: '鈴の音が遠くまで届く。聞く耳にも。', tier: 2 },
  { id: 'clearear', name: '澄んだ耳', desc: '耳の姿が長く見える。けれど、気づかれる前ぶれは見えない。', tier: 2 },
  { id: 'shadowstitch', name: '影縫い', desc: '光を喰うものが、鈍くなる。', tier: 3 },   // ウツロ（第2便）が入ったので選択肢に出す（7層から）
  { id: 'greed', name: '欲の鈴', desc: 'これから抜ける層の点が増える。息は短くなる。', tier: 3 },
  // 第3便（design8 2章）：その段の層でだけ札に出る（minDepth〜maxDepth＝これから入る層）。札の一行は星野 design10
  { id: 'bellshard', name: '鐘の欠片', desc: '余韻が、早く来る。', tier: 3, minDepth: 21, maxDepth: 39 },
  { id: 'shadowsend', name: '影送り', desc: '後ろのものが、遅れてくる。', tier: 2, minDepth: 30 },
  { id: 'homelight', name: '帰り道の灯', desc: '帰り道を、灯が待っている。', tier: 2, minDepth: 40 },
];
// 埋め草：出せる恵みが足りないときだけ（何度でも）
export const FILLER_BOON = { id: 'breath_gift', name: '息の泡', desc: '息を満たす。少しだけ点も。', tier: 0, filler: true };
export const boonById = id => id === FILLER_BOON.id ? FILLER_BOON : BOONS.find(b => b.id === id);
// 名前の一覧（重ねがけは「長き残響×2」）。埋め草は持ち物に入らない
export const boonNames = boons => {
  const cnt = {};
  for (const id of boons) cnt[id] = (cnt[id] || 0) + 1;
  return Object.entries(cnt).map(([id, n]) => (boonById(id) || { name: id }).name + (n > 1 ? `×${n}` : ''));
};
export const boonCount = (boons, id) => boons.reduce((n, b) => n + (b === id ? 1 : 0), 0);

// 持っている恵みから、かける倍率をまとめる（buildFloor で難易度の倍率の後にかける）。重ねがけは効果が2回かかる
export function boonMods(boons = []) {
  const n = id => boonCount(boons, id), has = id => n(id) > 0;
  return {
    echoLife: FEAT.BOON_ECHO_LIFE_MULT ** n('echo'),
    reflections: has('reflect') ? FEAT.BOON_REFLECT_MAX : 1,
    swimNoise: FEAT.BOON_SWIM_NOISE_MULT ** n('fin'),
    breath: FEAT.BOON_BREATH_MULT ** n('lung') * (has('greed') ? FEAT.BOON_GREED_BREATH_MULT : 1),
    stoneMaxAdd: FEAT.BOON_STONE_MAX_ADD * n('stones'),
    shellEar: has('ear') ? FEAT.BOON_SHELL_EAR_MULT : 1,
    stoneMemory: has('stoneglow') ? FEAT.BOON_STONE_MEMORY_MULT : 1,
    stoneLost: has('stoneglow') ? FEAT.BOON_STONE_LOST_MULT : 1,
    crystalRadius: has('crystalheart') ? FEAT.BOON_CRYSTAL_RADIUS_MULT : 1,
    crystalHear: has('crystalheart') ? FEAT.BOON_CRYSTAL_HEAR_MULT : 1,
    pingRadius: has('bigbell') ? FEAT.BOON_PING_RADIUS_MULT : 1,
    revealMult: has('clearear') ? FEAT.BOON_CREATURE_REVEAL_MULT : 1,
    noWarn: has('clearear'),   // 溜め中の予告印と予告円を出さない（描画側で見る）
    utsuroEat: has('shadowstitch') ? FEAT.BOON_UTSURO_EAT_MULT : 1,
    utsuroSpeed: has('shadowstitch') ? FEAT.BOON_UTSURO_SPEED_MULT : 1,
    scoreMult: 1 + (has('greed') ? FEAT.BOON_SCORE_MULT_ADD : 0),
    yoinMinus: has('bellshard') ? FEAT.BOON_YOIN_MINUS : 0,
    shadowDelay: has('shadowsend') ? FEAT.BOON_SHADOW_DELAY : 0,
    homeLantern: has('homelight') ? FEAT.BOON_HOME_LANTERN : 0,
  };
}

// 選べる恵み：解禁された段（depth＝これから入る層。4層から★★、7層から★★★）、重ね可は2回まで、それ以外は1回
export function boonPool(owned, depth) {
  const maxTier = depth >= 7 ? 3 : depth >= 4 ? 2 : 1;
  return BOONS.filter(b => b.ready !== false && b.tier <= maxTier && !(b.minDepth && depth < b.minDepth) && !(b.maxDepth && depth > b.maxDepth)
    && boonCount(owned, b.id) < (b.stack ? FEAT.BOON_STACK_MAX : 1));
}
// count 個（既定 BOON_CHOICES）。足りない枠は埋め草（rng は 0〜1 を返す関数。seed から作ったもの）
export function pickBoonChoices(owned, rng, depth = 1, count = FEAT.BOON_CHOICES) {
  const pool = boonPool(owned, depth);
  const out = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  if (out.length < count) out.push(FILLER_BOON);
  return out;
}

// ---------- 階層の始まり：仕掛けの状態を F に足す ----------
// F.shells は main.js で作ったもの（cave.shells と同じ並び）
export function initFloorFeatures(F, cave) {
  F.cracks = (cave.cracks || []).map((c, k) => ({ ...c, k, broken: false, brokenAt: -1e9, pending: false, seen: false }));
  F.relic = cave.relic ? { ...cave.relic, got: false, revealAt: -1e9, flashAt: -1e9, seen: false } : null;
  F.weep = null;           // 泣き貝を持っている間 { left: 次に鳴くまでの秒, cries }
  F.debris = [];           // 崩れたかけら（見た目だけ）
  F.shakeAt = -1e9;
  if (cave.weepShell >= 0 && F.shells[cave.weepShell]) F.shells[cave.weepShell].weeping = true;
}

// ---------- 割れ壁 ----------
// 割れ壁の番号（0〜）。割れ壁でなければ -1。描画で岩のセルごとに使う
export function crackAt(cave, i) { return cave.crackMask ? cave.crackMask[i] - 1 : -1; }

// 鈴を鳴らしたとき（doPing の中で、hearField の結果を使って）呼ぶ。
// 崩れる割れ壁と、崩れる時刻までの遅れ（秒）を返す。鳴り石・崩れる音・泣き貝・自動の鈴では崩れない
export function cracksReached(F, hf, hr, str, source, waveSpeed) {
  if (source !== 'player' || str < FEAT.CRACK_BREAK_STRENGTH) return [];
  const { w, grid } = F.cave;
  const out = [];
  for (const c of F.cracks) {
    if (c.broken || c.pending) continue;
    let best = Infinity;
    for (const i of c.cells) for (const j of [i - 1, i + 1, i - w, i + w]) {
      if (grid[j] !== WATER && grid[j] !== MOSS) continue;
      if (hf[j] < best) best = hf[j];
    }
    if (best <= hr) { c.pending = true; out.push({ crack: c, delay: best / waveSpeed + FEAT.CRACK_BREAK_DELAY_EXTRA }); }
  }
  return out;
}

// 崩す：グリッドを水に書き換える。この後で main.js が崩れる音（doPing 'crack'）を中心から出し、
// ミミナリの距離場を作り直す（refreshMimiFields）
export function breakCrack(F, c, now, rng = Math.random) {
  const { grid, crackMask, w } = F.cave;
  for (const i of c.cells) { grid[i] = WATER; if (crackMask) crackMask[i] = 0; }
  c.broken = true; c.pending = false; c.brokenAt = now;
  F.shakeAt = now;
  for (const i of c.cells) for (let k = 0; k < 6; k++) {
    F.debris.push({ x: i % w + 0.15 + rng() * 0.7, y: ((i / w) | 0) + 0.15 + rng() * 0.7, vx: (rng() - 0.5) * 2.4, vy: (rng() - 0.5) * 1.6 - 0.3,
      r: 0.07 + rng() * 0.13, rot: rng() * 6.28, vr: (rng() - 0.5) * 6, t0: now });
  }
  return { x: c.x, y: c.y };
}

// 崩れた後：ミミナリの道しるべ（距離場）を今のグリッドで作り直す
export function refreshMimiFields(mimis) {
  for (const m of mimis) if (m.target) m.setTarget(m.target.x, m.target.y);
}

// かけらを動かす（見た目だけ。水の中をゆっくり沈む）。毎フレーム
export function updateDebris(F, dt, now) {
  if (!F.debris || !F.debris.length) return;
  for (const d of F.debris) {
    d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 1.4 * dt;
    d.vx *= Math.exp(-2.2 * dt); d.vy *= Math.exp(-1.0 * dt); d.rot += d.vr * dt;
  }
  F.debris = F.debris.filter(d => now - d.t0 < FEAT.CRACK_DEBRIS_TIME);
}

// 揺れ（px）。描画でカメラに足す
export function shakeOffset(F, now) {
  const t = now - (F.shakeAt ?? -1e9);
  if (t < 0 || t > FEAT.CRACK_SHAKE_TIME) return [0, 0];
  const a = FEAT.CRACK_SHAKE_PX * (1 - t / FEAT.CRACK_SHAKE_TIME);
  return [Math.sin(t * 90) * a, Math.cos(t * 77) * a];
}

// ---------- 泣き貝 ----------
export function weepPickup(F) { F.weep = { left: FEAT.WEEP_FIRST_DELAY, cries: 0 }; }
// 灯籠を失って再開：持ったまま、タイマーは最初から
export function weepRespawn(F) { if (F.weep) F.weep.left = FEAT.WEEP_FIRST_DELAY; }

// 毎フレーム。戻り値：null（何もしない）／'cry'（外へ鳴く）／'muffled'（苔の上で鳴く。外へ漏れない）
// hush 中はタイマーが止まる（離した瞬間に鳴ることはない：残りから再開）
export function updateWeep(F, dt, { hush, inMoss, rng = Math.random }) {
  const wp = F.weep;
  if (!wp || hush) return null;
  wp.left -= dt;
  if (wp.left > 0) return null;
  wp.left = FEAT.WEEP_INTERVAL + (rng() * 2 - 1) * FEAT.WEEP_JITTER;
  wp.cries++;
  return inMoss ? 'muffled' : 'cry';
}
// 鳴く前の予兆 0〜1（HUD の記号とコダマの光を震わせる）
export function weepWarn(F, hush) {
  if (!F.weep || hush) return 0;
  return Math.max(0, Math.min(1, 1 - F.weep.left / FEAT.WEEP_WARN_TIME));
}
// 息の減りの倍率（泣き貝を持ったまま息を潜めている間だけ）
export function weepBreathMult(F, hush) { return F.weep && hush ? FEAT.WEEP_HUSH_BREATH_MULT : 1; }

// ---------- 遺り鈴 ----------
// 拾ったら true（ミミナリには聞かれない）
export function relicPickup(F, p) {
  const r = F.relic;
  if (!r || r.got || Math.hypot(r.x - p.x, r.y - p.y) >= FEAT.RELIC_PICKUP_R) return false;
  r.got = true;
  return true;
}

// ---------- 恵みの選択画面（index.html の #boon） ----------
// choices: BOONS の要素2つ。onPick(id, index) は選んだあとに1回だけ呼ぶ。選ばずに閉じることはできない
// sfx(kind, i): 'show' / 'move' / 'pick'
let boonKeyHandler = null;
const CLICK_GUARD_MS = 450;
export function openBoonChoice(choices, onPick, sfx = () => { }) {
  const el = document.getElementById('boon');
  const box = document.getElementById('boonOpts');
  if (!el || !box || !choices.length) { onPick(choices[0] ? choices[0].id : null, 0); return; }
  let done = false, sel = 0;
  const openedAt = performance.now();   // 出てから CLICK_GUARD_MS は人の click を無視（出た瞬間のタップで決まらないように。千早 M-4。プログラムの click は通す）
  box.innerHTML = '';
  const btns = choices.map((b, k) => {
    const bt = document.createElement('button');
    bt.className = 'boonopt';
    bt.innerHTML = '<span class="bkey"></span><span class="bname"></span><span class="bdesc"></span>';
    bt.querySelector('.bkey').textContent = String(k + 1);
    bt.querySelector('.bname').textContent = b.name;
    bt.querySelector('.bdesc').textContent = b.desc;
    bt.onclick = e => { e.stopPropagation(); if (e.isTrusted && performance.now() - openedAt < CLICK_GUARD_MS) return; choose(k); };
    bt.onpointerenter = () => mark(k);
    box.appendChild(bt);
    return bt;
  });
  const mark = k => { sel = k; btns.forEach((b, j) => b.classList.toggle('sel', j === k)); };
  const choose = k => {
    if (done) return;
    done = true;
    window.removeEventListener('keydown', boonKeyHandler, true);
    boonKeyHandler = null;
    btns[k].classList.add('chosen');
    sfx('pick', k);
    setTimeout(() => { el.classList.remove('show'); onPick(choices[k].id, k); }, 320);
  };
  if (boonKeyHandler) window.removeEventListener('keydown', boonKeyHandler, true);
  boonKeyHandler = e => {
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];   // 3 は凪の間（3択）
    if (n !== undefined && n < btns.length) { stop(); choose(n); return; }
    if (['ArrowLeft', 'ArrowUp', 'KeyA', 'KeyW'].includes(e.code)) { stop(); mark((sel + btns.length - 1) % btns.length); sfx('move'); return; }
    if (['ArrowRight', 'ArrowDown', 'KeyD', 'KeyS'].includes(e.code)) { stop(); mark((sel + 1) % btns.length); sfx('move'); return; }
    if (e.code === 'Enter' || e.code === 'Space') { stop(); if (!e.repeat) choose(sel); return; }
    stop();   // ほかのキー（Esc など）は選択画面の間は飲み込む。選ばずには閉じない
  };
  window.addEventListener('keydown', boonKeyHandler, true);
  mark(0);
  el.classList.add('show');
  sfx('show');
}
export function boonChoiceOpen() { const el = document.getElementById('boon'); return !!(el && el.classList.contains('show')); }
