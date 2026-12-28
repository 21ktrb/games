// コダマクグリ：音（外部素材なし、Web Audio だけで合成）
// 担当：サウンド 鈴森 奏
//
// 信号の流れ
//   ［効果音の組 vSfx］
//   鈴・効果音・UI → sfx ──────────┐
//   こだま     → echoBus ──────────┤
//   気配・心音   → creatureBus / heartBus ─────────────────┤（BGM の絞りを受けない）
//   不穏な層の手がかり → dreadFx（ささやき・吸い込む気配・追跡の歩み）┤
//   泳ぎ        → swimBus ─────────────────────────────────┤→ vSfx ─┐
//   ［音楽の組 vMus］                                                  │
//   BGM の層   → layerG → music → hushG → duckG ┬→ vMus              │
//                              └→ caveDelay（洞窟の遅れ）→ vMus       │
//   水のざわめき → bedG → hushBed → vMus                              │
//   不穏な層の音楽 → dreadBus（うなり・不協和な弦）→ vMus ─────────────┴→ dry
//   各バス ─(send)→ vSfxS / vMusS → highpass → reverb ──────────────────→ bus → muffle(捕まった時のこもり)
//        → compressor → limiter → vis(タブ裏で絞る) → master → 出力
//   音量（setVolume）：master は master、music は vMus と vMusS、sfx は vSfx と vSfxS にかかる
//
// 公開：export const snd = { init, ping, echoes, charge, shellAnswer, pickup, setLayers, gateOpen,
//        descend, stoneThrow, stoneLand, creature, caught, breath, bubble, hush, swim, clear, gameOver, ui,
//        crackBreak, weep, relic, relicAnswer, boonShow, boonPick, biome, crystal, utsuro, utsuroEat, shellSong,
//        setVolume, getVolume, previewSfx,
//        greatBell, bellResidue, bellResidueEnd, bellHum, yoin, crackedBell, kanemori, nisugata, mimicBell, falseBubble, higui, mirage }
//   第3便（sound6 / design8）：biome の名前に 'bell'（20層）'kaneura'（21〜29）'utsushimi'（30〜39）'kaerazu'（40〜）を追加。
//     大鐘の間：greatBell() 打った瞬間（このあと BGM が消えて心音だけ。次の biome/descend で戻る）／bellResidue(onMoss) 残り音1回
//       ／bellResidueEnd() 残り音の終わり／bellHum(dist01) 遠くの音が鐘に届いた（鳴らずに唸るだけ）
//       大鐘の基音はコダマの鈴のちょうど3オクターブ下。打った瞬間、鈴と鐘が同じ高さで重なる（design9 案1）
//     鐘裏：yoin(far) 余韻の鐘（層の中で鳴るたびに少し低く）／crackedBell(pan, dist01) 割れ鐘／kanemori(d01, moving) 毎フレーム
//       こだまに鐘の倍音が混ざり、振り子の刻みが BGM になる（自動）
//     写し身：nisugata(d01, pan) 毎フレーム（自分の泳ぎを半拍遅れでなぞる）／mimicBell(pan, dist01) 偽の鈴／falseBubble() 徒泡
//       鈴がときどき二度鳴り、旋律に半拍遅れの写しがつく（自動）
//       bubbleLit(pan, delay) 本物の気泡だまりが鈴の光で照らされた（小さな泡2〜3粒。徒泡は鳴らない＝見分け方。QA4）
//     還らず：higui(d01) 毎フレーム／mirage() 水面の幻。BGM は自分の息と、音の抜けた遠い浅瀬帯の旋律（50層〜二音抜け）。
//       60層〜はこだまが少し別の高さ（−45セント）で返る（自動）
//   音量（設定画面用）：setVolume({ master, music, sfx }) 値は 0〜1（スライダーの値そのまま。省いた項目は変えない）。
//     中で v*v の曲線にかけ、なめらかに移す。getVolume() → { master, music, sfx }（渡された 0〜1 の値）。
//     init 前に呼んでも値を覚えておき、init 時に反映する。既定は 1・1・1。保存はしない（設定画面側で行う）。
//     previewSfx()：スライダーを動かしたときの短く弱い鈴（効果音の組を通る。連打は間引く）。


//   層帯（sound4）：descend(floor) は 0 始まりで上限なし。floor から層帯（浅瀬帯/響き堂/深淵/無明）を推定して BGM を替える。
//     biome(name, depth) で層帯を明示できる（descend の前後どちらでもよい）。新しい run の頭では biome('shallows', 0) か descend(0) を呼ぶ

//   init 前（AudioContext が無い）はどれも何もしない。中で例外が起きても外へ投げない。
//   毎フレーム系（charge / creature / swim / breath）は、呼ばれなくなると自動で静まる（鳴りっぱなし防止）。

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const hz = (semi) => 261.63 * Math.pow(2, semi / 12); // 0 = C4

const MASTER_VOL = 0.8;
const MAX_VOICES = 48;     // 鈴系の同時発音の上限（効果音＋BGM）
const MUSIC_VOICES = 30;   // そのうち BGM が使ってよい数（効果音のために空けておく）
const ECHO_PER_CALL = 12;  // こだま：1回の echoes で鳴らす最大数（企画書どおり）
const ECHO_MAX = 24;       // こだま：連打で重なったときの全体の上限
const STEP = 0.5;          // BGM の1歩（秒）。16歩 = 1小節 = 8秒
const LOOKAHEAD = 0.6;     // 何秒先まで予約するか
const PUMP_MS = 100;       // 予約係の間隔

// 階層ごとの調。root = 主音（C4=0 の半音）、scale = 五音音階、shells = 3つの貝の音（主音からの半音。3つで和音）
//   浅瀬：明るい長調の五音 ／ 細道：短調の五音 ／ 苔の間：暗く湿った音階（平調子に近い）
const FLOORS = [
  { root: 2,  scale: [0, 2, 4, 7, 9],  shells: [0, 7, 16], cut: 1500, bed: 460 },
  { root: -1, scale: [0, 3, 5, 7, 10], shells: [0, 7, 15], cut: 1100, bed: 380 },
  { root: -4, scale: [0, 2, 3, 7, 8],  shells: [0, 7, 14], cut: 800,  bed: 300 },
];

// ---------------------------------------------------------------- 層帯（バイオーム）
// floor は main.js と同じ 0 始まり（0〜2 浅瀬帯／3〜5 響き堂／6〜8 深淵／9〜 無明）
// 層帯ごとに変えるもの：調・音階・貝の和音・楽器（arp/mel）・テンポ（step）・残響（verb = [水, 聖堂, 深い闇] の混ぜ具合）
//   arp：pluck（浅瀬）/ bowl（シンギングボウル）/ box（オルゴール）/ none　mel：bell / rub（グラスを擦る）/ scrape（金属を擦る）/ box / none
//   mus：BGM の旋律だけをずらす半音（鈴・貝・効果音はずらさない）／arpP・melP：鳴る確率（まばらさ）
//   drone：ドローン4本の混ぜ具合・明るさ・音程（iv＝主音からの半音）／pad：小節頭の和音（hollow=空5度＋長2度のグラス、cluster=短2度と増4度の低い和音）
//   toll・tollP：無明の遠い鐘の倍音（n 小節ごと・確率）／drip：水滴の間隔（秒）／fb：洞窟の遅れの返り／detune：音程の揺れ（セント）
//   heart：深淵の遠い心音（約40BPM）／unease：不安の種の多さ／dread：敵が近いときの不穏な層の音量（深淵・無明 ×1.2）／voicesLeft：無明の声の数
//   'rest'（凪の間・第2便）：biome('rest') で入る。層に数えないので階層は変えない。オルゴール風、不穏さ 0

const BIOME_NAMES = ['shallows', 'hall', 'abyss', 'void', 'rest', 'bell', 'kaneura', 'utsushimi', 'kaerazu'];
// 第3便（design8）：19＝20層 大鐘の間／20〜28＝鐘裏／29〜38＝写し身／39〜＝還らず（どれも 0 始まりの floor）
const BIOME_START = { shallows: 0, hall: 3, abyss: 6, void: 9, bell: 19, kaneura: 20, utsushimi: 29, kaerazu: 39 };
const biomeOf = (idx) => (idx < 3 ? 'shallows' : idx < 6 ? 'hall' : idx < 9 ? 'abyss' : idx < 19 ? 'void'
  : idx === 19 ? 'bell' : idx < 29 ? 'kaneura' : idx < 39 ? 'utsushimi' : 'kaerazu');
// 響き堂（DESIGN 7-3）：D のドリアン。開いた5度と長2度を重ねた浮いた和音。約52BPM の脈（2歩＝1拍）
const HALL = [
  { root: 2, scale: [0, 2, 3, 7, 9],  shells: [0, 7, 14] },
  { root: 2, scale: [0, 2, 7, 9, 10], shells: [0, 7, 14] },
  { root: 2, scale: [0, 2, 5, 7, 9],  shells: [0, 7, 14] },
];
// 深淵：調を決めない。ドローン 30〜50Hz（主音の2オクターブ下）に増4度と短2度。長調の響きは入れない
const ABYSS = [{ root: -5 }, { root: -7 }, { root: -8 }];

function floorDef(idx, name) {
  idx = clamp(Math.floor(num(idx)), 0, 9999);
  const biome = BIOME_NAMES.includes(name) ? name : biomeOf(idx);
  const k = biome === 'rest' ? 0 : Math.max(0, idx - BIOME_START[biome]);
  const base = { biome, idx, k, mus: 0, detune: 0, step: STEP, arp: 'pluck', mel: 'bell', arpP: 1, melP: 1, verb: [1, 0, 0],
    drone: { cut: 320, mix: [1, 1, 1, 1], iv: [-24, -12, -12, -17] }, pad: 'none', toll: 0, tollP: 1, drip: [3, 9], fb: 0.3, bedLv: 1,
    dripV: 1, unease: 0, heart: 0, dread: 1, voicesLeft: 3,
    count: 0, canonP: 0, bellish: 0, doubleP: 0, breathBgm: 0, farTheme: 0, drop: 0, shift: 0 };   // 第3便の層帯だけが使う値
  if (biome === 'shallows') return { ...base, ...FLOORS[Math.min(k, 2)] };
  if (biome === 'rest') return { ...base, ...FLOORS[0], cut: 1800, bedLv: 0.7, step: 0.6, arp: 'box', mel: 'box', arpP: 0.55, melP: 0.8,
    verb: [1, 0, 0], drone: { cut: 260, mix: [0.6, 0.5, 0.5, 0.6], iv: [-24, -12, -12, -17] }, drip: [4, 9], dread: 0.8 };
  if (biome === 'hall') return { ...base, ...HALL[k % 3], cut: 2600, bed: 720, bedLv: 0.45, step: 0.577, arp: 'bowl', mel: 'rub',
    arpP: 0.55, melP: 0.7, verb: [0.3, 1, 0], drone: { cut: 700, mix: [0.6, 1.6, 1.6, 1.3], iv: [-24, -12, -5, -10] }, pad: 'hollow',
    drip: [2, 5], dripV: 1.2, fb: 0.42 };
  if (biome === 'abyss') return { ...base, ...ABYSS[k % 3], scale: [0, 1, 6, 7, 11], shells: [0, 6, 13], cut: 500, bed: 170, bedLv: 0.9,
    step: 0.75, arp: 'none', mel: 'scrape', arpP: 0, melP: 0.35 + 0.05 * (k % 3), detune: 6, verb: [0.45, 0, 1],
    drone: { cut: 200, mix: [1.6, 0.7, 1.1, 0.9], iv: [-24, -12, -18, -23] }, pad: 'cluster', drip: [7, 15], dripV: 0.6, fb: 0.3,
    unease: 0.2, heart: 1, dread: 1.2 };
  // ---- 第3便（design8 3章）。深いほど「相手の意思」が近づく
  //   count：鐘裏の振り子（時を数える小さな刻み）／bellish：自分の鈴の残響に鐘の倍音が混ざる
  //   canonP：写し身の旋律に半拍遅れの写しがつく／doubleP：鈴がときどき二度鳴る
  //   breathBgm：還らずの自分の息／farTheme：遠くの浅瀬帯の旋律（drop＝抜ける音の数）／shift：こだまの高さのずれ（半音）
  if (biome === 'bell') return { ...floorDef(BIOME_START.void + 10, 'void'), biome: 'bell', idx, k: 0, unease: 0, toll: 4, tollP: 0.45 };
  if (biome === 'kaneura') return { ...base, root: -8, scale: [0, 1, 5, 7, 8], shells: [0, 7, 13], cut: 380, bed: 130, bedLv: 0.22,
    step: 0.8, arp: 'none', mel: 'none', arpP: 0, melP: 0, detune: 10, verb: [0.15, 0.55, 1.1],
    drone: { cut: 140, mix: [1.1, 0.35, 0, 0.5], iv: [-24, -12, -12, -17] }, drip: [9, 18], dripV: 0.5, fb: 0.35,
    unease: 0.3, dread: 1.2, voicesLeft: 1, count: 1, bellish: 1 };
  if (biome === 'utsushimi') return { ...base, root: -6, scale: [0, 2, 3, 7, 8], shells: [0, 7, 14], cut: 520, bed: 160, bedLv: 0.25,
    step: 0.7, arp: 'none', mel: 'none', arpP: 0, melP: 0, detune: 6, verb: [0.4, 0.3, 0.9],
    drone: { cut: 170, mix: [1, 0.5, 0.5, 0], iv: [-24, -12, -12, -17] }, drip: [8, 16], dripV: 0.55, fb: 0.45,
    unease: 0.25, dread: 1.2, voicesLeft: 1, canonP: 0.45, doubleP: 0.3 };
  if (biome === 'kaerazu') {
    const u = Math.min(1, k / 30);   // 40層 → 70層で、さらに薄く
    return { ...base, root: -10, scale: FLOORS[0].scale, shells: [0, 6, 11], cut: 300, bed: 110, bedLv: 0.14 - 0.08 * u,
      step: 1.2, arp: 'none', mel: 'none', arpP: 0, melP: 0, detune: 14, verb: [0.1, 0, 1.3],
      drone: { cut: 110, mix: [0.45 - 0.25 * u, 0, 0, 0], iv: [-24, -12, -12, -17] }, drip: [16, 34], dripV: 0.35, fb: 0.4,
      unease: 0.12, dread: 1.2, voicesLeft: 0, breathBgm: 1, farTheme: 1, drop: k >= 10 ? 2 : 1, shift: k >= 20 ? -0.45 : 0 };
  }
  // 無明：終わりなし。ほぼ無音、ごく低い持続音1本＋ときどき遠い鐘の倍音（金色）。深いほど 低く・まばらに・音程が揺れる
  //   声の数（DESIGN 7-3）：10層（k=0）で3声 → 20層（k=10）で1声。3＝持続音＋鐘＋不安の種／2＝持続音＋鐘／1＝持続音＋まれな鐘
  const n = k, u = Math.min(1, n / 10), vc = n >= 10 ? 1 : n >= 5 ? 2 : 3;
  return { ...base, biome: 'void', root: -3 - Math.min(6, Math.floor(n / 2)), scale: [0, 1, 6, 7, 10], shells: [0, 6, 11],
    cut: 420 - 180 * u, bed: 140 - 40 * u, bedLv: 0.35 - 0.25 * u, step: 0.9 + 0.5 * u, arp: 'none', mel: 'none', arpP: 0, melP: 0,
    detune: 8 + 30 * u, verb: [0.15, 0, 1.25], drone: { cut: 150 - 50 * u, mix: [1.2 - 0.3 * u, 0, 0, 0], iv: [-24, -12, -12, -17] },
    toll: 4, tollP: vc >= 2 ? 0.55 : 0.3, drip: [12 + n, 26 + 2 * n], dripV: 0.45, fb: 0.4, unease: vc >= 3 ? 0.5 : 0,
    dread: 1.2, voicesLeft: vc };
}
// 和音の流れ（音階の度数。5 で1オクターブ上）。4小節で一周
const PROG = [[0, 2, 4], [-2, 0, 2], [1, 3, 5], [-1, 1, 4]];
// 旋律のリズム（16歩のうちどこで鳴らすか）。少なめにして「間」を聞かせる
const RHYTHMS = [[0, 6, 10], [2, 8], [0, 3, 12], [4, 10, 14], [0, 8], [6, 12]];

class Sound {
  constructor() {
    this.ctx = null;
    this.floor = 0; this.layers = 0; this.hushOn = false;
    this.F = floorDef(0); this._forced = null; this._applied = null;   // いまの階層の設定／biome() で決められた層帯／鳴らし中の層帯
    this._voices = 0; this._echoVoices = 0;
    this._step = 0; this._nextStep = 0; this._rhythm = RHYTHMS[0]; this._mel = 7;
    this._layerUntil = [0, 0, 0, 0]; // 層を切ったあとも、消え終わるまでは予約を続ける
    this._echoSrc = null;            // 直前の鈴（こだまの元）
    this._cr = { d: 0, chase: false, at: -9 };   // ミミナリの気配
    this._ch = { v: 0, at: -9 };                 // 溜め
    this._sw = { v: 0, at: -9 };                 // 泳ぎ
    this._br = { v: 0, at: -9, next: 0 };        // 息
    this._nextBeat = 0; this._nextDrip = 0; this._nextSwimPop = 0; this._nextUnease = 0; this._nextFarBeat = 0;
    this._ut = { d: 0, at: -9, next: 0 };        // ウツロの気配
    this._last = {}; this._upd = {};
    this._vol = { master: 1, music: 1, sfx: 1 };   // 設定画面の音量（0〜1、スライダーの値そのまま）
    // 第3便
    this._bq = { on: false, heart: 0, fade: 0 };   // 大鐘のあと：BGM を消して心音だけ（heart＝心音の強さ、fade＝静まりはじめた時刻）
    this._yoinN = 0;                               // 鐘裏：この層で余韻が鳴った回数（鳴るたびに少し低く）
    this._km = { d: 0, mv: false, at: -9 };        // 鐘守の気配
    this._ns = { d: 0, pan: 0, at: -9, hist: [] }; // 似姿（自分の泳ぎを半拍遅れで）
    this._hg = { d: 0, at: -9 };                   // 灯喰いの気配
    this._nextBreathBgm = 0; this._nextTheme = 0;
  }

  // ---------------------------------------------------------------- 初期化
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume?.();
      return;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    let c;
    try { c = new AC(); } catch (e) { return; }
    this.ctx = c;
    const G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };

    // 出力段：こもり → コンプレッサー → リミッター → タブ裏 → マスター
    this.master = G(MASTER_VOL * this._curve(this._vol.master), c.destination);
    this.vis = G(1, this.master);
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
    lim.connect(this.vis);
    const comp = this.comp = c.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.3;
    comp.connect(lim);
    this.muffle = c.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 18000; this.muffle.Q.value = 0.5;
    this.muffle.connect(comp);
    this.bus = G(1, this.muffle);

    // 残響：水中の洞窟らしく長め（4.5秒）。低域を削ってから入れる
    this.verb = c.createConvolver(); this.verb.buffer = this._makeIR(c, 4.5);
    this.verbW = G(0.8, this.bus); this.verb.connect(this.verbW);
    this.verbH = null; this.verbD = null;   // 聖堂・深い闇の残響（その層帯に初めて入ったときに作る）
    this.sendIn = c.createBiquadFilter(); this.sendIn.type = 'highpass'; this.sendIn.frequency.value = 300;
    this.sendIn.connect(this.verb);
    this.dry = G(1, this.bus);

    // 音量の組（設定画面）：乾いた音と残響への送りの両方に、同じ値をかける
    const vm = this._curve(this._vol.music), vs = this._curve(this._vol.sfx);
    this.vMus = G(vm, this.dry); this.vMusS = G(vm, this.sendIn);
    this.vSfx = G(vs, this.dry); this.vSfxS = G(vs, this.sendIn);
    this.send = this.vSfxS;   // 送りの既定は効果音の組。音楽の組の音は _sendOf(out) で vMusS へ

    // 効果音・こだま
    this.sfx = G(1, this.vSfx); this._sendFrom(this.sfx, 0.25);
    this.echoBus = G(1, this.vSfx); this._sendFrom(this.echoBus, 0.3);

    // BGM：層 → music → hushG（息を潜める）→ duckG（大きな効果音）→ vMus と洞窟の遅れ
    this.duckG = G(1, this.vMus); this._sendFrom(this.duckG, 0.5, this.vMusS);
    this.hushG = G(1, this.duckG);
    this.music = G(0, this.hushG);
    this.music.gain.setTargetAtTime(1, c.currentTime, 2);
    const dl = this.caveDl = c.createDelay(3); dl.delayTime.value = STEP * 1.5;
    const fb = this.caveFb = G(0.3), dlf = c.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 1600;
    this.duckG.connect(dl); dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dlf.connect(G(0.22, this.vMus));
    this.layerG = [null, G(0, this.music), G(0, this.music), G(0, this.music)];

    // ノイズ（短い1秒と、床用の6秒）
    this.noise = this._noiseBuf(c, 1);
    this.noiseLong = this._noiseBuf(c, 6);

    // 層0：水のざわめき（ずっと鳴る床）。息を潜めると半分に
    this.hushBed = G(1, this.vMus); this._sendFrom(this.hushBed, 0.4, this.vMusS);
    this.bedG = G(0, this.hushBed);
    this.bedG.gain.setTargetAtTime(1, c.currentTime, 2);
    this.bedF = this._loopNoise('lowpass', FLOORS[0].bed, 0.6, 0.03, this.bedG, 0.07, 140);
    this._loopNoise('bandpass', 1300, 1.4, 0.004, this.bedG, 0.05, 400);

    // 層1：低いドローン（主音2本＋5度）。音程は階層で入れ替わる
    this.droneF = c.createBiquadFilter(); this.droneF.type = 'lowpass'; this.droneF.frequency.value = 320; this.droneF.Q.value = 0.6;
    this.droneF.connect(this.layerG[1]);
    const dLfo = c.createOscillator(), dLg = G(90); dLfo.frequency.value = 0.06; dLfo.connect(dLg); dLg.connect(this.droneF.frequency); dLfo.start();
    this.drone = [
      [-24, 'sine', 0, 0.026], [-12, 'triangle', -6, 0.009], [-12, 'triangle', 6, 0.009], [-17, 'sine', 0, 0.012],
    ].map(([s, type, det, v]) => {
      const o = c.createOscillator(); o.type = type; o.detune.value = det; o.frequency.value = hz(FLOORS[0].root + s);
      const g = G(v, this.droneF); o.connect(g); o.start(); return { o, s, g, v };
    });

    // ミミナリの気配：低いうなり（ノイズ＋ローパス、ゆっくり息づく）＋近いときだけかすかな耳鳴り
    this.creatureBus = G(1, this.vSfx); this._sendFrom(this.creatureBus, 0.15);
    this.crG = G(0, this.creatureBus);
    const crBreath = G(0.75, this.crG), crLfo = c.createOscillator(), crLg = G(0.25);
    crLfo.frequency.value = 0.35; crLfo.connect(crLg); crLg.connect(crBreath.gain); crLfo.start();
    this.crF = this._loopNoise('lowpass', 100, 1.2, 1, crBreath);
    this.ringG = G(0, this.creatureBus);
    for (const f of [3150, 3163]) { const o = c.createOscillator(); o.frequency.value = f; o.connect(G(0.5, this.ringG)); o.start(); }
    this.heartBus = G(1, this.vSfx); this._sendFrom(this.heartBus, 0.08);

    // 不穏な層：ミミナリが近いほど、うなり → 不協和な弦 → ささやき の順に重なる（BGM の絞りを受けない）
    //   音程は階層の主音に対して短2度・増4度（三全音）・長7度でぶつける。鈴の帯域（600Hz〜）は空けておく
    //   音量の組：うなり・弦は「音楽」（dreadBus → vMus）、ささやき・吸い込む気配・追跡の歩みは「手がかり」（dreadFx → vSfx）
    this.dreadBus = G(1, this.vMus); this._sendFrom(this.dreadBus, 0.2, this.vMusS);
    this.dreadFx = G(1, this.vSfx); this._sendFrom(this.dreadFx, 0.2);
    // 1) 低いうなり：主音の2オクターブ下＋三全音＋短2度（ゆっくりうなる）
    this.drLowG = G(0, this.dreadBus);
    this.drLowF = c.createBiquadFilter(); this.drLowF.type = 'lowpass'; this.drLowF.frequency.value = 150; this.drLowF.Q.value = 1.4;
    this.drLowF.connect(this.drLowG);
    const lLfo = c.createOscillator(), lLg = G(45); lLfo.frequency.value = 0.09; lLfo.connect(lLg); lLg.connect(this.drLowF.frequency); lLfo.start();
    this.drLow = [[-24, 'sawtooth', 0, 0.02], [-18, 'sawtooth', -9, 0.013], [-23, 'triangle', 0, 0.012]].map(([s, type, det, v]) => {
      const o = c.createOscillator(); o.type = type; o.detune.value = det; o.frequency.value = hz(FLOORS[0].root + s);
      o.connect(G(v, this.drLowF)); o.start(); return { o, s };
    });
    // 2) 不協和な弦：鋸歯波を2本ずつずらして束ね、帯域を絞る。追跡中は震え（トレモロ）が速く深くなる
    this.drStrG = G(0, this.dreadBus);
    const strAmp = G(1, this.drStrG);
    this.drStrF = c.createBiquadFilter(); this.drStrF.type = 'lowpass'; this.drStrF.frequency.value = 500; this.drStrF.Q.value = 0.7;
    this.drStrF.connect(strAmp);
    this.drTrem = c.createOscillator(); this.drTrem.frequency.value = 0.3; this.drTremG = G(0.15);
    this.drTrem.connect(this.drTremG); this.drTremG.connect(strAmp.gain); this.drTrem.start();
    this.drStr = [];
    for (const s of [-11, -6, -1]) for (const det of [-8, 8]) {   // 短2度・三全音・長7度（主音の1オクターブ下を基準）
      const o = c.createOscillator(); o.type = 'sawtooth'; o.detune.value = det; o.frequency.value = hz(FLOORS[0].root + s);
      o.connect(G(0.0058, this.drStrF)); o.start(); this.drStr.push({ o, s });
    }
    // 3) ささやき：帯域ノイズを不規則に揺らし、ゆっくり左右へ
    this.drWhG = G(0, this.dreadFx);
    const whPan = this._panner(0), whAmp = G(0.5);
    whAmp.connect(whPan.in); whPan.out.connect(this.drWhG);
    this._loopNoise('bandpass', 2400, 3, 0.05, whAmp, 0.23, 900);
    for (const [f, a] of [[0.7, 0.22], [1.9, 0.16], [3.3, 0.12]]) { const o = c.createOscillator(), g = G(a); o.frequency.value = f; o.connect(g); g.connect(whAmp.gain); o.start(); }
    if (whPan.in.pan) { const o = c.createOscillator(), g = G(0.7); o.frequency.value = 0.07; o.connect(g); g.connect(whPan.in.pan); o.start(); }
    this._dr = { lv: 0, ch: 0, t: c.currentTime, nextOst: 0, ostK: 0, nextWh: 0 };

    // 溜め：ガラスの縁をこするような細い音。強さで音程と明るさが上がる
    this.chG = G(0, this.sfx);
    this.chF = c.createBiquadFilter(); this.chF.type = 'bandpass'; this.chF.Q.value = 3; this.chF.frequency.value = 900; this.chF.connect(this.chG);
    this.chO = [1, 1.5, 2.003].map((m, i) => {
      const o = c.createOscillator(); o.type = i === 1 ? 'triangle' : 'sine'; o.frequency.value = 400 * m;
      o.connect(G([0.6, 0.25, 0.3][i], this.chF)); o.start(); return { o, m };
    });
    const chLfo = c.createOscillator(), chLg = G(0.3); chLfo.frequency.value = 5.5; chLfo.connect(chLg); chLg.connect(this.chG.gain); chLfo.start();
    this.chLfoG = chLg; chLg.gain.value = 0;

    // 泳ぎ：水を掻く「しゅわ」。掻く速さで揺れる
    this.swimBus = G(1, this.vSfx); this._sendFrom(this.swimBus, 0.12);
    this.swG = G(0, this.swimBus);
    const swAmp = G(0.6, this.swG);
    this.swLfo = c.createOscillator(); this.swLfo.frequency.value = 1.2; const swLg = G(0.4);
    this.swLfo.connect(swLg); swLg.connect(swAmp.gain); this.swLfo.start();
    this.swF = this._loopNoise('bandpass', 700, 0.9, 1, swAmp);

    // ---- 第3便の気配（どれも手がかりなので効果音の組。毎フレーム系、呼ばれなくなると静まる）
    // 鐘守：止まっている間は、大鐘の低い唸りの名残（ごく小さく息づく）。余韻の間に動くと、金属を引きずる軋み
    const kmBus = G(1, this.vSfx); this._sendFrom(kmBus, 0.3);
    this.kmG = G(0, kmBus);
    const kmF = c.createBiquadFilter(); kmF.type = 'lowpass'; kmF.frequency.value = 320; kmF.Q.value = 0.8; kmF.connect(this.kmG);
    const kmAmp = G(0.7, kmF), kmLfo = c.createOscillator(), kmLg = G(0.3); kmLfo.frequency.value = 0.13; kmLfo.connect(kmLg); kmLg.connect(kmAmp.gain); kmLfo.start();
    for (const [f, ty, v] of [[46, 'sine', 0.8], [46.35, 'sine', 0.5], [109.6, 'triangle', 0.18], [127, 'sine', 0.1]]) {
      const o = c.createOscillator(); o.type = ty; o.frequency.value = f; o.connect(G(v, kmAmp)); o.start();
    }
    this.kmMvG = G(0, kmBus);
    const kmMvF = this._loopNoise('bandpass', 260, 7, 1, this.kmMvG, 0.4, 60);
    this.kmMvF = kmMvF;
    // 似姿：自分の泳ぐ音を、半拍ほど遅れてなぞる「しゅわ」。少し暗く、似姿の方角から
    const nsBus = G(1, this.vSfx); this._sendFrom(nsBus, 0.14);
    this.nsPan = this._panner(0); this.nsPan.out.connect(nsBus);
    this.nsG = G(0, this.nsPan.in);
    const nsAmp = G(0.6, this.nsG);
    this.nsLfo = c.createOscillator(); this.nsLfo.frequency.value = 1.2; const nsLg = G(0.4); this.nsLfo.connect(nsLg); nsLg.connect(nsAmp.gain); this.nsLfo.start();
    this.nsF = this._loopNoise('bandpass', 600, 0.9, 1, nsAmp);
    // 灯喰い：冷えていく細い澄んだ音（ほとんど動かないうなり）と、底の低い圧。近いほど大きく、暗い方へ沈む
    const hgBus = G(1, this.vSfx); this._sendFrom(hgBus, 0.35);
    this.hgG = G(0, hgBus);
    this.hgF = c.createBiquadFilter(); this.hgF.type = 'lowpass'; this.hgF.frequency.value = 2200; this.hgF.Q.value = 0.5; this.hgF.connect(this.hgG);
    this.hgO = [[1318, 0.5], [1318.45, 0.4], [987.8, 0.25]].map(([f, v]) => { const o = c.createOscillator(); o.frequency.value = f; o.connect(G(v, this.hgF)); o.start(); return { o, f }; });
    this.hgSubG = G(0, hgBus);
    { const o = c.createOscillator(); o.frequency.value = 31; o.connect(G(1, this.hgSubG)); o.start(); }

    // 音楽の組の出口に印をつける（ここへ鳴らす音の残響送りは vMusS へ。_sendOf を参照）
    for (const n of [this.music, this.hushG, this.duckG, ...this.layerG.slice(1), this.hushBed, this.bedG, this.dreadBus]) n._mus = true;

    this._onVis = () => this._visibility();
    document.addEventListener('visibilitychange', this._onVis);

    const now = c.currentTime;
    this._nextStep = now + 0.1; this._nextDrip = now + rnd(2, 4);
    this._timer = setInterval(() => { try { this._pump(); } catch (e) { /* 音で遊びを止めない */ } }, PUMP_MS);
    this._applyLayers(true);
    this._applyBiome(false, true);
  }


  // ---------------------------------------------------------------- 鈴
  // 強さ 0〜1：音量・余韻の長さ・残響の量が一緒に増える。大きいときは下にオクターブの胴鳴り
  ping(s) {
    const c = this.ctx; s = clamp(num(s, 0.5), 0, 1);
    const t = c.currentTime, F = this.F;
    const f = hz(F.root + 24), vol = 0.06 + 0.15 * s, dur = 1.0 + 3.6 * s, send = 0.12 + 0.7 * s;
    this._ch.v = 0; this._setP(this.chG.gain, 0, 0.05, 'ch', true); this.chLfoG.gain.setTargetAtTime(0, t, 0.05);
    this._bell(f, t, vol, dur, this.sfx, rnd(-0.05, 0.05), send);
    this._bell(f * 1.004, t + 0.004, vol * 0.35, dur * 0.8, this.sfx, 0, send); // わずかなうなりで鈴らしく
    if (s > 0.45) this._bell(f / 2, t, vol * 0.45 * (s - 0.3), dur * 1.1, this.sfx, 0, send, true);
    this._nz(t, 'bandpass', 6500, 3, 0.02 + 0.03 * s, 0.025, this.sfx, 0, 0.001); // 「ち」という打ち始め
    this._echoSrc = { f, vol, dur, t };
    if (s > 0.6) this._duck(1 - 0.35 * s, 0.4 + s);
    // 写し身：ときどき、鈴が二度鳴ったように聞こえる（少し遅れて、わずかに低く、どこか横から）
    if (F.doubleP && Math.random() < F.doubleP) {
      const t2 = t + rnd(0.16, 0.24), f2 = f * Math.pow(2, -rnd(8, 16) / 1200), pan2 = rnd(0.35, 0.8) * (Math.random() < 0.5 ? -1 : 1);
      this._bell(f2, t2, vol * 0.42, dur * 0.7, this.sfx, pan2, send);
    }
  }

  // こだま：[{delay 秒, pan, gain}]。近い順に最大12声。遠いほど暗く、短く
  echoes(list) {
    if (!Array.isArray(list) || !list.length) return;
    const c = this.ctx, now = c.currentTime;
    const src = this._echoSrc && now - this._echoSrc.t < 1.5 ? this._echoSrc : { f: hz(this.F.root + 24), vol: 0.1, dur: 2, t: now };
    const L = list.filter((e) => e && typeof e === 'object')
      .map((e) => ({ d: clamp(num(e.delay), 0, 5), p: clamp(num(e.pan), -1, 1), g: clamp(num(e.gain, 0.5), 0, 1) }))
      .sort((a, b) => a.d - b.d).slice(0, ECHO_PER_CALL);
    const F = this.F, shift = F.shift ? Math.pow(2, F.shift / 12) : 1;   // 還らず60層〜：自分の鈴が、少しだけ別の高さで返る
    for (const e of L) {
      if (this._echoVoices >= ECHO_MAX) break;
      const vol = src.vol * 0.42 * e.g; if (vol < 0.0015) continue;
      const t = now + e.d, cut = 600 + 4200 * Math.exp(-e.d * 0.7), dur = Math.max(0.3, src.dur * (0.3 + 0.35 * e.g));
      const f = src.f * shift * (1 + rnd(-0.003, 0.003));
      const env = c.createGain(), lp = c.createBiquadFilter(), p = this._panner(e.p);
      lp.type = 'lowpass'; lp.frequency.value = cut; lp.Q.value = 0.4;
      env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(vol, t + 0.012); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      env.connect(lp); lp.connect(p.in); p.out.connect(this.echoBus);
      const o1 = c.createOscillator(), o2 = c.createOscillator(), g2 = c.createGain();
      o1.frequency.value = f; o2.frequency.value = f * 2.76; g2.gain.setValueAtTime(0.25, t); g2.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.35);
      o1.connect(env); o2.connect(g2); g2.connect(env);
      o1.start(t); o2.start(t); o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
      // 鐘裏：こだまに大鐘の倍音（下の唸り・5.4倍）が、遅れてにじむ
      let o3 = null, g3 = null;
      if (F.bellish) {
        o3 = c.createOscillator(); g3 = c.createGain(); o3.frequency.value = f * 0.5 * 1.003;
        g3.gain.setValueAtTime(0.0001, t); g3.gain.linearRampToValueAtTime(0.35, t + 0.25); g3.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.2);
        o3.connect(g3); g3.connect(env); o3.start(t); o3.stop(t + dur * 1.2 + 0.05);
        const o4 = c.createOscillator(); o4.frequency.value = f * 5.4; o4.connect(g2); o4.start(t); o4.stop(t + dur * 0.4);
      }
      this._echoVoices++;
      o1.onended = () => { this._echoVoices--; g2.disconnect(); if (!o3) { env.disconnect(); lp.disconnect(); p.out.disconnect(); } };
      if (o3) o3.onended = () => { try { g3.disconnect(); env.disconnect(); lp.disconnect(); p.out.disconnect(); } catch (e) { } };
    }
  }

  // 溜め（毎フレーム）。0 で止める。呼ばれなくなっても 0.3 秒で止まる
  charge(v) {
    const c = this.ctx; v = clamp(num(v), 0, 1);
    this._ch.v = v; this._ch.at = c.currentTime;
    const base = hz(this.F.root + 12) * (1 + v * 0.5);
    for (const { o, m } of this.chO) this._setP(o.frequency, base * m, 0.05, 'cho' + m);
    this._setP(this.chF.frequency, 700 + v * 2200, 0.05, 'chf');
    this._setP(this.chG.gain, v > 0 ? 0.012 + 0.045 * v * v : 0, v > 0 ? 0.08 : 0.06, 'ch');
    this._setP(this.chLfoG.gain, v > 0.85 ? 0.006 : 0, 0.1, 'chl'); // 溜め切りの手前で細かく震える
  }

  // ---------------------------------------------------------------- 貝・門
  // 貝が応える：その階層の和音の1音で「チリン」。3つの貝で和音になる
  shellAnswer(i, delay) {
    const c = this.ctx; i = clamp(Math.floor(num(i)), 0, 2);
    const t = c.currentTime + clamp(num(delay), 0, 5), F = this.F;
    const f = hz(F.root + 24 + F.shells[i]);
    this._bell(f, t, 0.07, 2.2, this.sfx, [-0.25, 0, 0.25][i], 0.5);
    this._bell(f * 2, t + 0.07, 0.022, 1.2, this.sfx, [-0.25, 0, 0.25][i], 0.5);
  }

  // 貝の歌（異変「貝の歌」）：貝がひとりでに歌う。鳴り貝の答えと同じ高さの音で、かすかに震えながら
  //   貝の和音を上から下へゆっくりたどり、最後は半音下へ沈んで消える（約2.6秒）。pan で左右。1.5秒以内の連続呼び出しは1回にまとめる
  shellSong(pan) {
    const c = this.ctx, t = c.currentTime, F = this.F; pan = clamp(num(pan), -1, 1);
    if (!this._gate('shellSong', 1.5)) return;
    const out = c.createGain(); out.gain.value = 1;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.5;
    const p = this._panner(pan); out.connect(lp); lp.connect(p.in); p.out.connect(this.sfx);
    const sg = this._sendFrom(out, 0.7);   // 遠くから聞こえるように残響を多めに
    const notes = [F.shells[2], F.shells[1], F.shells[0]].map((s) => hz(F.root + 24 + s));
    const o = c.createOscillator(), g = c.createGain(), vib = c.createOscillator(), vg = c.createGain();
    o.type = 'sine'; vib.frequency.value = 5.2; vg.gain.value = notes[0] * 0.008; vib.connect(vg); vg.connect(o.frequency);
    o.frequency.setValueAtTime(notes[0], t);
    o.frequency.setTargetAtTime(notes[1], t + 0.7, 0.08);
    o.frequency.setTargetAtTime(notes[2], t + 1.4, 0.1);
    o.frequency.setTargetAtTime(notes[2] * Math.pow(2, -1 / 12), t + 2.0, 0.25);   // 半音下へ沈む
    const v = 0.022;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.3);
    g.gain.linearRampToValueAtTime(v * 0.7, t + 0.68); g.gain.linearRampToValueAtTime(v, t + 0.85);
    g.gain.linearRampToValueAtTime(v * 0.6, t + 1.38); g.gain.linearRampToValueAtTime(v * 0.85, t + 1.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    o.connect(g); g.connect(out);
    const o2 = c.createOscillator(), g2 = c.createGain();   // 細い倍音
    o2.type = 'triangle'; o2.frequency.setValueAtTime(notes[0] * 2, t); o2.frequency.setTargetAtTime(notes[1] * 2, t + 0.7, 0.08);
    o2.frequency.setTargetAtTime(notes[2] * 2, t + 1.4, 0.1); g2.gain.value = 0.08; o2.connect(g2); g2.connect(g);
    for (const x of [o, o2, vib]) { x.start(t); x.stop(t + 2.65); }
    this._bell(notes[0], t, 0.018, 1.6, out, 0, 0);   // 歌い出しに、貝らしい小さな「ちりん」
    o.onended = () => { try { g.disconnect(); g2.disconnect(); vg.disconnect(); } catch (e) { } };
    setTimeout(() => { try { out.disconnect(); lp.disconnect(); p.out.disconnect(); sg.disconnect(); } catch (e) { } }, 4500);
  }

  // 拾った：これまでの貝の音を順に鳴らし、n=3 で和音がそろう
  pickup(n) {
    const c = this.ctx; n = clamp(Math.floor(num(n, 1)), 1, 3);
    const t = c.currentTime, F = this.F;
    this._duck(0.55, 1.2);
    for (let k = 0; k < n; k++) this._bell(hz(F.root + 24 + F.shells[k]), t + k * 0.11, k === n - 1 ? 0.11 : 0.07, 2.6, this.sfx, (k - 1) * 0.25, 0.5);
    this._bell(hz(F.root + 36 + F.shells[n - 1]), t + n * 0.11 + 0.05, 0.025, 1.6, this.sfx, 0, 0.6);
    if (n === 3) for (const s of F.shells) this._pad(hz(F.root + 12 + s), t + 0.3, 2.2, 0.014, 2000, this.sfx);
  }

  // 底門が開いた：深い鐘＋3つの貝の和音＋上へ抜ける泡
  gateOpen() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    this._duck(0.35, 3);
    this._bell(hz(F.root - 12), t, 0.12, 5.5, this.sfx, 0, 0.8, true);
    F.shells.forEach((s, k) => this._bell(hz(F.root + 24 + s), t + 0.25 + k * 0.14, 0.08, 3.5, this.sfx, (k - 1) * 0.3, 0.6));
    for (const s of F.shells) this._pad(hz(F.root + s), t + 0.4, 3, 0.016, 1800, this.sfx);
    this._bubbles(t + 0.6, 10, 1.6, 0.012);
  }

  // 次の階層へ：下へ沈むうねり＋泡。ドローンと床の音を新しい調へ移す。floor は 0 始まり（上限なし）
  //   層帯が変わるときは、BGM をいったん引いて、その層帯の入りの音を鳴らしてから新しい BGM へ
  descend(floor) {
    const c = this.ctx, t = c.currentTime;
    this.floor = clamp(Math.floor(num(floor, this.floor + 1)), 0, 9999);
    // biome() で決められた層帯を使う（凪の間 'rest' は層に数えないので、descend では使わない）
    const name = this._forced && this._forced.floor === this.floor && this._forced.name !== 'rest' ? this._forced.name : null;

    this.F = floorDef(this.floor, name);
    this._yoinN = 0; this._endBellQuiet();
    const F = this.F, change = this._applied !== F.biome;
    const deep = F.biome === 'abyss' || F.biome === 'void';
    this._duck(change ? 0.25 : 0.4, change ? 3 : 2);
    this._nz(t, 'lowpass', deep ? 900 : 1400, 0.8, 0.05, change ? 2.6 : 1.8, this.sfx, 0, 0.3, deep ? 90 : 160);
    this._bubbles(t + 0.1, F.biome === 'void' ? 3 : 8, 1.2, 0.01);
    if (!change) this._bell(hz(F.root - 12), t + 0.9, 0.08, 4, this.sfx, 0, 0.8, true);
    this._applyBiome(change);
    this._resetStates();
  }

  // 層帯に入った（main.js が層の入りに呼ぶ）。name：'shallows' / 'hall' / 'abyss' / 'void'、depth：階層（descend と同じ 0 始まり）
  //   descend の前でも後でもよい。同じ層帯・同じ階層なら入りの音は二重に鳴らさない。name が不正なら depth から推定
  biome(name, depth) {
    const nm = BIOME_NAMES.includes(name) ? name : null;
    const d = depth === undefined || depth === null ? this.floor : clamp(Math.floor(num(depth, this.floor)), 0, 9999);
    if (d !== this.floor || (nm || biomeOf(d)) !== this.F.biome) { this._yoinN = 0; this._endBellQuiet(); }
    this.floor = d; this._forced = nm ? { name: nm, floor: d } : null;
    const prev = this.F;
    this.F = floorDef(d, nm);
    const change = this._applied !== this.F.biome;
    if (!change && prev.biome === this.F.biome && prev.idx === this.F.idx) return;
    if (change) this._duck(0.3, 2.5);
    this._applyBiome(change);
  }

  // 層帯の設定を鳴っている音へ移す。change=true なら BGM を一度引いて入りの音を鳴らす
  _applyBiome(change, instant = false) {
    const c = this.ctx, t = c.currentTime, F = this.F, tc = instant ? 0.05 : 1.2;
    this.drone.forEach(({ o, g, v }, i) => {
      o.frequency.setTargetAtTime(hz(F.root + F.drone.iv[i]), t, tc);
      g.gain.setTargetAtTime(v * F.drone.mix[i], t, instant ? 0.05 : 2);
    });
    this.dreadBus.gain.setTargetAtTime(F.dread, t, 1.5);   // 敵が近いときの不穏な層：深淵・無明では ×1.2（DESIGN 7-3）
    this.dreadFx.gain.setTargetAtTime(F.dread, t, 1.5);
    this.droneF.frequency.setTargetAtTime(F.drone.cut, t, instant ? 0.05 : 2);
    for (const { o, s } of [...this.drLow, ...this.drStr]) o.frequency.setTargetAtTime(hz(F.root + s), t, tc);
    this.bedF.frequency.setTargetAtTime(F.bed, t, instant ? 0.05 : 1.5);
    this.bedG.gain.setTargetAtTime(F.bedLv, t, 2);
    this.caveDl.delayTime.setTargetAtTime(F.step * 1.5, t, instant ? 0.05 : 1.5);
    this.caveFb.gain.setTargetAtTime(F.fb, t, 1.5);
    // 残響：水（4.5秒）／聖堂（7秒・明るい）／深い闇（9秒・暗い）を混ぜる
    if (F.verb[1] > 0 && !this.verbH) this.verbH = this._addVerb(7, 0.12, 1.6);
    if (F.verb[2] > 0 && !this.verbD) this.verbD = this._addVerb(9, 0.55, 1.3);
    this.verbW.gain.setTargetAtTime(0.8 * F.verb[0], t, 2);
    if (this.verbH) this.verbH.gain.setTargetAtTime(0.75 * F.verb[1], t, 2);
    if (this.verbD) this.verbD.gain.setTargetAtTime(0.7 * F.verb[2], t, 2);
    if (change && !instant) {
      const m = this.music.gain; m.cancelScheduledValues(t); m.setValueAtTime(m.value, t);
      m.setTargetAtTime(0, t, 0.35); m.setTargetAtTime(1, t + 2.6, 1.6);
      this._nextStep = Math.max(this._nextStep, t + 2.4); this._step = 0;   // 新しい層帯の1小節目から
      this._biomeSting(t);
    }
    this._applied = F.biome;
  }

  // 層帯の入りの音
  _biomeSting(t) {
    const F = this.F;
    if (F.biome === 'hall') {          // ワイングラスを擦るような和音が、聖堂の奥へ広がる＋シンギングボウルが一つ
      F.shells.forEach((s, k) => this._rubGlass(hz(F.root + 12 + s), t + 0.6 + k * 0.5, 6.5, 0.022, this.sfx, (k - 1) * 0.5, 0.9));
      this._bowl(hz(F.root), t + 0.4, 0.06, 9, this.sfx, 0, 0.8);
    } else if (F.biome === 'abyss') {  // 遠い底から、重い圧とにごった鐘
      this._nz(t + 0.3, 'lowpass', 140, 1.2, 0.07, 3.2, this.sfx, null, 1.2, 60);
      this._bell(hz(F.root - 12), t + 1.1, 0.1, 7, this.sfx, 0, 0.9, true);
      this._bell(hz(F.root - 11), t + 1.12, 0.045, 6, this.sfx, 0, 0.9, true);   // 短2度でにごらせる
      this._scrape(hz(F.root + 6), t + 2.2, 0.03, 3, this.sfx, 0.5);
    } else if (F.biome === 'void') {   // ほとんど何も鳴らない。間をおいて、遠くで鐘の倍音が一つだけ
      this._osc('sine', hz(F.root - 24), hz(F.root - 25), t + 0.5, 4.5, 0.05, this.sfx, null, 2);
      this._goldBell(hz(F.root + 24), t + 3.0, 0.03, F.detune, this.sfx);
    } else if (F.biome === 'bell') {   // 大鐘の間：遠い鐘の倍音が、今までより近く、低く。鐘がこの層のどこかにある
      this._osc('sine', hz(F.root - 24), hz(F.root - 24), t + 0.5, 5, 0.045, this.sfx, null, 2);
      this._goldBell(hz(F.root + 12), t + 2.2, 0.035, 4, this.sfx);
    } else if (F.biome === 'kaneura') {   // 鐘裏：遠くで余韻が一つ。そのあと、振り子が数えはじめる
      this._greatVoice(hz(F.root - 12), t + 0.8, 0.03, 9, 0, 900, true);
    } else if (F.biome === 'utsushimi') { // 写し身：鈴が一つ鳴り、少し遅れて、少し違う高さで、もう一つ返る
      const f = hz(F.root + 24);
      this._bell(f, t + 1.0, 0.035, 2.4, this.sfx, -0.4, 0.6);
      this._bell(f * Math.pow(2, -30 / 1200), t + 1.0 + F.step, 0.026, 2.2, this.sfx, 0.4, 0.6);
    } else if (F.biome === 'kaerazu') {   // 還らず：何も鳴らない。息を一つ吐く音だけ
      this._breathOut(t + 1.2, 0.02);
    } else if (F.biome === 'rest') {   // 凪の間：オルゴールで、浅瀬帯の主題の頭を
      [0, 2, 4, 3, 2].forEach((d, k) => this._box(hz(F.root + 24 + this._deg(d, F)), t + 0.7 + k * 0.42, 0.05, this.sfx, (k - 2) * 0.15));
    } else {
      this._bell(hz(F.root - 12), t + 0.9, 0.08, 4, this.sfx, 0, 0.8, true);
      F.shells.forEach((s, k) => this._bell(hz(F.root + 24 + s), t + 1.3 + k * 0.15, 0.04, 2.5, this.sfx, (k - 1) * 0.3, 0.6));
    }
  }

  // ---------------------------------------------------------------- 響き水晶・ウツロ
  // 響き水晶が答える：delay 秒後（TUNING 15-3 では 0.6 秒）に、澄んだ高いガラスの響き（長い余韻、6秒ほど）。pan で左右
  //   pitch（省略可・任意の数）：水晶ごとに高さを少し変える。同じ値なら同じ高さ（水晶の番号や座標を渡す想定）
  //   鳴ったあと、同じ高さのガラスを擦る音が BGM の和音に溶けて残る（DESIGN 7-3）
  crystal(delay, pan, pitch) {
    const c = this.ctx, dl = clamp(num(delay), 0, 5), t = c.currentTime + dl; pan = clamp(num(pan), -1, 1);
    if (!this._gate('crystal', 0.06)) return;
    const F = this.F, pi = pitch === undefined ? Math.floor(Math.random() * 3) : Math.abs(Math.floor(num(pitch))) % 3;
    const f = hz(F.root + 36 + F.shells[pi]) * (1 + (pitch === undefined ? 0 : ((Math.abs(num(pitch)) * 7.13) % 1 - 0.5) * 0.006));
    this._glassTone(f, t, 0.045, 6.5, this.sfx, pan, 1.1);
    this._glassTone(f * 1.0018, t + 0.003, 0.02, 5.5, this.sfx, pan, 0.9);   // ゆっくりうなる2本目
    this._osc('sine', f * 2, 0, t, 0.05, 0.012, this.sfx, pan, 0.001);       // 「りん」と触れる瞬間
    this._rubGlass(f / 2, t + 0.4, 7, 0.008, this.music, pan * 0.5, 0.5);   // BGM に溶ける
  }

  // ウツロの気配（毎フレーム）：息を吸い込むような、逆再生の気配音。dist01 1=すぐそば（UTSURO_PRESENCE_RANGE の内側を 0〜1 に）
  //   近いほど吸い込みが大きく・頻繁に・明るくなる。呼ばれなくなったら 0.5 秒で止まる。ミミナリの「うなり」とは違う上向きの音
  utsuro(d) {
    const c = this.ctx; d = clamp(num(d), 0, 1);
    if (d > 0.01 && this._ut.d <= 0.01) this._ut.next = Math.max(this._ut.next, c.currentTime + 0.1);
    this._ut.d = d; this._ut.at = c.currentTime;
  }

  // ウツロが残響を喰った（声を喰われた）：乾いたすするような音＋こだまの鈴の音が下へ吸い込まれて消える（約0.7秒）。pan で左右
  utsuroEat(pan) {
    const c = this.ctx, t = c.currentTime; pan = clamp(num(pan), -1, 1);
    if (!this._gate('utsuroEat', 0.3)) return;
    const v = 0.05, F = this.F;
    const out = c.createGain(); out.gain.value = 1;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
    const p = this._panner(pan); out.connect(lp); lp.connect(p.in); p.out.connect(this.sfx);
    const sg = this._sendFrom(out, 0.12);   // 乾いている
    // すする：帯域ノイズを高→低へ吸い込み、細かく途切れさせる（唇のふるえ）
    const s = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain(), fl = c.createGain();
    s.buffer = this.noise; bp.type = 'bandpass'; bp.Q.value = 2.5;
    bp.frequency.setValueAtTime(2600, t); bp.frequency.exponentialRampToValueAtTime(500, t + 0.55);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.22); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.type = 'square'; lfo.frequency.setValueAtTime(18, t); lfo.frequency.linearRampToValueAtTime(34, t + 0.6);
    fl.gain.value = 0.55; lg.gain.value = 0.45; lfo.connect(lg); lg.connect(fl.gain);
    s.connect(bp); bp.connect(fl); fl.connect(g); g.connect(out);
    s.start(t, Math.random() * 0.3); s.stop(t + 0.65); lfo.start(t); lfo.stop(t + 0.65);
    // 食べられる光：こだまの鈴の音が、こもりながら下へ吸い込まれて消える
    const o = c.createOscillator(), og = c.createGain(), olp = c.createBiquadFilter(), f = hz(F.root + 24);
    olp.type = 'lowpass'; olp.frequency.setValueAtTime(4000, t + 0.05); olp.frequency.exponentialRampToValueAtTime(180, t + 0.45);
    o.frequency.setValueAtTime(f, t + 0.05); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.45);
    og.gain.setValueAtTime(0.0001, t + 0.05); og.gain.linearRampToValueAtTime(v * 0.5, t + 0.07); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(olp); olp.connect(og); og.connect(out); o.start(t + 0.05); o.stop(t + 0.55);
    for (const dt of [0.02, rnd(0.5, 0.6)]) this._nz(t + dt, 'highpass', 3000, 0.7, v * 0.5, 0.015, out, null, 0.001);   // 乾いた「ちっ」
    this._duck(0.6, 1.2);
    s.onended = () => { try { bp.disconnect(); fl.disconnect(); g.disconnect(); lg.disconnect(); } catch (e) { } };
    o.onended = () => { try { olp.disconnect(); og.disconnect(); } catch (e) { } };
    setTimeout(() => { try { out.disconnect(); lp.disconnect(); p.out.disconnect(); sg.disconnect(); } catch (e) { } }, 1800);
  }

  // 吸い込む気配の1回分：ノイズが下から上へ、だんだん大きくなって、ぷつっと切れる（逆再生の残響のように）
  _inhale(t, d) {
    const c = this.ctx, len = 0.7 + 0.5 * (1 - d), v = 0.008 + 0.05 * Math.pow(d, 1.3), pan = rnd(-0.7, 0.7);
    const s = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain(), p = this._panner(pan);
    s.buffer = this.noiseLong; bp.type = 'bandpass'; bp.Q.value = 1.6 + 2 * d;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(1400 + 1800 * d, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + len); g.gain.linearRampToValueAtTime(0.0001, t + len + 0.04);
    s.connect(bp); bp.connect(g); g.connect(p.in); p.out.connect(this.dreadFx);
    s.start(t, Math.random() * 4); s.stop(t + len + 0.06);
    // 逆さまの鈴：倍音が下から立ち上がってきて、鳴る直前で消える
    const o = c.createOscillator(), og = c.createGain(), f = hz(this.F.root + 24) * rnd(0.97, 1.03);
    og.gain.setValueAtTime(0.0001, t + len * 0.4); og.gain.exponentialRampToValueAtTime(v * 0.25, t + len); og.gain.linearRampToValueAtTime(0.0001, t + len + 0.03);
    o.frequency.value = f; o.connect(og); og.connect(p.in); o.start(t + len * 0.4); o.stop(t + len + 0.05);
    s.onended = () => { try { bp.disconnect(); g.disconnect(); og.disconnect(); p.out.disconnect(); } catch (e) { } };
  }

  // ---------------------------------------------------------------- 第3便：大鐘の間（20層）
  // 大鐘を打った：低く長い鐘（12秒ほど。無明の遠い鐘と同じ倍音の並びの続き）。驚かせないよう、打ち始めは丸く
  //   いちばん低い音（hum）と基音は、コダマの鈴（hz(root+24)）のちょうど4・3オクターブ下。
  //   打った瞬間の鈴と、鐘の8倍の倍音が同じ高さで重なり、一つの音に聞こえる（コダマは大鐘の音から生まれた木霊）
  //   このあと BGM と水音を引き、心音だけを残す（次の biome / descend で戻る）
  greatBell() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (!this._gate('greatBell', 3)) return;
    this._duck(0.2, 3);
    this._greatVoice(hz(F.root + 24) / 8, t, 0.06, 12, 0, 2400, false);
    this._bell(hz(F.root + 24), t + 0.01, 0.035, 7, this.sfx, 0, 0.7);   // 鈴と同じ高さの芯：鈴の余韻を鐘の中で長く引き延ばす
    this._goldBell(hz(F.root + 24), t + 0.05, 0.03, 0, this.sfx);        // 無明で遠くに聞こえていた倍音が、ここで鳴る
    this._nz(t, 'lowpass', 300, 0.8, 0.03, 1.2, this.sfx, null, 0.02, 90);   // 水を押す低い圧
    // BGM を消して、心音だけ
    this._bq.on = true; this._bq.heart = 1; this._bq.fade = 0;
    const m = this.music.gain; m.cancelScheduledValues(t); m.setValueAtTime(m.value, t); m.setTargetAtTime(0, t + 0.4, 1.0);
    this.bedG.gain.setTargetAtTime(F.bedLv * 0.25, t + 0.4, 1.5);
    this._nextBeat = Math.max(this._nextBeat, t + 2.2);
  }

  // 鐘の残り音の1回：体の中から漏れる、こもった小さな鐘。onMoss=true（苔の上）なら鳴らさない
  bellResidue(onMoss) {
    if (onMoss) return;
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (!this._gate('bellResidue', 0.5)) return;
    this._greatVoice(hz(F.root + 12) * rnd(0.995, 1.005), t, 0.032, 2.4, rnd(-0.08, 0.08), 1700, false);
  }

  // 残り音が終わった：心音がゆっくり静まり、細い倍音が上へ抜けていく
  bellResidueEnd() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (this._bq.heart > 0 && !this._bq.fade) this._bq.fade = t;
    this._goldBell(hz(F.root + 36), t + 0.1, 0.01, 15, this.sfx);
  }

  // 遠くの音が鐘に届いた：鳴りはしない。鐘がかすかに唸るだけ。dist01：1=鐘に近い音
  bellHum(d) {
    const c = this.ctx, t = c.currentTime, F = this.F; d = clamp(num(d, 0.5), 0, 1);
    if (!this._gate('bellHum', 1.2)) return;
    this._greatVoice(hz(F.root - 12), t, 0.01 + 0.02 * d, 3.5, 0, 280, true);
  }

  // ---------------------------------------------------------------- 第3便：鐘裏（21〜29層）
  // 余韻の鐘：ふくらんで満ち、長く引く。この層で鳴るたびに、ほんの少しずつ低くなる（1回 −7セント、下限 −160セント）
  //   far=true：写し身の「遠い余韻」（小さく、こもって、残響が多い）
  yoin(far) {
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (!this._gate('yoin', 1.0)) return;
    const n = this._yoinN++, f = hz(F.root - 12) * Math.pow(2, -Math.min(160, 7 * n) / 1200);
    this._duck(far ? 0.75 : 0.55, 2);
    if (far) this._greatVoice(f, t, 0.035, 7, 0, 700, true);
    else {
      this._greatVoice(f, t, 0.07, 8.5, 0, 2000, true);
      this._goldBell(f * 4, t + 0.3, 0.012, 6, this.sfx);
    }
  }

  // 割れ鐘：欠けた小さな鐘。ずれた2音がぶつかってびりつき、まわりに小さな余韻が広がる
  crackedBell(pan, d) {
    const c = this.ctx, t = c.currentTime, F = this.F;
    pan = clamp(num(pan), -1, 1); d = clamp(num(d, 0.5), 0, 1);
    if (!this._gate('crackedBell', 0.3)) return;
    const f = hz(F.root + 19) * rnd(0.98, 1.02), v = 0.015 + 0.045 * d;
    this._bell(f, t, v, 1.4, this.sfx, pan, 0.5);
    this._bell(f * 1.034, t + 0.003, v * 0.8, 1.1, this.sfx, pan, 0.4);   // 割れ目：短2度より狭いずれでびりつく
    this._nz(t, 'bandpass', f * 2.1, 5, v * 0.5, 0.18, this.sfx, pan, 0.002);
    this._greatVoice(f / 2, t + 0.05, v * 0.35, 3.2, pan, 1100, true);
  }

  // 毎フレーム：いちばん近い鐘守。d01 1=すぐそば、moving＝余韻の間に動いている。呼ばれなくなったら 0.5 秒で静まる
  kanemori(d, moving) {
    const c = this.ctx; this._km.d = clamp(num(d), 0, 1); this._km.mv = !!moving; this._km.at = c.currentTime;
    this._applyPresence();
  }

  // ---------------------------------------------------------------- 第3便：写し身（30〜39層）
  // 毎フレーム：似姿。d01 1=すぐそば、pan は似姿の方角。自分の泳ぐ音を約 0.3 秒（半拍）遅れでなぞる
  nisugata(d, pan) {
    const c = this.ctx; this._ns.d = clamp(num(d), 0, 1); this._ns.pan = clamp(num(pan), -1, 1); this._ns.at = c.currentTime;
    this._applyPresence();
  }

  // 口真似の偽の鈴：本物とほとんど同じ高さ・形。でも少し高く（+28セント）、打ち始めの「ち」がなく、倍音がガラスに寄っている
  mimicBell(pan, d) {
    const c = this.ctx, t = c.currentTime + 0.01, F = this.F;
    pan = clamp(num(pan), -1, 1); d = clamp(num(d, 0.5), 0, 1);
    if (!this._gate('mimicBell', 0.3)) return;
    const f = hz(F.root + 24) * Math.pow(2, 28 / 1200), v = 0.03 + 0.08 * d;
    this._bell(f, t, v * 0.6, 1.9, this.sfx, pan, 0.45);
    this._glassTone(f, t, v * 0.45, 1.7, this.sfx, pan, 0.35);
  }

  // 徒泡に触れて息が減った：泡の音はしない。くぐもった「ぼふ」と、沈んでいく低い音だけ
  falseBubble() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (!this._gate('falseBubble', 0.5)) return;
    this._nz(t, 'lowpass', 380, 0.7, 0.045, 0.5, this.sfx, 0, 0.02, 120);
    this._osc('sine', 180, 70, t, 0.55, 0.028, this.sfx, null, 0.01);
    this._osc('sine', hz(F.root), hz(F.root - 1), t + 0.25, 0.7, 0.016, this.sfx, null, 0.05);
  }

  // 本物の気泡だまりが照らされた（QA4）：小さく短い「ぽこ、ぽこ」2〜3粒。徒泡は照らしても鳴らないので、それと見分ける手がかり
  //   delay：光が届くまでの秒（0〜0.5）、pan：−1〜1。1回の鈴で同時に何回呼ばれても、0.25秒のあいだに鳴らすのは3つまで
  bubbleLit(pan, delay) {
    const c = this.ctx, now = c.currentTime;
    pan = clamp(num(pan), -1, 1); delay = clamp(num(delay), 0, 1);
    const B = this._bl || (this._bl = { at: -9, n: 0 });
    if (now - B.at > 0.25) { B.at = now; B.n = 0; }
    if (B.n >= 3) return;
    const k = B.n++, t = now + delay + 0.02 + k * 0.03, v = 0.007 * (k ? 0.75 : 1);
    const n = Math.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const tt = t + i * rnd(0.06, 0.11), f = rnd(650, 1000) * (1 + i * 0.06);
      this._osc('sine', f, f * rnd(1.5, 1.9), tt, rnd(0.04, 0.06), v * rnd(0.7, 1), this.sfx, pan + rnd(-0.08, 0.08), 0.002);
    }
  }

  // ---------------------------------------------------------------- 第3便：還らず（40層〜）
  // 毎フレーム：いちばん近い灯喰い。d01 1=すぐそば。冷えた細い音と低い圧。呼ばれなくなったら 0.5 秒で静まる
  higui(d) {
    const c = this.ctx; this._hg.d = clamp(num(d), 0, 1); this._hg.at = c.currentTime;
    this._applyPresence();
  }

  // 水面の幻に触れて消えた：上へほどける細いきらめきが、何もなかったように消える
  mirage() {
    const c = this.ctx, t = c.currentTime;
    if (!this._gate('mirage', 0.8)) return;
    for (let i = 0; i < 3; i++) this._osc('sine', 2000 + i * 260, 3000 + i * 300, t + i * 0.06, 0.7, 0.005, this.sfx, rnd(-0.4, 0.4), 0.15);
    this._nz(t, 'highpass', 4200, 0.7, 0.004, 0.8, this.sfx, null, 0.3);
    this._osc('sine', 1500, 1180, t + 0.7, 0.9, 0.004, this.sfx, null, 0.2);
  }

  // 気配の音量を当てる（鐘守・似姿の方角・灯喰い）
  _applyPresence(force = false) {
    const K = this._km, H = this._hg;
    this._setP(this.kmG.gain, 0.05 * Math.pow(K.d, 1.4), 0.3, 'km', force);
    this._setP(this.kmMvG.gain, K.mv ? 0.035 * Math.pow(K.d, 1.1) : 0, K.mv ? 0.15 : 0.4, 'kmv', force);
    if (this.nsPan.in.pan) this._setP(this.nsPan.in.pan, this._ns.pan, 0.1, 'nsp', force);
    if (this._ns.d <= 0) this._setP(this.nsG.gain, 0, 0.2, 'ns', force);
    this._setP(this.hgG.gain, 0.012 * Math.pow(H.d, 1.5), 0.5, 'hg', force);
    this._setP(this.hgSubG.gain, 0.05 * H.d * H.d, 0.6, 'hgs', force);
    this._setP(this.hgF.frequency, 2600 - 1700 * H.d, 0.6, 'hgf', force);
  }

  // 大鐘の音色（倍音の並びは無明の遠い鐘 _goldBell の続き）。swell=true なら、ふくらむように立ち上がる（余韻）
  _greatVoice(f, t, vol, dur, pan, cut, swell) {
    const c = this.ctx; if (this._voices >= MAX_VOICES) return;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut; lp.Q.value = 0.5;
    const g = c.createGain(); g.gain.value = vol; g.connect(lp);
    const p = this._panner(pan); lp.connect(p.in); p.out.connect(this.sfx);
    const sg = this._sendFrom(g, swell ? 0.9 : 0.6);
    //   4倍・8倍（ちょうど2・3オクターブ上）を強めに入れてある。大鐘は f = 鈴の3オクターブ下で鳴らすので、
    //   8倍の音がコダマの鈴とまったく同じ高さになり、鈴の余韻が鐘の中へ溶けていく（design9 案1「木霊は、鐘へ還る」）
    const atk = swell ? 0.45 : 0.06, parts = [[0.5, 0.6, 1], [1, 1, 0.85], [1.19, 0.32, 0.5], [1.5, 0.18, 0.4], [2, 0.45, 0.6],
      [2.76, 0.4, 0.45], [4, 0.28, 0.5], [5.4, 0.15, 0.25], [8, 0.16, 0.55], [8.93, 0.05, 0.15]];
    let first = null;
    for (const [m, a, d] of parts) {
      const x = f * m; if (x > 12000 || x < 20) continue;
      for (const det of [0, 1.0016]) {   // わずかにずらした2本で、大鐘らしくゆっくりうなる
        const o = c.createOscillator(), og = c.createGain(), pd = Math.max(0.5, dur * d);
        o.frequency.value = det ? x * det : x;
        og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a * (det ? 0.5 : 1), t + atk); og.gain.exponentialRampToValueAtTime(0.0001, t + pd);
        o.connect(og); og.connect(g); o.start(t); o.stop(t + pd + 0.05);
        if (!first) { first = o; o.onended = () => { og.disconnect(); this._voices--; try { g.disconnect(); lp.disconnect(); p.out.disconnect(); sg.disconnect(); } catch (e) { } }; }
        else o.onended = () => og.disconnect();
      }
    }
    if (first) this._voices++;
  }

  // 大鐘のあとの静けさを解く（次の層・層帯へ移ったとき）
  _endBellQuiet() {
    if (!this._bq.on && !this._bq.heart) return;
    this._bq.on = false; this._bq.heart = 0; this._bq.fade = 0;
    const c = this.ctx; if (!c) return; const t = c.currentTime, m = this.music.gain;
    m.cancelScheduledValues(t); m.setValueAtTime(m.value, t); m.setTargetAtTime(1, t + 0.5, 1.6);
  }

  // 自分の息（還らずの BGM）：吸う・吐く
  _breathIn(t, v, out = this.hushBed) { this._nz(t, 'bandpass', 800, 0.8, v, 1.4, out, null, 1.0, 1500); }
  _breathOut(t, v, out = this.hushBed) { this._nz(t, 'bandpass', 1300, 0.7, v * 0.8, 2.0, out, null, 0.25, 550); }

  // 遠くの浅瀬帯の旋律：音を drop 個抜いて、遅く、少しずつ低くずれながら。こもって、残響の奥から
  _farTheme(t) {
    const c = this.ctx, F = this.F, sc = FLOORS[0].scale, root = FLOORS[0].root;
    const theme = [0, 1, 2, 4, 3, 2, 1, 0], step = 0.95;
    const holes = new Set(); while (holes.size < Math.min(F.drop, 3)) holes.add(1 + Math.floor(Math.random() * (theme.length - 2)));
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300; lp.Q.value = 0.4; lp.connect(this.music); lp._mus = true;
    theme.forEach((d, i) => {
      if (holes.has(i)) return;   // 抜けた音（間だけが残る）
      const f = hz(root + 12 + sc[((d % 5) + 5) % 5] + 12 * Math.floor(d / 5)) * Math.pow(2, -3 * i / 1200);
      this._bell(f, t + i * step, 0.016, 3.2, lp, rnd(-0.5, 0.5), 0.9, false, true);
    });
    setTimeout(() => { try { lp.disconnect(); } catch (e) { } }, (theme.length * step + 5) * 1000);
  }

  // 鐘裏の振り子：時を数える、こもった小さな刻み（左右に振れる）
  _tick(t, pan) {
    const F = this.F;
    this._osc('sine', hz(F.root + 31), hz(F.root + 30.6), t, 0.12, 0.0065, this.music, pan, 0.002);
    this._nz(t, 'bandpass', 2400, 4, 0.0025, 0.02, this.music, pan, 0.001);
  }

  // ---------------------------------------------------------------- 鳴り石
  stoneThrow() {
    const c = this.ctx, t = c.currentTime;
    this._nz(t, 'bandpass', 500, 1.5, 0.03, 0.28, this.sfx, 0, 0.05, 1600); // 水を切る「ひゅっ」
    this._osc('sine', 300, 520, t, 0.08, 0.015, this.sfx, 0, 0.004);
  }

  // 着地：岩に当たる「こつん」＋鳴り石の木琴のような響き。強さで音量と余韻、pan で左右
  stoneLand(s, pan) {
    const c = this.ctx, t = c.currentTime; s = clamp(num(s, 0.6), 0, 1); pan = clamp(num(pan), -1, 1);
    const F = this.F, f = hz(F.root + 19), vol = 0.04 + 0.08 * s;
    this._nz(t, 'lowpass', 700, 0.8, vol * 0.8, 0.07, this.sfx, pan, 0.002);
    this._osc('sine', 160, 90, t, 0.12, vol * 0.7, this.sfx, pan, 0.002);
    const out = c.createGain(); out.gain.value = 1; const p = this._panner(pan);
    out.connect(p.in); p.out.connect(this.sfx); const sg = this._sendFrom(out, 0.3 + 0.4 * s);
    for (const [m, a, d] of [[1, 1, 1], [2.42, 0.4, 0.4], [3.9, 0.18, 0.2]]) this._osc('sine', f * m, 0, t + 0.01, (0.6 + 1.6 * s) * d, vol * a, out, null, 0.002);
    setTimeout(() => { try { out.disconnect(); p.out.disconnect(); sg.disconnect(); } catch (e) { } }, (2.5 + 2 * s) * 1000);
    this._echoSrc = { f, vol: vol * 0.8, dur: 0.8 + 1.4 * s, t };
  }

  // ---------------------------------------------------------------- 割れ壁・泣き貝・遺り鈴・恵み
  // 割れ壁が崩れる：ひびが走る「ぴしぴし」→ 崩れ落ちる「ごろっ」→ 水中で鈍く転がる「ころ…ころ」（約1.4秒）
  crackBreak(s, pan) {
    const c = this.ctx, t = c.currentTime; s = clamp(num(s, 0.6), 0, 1); pan = clamp(num(pan), -1, 1);
    if (!this._gate('crack', 0.15)) return;
    const v = 0.04 + 0.07 * s;
    // ひび：細い乾いた音が速く続く（だんだん間隔が詰まる）
    let tt = t;
    for (let i = 0; i < 6; i++) {
      this._nz(tt, 'bandpass', rnd(2500, 4800), 4, v * rnd(0.35, 0.6), 0.03, this.sfx, pan + rnd(-0.15, 0.15), 0.001);
      tt += 0.06 - i * 0.007;
    }
    // 崩れ落ちる：低い塊のノイズ＋沈む胴鳴り
    const t1 = t + 0.22;
    this._nz(t1, 'lowpass', 900, 0.8, v * 1.1, 0.55, this.sfx, pan, 0.01, 180);
    this._osc('sine', 95, 45, t1, 0.5, v * 0.9, this.sfx, pan, 0.006);
    // 水中で転がる：こもった「ころ」がまばらに、小さく遠ざかる
    for (let i = 0; i < 5; i++) {
      const tr = t1 + 0.3 + i * rnd(0.14, 0.24), k = 1 - i / 6;
      this._osc('sine', rnd(150, 240), rnd(90, 120), tr, 0.1, v * 0.45 * k, this.sfx, pan + rnd(-0.25, 0.25), 0.003);
      this._nz(tr, 'lowpass', 500, 0.7, v * 0.25 * k, 0.07, this.sfx, pan, 0.002);
    }
    this._bubbles(t1 + 0.15, 4, 0.9, 0.008);
    this._duck(0.75, 0.8);
  }

  // 泣き貝：か細く震える高い声。高い音からすすり泣くように半音ずつ下がる（約1.8秒）。d 1=近い
  weep(d) {
    const c = this.ctx, t = c.currentTime; d = clamp(num(d), 0, 1);
    if (d <= 0.01 || !this._gate('weep', 1.0)) return;
    const F = this.F, vol = 0.006 + 0.03 * Math.pow(d, 1.2);
    const out = c.createGain(); out.gain.value = 1;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800 + 2600 * d; lp.Q.value = 0.5;
    out.connect(lp); lp.connect(this.sfx); const sg = this._sendFrom(out, 0.55 + 0.3 * (1 - d)); // 遠いほど残響が多い
    // 声：正弦波＋細い倍音。速い震え（6Hz）
    const f0 = hz(F.root + 31), o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), g2 = c.createGain();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * 1.02, t + 0.25);
    o.frequency.setTargetAtTime(f0 * Math.pow(2, -1 / 12), t + 0.6, 0.12);  // 短2度下へ
    o.frequency.setTargetAtTime(f0 * Math.pow(2, -2 / 12), t + 1.15, 0.2);  // さらに下へ、消えながら
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 6.2; vg.gain.value = f0 * 0.012;
    vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.detune);
    o2.type = 'triangle'; o2.frequency.setValueAtTime(f0 * 2, t); o2.frequency.setTargetAtTime(f0 * 2 * Math.pow(2, -2 / 12), t + 0.9, 0.3);
    g2.gain.value = 0.12;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.18); g.gain.setValueAtTime(vol, t + 0.5);
    g.gain.linearRampToValueAtTime(vol * 0.55, t + 0.62); g.gain.linearRampToValueAtTime(vol * 0.85, t + 0.8); // しゃくり上げ
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(out);
    for (const x of [o, o2, vib]) { x.start(t); x.stop(t + 1.85); }
    // かすれた息
    this._nz(t, 'bandpass', f0 * 1.5, 2, vol * 0.25, 1.4, out, null, 0.2);
    o.onended = () => { try { g.disconnect(); g2.disconnect(); vg.disconnect(); } catch (e) { } };
    setTimeout(() => { try { out.disconnect(); lp.disconnect(); sg.disconnect(); } catch (e) { } }, 2600);
  }

  // 遺り鈴を拾う：昔の誰かの古い鈴。くすんで温かい（高い倍音を削り、わずかに割れたうなり）＋その階層の和音がふわっと
  relic() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (!this._gate('relic', 0.3)) return;
    this._duck(0.5, 2.2);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.6; lp.connect(this.sfx);
    const f = hz(F.root + 12);
    this._bell(f, t, 0.1, 3.8, lp, 0, 0.55, true);
    this._bell(f * 1.012, t + 0.01, 0.045, 3.0, lp, 0, 0.4, true);     // 縁の欠けたうなり
    this._bell(f * 2.03, t + 0.02, 0.02, 1.6, lp, 0, 0.3);
    this._nz(t, 'bandpass', 900, 1.5, 0.02, 0.12, this.sfx, 0, 0.002);  // 錆びた「かさっ」
    for (const s of F.shells) this._pad(hz(F.root + s), t + 0.5, 2.6, 0.011, 1200, this.sfx);
    setTimeout(() => { try { lp.disconnect(); } catch (e) { } }, 5000);
  }

  // 遺り鈴が鈴の波に答える：delay 秒後に、relic と同じくすんだ古い鈴を小さく。pan で左右
  relicAnswer(delay, pan) {
    const c = this.ctx, F = this.F;
    const t = c.currentTime + clamp(num(delay), 0, 5); pan = clamp(num(pan), -1, 1);
    if (!this._gate('relicAns', 0.25)) return;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300; lp.Q.value = 0.6; lp.connect(this.sfx);
    const f = hz(F.root + 12);
    this._bell(f, t, 0.06, 2.6, lp, pan, 0.6, true);
    this._bell(f * 1.012, t + 0.01, 0.025, 2.0, lp, pan, 0.45, true);  // 縁の欠けたうなり
    this._nz(t, 'bandpass', 900, 1.5, 0.008, 0.08, this.sfx, pan, 0.002);
    setTimeout(() => { try { lp.disconnect(); } catch (e) { } }, (clamp(num(delay), 0, 5) + 3.5) * 1000);
  }

  // 恵みの選択画面が開く：静かな和音（貝3つの音）と、遠くの小さな鈴
  boonShow() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    if (!this._gate('boonShow', 0.5)) return;
    this._duck(0.6, 2.5);
    for (const s of F.shells) this._pad(hz(F.root + 12 + s), t + 0.05, 3.0, 0.012, 1600, this.sfx);
    this._pad(hz(F.root), t + 0.05, 3.0, 0.012, 600, this.sfx);
    this._bell(hz(F.root + 36), t + 0.6, 0.018, 2.2, this.sfx, 0.3, 0.7);
  }

  // 恵みを選んだ：短く澄んだ鈴2音（i で音を変える）
  boonPick(i) {
    const c = this.ctx, t = c.currentTime, F = this.F;
    i = Math.abs(Math.floor(num(i))) % 3;
    if (!this._gate('boonPick', 0.2)) return;
    const f = hz(F.root + 24 + F.shells[i]);
    this._bell(f, t, 0.08, 1.4, this.sfx, 0, 0.45);
    this._bell(f * 2, t + 0.09, 0.03, 0.9, this.sfx, 0, 0.5);
  }

  // ---------------------------------------------------------------- ミミナリ・心音
  // 毎フレーム：いちばん近いミミナリ。dist01 1=すぐそば。呼ばれなくなったら 0.5 秒で静まる
  creature(d, chasing) {
    const c = this.ctx; d = clamp(num(d), 0, 1);
    this._cr.d = d; this._cr.chase = !!chasing; this._cr.at = c.currentTime;
    this._applyCreature();
  }

  _applyCreature() {
    const { d, chase } = this._cr;
    this._setP(this.crG.gain, 0.11 * Math.pow(d, 1.6) * (chase ? 1.25 : 1), 0.25, 'cr');
    this._setP(this.crF.frequency, 80 + 170 * d + (chase ? 40 : 0), 0.3, 'crf');
    const r = Math.max(0, (d - 0.55) / 0.45);
    this._setP(this.ringG.gain, 0.0035 * r * r * (chase ? 1 : 0.5), 0.4, 'ring');
  }

  // 捕まった：くぐもった「ぼわん」と沈む音。全体を一瞬こもらせる（怖がらせすぎない）
  caught() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    this._duck(0.25, 2.2);
    const m = this.muffle.frequency; m.cancelScheduledValues(t); m.setValueAtTime(m.value, t);
    m.exponentialRampToValueAtTime(450, t + 0.08); m.setTargetAtTime(18000, t + 0.9, 0.5);
    this._osc('sine', 110, 38, t, 0.7, 0.2, this.sfx, null, 0.005);
    this._nz(t, 'lowpass', 500, 0.7, 0.08, 0.6, this.sfx, null, 0.01, 120);
    [12, 11, 7].forEach((s, k) => this._bell(hz(F.root + s), t + 0.25 + k * 0.22, 0.05, 1.8, this.sfx, 0, 0.6));
    this._resetStates();
  }

  // 息が少ない（0〜1）。毎フレーム（少なくとも1秒に1回）。0 で止める
  breath(low) {
    const c = this.ctx; low = clamp(num(low), 0, 1);
    if (low > 0.02 && this._br.v <= 0.02) this._br.next = c.currentTime + 0.05;
    this._br.v = low; this._br.at = c.currentTime;
  }

  // 気泡だまりで吸い直した：上る泡＋ふわっと明るい和音
  bubble() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    this._bubbles(t, 12, 0.9, 0.018);
    this._nz(t, 'bandpass', 900, 0.7, 0.03, 0.5, this.sfx, 0, 0.08, 2600);
    for (const s of F.shells) this._pad(hz(F.root + 12 + s), t + 0.1, 1.4, 0.01, 2400, this.sfx);
    this._br.v = 0;
  }

  // 息を潜める：BGM と水音を絞り、自分の心音だけを残す
  hush(on) {
    const c = this.ctx, t = c.currentTime; this.hushOn = !!on;
    this.hushG.gain.setTargetAtTime(on ? 0.12 : 1, t, on ? 0.5 : 0.9);
    this.hushBed.gain.setTargetAtTime(on ? 0.4 : 1, t, on ? 0.5 : 0.9);
    this.swimBus.gain.setTargetAtTime(on ? 0 : 1, t, 0.15);
    if (on) this._nextBeat = Math.max(this._nextBeat, t + 0.3);
  }

  // 毎フレーム：水を掻く音（0〜1）。呼ばれなくなったら 0.3 秒で静まる
  swim(v) {
    const c = this.ctx; v = clamp(num(v), 0, 1);
    this._sw.v = v; this._sw.at = c.currentTime;
    this._setP(this.swG.gain, 0.03 * Math.pow(v, 1.3), 0.12, 'sw');
    this._setP(this.swF.frequency, 550 + 600 * v, 0.2, 'swf');
    this._setP(this.swLfo.frequency, 0.9 + 1.6 * v, 0.3, 'swl');
  }

  // ---------------------------------------------------------------- 結果・UI
  clear() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    this._duck(0.3, 4.5); this._resetStates();
    const seq = [0, 1, 2, 3, 4, 5, 7];
    seq.forEach((d, k) => this._bell(hz(F.root + 12 + this._deg(d, F)), t + k * 0.12, k === seq.length - 1 ? 0.1 : 0.07, 3, this.sfx, -0.3 + k * 0.1, 0.6));
    for (const s of [0, 7, 12, F.shells[2], 19]) this._pad(hz(F.root + s), t + 0.8, 3.2, 0.012, 2200, this.sfx);
  }

  gameOver() {
    const c = this.ctx, t = c.currentTime, F = this.F;
    this._duck(0.3, 5); this._resetStates();
    [4, 2, 1, -1].forEach((d, k) => this._bell(hz(F.root + 12 + this._deg(d, F)), t + k * 0.45, 0.06, 2.8, this.sfx, 0, 0.7));
    this._bell(hz(F.root - 12), t + 1.9, 0.07, 4.5, this.sfx, 0, 0.8, true);
  }

  ui() {
    const c = this.ctx, t = c.currentTime;
    if (!this._gate('ui', 0.06)) return;
    this._osc('sine', 1320, 1240, t, 0.12, 0.04, this.sfx, null, 0.002);
    this._osc('sine', 1320 * 2.76, 0, t, 0.04, 0.008, this.sfx, null, 0.001);
  }

  // ---------------------------------------------------------------- BGM の層
  setLayers(n) {
    this.layers = clamp(Math.floor(num(n)), 0, 3);
    this._applyLayers(false);
  }

  _applyLayers(instant) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    for (let i = 1; i <= 3; i++) {
      const on = this.layers >= i;
      this.layerG[i].gain.setTargetAtTime(on ? 1 : 0, t, instant ? 0.05 : on ? 1.2 : 1.6);
      if (!on && this._layerUntil[i] === Infinity) this._layerUntil[i] = t + 6;
      if (on) this._layerUntil[i] = Infinity;
    }
  }

  // 予約係：BGM の歩み・水滴・心音・息の警告・泳ぎの泡・毎フレーム系の止め忘れ
  _pump() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    // 毎フレーム系が途切れたら静める
    if (this._ch.v > 0 && now - this._ch.at > 0.3) this.charge(0);
    if (this._sw.v > 0 && now - this._sw.at > 0.3) this.swim(0);
    if (this._cr.d > 0 && now - this._cr.at > 0.5) { this._cr.d = 0; this._applyCreature(); }
    if (this._br.v > 0 && now - this._br.at > 2) this._br.v = 0;
    if (this._km.d > 0 && now - this._km.at > 0.5) { this._km.d = 0; this._km.mv = false; this._applyPresence(); }
    if (this._ns.d > 0 && now - this._ns.at > 0.5) { this._ns.d = 0; this._applyPresence(); }
    if (this._hg.d > 0 && now - this._hg.at > 0.5) { this._hg.d = 0; this._applyPresence(); }
    this._dread(now);

    // 似姿：自分の泳ぎを 0.1 秒ごとに記録し、3つ前（約 0.3 秒＝半拍）の強さでなぞる
    const NS = this._ns; NS.hist.push(this._sw.v); if (NS.hist.length > 4) NS.hist.shift();
    if (NS.d > 0) {
      const lag = NS.hist[0] || 0;
      this._setP(this.nsG.gain, (0.03 * Math.pow(lag, 1.3) + 0.003) * Math.pow(NS.d, 1.2), 0.12, 'ns');
      this._setP(this.nsF.frequency, (550 + 600 * lag) * 0.85, 0.2, 'nsf');
      this._setP(this.nsLfo.frequency, 0.9 + 1.6 * lag, 0.3, 'nsl');
    }

    // BGM
    if (this._nextStep < now - 0.3) this._nextStep = now + 0.05;
    while (this._nextStep < now + LOOKAHEAD) { this._scheduleStep(this._nextStep, this._step++); this._nextStep += this.F.step; }
    const FB = this.F;

    // 水滴：洞窟のどこかで「ぽちゃん」（響き堂は多く明るく、深いほど少なく低く）
    if (now >= this._nextDrip) {
      const lowK = FB.biome === 'abyss' ? 0.6 : FB.biome === 'void' ? 0.45 : 1;
      const f = rnd(1100, 1900) * lowK, pan = rnd(-0.8, 0.8), v = (this.hushOn ? 0.004 : 0.009) * FB.dripV;
      this._osc('sine', f, f * 1.6, now + 0.05, 0.07, v, this.hushBed, pan, 0.002);
      if (Math.random() < 0.4) this._osc('sine', f * 0.8, f * 1.3, now + rnd(0.25, 0.5), 0.05, v * 0.4, this.hushBed, pan, 0.002);
      this._nextDrip = now + rnd(FB.drip[0], FB.drip[1]);
    }

    // 不安の種（深淵・無明）：ときどき、どこからともなく低いうねりや、ずれた音がふくらんで消える。深いほど多い
    if (FB.unease > 0 && !this._nextUnease) this._nextUnease = now + rnd(8, 16);
    if (FB.unease > 0 && now >= this._nextUnease) {
      const t = now + 0.1, r = Math.random(), pan = rnd(-0.9, 0.9);
      if (r < 0.45) this._nz(t, 'bandpass', rnd(180, 400), 4, 0.012 + 0.012 * FB.unease, rnd(2.5, 4), this.hushBed, pan, 1.6, rnd(90, 160));
      else if (r < 0.8) { const f = hz(FB.root - 12 + [1, 6, 11][Math.floor(Math.random() * 3)]); this._osc('sine', f, f * Math.pow(2, rnd(-0.6, -0.2) / 12), t, rnd(3, 5), 0.012 + 0.01 * FB.unease, this.hushBed, pan, 1.8); }
      else this._farBell(hz(FB.root + 31), t, 0.012, FB.detune + 20, this.hushBed);
      this._nextUnease = now + rnd(14, 30) / (0.5 + FB.unease);
    } else if (!FB.unease) this._nextUnease = 0;

    // 深淵の遠い心音（約40BPM）：こもって遠く、層の数に関係なく鳴る（自分の心音・ミミナリの心音とは別の、底の気配）
    if (FB.heart) {
      if (this._nextFarBeat < now) this._nextFarBeat = now + 0.1;
      if (this._nextFarBeat < now + LOOKAHEAD) {
        const t = this._nextFarBeat, v = 0.035 * FB.heart * (this.hushOn ? 0.5 : 1);
        this._osc('sine', 48, 34, t, 0.22, v, this.hushBed, null, 0.02);
        this._osc('sine', 44, 32, t + 0.24, 0.2, v * 0.55, this.hushBed, null, 0.02);
        this._nextFarBeat = t + 1.5;
      }
    }

    // ウツロの気配：吸い込む音を、近いほど頻繁に
    if (this._ut.d > 0 && now - this._ut.at > 0.5) this._ut.d = 0;
    if (this._ut.d > 0.01) {
      if (this._ut.next < now) this._ut.next = now + 0.05;
      if (this._ut.next < now + LOOKAHEAD) {
        const t = this._ut.next; this._inhale(t, this._ut.d);
        this._ut.next = t + (0.7 + 0.5 * (1 - this._ut.d)) + rnd(0.6, 1.6) * (1.4 - this._ut.d);
      }
    }

    // 心音：ミミナリが近いほど速く大きく。息を潜めている間は自分の静かな心音
    const d = this._cr.d, chase = this._cr.chase;
    // 大鐘のあと：心音だけが残る（約64BPM）。残り音が終わると 8 秒かけて遅く小さくなって消える
    const BQ = this._bq;
    if (BQ.heart > 0 && BQ.fade) { BQ.heart = Math.max(0, 1 - (now - BQ.fade) / 8); if (!BQ.heart) BQ.fade = 0; }
    const bqV = BQ.heart > 0 ? 0.065 * BQ.heart : 0;
    const crV = d > 0.08 ? 0.085 * Math.pow(d, 1.2) : 0, hushV = this.hushOn ? 0.05 : 0, hv = Math.max(crV, hushV, bqV);
    if (hv > 0) {
      if (this._nextBeat < now) this._nextBeat = now + 0.05;
      if (this._nextBeat < now + LOOKAHEAD) {
        const t = this._nextBeat;
        this._heart(t, hv);
        const iv = crV >= hv && crV > 0 ? (1.3 - 0.85 * d) * (chase ? 0.85 : 1) : bqV >= hv ? 0.94 + 0.5 * (1 - BQ.heart) : 1.0;
        this._nextBeat = t + iv;
      }
    }

    // 息の警告：小さな泡が漏れる「ぽこ」。少ないほど頻繁に
    const low = this._br.v;
    if (low > 0.02 && now >= this._br.next) {
      const v = 0.012 + 0.03 * low;
      this._bubbles(now + 0.03, 1 + (low > 0.6 ? 1 : 0), 0.15, v);
      if (low > 0.7) this._osc('sine', hz(this.F.root), 0, now + 0.03, 0.35, 0.02 * low, this.sfx, null, 0.05);
      this._br.next = now + (1.6 - 1.0 * low);
    }

    // 還らず：BGM の代わりに、自分の息（吸って、吐いて）。ときどき遠くで浅瀬帯の旋律が、音を抜いて遅く
    if (FB.breathBgm && !this._bq.on) {
      if (now >= this._nextBreathBgm) {
        const v = this.hushOn ? 0.006 : 0.012;
        this._breathIn(now + 0.05, v); this._breathOut(now + 1.6, v);
        this._nextBreathBgm = now + rnd(4.8, 6.4);
      }
    }
    if (FB.farTheme) {
      if (!this._nextTheme) this._nextTheme = now + rnd(12, 20);
      if (now >= this._nextTheme) { this._farTheme(now + 0.1); this._nextTheme = now + rnd(32, 50); }
    } else this._nextTheme = 0;

    // 泳いでいるときの小さな泡
    if (this._sw.v > 0.35 && !this.hushOn && now >= this._nextSwimPop) {
      this._bubbles(now + 0.02, 1, 0.1, 0.006 * this._sw.v);
      this._nextSwimPop = now + rnd(0.6, 1.6) / this._sw.v;
    }
  }

  _scheduleStep(t, k) {
    const F = this.F, bar = Math.floor(k / 16), s = k % 16, ch = PROG[bar % PROG.length];
    const now = this.ctx.currentTime, L = F.step * 16;   // 1小節の長さ（秒）
    const det = () => (F.detune ? rnd(-F.detune, F.detune) : 0);
    const fq = (semi) => hz(semi) * Math.pow(2, det() / 1200);
    if (this._bq.on) return;   // 大鐘のあと：BGM は鳴らさない（心音だけ）
    // 鐘裏：振り子が時を数える（1拍ごと、左右に振れる）。層の数に関係なく鳴る
    if (F.count && s % 2 === 0) this._tick(t, s % 4 === 0 ? -0.35 : 0.35);
    // 写し身：旋律に、半拍遅れて少し高い「写し」が反対側からついてくる。層の数に関係なく鳴る
    if (F.canonP && bar % 8 !== 7 && this._rhythm.includes(s) && Math.random() < F.canonP) {
      this._mel = clamp(this._mel + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)], 4, 11);
      const f = fq(F.root + 12 + this._deg(this._mel, F)), pan = rnd(-0.5, 0.5);
      this._bell(f, t, 0.02, 2.6, this.music, pan, 0.5, false, true);
      this._bell(f * Math.pow(2, 18 / 1200), t + F.step, 0.013, 2.3, this.music, -pan, 0.5, false, true);
    }
    // 層1：小節頭の和音（響き堂＝空5度のオルガン、深淵＝低い密集和音）
    if (s === 0 && now < this._layerUntil[1] + 6 && this.layers >= 1) {
      if (F.pad === 'hollow') for (const x of [0, 7, 14]) this._rubGlass(hz(F.root + x + this._deg(ch[0], F)), t + rnd(0, 0.6), L * 1.15, 0.0065, this.layerG[1], rnd(-0.4, 0.4), 0);
      else if (F.pad === 'cluster' && bar % 2 === 0) for (const x of [-12, -11, -6]) this._pad(hz(F.root + x), t, L * 1.6, 0.011, 260, this.layerG[1]);
    }
    // 遠い鐘の倍音（無明）：n 小節ごとに、確率で1回だけ。層の数に関係なく鳴る（無明は BGM の層がほぼ無いので）
    if (F.toll && s === 0 && bar % F.toll === 0 && bar > 0 && Math.random() < F.tollP) {
      this._goldBell(fq(F.root + 24 + [0, 7, 12][Math.floor(Math.random() * 3)]), t, 0.024, F.detune, this.music);
    }
    // 層2：アルペジオ（1拍ごと、裏はときどき）。楽器は層帯で替わる
    if (F.arp !== 'none' && now < this._layerUntil[2] && (s % 2 === 0 || Math.random() < 0.3) && Math.random() < F.arpP) {
      const pat = [0, 1, 2, 3, 2, 1, 0, 2], idx = pat[(s >> 1) % pat.length];
      const d = idx < 3 ? ch[idx] : ch[0] + 5, pan = (s % 4 < 2 ? -0.3 : 0.3);
      if (F.arp === 'bowl') { if (s % 4 === 0) this._bowl(fq(F.root + this._deg(d, F)), t, 0.022, 6, this.layerG[2], pan * 1.6, 0); }   // 1拍おきの脈
      else if (F.arp === 'box') this._box(hz(F.root + 24 + this._deg(d, F)), t, 0.018, this.layerG[2], pan);
      else if (F.arp === 'glass') this._glassTone(fq(F.root + 24 + this._deg(d, F)), t, 0.011, 3.2, this.layerG[2], pan * 1.6, 0, true);
      else if (F.arp === 'low') this._lowPluck(fq(F.root + 12 + F.mus + this._deg(d, F)), t, pan, F.cut);
      else this._pluck(hz(F.root + 12 + this._deg(d, F)), t, pan, F.cut * 1.6);
    }
    // 層3：旋律（近い音へ歩く）。深いほどまばらで、無明では音程が揺れる
    if (s === 0) this._rhythm = RHYTHMS[Math.floor(Math.random() * RHYTHMS.length)];
    if (now < this._layerUntil[3] && bar % 8 !== 7 && this._rhythm.includes(s) && Math.random() < F.melP) {
      this._mel = clamp(this._mel + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)], 4, 11);
      const f = fq(F.root + 12 + F.mus + this._deg(this._mel, F)), pan = rnd(-0.3, 0.3);
      if (F.mel === 'rub') this._rubGlass(f, t, F.step * 10, 0.014, this.layerG[3], pan, 0);
      else if (F.mel === 'scrape') this._scrape(hz(F.root + [1, 6, 11, 13][Math.floor(Math.random() * 4)]), t, 0.02, rnd(2, 3.5), this.layerG[3], pan * 2);
      else if (F.mel === 'box') this._box(f * 2, t, 0.026, this.layerG[3], pan);
      else if (F.mel === 'none') { /* 無明：旋律なし */ }
      else if (F.mel === 'glass') this._glassTone(f * 2, t, 0.02, 4.5, this.layerG[3], pan, 0, true);
      else if (F.mel === 'dark') this._darkBell(f, t, 0.04, 4, this.layerG[3], pan);
      else if (F.mel === 'far') this._farBell(f * 2, t, 0.022, F.detune, this.layerG[3]);
      else this._bell(f, t, 0.03, 2.8, this.layerG[3], pan, 0, false, true);
    }
  }


  // 不穏な層（予約係から 0.1 秒ごと）。気配 d と追跡を、近づくときは早め・離れるときはゆっくり（数秒）なぞる
  //   lv：近さ（入り 約1秒／抜け 約2.5秒の時定数）、ch：追跡（入り 0.6秒／抜け 3秒）
  _dread(now) {
    const R = this._dr, dt = clamp(now - R.t, 0, 0.5); R.t = now;
    const tgt = Math.pow(clamp((this._cr.d - 0.05) / 0.95, 0, 1), 1.3), tch = this._cr.chase && this._cr.d > 0 ? 1 : 0;
    R.lv += (tgt - R.lv) * (1 - Math.exp(-dt / (tgt > R.lv ? 1.0 : 2.5)));
    R.ch += (tch - R.ch) * (1 - Math.exp(-dt / (tch > R.ch ? 0.6 : 3.0)));
    if (R.lv < 1e-4) R.lv = 0; if (R.ch < 1e-4) R.ch = 0;
    this._applyDread(0.12);
    const lv = R.lv, ch = R.ch * lv, F = this.F;
    // 追跡中だけ：低い短2度を行き来する歩み（追われるほど速い）
    if (ch > 0.05) {
      if (R.nextOst < now) R.nextOst = now + 0.05;
      if (R.nextOst < now + LOOKAHEAD) {
        const t = R.nextOst, f = hz(F.root - 24 + (R.ostK++ % 2));
        this._osc('triangle', f, f * 0.985, t, 0.42, 0.035 * ch, this.dreadFx, null, 0.012);
        this._osc('sine', f * 0.5, 0, t, 0.3, 0.024 * ch, this.dreadFx, null, 0.01);
        R.nextOst = t + (0.72 - 0.32 * lv);
      }
    } else R.ostK = 0;
    // 近いときだけ：ときどき息のような「すぅ…」が左右のどこかで漏れる
    const wk = clamp((lv - 0.45) / 0.55, 0, 1);
    if (wk > 0.02 && now >= R.nextWh) {
      const f = rnd(900, 2600);
      this._nz(now + 0.05, 'bandpass', f, 6, 0.016 * wk, rnd(0.2, 0.5), this.dreadFx, rnd(-0.9, 0.9), 0.12, f * rnd(0.6, 1.4));
      R.nextWh = now + rnd(0.9, 2.6) * (1 - 0.4 * R.ch);
    }
  }

  _applyDread(tc) {
    const t = this.ctx.currentTime, lv = this._dr.lv, ch = this._dr.ch;
    this.drLowG.gain.setTargetAtTime(Math.pow(lv, 0.8) * (1 + 0.25 * ch), t, tc);
    this.drLowF.frequency.setTargetAtTime(110 + 120 * lv + 60 * ch, t, tc);
    const sk = Math.pow(clamp((lv - 0.15) / 0.85, 0, 1), 1.2);
    this.drStrG.gain.setTargetAtTime(sk * (0.8 + 0.3 * ch), t, tc);
    this.drStrF.frequency.setTargetAtTime(420 + 700 * lv + 350 * ch, t, tc);
    this.drTrem.frequency.setTargetAtTime(0.3 + 6.2 * ch, t, tc * 2);
    this.drTremG.gain.setTargetAtTime(0.15 + 0.35 * ch, t, tc);
    this.drWhG.gain.setTargetAtTime(Math.pow(clamp((lv - 0.45) / 0.55, 0, 1), 1.5), t, tc);
  }

  _resetStates() {
    this._dr.lv = 0; this._dr.ch = 0; this._applyDread(0.4); // 捕まった・階層移動・結果では不穏な層を早めに抜く
    this._br.v = 0; this._cr.d = 0; this._applyCreature();
    this._ch.v = 0; this._setP(this.chG.gain, 0, 0.08, 'ch', true);
    this._km.d = 0; this._ns.d = 0; this._hg.d = 0; this._applyPresence(true);
  }

  // ---------------------------------------------------------------- 部品
  _deg(d, F) { return F.scale[((d % 5) + 5) % 5] + 12 * Math.floor(d / 5); }

  // ベル：基音＋鐘らしい倍音。高い倍音ほど早く消える。send > 0 なら残響へ（余韻の長さで量を変えるため個別に）
  _bell(freq, t, vol, dur, out, pan = 0, send = 0, low = false, isMusic = false) {
    const c = this.ctx;
    if (this._voices >= (isMusic ? MUSIC_VOICES : MAX_VOICES)) return;
    const g = c.createGain(); g.gain.value = vol;
    const p = this._panner(pan); g.connect(p.in); p.out.connect(out);
    let sg = null; if (send > 0) { sg = c.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(this._sendOf(out)); }
    const parts = low ? [[1, 1, 1], [2.0, 0.3, 0.6], [2.98, 0.15, 0.4], [4.1, 0.08, 0.25]]
      : [[1, 1, 1], [2.0, 0.22, 0.55], [2.76, 0.32, 0.38], [5.4, 0.1, 0.2], [8.93, 0.035, 0.1]];
    let first = null;
    for (const [m, a, d] of parts) {
      const f = freq * m; if (f > 14000) continue;
      const o = c.createOscillator(), og = c.createGain(), pd = Math.max(0.1, dur * d);
      o.frequency.value = f; if (m === 2.0) o.detune.value = 4;
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a, t + (low ? 0.02 : 0.004)); og.gain.exponentialRampToValueAtTime(0.0001, t + pd);
      o.connect(og); og.connect(g); o.start(t); o.stop(t + pd + 0.05);
      if (!first) { first = o; o.onended = () => { og.disconnect(); this._voices--; g.disconnect(); p.out.disconnect(); if (sg) sg.disconnect(); }; }
      else o.onended = () => og.disconnect();
    }
    if (first) this._voices++;
  }

  // ガラスの響き（響き堂の楽器・響き水晶）：倍音の少ない澄んだ正弦波＋ガラスらしい非整数の倍音。ゆっくり立ち上がり長く残る
  _glassTone(freq, t, vol, dur, out, pan = 0, send = 0, isMusic = false) {
    const c = this.ctx;
    if (this._voices >= (isMusic ? MUSIC_VOICES : MAX_VOICES)) return;
    const g = c.createGain(); g.gain.value = vol;
    const p = this._panner(pan); g.connect(p.in); p.out.connect(out);
    let sg = null; if (send > 0) { sg = c.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(this._sendOf(out)); }
    let first = null;
    for (const [m, a, d] of [[1, 1, 1], [2.32, 0.18, 0.45], [4.25, 0.07, 0.22], [6.63, 0.03, 0.12]]) {
      const f = freq * m; if (f > 14000) continue;
      const o = c.createOscillator(), og = c.createGain(), pd = Math.max(0.15, dur * d);
      o.frequency.value = f;
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a, t + 0.012); og.gain.exponentialRampToValueAtTime(0.0001, t + pd);
      o.connect(og); og.connect(g); o.start(t); o.stop(t + pd + 0.05);
      if (!first) { first = o; o.onended = () => { og.disconnect(); this._voices--; g.disconnect(); p.out.disconnect(); if (sg) sg.disconnect(); }; }
      else o.onended = () => og.disconnect();
    }
    if (first) this._voices++;
  }

  // ワイングラスの縁を擦る音（響き堂の旋律・水晶の残り香）：ゆっくりふくらみ、わずかに揺れ、ゆっくり消える
  _rubGlass(f, t, L, vol, out, pan = 0, send = 0) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const g = c.createGain(), p = this._panner(pan), o = c.createOscillator(), o2 = c.createOscillator(), g2 = c.createGain();
    const vib = c.createOscillator(), vg = c.createGain();
    vib.frequency.value = rnd(4.2, 5.4); vg.gain.value = f * 0.0025; vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
    o.frequency.value = f; o2.frequency.value = f * 2.001; g2.gain.value = 0.12;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + L * 0.35); g.gain.setValueAtTime(vol, t + L * 0.55); g.gain.linearRampToValueAtTime(0.0001, t + L);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(p.in); p.out.connect(out);
    const sg = send > 0 ? this._sendFrom(g, send, this._sendOf(out)) : null;
    for (const x of [o, o2, vib]) { x.start(t); x.stop(t + L + 0.05); }
    this._voices++;
    o.onended = () => { this._voices--; try { g.disconnect(); g2.disconnect(); vg.disconnect(); p.out.disconnect(); if (sg) sg.disconnect(); } catch (e) { } };
  }

  // シンギングボウル：やわらかく打って、ずれた倍音どうしがゆっくりうなりながら長く残る
  _bowl(f, t, vol, dur, out, pan = 0, send = 0) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const g = c.createGain(); g.gain.value = vol; const p = this._panner(pan); g.connect(p.in); p.out.connect(out);
    const sg = send > 0 ? this._sendFrom(g, send, this._sendOf(out)) : null;
    let first = null;
    for (const [m, a, d] of [[1, 1, 1], [1.004, 0.7, 0.95], [2.71, 0.35, 0.55], [2.716, 0.25, 0.5], [5.1, 0.08, 0.25]]) {
      const o = c.createOscillator(), og = c.createGain(), pd = dur * d;
      o.frequency.value = f * m;
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a, t + 0.04); og.gain.exponentialRampToValueAtTime(0.0001, t + pd);
      o.connect(og); og.connect(g); o.start(t); o.stop(t + pd + 0.05);
      if (!first) { first = o; o.onended = () => { og.disconnect(); this._voices--; try { g.disconnect(); p.out.disconnect(); if (sg) sg.disconnect(); } catch (e) { } }; }
      else o.onended = () => og.disconnect();
    }
    this._nz(t, 'bandpass', f * 3, 2, vol * 0.15, 0.04, out, pan, 0.002);   // 撞木が当たる柔らかい「こ」
    this._voices++;
  }

  // オルゴール（凪の間）：細い金属の歯。すぐ消える高い倍音＋やわらかい基音
  _box(f, t, vol, out, pan = 0) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const g = c.createGain(), p = this._panner(pan), o = c.createOscillator(), o2 = c.createOscillator(), g2 = c.createGain();
    o.frequency.value = f; o2.frequency.value = f * 4.2;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    g2.gain.setValueAtTime(0.3, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(p.in); p.out.connect(out);
    o.start(t); o2.start(t); o.stop(t + 1.65); o2.stop(t + 0.15);
    this._voices++;
    o.onended = () => { this._voices--; try { g.disconnect(); g2.disconnect(); p.out.disconnect(); } catch (e) { } };
  }

  // 金属を擦る音（深淵）：ノイズを細い共鳴に通し、ゆっくり音程をずらしながら軋ませる
  _scrape(f, t, vol, dur, out, pan = 0) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const s = c.createBufferSource(), g = c.createGain(), p = this._panner(pan);
    s.buffer = this.noiseLong; g.connect(p.in); p.out.connect(out);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const bands = [1, 2.37, 3.91].map((m) => {
      const b = c.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = 40;
      b.frequency.setValueAtTime(f * m, t); b.frequency.linearRampToValueAtTime(f * m * rnd(0.96, 1.03), t + dur);
      s.connect(b); b.connect(g); return b;
    });
    const sg = this._sendFrom(g, 0.6, this._sendOf(out));
    s.start(t, Math.random() * 3); s.stop(t + dur + 0.05);
    this._voices++;
    s.onended = () => { this._voices--; try { bands.forEach((b) => b.disconnect()); g.disconnect(); p.out.disconnect(); sg.disconnect(); } catch (e) { } };
  }

  // 遠い鐘の倍音（無明・金色）：大鐘の高い倍音だけが、遠くからかすかに届く。dt＝音程の揺れ（セント）
  _goldBell(f, t, vol, dt, out) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.connect(out);
    const g = c.createGain(); g.gain.value = vol; g.connect(lp);
    const sg = this._sendFrom(g, 1.0, this._sendOf(out)), ff = f * Math.pow(2, rnd(-dt, dt) / 1200);
    let first = null;
    for (const [m, a, d] of [[1, 0.5, 1], [2.76, 1, 0.8], [5.4, 0.45, 0.5], [8.93, 0.15, 0.3]]) {
      const x = ff * m; if (x > 12000) continue;
      const o = c.createOscillator(), og = c.createGain(), pd = 7 * d;
      o.frequency.value = x;
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a, t + 0.2); og.gain.exponentialRampToValueAtTime(0.0001, t + pd);
      o.connect(og); og.connect(g); o.start(t); o.stop(t + pd + 0.05);
      if (!first) { first = o; o.onended = () => { og.disconnect(); this._voices--; try { g.disconnect(); lp.disconnect(); sg.disconnect(); } catch (e) { } }; }
      else o.onended = () => og.disconnect();
    }
    this._voices++;
  }

  // 深淵の旋律：低くこもった鐘（倍音を削る）
  _darkBell(f, t, vol, dur, out, pan) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.8; lp.connect(out);
    this._bell(f, t, vol, dur, lp, pan, 0, true, true);
    setTimeout(() => { try { lp.disconnect(); } catch (e) { } }, (t - c.currentTime + dur + 0.5) * 1000);
  }

  // 無明の鈴：遠く、こもり、音程が少しずれたまま下へ垂れていく。dt＝ずれ（セント）
  _farBell(f, t, vol, dt, out = null) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 0.5; lp.connect(out || this.layerG[3]);
    const g = c.createGain(), o = c.createOscillator(), o2 = c.createOscillator(), dur = 5;
    const ff = f * Math.pow(2, rnd(-dt, dt) / 1200);
    o.frequency.setValueAtTime(ff, t); o.frequency.linearRampToValueAtTime(ff * Math.pow(2, -rnd(10, 25 + dt) / 1200), t + dur);
    o2.frequency.setValueAtTime(ff * 1.007, t); o2.frequency.linearRampToValueAtTime(ff * 0.995, t + dur);   // うなり
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const sg = this._sendFrom(g, 0.9, this._sendOf(out || this.layerG[3]));
    o.connect(g); o2.connect(g); g.connect(lp);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
    this._voices++;
    o.onended = () => { this._voices--; try { g.disconnect(); lp.disconnect(); sg.disconnect(); } catch (e) { } };
  }

  // 深淵のアルペジオ：低い三角波をこもらせて、ゆっくり消す
  _lowPluck(f, t, pan, cut) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const p = this._panner(pan), lp = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator();
    lp.type = 'lowpass'; lp.frequency.value = cut; lp.Q.value = 1.2; g.connect(lp); lp.connect(p.in); p.out.connect(this.layerG[2]);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    o.type = 'triangle'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + 2.45);
    this._voices++;
    o.onended = () => { this._voices--; g.disconnect(); lp.disconnect(); p.out.disconnect(); };
  }

  // 層帯の残響を足す（send から入り、bus へ。戻り値は出口の音量）
  _addVerb(sec, dark, tail) {
    const c = this.ctx, v = c.createConvolver(), g = c.createGain();
    v.buffer = this._makeIR(c, sec, dark, tail); g.gain.value = 0;
    this.sendIn.connect(v); v.connect(g); g.connect(this.bus);
    return g;
  }

  _pluck(f, t, pan, cut) {
    const c = this.ctx; if (this._voices >= MUSIC_VOICES) return;
    const p = this._panner(pan), lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.frequency.value = cut; g.connect(lp); lp.connect(p.in); p.out.connect(this.layerG[2]);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.024, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    const o = c.createOscillator(), o2 = c.createOscillator(), g2 = c.createGain();
    o.frequency.value = f; o2.frequency.value = f * 3.01; o2.type = 'sine';
    g2.gain.setValueAtTime(0.3, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); o2.connect(g2); g2.connect(g);
    o.start(t); o2.start(t); o.stop(t + 1.45); o2.stop(t + 0.25);
    this._voices++;
    o.onended = () => { this._voices--; g2.disconnect(); g.disconnect(); lp.disconnect(); p.out.disconnect(); };
  }

  // 和音の1音：わずかにずらした三角波2本＋ローパス
  _pad(f, t, L, vol, cut, out) {
    const c = this.ctx, g = c.createGain(), fl = c.createBiquadFilter();
    fl.type = 'lowpass'; fl.frequency.value = cut; fl.Q.value = 0.4;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + L * 0.3); g.gain.linearRampToValueAtTime(0, t + L);
    fl.connect(g); g.connect(out);
    let n = 2;
    for (const d of [-6, 6]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = d;
      o.connect(fl); o.start(t); o.stop(t + L + 0.05);
      o.onended = () => { if (--n === 0) { fl.disconnect(); g.disconnect(); } };
    }
  }

  // 心音「どくん、どっ」
  _heart(t, v) {
    this._osc('sine', 62, 40, t, 0.18, v, this.heartBus, null, 0.008);
    this._nz(t, 'lowpass', 160, 0.7, v * 0.35, 0.08, this.heartBus, null, 0.004);
    this._osc('sine', 55, 38, t + 0.16, 0.15, v * 0.55, this.heartBus, null, 0.008);
  }

  // 泡：短く上がる正弦波を n 個、span 秒の中に
  _bubbles(t, n, span, vol) {
    for (let i = 0; i < n; i++) {
      const tt = t + (n > 1 ? (i / n) * span + rnd(0, span / n) : 0), f = rnd(500, 900) * (1 + i * 0.04);
      this._osc('sine', f, f * rnd(1.6, 2.2), tt, rnd(0.04, 0.07), vol * rnd(0.6, 1), this.sfx, rnd(-0.4, 0.4), 0.002);
    }
  }

  _osc(type, f0, f1, t, dur, vol, out, pan = null, atk = 0.004) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 > 0 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = pan === null ? null : this._panner(pan);
    o.connect(g); if (p) { g.connect(p.in); p.out.connect(out); } else g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
    o.onended = () => { g.disconnect(); if (p) p.out.disconnect(); };
  }

  _nz(t, type, f, q, vol, dur, out, pan = null, atk = 0.004, f1 = 0) {
    const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = dur > 0.8 ? this.noiseLong : this.noise;
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f1 > 0 && f1 !== f) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = pan === null ? null : this._panner(pan);
    s.connect(fl); fl.connect(g); if (p) { g.connect(p.in); p.out.connect(out); } else g.connect(out);
    s.start(t, Math.random() * Math.max(0, s.buffer.duration - dur - 0.05)); s.stop(t + dur + 0.02);
    s.onended = () => { fl.disconnect(); g.disconnect(); if (p) p.out.disconnect(); };
  }

  // ずっと鳴るノイズ（床・気配・泳ぎ）。lfoHz > 0 ならフィルタをゆっくり揺らす。戻り値はフィルタ
  _loopNoise(type, f, q, vol, out, lfoHz = 0, lfoAmt = 0) {
    const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseLong; s.loop = true;
    fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = vol;
    s.connect(fl); fl.connect(g); g.connect(out); s.start(0, Math.random() * 5);
    if (lfoHz > 0) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = lfoHz; lg.gain.value = lfoAmt; l.connect(lg); lg.connect(fl.frequency); l.start(); }
    return fl;
  }

  // 毎フレーム呼ばれる値の更新：変化が小さい・間隔が短いときは予約を積まない
  _setP(param, v, tc, key, force = false) {
    const c = this.ctx, now = c.currentTime, u = this._upd[key];
    if (!force && u && Math.abs(u.v - v) <= Math.max(1e-4, Math.abs(v) * 0.02)) return;
    if (!force && u && now - u.t < 0.04 && v !== 0) return;
    param.setTargetAtTime(v, now, tc);
    this._upd[key] = { v, t: now };
  }

  _gate(name, gap) {
    const now = this.ctx.currentTime, l = this._last[name];
    if (l !== undefined && now - l < gap) return false;
    this._last[name] = now; return true;
  }

  _panner(v) {
    const c = this.ctx;
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(v, -1, 1); return { in: p, out: p }; }
    const g = c.createGain(); return { in: g, out: g };
  }

  _sendFrom(node, amt, to = this.send) { const g = this.ctx.createGain(); g.gain.value = amt; node.connect(g); g.connect(to); return g; }
  // 出口 out が音楽の組なら音楽の送り、それ以外（効果音の組・途中のフィルタ）は効果音の送り
  _sendOf(out) { return out && out._mus ? this.vMusS : this.vSfxS; }

  // ---------------------------------------------------------------- 音量（設定画面）
  // 0〜1 → 実際の倍率。v*v（約 -6dB で 0.5 の位置、0 で無音）。耳には直線より自然に聞こえる
  _curve(v) { v = clamp(num(v, 1), 0, 1); return v * v; }

  setVolume(o) {
    if (!o || typeof o !== 'object') return;
    for (const k of ['master', 'music', 'sfx']) if (typeof o[k] === 'number' && Number.isFinite(o[k])) this._vol[k] = clamp(o[k], 0, 1);
    this._applyVolume(0.04);
  }

  getVolume() { return { ...this._vol }; }

  _applyVolume(tc) {
    const c = this.ctx; if (!c || !this.master) return;
    const t = c.currentTime, V = this._vol, m = this._curve(V.music), s = this._curve(V.sfx);
    const set = (p, v) => { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.setTargetAtTime(v, t, tc); };
    set(this.master.gain, MASTER_VOL * this._curve(V.master));
    set(this.vMus.gain, m); set(this.vMusS.gain, m);
    set(this.vSfx.gain, s); set(this.vSfxS.gain, s);
  }

  // スライダーを動かしたときの確かめ音：弱く短い鈴。0.12 秒以内の連打は鳴らさない
  previewSfx() {
    const c = this.ctx;
    if (c.state === 'suspended' && !document.hidden) c.resume?.();
    if (!this._gate('previewSfx', 0.12)) return;
    const t = c.currentTime + 0.01, f = hz(this.F.root + 24);
    this._bell(f, t, 0.05, 0.6, this.sfx, 0, 0.12);
    this._bell(f * 1.004, t + 0.004, 0.015, 0.45, this.sfx, 0, 0);
  }

  _duck(depth, hold) {
    const c = this.ctx, t = c.currentTime, g = this.duckG.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.setTargetAtTime(depth, t, 0.08); g.setTargetAtTime(1, t + hold, 1.0);
  }

  _visibility() {
    const c = this.ctx; if (!c || c.state === 'closed') return;
    clearTimeout(this._visTimer);
    if (document.hidden) {
      this.vis.gain.setTargetAtTime(0, c.currentTime, 0.1);
      this._visTimer = setTimeout(() => { if (document.hidden) c.suspend?.(); }, 500);
    } else {
      const p = c.state === 'suspended' ? c.resume?.() : null;
      const fadeIn = () => this.vis.gain.setTargetAtTime(1, this.ctx.currentTime, 0.3);
      if (p && p.then) p.then(fadeIn, fadeIn); else fadeIn();
    }
  }

  _noiseBuf(c, sec) {
    const b = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  // 残響の形：dark＝暗さ（0.35 が水、小さいほど明るい）、tail＝消え方（小さいほど長く残る）
  _makeIR(c, sec, dark = 0.35, tail = 2.2) {
    const len = Math.floor(c.sampleRate * sec), pre = Math.floor(c.sampleRate * 0.025);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = pre; i < len; i++) {
        const x = (i - pre) / (len - pre), k = Math.min(0.97, dark + x * 0.6); // 後ろほど暗い
        lp = lp * k + (Math.random() * 2 - 1) * (1 - k);
        d[i] = lp * Math.pow(1 - x, tail) * (1.4 + x * 2);
      }
    }
    return ir;
  }
}

const S = new Sound();
// 呼び出し口：init 前は何もしない。中の例外は外に出さない
const wrap = (name) => (...a) => {
  if (!S.ctx) return;
  try { S[name](...a); } catch (e) { if (globalThis.__sndDebug) console.warn('[snd]', name, e); }
};
const NAMES = ['ping', 'echoes', 'charge', 'shellAnswer', 'pickup', 'setLayers', 'gateOpen', 'descend', 'stoneThrow', 'stoneLand',
  'creature', 'caught', 'breath', 'bubble', 'hush', 'swim', 'clear', 'gameOver', 'ui',
  'crackBreak', 'weep', 'relic', 'relicAnswer', 'boonShow', 'boonPick', 'biome', 'crystal', 'utsuro', 'utsuroEat', 'shellSong', 'previewSfx',
  'greatBell', 'bellResidue', 'bellResidueEnd', 'bellHum', 'yoin', 'crackedBell', 'kanemori', 'nisugata', 'mimicBell', 'falseBubble', 'higui', 'mirage', 'bubbleLit'];

export const snd = {
  init() { try { S.init(); } catch (e) { /* 音が出なくても遊べる */ } },
  // 音量は init 前でも受け付ける（値を覚えておき、init で反映）
  setVolume(o) { try { S.setVolume(o); } catch (e) { if (globalThis.__sndDebug) console.warn('[snd] setVolume', e); } },
  getVolume() { return { ...S._vol }; },
};
for (const n of NAMES) snd[n] = wrap(n);

// テストページ用（main.js からは使わない）：内部の状態を読む
export const sndDebug = {
  stats() {
    const c = S.ctx; if (!c) return { ctx: 'none' };
    return {
      state: c.state, time: +c.currentTime.toFixed(2), voices: S._voices, echoVoices: S._echoVoices,
      floor: S.floor, biome: S.F.biome, biomeK: S.F.k, step: S.F.step, root: S.F.root, voidVoices: S.F.voicesLeft, utsuro: S._ut.d, layers: S.layers,
 hush: S.hushOn, compReduction: +num(S.comp.reduction).toFixed(2),
      layerGain: S.layerG.slice(1).map((g) => +g.gain.value.toFixed(3)), duck: +S.duckG.gain.value.toFixed(3),
      hushGain: +S.hushG.gain.value.toFixed(3), creatureGain: +S.crG.gain.value.toFixed(4), chargeGain: +S.chG.gain.value.toFixed(4),
      swimGain: +S.swG.gain.value.toFixed(4), breath: S._br.v, muffle: Math.round(S.muffle.frequency.value),
      dread: { lv: +S._dr.lv.toFixed(3), chase: +S._dr.ch.toFixed(3), low: +S.drLowG.gain.value.toFixed(3), str: +S.drStrG.gain.value.toFixed(3),
        whisper: +S.drWhG.gain.value.toFixed(3), trem: +S.drTrem.frequency.value.toFixed(2) },
      vol: { set: { ...S._vol }, master: +S.master.gain.value.toFixed(4), music: +S.vMus.gain.value.toFixed(4), musicSend: +S.vMusS.gain.value.toFixed(4),
        sfx: +S.vSfx.gain.value.toFixed(4), sfxSend: +S.vSfxS.gain.value.toFixed(4) },
      deep: { bellQuiet: S._bq.on, bellHeart: +S._bq.heart.toFixed(3), music: +S.music.gain.value.toFixed(3), yoinN: S._yoinN,
        kanemori: +S.kmG.gain.value.toFixed(4), kanemoriMove: +S.kmMvG.gain.value.toFixed(4), nisugata: +S.nsG.gain.value.toFixed(4),
        higui: +S.hgG.gain.value.toFixed(4), shift: S.F.shift, drop: S.F.drop, greatHz: +(hz(S.F.root + 24) / 8).toFixed(2), suzuHz: +hz(S.F.root + 24).toFixed(2) },
    };
  },
  // 出力の瞬間ピーク（0〜1）。sec 秒のあいだ測る
  peak(sec = 1) {
    const c = S.ctx; if (!c) return Promise.resolve(0);
    if (!S._an) { S._an = c.createAnalyser(); S._an.fftSize = 2048; S.master.connect(S._an); }
    const buf = new Float32Array(S._an.fftSize); let pk = 0;
    return new Promise((res) => {
      const t0 = performance.now();
      const tick = () => {
        S._an.getFloatTimeDomainData(buf);
        for (let i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i]));
        if (performance.now() - t0 < sec * 1000) setTimeout(tick, 20); else res(+pk.toFixed(4));
      };
      tick();
    });
  },
  limits: { MAX_VOICES, MUSIC_VOICES, ECHO_PER_CALL, ECHO_MAX },
};
