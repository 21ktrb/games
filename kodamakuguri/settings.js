// settings.js（柏木担当）：設定画面と用語・説明画面。中身・保存・開閉をここにまとめる
//
// main.js から使うもの
//   import { settings, markSeen } from './settings.js';
//   settings.calm      … 「画面のゆれ・点滅を弱める」（true/false）。main.js が描画で読む
//   markSeen(cat, id)  … 棲むもの・異変・恵み・隠した用語に出会ったときに呼ぶ。cat は 'foe' / 'anomaly' / 'boon' / 'term'
//                         id は glossary.js の id（異変＝anomalies.js、恵み＝features.js、敵＝miminari／utsuro、
//                         用語＝glossary.js で hidden:true の項目。例 markSeen('term', 'oogane')）
// index.html から使うもの
//   <button class="btn sub" data-open="settings">設定</button>
//   <button class="btn sub" data-open="glossary">用語・説明</button>
//   を開きたいオーバーレイ（#title・#pause など）の中に置くだけ。閉じると、そのオーバーレイに戻る
//
// 保存：localStorage の kodamakuguri-v1 の中の settings: {master, music, sfx, mute, calm} と
//       seen: {foe:[], anomaly:[], boon:[], term:[]}。ほかの項目（最深記録など）は読んだまま書き戻すだけで触らない
// 音：audio.js（鈴森）の snd.setVolume({master, music, sfx})（0〜1。init 前でも覚えている）・snd.previewSfx()。
//     消音は master を 0 にして渡す（元の master は settings に残す）。audio.js が無くても動く

const STORE_KEY = 'kodamakuguri-v1';
const DEFAULTS = { master: 1, music: 1, sfx: 1, mute: false, calm: false };
const SEEN_CATS = ['foe', 'anomaly', 'boon', 'term'];
// GLOSSARY の cat（英字の id・日本語の名前のどちらでも）→ seen の入れ物
const SEEN_KEY = {
  foe: 'foe', '棲むもの': 'foe',
  anomaly: 'anomaly', '異変': 'anomaly',
  boon: 'boon', '恵み': 'boon',
};
// 用語（term）は、hidden:true の項目だけ出会うまで伏せる（第3便の用語）。タブ全体は伏せないので SEEN_KEY には入れない
const TERM_SEEN = { term: 'term', '用語': 'term' };

// ---------- 保存 ----------
function loadStore() { try { const o = JSON.parse(localStorage.getItem(STORE_KEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function saveStore(o) { try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) { } }
const clamp01 = v => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

function readSettings() {
  const s = loadStore().settings || {};
  return {
    master: clamp01(s.master) ?? DEFAULTS.master,
    music: clamp01(s.music) ?? DEFAULTS.music,
    sfx: clamp01(s.sfx) ?? DEFAULTS.sfx,
    mute: typeof s.mute === 'boolean' ? s.mute : DEFAULTS.mute,
    calm: typeof s.calm === 'boolean' ? s.calm : DEFAULTS.calm,
  };
}
export const settings = readSettings();
function saveSettings() {
  const st = loadStore();
  st.settings = { master: settings.master, music: settings.music, sfx: settings.sfx, mute: settings.mute, calm: settings.calm };
  saveStore(st);
}

function readSeen() {
  const s = loadStore().seen || {};
  const out = {};
  for (const k of SEEN_CATS) out[k] = Array.isArray(s[k]) ? s[k].filter(x => typeof x === 'string') : [];
  return out;
}
const seen = readSeen();
// 出会ったものを記録する（同じものは1回だけ）。遊びを止めないように、失敗しても何もしない
export function markSeen(cat, id) {
  try {
    const k = SEEN_KEY[cat] || TERM_SEEN[cat];
    if (!k || id == null) return;
    id = String(id);
    if (seen[k].includes(id)) return;
    seen[k].push(id);
    const st = loadStore();
    st.seen = { ...(st.seen && typeof st.seen === 'object' ? st.seen : {}), [k]: seen[k].slice() };
    saveStore(st);
  } catch (e) { }
}

// ---------- 音 ----------
let snd = null;
import('./audio.js').then(m => { snd = (m && m.snd) || null; applyVolume(); }).catch(() => { snd = null; });
function applyVolume() {
  try { snd?.setVolume?.({ master: settings.mute ? 0 : settings.master, music: settings.music, sfx: settings.sfx }); } catch (e) { }
}
function previewSfx() { try { snd?.previewSfx?.(); } catch (e) { } }   // 連打は audio.js 側で間引く
function uiSound() { try { snd?.ui?.(); } catch (e) { } }

export function setMute(on) {
  settings.mute = !!on;
  applyVolume(); saveSettings(); refreshSettingsUI();
  toast(settings.mute ? '音を消した' : '音を戻した');
}
export function toggleMute() { setMute(!settings.mute); }
export function setCalm(on) {
  settings.calm = !!on;
  document.body.classList.toggle('calm', settings.calm);
  saveSettings(); refreshSettingsUI();
}

// ---------- 見た目（index.html のオーバーレイ・ボタンに合わせる） ----------
const CSS = `
.overlay.panel { z-index: 12; background: radial-gradient(ellipse at center, rgba(8, 16, 34, 0.9), rgba(5, 7, 15, 0.97)); touch-action: pan-y; }
.overlay.panel { --pt: max(24px, 7vh, env(safe-area-inset-top, 0px)); align-items: flex-start; padding-top: var(--pt); padding-bottom: max(16px, env(safe-area-inset-bottom)); }
.overlay.panel .card { max-width: 520px; text-align: left; padding: 4px 2px 8px; margin: 0 auto; }
.overlay.panel h2 { text-align: center; margin-bottom: 14px; }
.pnl-sec { border: 1px solid rgba(127, 232, 255, 0.18); background: rgba(10, 22, 44, 0.55); border-radius: 8px; padding: 12px 14px; margin: 0 0 12px; }
.pnl-head { color: var(--dim); font-size: 12px; letter-spacing: 0.3em; margin: 0 0 8px; }
.pnl-row { display: flex; align-items: center; gap: 10px; min-height: 40px; }
.pnl-row label { flex: 0 0 4.5em; font-size: 14px; }
.pnl-row input[type=range] { flex: 1; min-width: 0; accent-color: var(--cyan); height: 28px; cursor: pointer; touch-action: pan-x; }
.pnl-row .val { flex: 0 0 2.6em; text-align: right; font-variant-numeric: tabular-nums; color: var(--ink); font-size: 14px; }
.pnl-row.dim label, .pnl-row.dim .val { color: var(--dim); }
button.tgl { font: inherit; display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 44px; margin-top: 4px;
  background: transparent; color: var(--ink); border: 0; border-top: 1px solid rgba(127, 232, 255, 0.1); padding: 8px 0 4px; cursor: pointer; text-align: left; font-size: 14px; }
.pnl-head + button.tgl { border-top: 0; }
button.tgl .sw { flex: 0 0 auto; min-width: 3.6em; text-align: center; border: 1px solid rgba(127, 232, 255, 0.45); border-radius: 999px; padding: 2px 10px; font-size: 13px; color: var(--dim); }
button.tgl[aria-pressed=true] .sw { background: rgba(127, 232, 255, 0.2); border-color: var(--cyan); color: #ffffff; }
.pnl-row input[type=range]:focus-visible, button.tgl:focus-visible, .pnl-tabs button:focus-visible, .gl-list button:focus-visible { outline: 1px solid var(--cyan); outline-offset: 2px; }
.pnl-note { color: var(--dim); font-size: 12px; line-height: 1.6; margin: 2px 0 0; }
.pnl-foot { text-align: center; margin-top: 6px; }
.pnl-foot .hint { color: var(--dim); font-size: 12px; margin-top: 8px; }
.overlay.panel .touch { display: none; }
body.touch .overlay.panel .pc { display: none; }
body.touch .overlay.panel .touch { display: inline; }
body.touch .overlay.panel .gl-text.touch { display: block; }
/* タブは上に貼りつける（下までスクロールしても切り替えられる。千早 L-5） */
.pnl-tabs { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin: 0 0 12px; position: sticky; top: calc(env(safe-area-inset-top, 0px) - var(--pt)); z-index: 1;
  padding: 8px 0; background: rgba(6, 11, 24, 0.96); border-bottom: 1px solid rgba(127, 232, 255, 0.08); }
.pnl-tabs button { font: inherit; font-size: 14px; color: var(--dim); background: transparent; border: 1px solid rgba(127, 232, 255, 0.3); border-radius: 6px; padding: 6px 12px; cursor: pointer; letter-spacing: 0.08em; }
body.touch .pnl-tabs button { min-height: 44px; }
.pnl-tabs button[aria-selected=true] { color: #ffffff; border-color: var(--cyan); background: rgba(127, 232, 255, 0.15); }
@media (max-width: 420px) { .pnl-tabs { gap: 5px; } .pnl-tabs button { font-size: 13px; padding: 5px 9px; letter-spacing: 0.02em; } }
.gl-count { color: var(--dim); font-size: 12px; text-align: right; margin: -4px 0 6px; }
.gl-list { list-style: none; margin: 0; padding: 0; }
.gl-list button { font: inherit; width: 100%; text-align: left; background: transparent; color: var(--ink); border: 0; border-bottom: 1px solid rgba(127, 232, 255, 0.1);
  padding: 10px 6px; min-height: 44px; cursor: pointer; font-family: var(--mincho); font-size: 16px; letter-spacing: 0.08em; display: flex; justify-content: space-between; gap: 8px; }
.gl-list li:last-child button { border-bottom: 0; }
.gl-list button:hover { background: rgba(127, 232, 255, 0.08); }
.gl-list button.locked { color: var(--dim); }
.gl-list button .from { font-family: var(--gothic); font-size: 12px; color: var(--dim); align-self: center; white-space: nowrap; }
.gl-detail h3 { font-family: var(--mincho); font-size: 22px; letter-spacing: 0.16em; margin: 0 0 4px; color: #ffffff; font-weight: 600; text-shadow: 0 0 12px rgba(127, 232, 255, 0.45); }
.gl-detail .from { color: var(--dim); font-size: 12px; margin-bottom: 10px; }
.gl-text { font-family: var(--mincho); font-size: 15px; line-height: 1.9; white-space: pre-wrap; margin: 0 0 8px; }
.gl-text.op { font-family: var(--gothic); font-size: 14px; border-left: 2px solid rgba(127, 232, 255, 0.4); padding-left: 10px; }
.gl-text.op::before { content: '操作　'; color: var(--dim); font-size: 12px; }
button.btn.sub.gl-back { display: block; margin: 0 0 18px; min-height: 40px; }   /* 見出しとの間をあける（千早 L-3） */
/* スライダーのつまみを24pxに（指でつかみやすく。千早 L-8） */
.pnl-row input[type=range] { -webkit-appearance: none; appearance: none; background: transparent; height: 36px; }
.pnl-row input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: rgba(127, 232, 255, 0.25); }
.pnl-row input[type=range]::-moz-range-track { height: 4px; border-radius: 2px; background: rgba(127, 232, 255, 0.25); }
.pnl-row input[type=range]::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--cyan); }
.pnl-row input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 24px; height: 24px; margin-top: -10px; border-radius: 50%; background: #dff8ff; border: 2px solid var(--cyan); box-shadow: 0 0 8px rgba(127, 232, 255, 0.5); }
.pnl-row input[type=range]::-moz-range-thumb { width: 22px; height: 22px; border-radius: 50%; background: #dff8ff; border: 2px solid var(--cyan); }
.pnl-row.dim input[type=range]::-webkit-slider-thumb { background: #7d8fae; border-color: #7d8fae; box-shadow: none; }
/* 360×640 などやや低い縦画面：設定が1画面に収まるよう少し詰める（柏木・千早 QA3 L-7） */
@media (max-height: 720px) and (min-height: 461px) {
  .overlay.panel { --pt: max(14px, env(safe-area-inset-top, 0px)); }
  .overlay.panel h2 { margin-bottom: 8px; }
  .pnl-sec { padding: 6px 12px; margin-bottom: 8px; }
  .pnl-head { margin-bottom: 2px; }
  .pnl-row { min-height: 34px; }
  button.tgl { min-height: 36px; padding-top: 4px; margin-top: 2px; }
}
/* 横向きなど低い画面では詰める（千早 L-9） */
@media (max-height: 460px) {
  .overlay.panel { --pt: 10px; }
  .overlay.panel h2 { font-size: 22px; margin-bottom: 6px; }
  .pnl-sec { padding: 6px 12px; margin-bottom: 8px; }
  .pnl-row { min-height: 34px; }
  .pnl-note { display: none; }
  .pnl-foot .hint { display: none; }
}
button.btn.sub { font-size: 13px; padding: 5px 14px; border-color: rgba(127, 232, 255, 0.45); color: var(--dim); letter-spacing: 0.08em; margin: 0 4px; }
button.btn.sub:hover { color: #ffffff; }
/* タイトル・ひと休みの「設定」「用語・説明」：指で押せる高さ44px（QA 千早 M-5・L-10） */
.pnl-open { margin-top: 14px; display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; }
.pnl-open button.btn.sub { min-height: 44px; min-width: 108px; font-size: 14px; margin: 0; }
/* ひと休み：「タイトルへ」と取り違えないよう、区切り線で離す */
#pause .pnl-open { margin-top: 22px; padding-top: 22px; border-top: 1px solid rgba(127, 232, 255, 0.16); max-width: 280px; margin-left: auto; margin-right: auto; }
#pnlToast { position: fixed; left: 50%; top: max(14px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 30; pointer-events: none;
  background: rgba(5, 7, 15, 0.8); border: 1px solid rgba(127, 232, 255, 0.35); border-radius: 6px; color: var(--ink); font-size: 13px; padding: 5px 14px;
  opacity: 0; transition: opacity .25s; }
#pnlToast.show { opacity: 1; }
body.calm h1, body.calm h1.lit { transition: none; }
body.calm .tapstart { animation: none; }
`;

const SETTINGS_HTML = `
<div class="card" role="dialog" aria-modal="true" aria-labelledby="setTitle">
  <h2 id="setTitle">設定</h2>
  <div class="pnl-sec">
    <div class="pnl-head">音</div>
    <div class="pnl-row"><label for="volMaster">全体</label><input type="range" id="volMaster" min="0" max="100" step="1"><span class="val" id="volMasterV"></span></div>
    <div class="pnl-row"><label for="volMusic">音楽</label><input type="range" id="volMusic" min="0" max="100" step="1"><span class="val" id="volMusicV"></span></div>
    <div class="pnl-row"><label for="volSfx">効果音</label><input type="range" id="volSfx" min="0" max="100" step="1"><span class="val" id="volSfxV"></span></div>
    <button type="button" class="tgl" id="tglMute" aria-pressed="false"><span>音を消す<span class="pc">（M キー）</span></span><span class="sw"></span></button>
  </div>
  <div class="pnl-sec">
    <div class="pnl-head">見え方</div>
    <button type="button" class="tgl" id="tglCalm" aria-pressed="false"><span>画面のゆれ・点滅を弱める</span><span class="sw"></span></button>
    <p class="pnl-note">光や点滅に敏感な方向け。画面のゆれを止め、捕まったときや底門を抜けるときの明滅をおだやかにします。</p>
  </div>
  <div class="pnl-sec">
    <div class="pnl-head">ランキング</div>
    <div class="pnl-row"><label>名前</label><span id="rkNameShow" style="flex:1;min-width:0;word-break:break-all;font-family:var(--mincho)"></span><button type="button" class="btn sub" id="rkNameChange">変える</button></div>
    <button type="button" class="tgl" id="tglRkAuto" aria-pressed="true"><span>ランキングに自動で載せる</span><span class="sw"></span></button>
  </div>
  <div class="pnl-foot">
    <button type="button" class="btn main" data-close>閉じる</button>
    <div class="hint"><span class="pc">Esc で閉じる</span></div>
  </div>
</div>`;

const GLOSSARY_HTML = `
<div class="card" role="dialog" aria-modal="true" aria-labelledby="glTitle">
  <h2 id="glTitle">用語・説明</h2>
  <div class="pnl-tabs" id="glTabs" role="tablist"></div>
  <div class="pnl-sec" id="glBody"></div>
  <div class="pnl-foot">
    <button type="button" class="btn main" data-close>閉じる</button>
    <div class="hint"><span class="pc">←→ で切り替え　Esc で閉じる</span></div>
  </div>
</div>`;

const $ = id => document.getElementById(id);
let built = false;
let openId = null, fromId = null, fromBtn = null;

function build() {
  if (built) return;
  built = true;
  const style = document.createElement('style'); style.id = 'settingsCss'; style.textContent = CSS; document.head.appendChild(style);
  for (const [id, html] of [['settings', SETTINGS_HTML], ['glossary', GLOSSARY_HTML]]) {
    const d = document.createElement('div');
    d.className = 'overlay panel'; d.id = id; d.innerHTML = html;
    // 一覧⇔説明を切り替えた直後0.3秒は「閉じる」を効かせない（「閉じる」の位置が動くので、ダブルタップの2回目で閉じてしまわないように。千早 L-4）
    d.addEventListener('click', e => { if (e.target.closest('[data-close]') && performance.now() - lastSwitch > 300) { uiSound(); closePanel(); } });
    document.body.appendChild(d);
  }
  const t = document.createElement('div'); t.id = 'pnlToast'; t.setAttribute('aria-live', 'polite'); document.body.appendChild(t);

  // 音量のスライダー：動かすとすぐ反映。効果音（と全体）は試し鳴り
  for (const [key, id] of [['master', 'volMaster'], ['music', 'volMusic'], ['sfx', 'volSfx']]) {
    const el = $(id);
    el.addEventListener('input', () => {
      settings[key] = Math.max(0, Math.min(1, el.value / 100));
      $(id + 'V').textContent = el.value;
      applyVolume();
      if (key !== 'music') previewSfx();
    });
    el.addEventListener('change', () => saveSettings());
  }
  $('tglMute').addEventListener('click', () => toggleMute());
  $('tglCalm').addEventListener('click', () => { setCalm(!settings.calm); uiSound(); });
  // ランキングの名前（中身は ranking.js。名前の入力は ranking.js の画面が上に重なる）
  $('rkNameChange').addEventListener('click', () => {
    uiSound();
    import('./ranking.js').then(m => m.changeName()).catch(() => { }).finally(() => refreshSettingsUI());
  });
  // ランキングに自動で載せる（kodamakuguri-v1 の rank.auto。既定は入。切なら ranking.js は送らない）
  $('tglRkAuto').addEventListener('click', () => {
    const st = loadStore(), rk = st.rank && typeof st.rank === 'object' ? st.rank : {};
    st.rank = { ...rk, auto: rk.auto === false };   // 切⇔入
    saveStore(st); uiSound(); refreshSettingsUI();
  });
  refreshSettingsUI();
}

function refreshSettingsUI() {
  if (!built) return;
  for (const [key, id] of [['master', 'volMaster'], ['music', 'volMusic'], ['sfx', 'volSfx']]) {
    const v = Math.round(settings[key] * 100);
    $(id).value = v; $(id + 'V').textContent = v;
    $(id).closest('.pnl-row').classList.toggle('dim', settings.mute);
  }
  $('tglMute').setAttribute('aria-pressed', String(settings.mute));
  $('tglMute').querySelector('.sw').textContent = settings.mute ? '消音中' : '切';
  $('tglCalm').setAttribute('aria-pressed', String(settings.calm));
  $('tglCalm').querySelector('.sw').textContent = settings.calm ? '入' : '切';
  const rk = loadStore().rank, nm = rk && typeof rk.name === 'string' ? rk.name : '';
  $('rkNameShow').textContent = nm || 'まだ決めていない';
  $('rkNameShow').style.color = nm ? '' : 'var(--dim)';
  const auto = !(rk && rk.auto === false);
  $('tglRkAuto').setAttribute('aria-pressed', String(auto));
  $('tglRkAuto').querySelector('.sw').textContent = auto ? '入' : '切';
}

let toastTimer = 0;
function toast(text) {
  const t = $('pnlToast'); if (!t) return;
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1200);
}

// ---------- 用語・説明 ----------
let GL = null, CATS = null, glFailed = false;
let curCat = 0, curItem = null, lastSwitch = -1e9, pendingTab = 0;
function normCats(cs) {
  return (Array.isArray(cs) ? cs : []).map(c => typeof c === 'string' ? { id: c, name: c } : { id: c.id ?? c.name, name: c.name ?? c.id });
}
function loadGlossary() {
  if (GL || glFailed) return Promise.resolve();
  return import('./glossary.js').then(m => {
    GL = Array.isArray(m.GLOSSARY) ? m.GLOSSARY : [];
    CATS = normCats(m.GLOSSARY_CATS);
    if (!CATS.length) CATS = [...new Set(GL.map(e => e.cat))].map(c => ({ id: c, name: c }));
  }).catch(e => { glFailed = true; console.warn('[settings] glossary.js を読めない', e); });
}

const catSeenKey = c => SEEN_KEY[c.id] || SEEN_KEY[c.name] || null;
const inCat = (e, c) => e.cat === c.id || e.cat === c.name;
// 出会うまで伏せるタブでは、いつでも見えるもの（息の泡など）を先頭に（千早 L-7）
function catItems(c) {
  const items = GL.filter(e => inCat(e, c));
  if (!catSeenKey(c)) return items;
  return [...items.filter(e => e.from == null), ...items.filter(e => e.from != null)];
}
const fromText = f => f == null || f === '' ? '' : typeof f === 'number' ? `第${f}層から` : String(f);
// 見せてよいか：遊び方・用語はいつでも。棲むもの・異変・恵みは出会ったものだけ（from の無いもの＝息の泡などはいつでも）
// 「〇〇_tip」（ウツロのかわし方など）は、もとの〇〇に出会ったら見せる
// 棲むものは、これまでの最深記録（この版より前の記録も）の層までに出るものなら出会った扱い（QA 目黒 軽微8・千早 L-6）
// 異変・恵みは出るかどうかが運なので、最深記録では開けない
// 第3便（20層から先）の棲むものは、最深記録では開かず markSeen だけで開く（QA4 目黒 軽微3。1〜19層の分は今どおり）
const DEEP_OPEN_MAX = 19;
function deepest() {
  const st = loadStore(); let d = 0;
  for (const v of Object.values(st.bestDepth && typeof st.bestDepth === 'object' ? st.bestDepth : {})) if (typeof v === 'number') d = Math.max(d, v);
  if (st.best && typeof st.best.depth === 'number') d = Math.max(d, st.best.depth);
  return d;
}
const isTip = e => String(e.id).endsWith('_tip');
function known(e, sk, deep = 0) {
  // hidden:true（第3便の用語など）は、markSeen で付いた印だけで開く（どの入れ物に付いていてもよい）
  if (e.hidden === true) { const id = String(e.id); return SEEN_CATS.some(k => seen[k].includes(id)); }
  if (!sk || e.from == null) return true;
  const id = String(e.id), base = isTip(e) ? id.slice(0, -4) : id;
  if (seen[sk].includes(id) || seen[sk].includes(base)) return true;
  return sk === 'foe' && typeof e.from === 'number' && e.from <= DEEP_OPEN_MAX && deep >= e.from;
}

function renderGlossary() {
  const tabs = $('glTabs'), body = $('glBody');
  if (!GL || !CATS || !CATS.length) {
    tabs.innerHTML = '';
    body.innerHTML = `<p class="pnl-note">${glFailed ? '用語集を読み込めなかった。' : '読み込み中…'}</p>`;
    return;
  }
  curCat = Math.max(0, Math.min(CATS.length - 1, curCat));
  tabs.innerHTML = '';
  CATS.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = c.name;
    b.setAttribute('aria-selected', String(i === curCat));
    b.onclick = () => { curCat = i; curItem = null; uiSound(); renderGlossary(); };
    tabs.appendChild(b);
  });
  const cat = CATS[curCat], sk = catSeenKey(cat), deep = deepest();
  const items = catItems(cat);
  body.innerHTML = '';
  if (curItem != null) {
    const e = items.find(x => x.id === curItem);
    if (e) { renderDetail(body, e, known(e, sk, deep)); return; }
    curItem = null;
  }
  if (sk) {
    // 数えるのは「もの」だけ（かわし方などの _tip と、いつでも見える息の泡は数えない。目黒 軽微7）
    const things = items.filter(e => !isTip(e) && e.from != null);
    const c = document.createElement('div'); c.className = 'gl-count';
    c.textContent = `出会ったもの　${things.filter(e => known(e, sk, deep)).length}／${things.length}`;
    body.appendChild(c);
  }
  const ul = document.createElement('ul'); ul.className = 'gl-list';
  for (const e of items) {
    const li = document.createElement('li'), b = document.createElement('button');
    const k = known(e, sk, deep);
    b.type = 'button'; if (!k) b.classList.add('locked');
    const nm = document.createElement('span'); nm.textContent = k ? e.name : '？？？'; b.appendChild(nm);
    const ft = k ? fromText(e.from) : '';
    if (ft) { const f = document.createElement('span'); f.className = 'from'; f.textContent = ft; b.appendChild(f); }
    b.onclick = () => { curItem = e.id; lastSwitch = performance.now(); uiSound(); renderGlossary(); $('glBody').querySelector('.gl-back')?.focus({ preventScroll: true }); };
    li.appendChild(b); ul.appendChild(li);
  }
  if (!items.length) { const p = document.createElement('p'); p.className = 'pnl-note'; p.textContent = 'まだ何も書かれていない。'; body.appendChild(p); }
  body.appendChild(ul);
}
function renderDetail(body, e, k) {
  const back = document.createElement('button');
  back.type = 'button'; back.className = 'btn sub gl-back'; back.textContent = '← 一覧へ';
  back.onclick = () => { const id = curItem; curItem = null; lastSwitch = performance.now(); uiSound(); renderGlossary(); focusItem(id); };
  const d = document.createElement('div'); d.className = 'gl-detail';
  const h = document.createElement('h3'); h.textContent = k ? e.name : '？？？'; d.appendChild(h);
  if (k && fromText(e.from)) { const f = document.createElement('div'); f.className = 'from'; f.textContent = fromText(e.from); d.appendChild(f); }
  const add = (text, cls) => { if (!text) return; const p = document.createElement('p'); p.className = 'gl-text ' + (cls || ''); p.textContent = text; d.appendChild(p); };
  if (k) {
    add(e.pc, 'op pc');        // PC とスマホで違う操作は出し分け（body.touch。index.html の .pc/.touch と同じ）
    add(e.touch, 'op touch');
    add(e.text);
  } else {
    // 句ごとに折り返す（「いつ／か。」と1文字だけ次の行に回らないように。QA4 千早 L-8）
    const p = document.createElement('p'); p.className = 'gl-text';
    for (const s of ['まだ出会っていない。', '深く潜れば、', 'いつか。']) { const sp = document.createElement('span'); sp.textContent = s; sp.style.cssText = 'display:inline-block;white-space:nowrap'; p.appendChild(sp); }
    d.appendChild(p);
  }
  body.appendChild(back); body.appendChild(d);
  $(openId)?.scrollTo?.(0, 0);
}
function focusItem(id) {
  const items = catItems(CATS[curCat]);
  const k = items.findIndex(e => e.id === id);
  $('glBody').querySelectorAll('.gl-list button')[k]?.focus();
}

// ---------- 開け閉め ----------
export function isPanelOpen() { return openId !== null; }
export function openPanel(name, from, btn) {
  if (name !== 'settings' && name !== 'glossary') return;
  build();
  if (openId) closePanel(true);
  fromId = from || null; fromBtn = btn || null;
  if (fromId) $(fromId)?.classList.remove('show');   // 元の画面は隠して、閉じたら戻す
  openId = name;
  $(name).classList.add('show'); $(name).scrollTop = 0;
  const kb = !document.body.classList.contains('touch');   // スマホでは最初の項目に枠を出さない
  if (name === 'settings') { refreshSettingsUI(); if (kb) $('volMaster').focus({ preventScroll: true }); }
  else {
    curItem = null; renderGlossary();
    pendingTab = 0;
    loadGlossary().then(() => { if (openId === 'glossary') {
      // 読み込み中に押された ←→ は、読み終わってから効かせる（目黒 軽微6）
      if (pendingTab && CATS && CATS.length) curCat = ((curCat + pendingTab) % CATS.length + CATS.length) % CATS.length;
      pendingTab = 0; renderGlossary(); if (kb) $('glTabs').querySelector('[aria-selected=true]')?.focus({ preventScroll: true }); } });
  }
}
export function closePanel(silent) {
  if (!openId) return;
  $(openId).classList.remove('show');
  openId = null;
  if (silent) return;
  if (fromId) $(fromId)?.classList.add('show');
  try { fromBtn?.focus({ preventScroll: true }); } catch (e) { }
  fromId = null; fromBtn = null;
}

// data-open のボタン（index.html の #title・#pause に置く）
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-open]');
  if (!b) return;
  e.stopPropagation();
  uiSound();
  openPanel(b.dataset.open, b.closest('.overlay')?.id, b);
});

// キー：開いている間は main.js にキーを渡さない（Esc でひと休みが閉じたりしない）。M はいつでも消音
window.addEventListener('keydown', e => {
  if (document.getElementById('rkName')?.classList.contains('show')) return;   // ランキングの名前の入力中は ranking.js に任せる
  if (openId) {
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { e.preventDefault(); uiSound(); closePanel(); }
    else if (e.code === 'KeyM' && !e.repeat) toggleMute();
    else if (openId === 'glossary' && !(CATS && CATS.length) && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      e.preventDefault(); pendingTab += e.code === 'ArrowRight' ? 1 : -1;   // 読み込み中：覚えておく
    } else if (openId === 'glossary' && CATS && CATS.length && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      e.preventDefault();
      curCat = (curCat + (e.code === 'ArrowRight' ? 1 : CATS.length - 1)) % CATS.length; curItem = null;
      uiSound(); renderGlossary(); $('glTabs').querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
    } else if (openId === 'glossary' && e.code === 'Backspace' && curItem != null) {
      e.preventDefault(); const id = curItem; curItem = null; renderGlossary(); focusItem(id);
    }
    return;
  }
  // 文字の入力欄（ランキングの名前など）では M を打てるように、消音にしない
  const tg = e.target, typing = tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable);
  if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) toggleMute();
}, true);

// 読み込んだときに一度：保存された「弱める」を body に、画面の DOM を作る（音量は audio.js が来たら入れる）
function boot() {
  document.body.classList.toggle('calm', settings.calm); build();
  setTimeout(() => loadGlossary(), 1500);   // 用語集は少し後に先読みしておく（初めて開いたときの「読み込み中…」をなくす）
}
if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
