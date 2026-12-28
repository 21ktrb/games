// ranking.js（柏木）：オンラインランキングの画面と送受信
//
// つなぎ方
//   index.html：<script type="module" src="./ranking.js"></script>（main.js の後）
//     タイトル  … #dailyBtn（今日の洞窟）→ window.kodama.startRun({mode:'daily'})（堅田）、#rankBtn（ランキング）→ 一覧
//     結果画面  … 「タイトルへ」の横の #rkPostBtn（ランキングに載せる）。自動では送らない
//   main.js（堅田）：結果画面のとき CustomEvent 'kodama:runend'（detail = 潜行の要約）を出す。ここはそれを受けるだけ
//   settings.js：設定画面の「ランキングの名前」から openNameDialog() を呼ぶ
// サーバー：Cloudflare Worker の /api/ranking（worker/src/index.js）。場所は下の API_BASE の1か所だけ
//   API_BASE が空なら「ランキングは準備中」（送らない・一覧も出さない）。通じないときは静かに「いまは送れない」
// 保存：kodamakuguri-v1 の rank: { id, name, posted }（id はこの端末のランダムな文字列。ほかの項目には触らない）
// 確かめ：tools/ranking_mock.html（偽物サーバーでゲームを開く）。ローカルの Worker に向けるときは
//   index.html?api=http://127.0.0.1:8787（?api= は localhost / 127.0.0.1 で開いたときだけ効く。公開先では無視する）

// 公開のとき PMO が Worker の URL を入れる（例 'https://kodamakuguri-ranking.<アカウント>.workers.dev'。末尾の / は無し）
const API_BASE = 'https://kodamakuguri-ranking.kodamakuguri-ranking.workers.dev';
const STORE_KEY = 'kodamakuguri-v1';
const API = (() => {
  let base = API_BASE;
  try {
    const h = location.hostname;
    const dbg = new URLSearchParams(location.search).get('api');
    if (dbg && (h === 'localhost' || h === '127.0.0.1') && /^https?:\/\/[^/?#]+$/.test(dbg)) base = dbg;
  } catch (e) { }
  return base ? base.replace(/\/$/, '') + '/api/ranking' : '';
})();
const NAME_MAX = 10;
const TIMEOUT_MS = 8000;
const DIFF_NAME = { nagi: '凪', shio: '潮', arashi: '嵐' };
const TABS = [
  { board: 'daily', label: '今日の洞窟' },
  { board: 'normal', diff: 'nagi', label: '凪' },
  { board: 'normal', diff: 'shio', label: '潮' },
  { board: 'normal', diff: 'arashi', label: '嵐' },
];
// サーバーの error → 画面の言葉
const NAME_ERR = {
  name_empty: '名前を入れてください。',
  name_long: `${NAME_MAX}文字までにしてください。`,
  name_char: '使えない文字が入っています。',
  name_url: 'URL やメールアドレスは使えません。',
  name_digits: '長い数字は使えません。',
  name_ng: 'その名前は使えません。',
};

// ---------- 保存 ----------
function loadStore() { try { const o = JSON.parse(localStorage.getItem(STORE_KEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function saveStore(o) { try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) { } }
function readRank() {
  const r = loadStore().rank;
  return r && typeof r === 'object' ? { id: typeof r.id === 'string' ? r.id : null, name: typeof r.name === 'string' ? r.name : '', posted: !!r.posted } : { id: null, name: '', posted: false };
}
function writeRank(patch) { const st = loadStore(); st.rank = { ...readRank(), ...patch }; saveStore(st); }
function newId() {
  const b = new Uint8Array(18);
  (globalThis.crypto || window.msCrypto).getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function playerId() { let { id } = readRank(); if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) { id = newId(); writeRank({ id }); } return id; }
export function getName() { return readRank().name; }

// ---------- 日付（表示用。正しい日付・seed は堅田さんの window.kodama.todayKey） ----------
const jstDate = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
const todayKey = () => { try { return window.kodama?.todayKey?.() || jstDate(); } catch (e) { return jstDate(); } };
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const md = d => { const [, m, dd] = d.split('-'); return `${+m}月${+dd}日`; };

// ---------- 通信 ----------
// 返り値：{ ok:true, ...} ／ { ok:false, error } 。通じない・サーバーが無い（404 で HTML が返る等）は error:'offline'
async function call(method, query, body) {
  if (!API) return { ok: false, error: 'not_ready' };   // サーバーの場所がまだ入っていない
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : 0;
  try {
    const res = await fetch(API + (query ? '?' + new URLSearchParams(query) : ''), {
      method, signal: ctl?.signal, cache: 'no-store',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!(res.headers.get('content-type') || '').includes('application/json')) return { ok: false, error: 'offline' };
    const data = await res.json();
    return data && typeof data === 'object' ? data : { ok: false, error: 'offline' };
  } catch (e) {
    return { ok: false, error: 'offline' };
  } finally { clearTimeout(timer); }
}

// ---------- 見た目 ----------
const CSS = `
.rk-open { display: flex; justify-content: center; gap: 10px; margin: 12px 0 0; flex-wrap: wrap; }
.rk-open button.btn { min-height: 40px; min-width: 132px; font-size: 14px; padding: 6px 14px; }
#dailyBtn { border-color: var(--gold); }
#dailyBtn:hover { background: rgba(255, 209, 102, 0.14); }
/* 結果画面：「タイトルへ」と「ランキングに載せる」を横に並べる（高さを増やさない） */
#result .stack .rkrow { display: flex; justify-content: center; gap: 10px; margin: 10px auto; }
#result .stack .rkrow button { margin: 0; }
#result .stack .rkrow.two button { min-width: 0; flex: 0 1 172px; padding-left: 8px; padding-right: 8px; letter-spacing: 0.04em; font-size: 14px; }
#rkPostBtn[hidden] { display: none; }
#rkPostBtn { border-color: var(--gold); }
#rkPostBtn:hover:not(:disabled) { background: rgba(255, 209, 102, 0.14); }
#rkPostBtn.good { color: var(--gold); }
#rkPostBtn:disabled { border-color: rgba(127, 232, 255, 0.25); color: var(--dim); cursor: default; background: transparent; }
.rksr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
#ranking .card { max-width: 520px; }
.rk-tabs { display: flex; justify-content: center; align-items: flex-end; gap: 6px; flex-wrap: nowrap; margin: 0 0 10px; }
.rk-tabs .grp { display: flex; flex-direction: column; align-items: center; gap: 3px; }
.rk-tabs .grp > span { font-size: 11px; color: var(--dim); letter-spacing: 0.1em; }
.rk-tabs .grp > div { display: flex; gap: 4px; }
.rk-tabs button { font: inherit; font-size: 14px; color: var(--dim); background: transparent; border: 1px solid rgba(127, 232, 255, 0.3); border-radius: 6px; padding: 6px 11px; cursor: pointer; min-height: 40px; min-width: 44px; }
.rk-tabs button[aria-selected=true] { color: #ffffff; border-color: var(--cyan); background: rgba(127, 232, 255, 0.15); }
.rk-tabs .daily button[aria-selected=true] { border-color: var(--gold); background: rgba(255, 209, 102, 0.14); }
.rk-tabs .sep { width: 1px; align-self: stretch; background: rgba(127, 232, 255, 0.15); margin: 0 4px; }
.rk-sub { display: flex; justify-content: space-between; align-items: center; color: var(--dim); font-size: 12px; margin: 0 0 6px; min-height: 30px; gap: 8px; }
.rk-sub button { font: inherit; font-size: 12px; color: var(--cyan); background: transparent; border: 1px solid rgba(127, 232, 255, 0.3); border-radius: 5px; padding: 5px 12px; cursor: pointer; min-height: 36px; }
table.rk { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
table.rk td { padding: 5px 4px; border-bottom: 1px solid rgba(127, 232, 255, 0.08); }
table.rk td.r { width: 2.6em; text-align: right; color: var(--dim); padding-right: 8px; }
table.rk td.n { word-break: break-all; font-family: var(--mincho); }
table.rk td.d { width: 5.2em; text-align: right; color: var(--dim); font-size: 12px; white-space: nowrap; }
table.rk td.s { width: 5em; text-align: right; }
table.rk tr.top1 td.r, table.rk tr.top2 td.r, table.rk tr.top3 td.r { color: var(--gold); }
table.rk tr.me td { background: rgba(255, 209, 102, 0.16); color: #ffffff; }
table.rk tr.me td.n::after { content: '（あなた）'; display: inline-block; white-space: nowrap; font-family: var(--gothic); font-size: 11px; color: var(--gold); margin-left: 4px; }
.rk-retry { display: block; margin: 10px auto 0; font: inherit; font-size: 14px; color: var(--cyan); background: transparent; border: 1px solid rgba(127, 232, 255, 0.4); border-radius: 6px; padding: 6px 16px; min-height: 40px; cursor: pointer; }
#rkDailyBest { color: var(--dim); font-size: 12px; margin-top: 6px; min-height: 1.3em; letter-spacing: 0.04em; }
.rk-me { margin-top: 10px; border-top: 1px dashed rgba(255, 209, 102, 0.35); padding-top: 6px; }
.rk-empty { color: var(--dim); font-size: 14px; text-align: center; padding: 24px 0; font-family: var(--mincho); }
#rkName { z-index: 14; background: radial-gradient(ellipse at center, rgba(8, 16, 34, 0.96), rgba(5, 7, 15, 0.99)); }
#rkName .card { max-width: 400px; }
#rkName input { font: inherit; font-size: 18px; width: 100%; padding: 10px 12px; color: #ffffff; background: rgba(5, 7, 15, 0.7); border: 1px solid var(--cyan); border-radius: 6px; user-select: text; -webkit-user-select: text; }
#rkName .cnt { text-align: right; color: var(--dim); font-size: 12px; margin-top: 4px; }
#rkName .err { color: #ff8a8a; font-size: 13px; min-height: 1.3em; margin-top: 4px; }
#rkName .btnrow { display: flex; justify-content: center; gap: 12px; margin-top: 10px; }
@media (max-height: 940px) { #result .stack .rkrow { margin: 7px auto; } }
@media (max-height: 720px) { #result .stack .rkrow { margin: 4px auto; } }
@media (max-height: 460px) { #result .stack .rkrow { margin: 4px; } #result .stack .rkrow.two button { flex-basis: 160px; } }
@media (max-width: 380px) { .rk-tabs button { padding: 6px 6px; font-size: 13px; } table.rk { font-size: 13px; } table.rk td.d { width: 4.4em; } }
`;

const RANKING_HTML = `
<div class="card" role="dialog" aria-modal="true" aria-labelledby="rkTitle">
  <h2 id="rkTitle">ランキング</h2>
  <div class="rk-tabs" id="rkTabs" role="tablist"></div>
  <div class="rk-sub" id="rkSub"></div>
  <div class="pnl-sec" id="rkBody"></div>
  <div class="pnl-foot">
    <button type="button" class="btn main" data-rk-close>閉じる</button>
    <div class="hint"><span class="pc">←→ で切り替え　Esc で閉じる</span></div>
  </div>
</div>`;

const NAME_HTML = `
<div class="card" role="dialog" aria-modal="true" aria-labelledby="rkNameTitle">
  <h2 id="rkNameTitle">ランキングの名前</h2>
  <div class="pnl-sec">
    <label class="pnl-head" for="rkNameIn">ニックネーム（1〜${NAME_MAX}文字）</label>
    <input type="text" id="rkNameIn" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
    <div class="cnt" id="rkNameCnt"></div>
    <div class="err" id="rkNameErr" role="alert"></div>
    <p class="pnl-note">ほかの人にも見えます。本名や連絡先は書かないでください。</p>
  </div>
  <div class="btnrow">
    <button type="button" class="btn main" id="rkNameOk">決める</button>
    <button type="button" class="btn" id="rkNameNo">やめる</button>
  </div>
</div>`;

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function uiSound() { try { import('./audio.js').then(m => m?.snd?.ui?.()).catch(() => { }); } catch (e) { } }
const isTouch = () => document.body.classList.contains('touch');

// ---------- 名前の入力 ----------
// 見た目の1文字ずつ数える。制御文字などはここで取る（NG ワードなどの細かい確かめはサーバー）
const nameLen = s => Array.from(s.normalize('NFC').replace(/\s+/gu, ' ').trim()).length;
function localNameError(s) {
  if (/[\p{Cc}\p{Cf}]/u.test(s)) return NAME_ERR.name_char;
  const n = nameLen(s);
  if (n < 1) return NAME_ERR.name_empty;
  if (n > NAME_MAX) return NAME_ERR.name_long;
  return '';
}
let nameResolve = null;
// 名前を聞く。決めたら名前、やめたら null を返す（保存もここ。error を渡すと最初から赤字で出す）
export function openNameDialog({ error = '' } = {}) {
  build();
  if (nameResolve) nameResolve(null);
  const d = $('rkName'), inp = $('rkNameIn');
  inp.value = getName();
  $('rkNameErr').textContent = error;
  updateCount();
  d.classList.add('show');
  if (!isTouch()) setTimeout(() => inp.focus(), 0);
  return new Promise(res => { nameResolve = res; });
}
function updateCount() { const n = nameLen($('rkNameIn').value); $('rkNameCnt').textContent = `${n}／${NAME_MAX}`; $('rkNameCnt').style.color = n > NAME_MAX ? '#ff8a8a' : ''; }
function closeName(value) {
  $('rkName').classList.remove('show');
  const r = nameResolve; nameResolve = null;
  if (r) r(value);
}
function submitName() {
  const v = $('rkNameIn').value.normalize('NFC').replace(/\s+/gu, ' ').trim();
  const err = localNameError(v);
  if (err) { $('rkNameErr').textContent = err; return; }
  uiSound(); closeName(v);
}
// 設定画面から：名前を変える。載せたことがあれば、サーバーの名前も変える
export async function changeName() {
  const prev = getName();
  let error = '';
  for (; ;) {
    const name = await openNameDialog({ error });
    if (name == null) return prev;
    const { posted } = readRank();
    if (!posted) { writeRank({ name }); return name; }
    const r = await call('POST', null, { action: 'rename', id: playerId(), name });
    if (r.ok) { writeRank({ name: r.name || name }); return getName(); }
    if (NAME_ERR[r.error]) { error = NAME_ERR[r.error]; continue; }
    writeRank({ name });   // 通じない・連投：手元だけ変える（次に載せたときにサーバーも変わる）
    return name;
  }
}

// ---------- 結果画面の「ランキングに載せる」 ----------
// ボタンは「タイトルへ」の横に1つだけ。送る前・送っている間・送った後を、このボタンの文字で見せる（結果画面の高さを増やさない）
//   act：'send'（押すと送る）・'view'（押すと一覧を開く）・'off'（押せない）
let summary = null, posting = false, postAct = 'off', postView = null;
function setPost({ text, act = 'off', good = false, note = '', view = null }) {
  const b = $('rkPostBtn'); if (!b) return;
  b.hidden = false; $('rkRow')?.classList.add('two');
  b.textContent = text;
  b.disabled = act === 'off';
  b.classList.toggle('good', good);
  b.title = note || text;
  postAct = act; postView = view;
  const m = $('rkPostMsg'); if (m) m.textContent = note || text;   // 読み上げ用（画面には出さない）
}
function hidePost() {
  const b = $('rkPostBtn'); if (b) b.hidden = true;
  $('rkRow')?.classList.remove('two');
  postAct = 'off'; postView = null;
}
function onRunEnd(s) {
  summary = s && typeof s === 'object' ? s : null;
  posting = false;
  if (!summary) { hidePost(); return; }
  if (summary.debug) { setPost({ text: 'デバッグ中は送れない', note: 'デバッグ中の記録は、ランキングに送れません。' }); return; }
  if (!API) { setPost({ text: 'ランキングは準備中', note: 'ランキングは準備中です。' }); return; }
  const where = summary.mode === 'daily' ? `今日の洞窟（${md(summary.date || todayKey())}）` : `いつもの潜行・${DIFF_NAME[summary.diff] || ''}`;
  setPost({ text: 'ランキングに載せる', act: 'send', note: `${where}のランキングに載せる` });
}
function onPostClick() {
  if (postAct === 'view' && postView) { uiSound(); openRanking(postView, 'result'); }
  else if (postAct === 'send') postRun();
}
async function postRun() {
  if (!summary || summary.debug || posting) return;
  let { name } = readRank();
  let nameError = '';
  for (let tries = 0; tries < 5; tries++) {
    if (!name || nameError) {
      name = await openNameDialog({ error: nameError });
      if (name == null) return;   // やめた：ボタンはそのまま
    }
    posting = true; setPost({ text: '送っています…' });
    const r = await call('POST', null, { id: playerId(), name, summary });
    posting = false;
    // 名前を覚えるのは、サーバーに名前を断られなかったときだけ（断られた名前は残さない）
    if (NAME_ERR[r.error]) { if (getName() === name) writeRank({ name: '' }); }
    else writeRank({ name });
    if (r.ok) {
      writeRank({ posted: true });
      const view = summary.mode === 'daily' ? { board: 'daily', date: summary.date } : { board: 'normal', diff: summary.diff };
      const where = summary.mode === 'daily' ? '今日の洞窟' : `いつもの潜行・${DIFF_NAME[summary.diff]}`;
      const rk = r.rank ? `${r.rank}位／${r.total}人` : '';
      setPost({ text: rk ? `${rk}　見る` : '載せた　見る', act: 'view', good: true, view,
        note: r.improved ? `${where}に載せた。${rk}` : `前の記録（${r.best}点）のほうが上だった。${rk}` });
      summary = null;   // 同じ記録は2回送らない
      return;
    }
    if (NAME_ERR[r.error]) { nameError = NAME_ERR[r.error]; continue; }
    if (r.error === 'version') { setPost({ text: '古い版のため送れない', note: 'ゲームが新しくなっています。再読み込みしてから遊んでください。' }); summary = null; return; }
    if (r.error === 'too_soon') { setPost({ text: '少し待って、もう一度', act: 'send', note: '続けて送れません。少し待ってから、もう一度押してください。' }); return; }
    if (r.error === 'not_ready') { setPost({ text: 'ランキングは準備中', note: 'ランキングは準備中です。' }); return; }
    if (r.error === 'offline' || r.error === 'server') { setPost({ text: 'いまは送れない（再送）', act: 'send', note: 'いまは送れません。押すと、もう一度送ります。' }); return; }
    if (r.error === 'daily_date') { setPost({ text: '日付が変わった', note: '日付が変わったため、載せられなかった。' }); summary = null; return; }
    setPost({ text: '受け付けられなかった', note: 'この記録は受け付けられなかった。' });   // 確かめで弾かれた（形・点・時間・日付など）
    summary = null;
    return;
  }
}

// ---------- 一覧 ----------
let built = false, openFrom = null, cur = 0, dailyDate = null, reqNo = 0, focusMe = false;
function build() {
  if (built) return;
  built = true;
  const style = document.createElement('style'); style.id = 'rankingCss'; style.textContent = CSS; document.head.appendChild(style);
  const rk = document.createElement('div'); rk.className = 'overlay panel'; rk.id = 'ranking'; rk.innerHTML = RANKING_HTML;
  rk.addEventListener('click', e => { if (e.target.closest('[data-rk-close]')) { uiSound(); closeRanking(); } });
  document.body.appendChild(rk);
  const nm = document.createElement('div'); nm.className = 'overlay panel'; nm.id = 'rkName'; nm.innerHTML = NAME_HTML;
  document.body.appendChild(nm);
  $('rkNameIn').addEventListener('input', () => { updateCount(); $('rkNameErr').textContent = ''; });
  $('rkNameOk').onclick = submitName;
  $('rkNameNo').onclick = () => { uiSound(); closeName(null); };
  // タブ
  const tabs = $('rkTabs');
  const mk = (i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = TABS[i].label; b.dataset.i = i; b.onclick = () => { uiSound(); selectTab(i); }; return b; };
  const g1 = document.createElement('div'); g1.className = 'grp daily'; g1.innerHTML = '<span>日替わり</span><div></div>'; g1.lastChild.appendChild(mk(0));
  const sep = document.createElement('div'); sep.className = 'sep';
  const g2 = document.createElement('div'); g2.className = 'grp'; g2.innerHTML = '<span>いつもの潜行</span><div></div>';
  for (let i = 1; i < TABS.length; i++) g2.lastChild.appendChild(mk(i));
  tabs.append(g1, sep, g2);
}
function selectTab(i) {
  cur = (i + TABS.length) % TABS.length;
  $('rkTabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.i === cur)));
  load();
}
export function isRankingOpen() { return !!$('ranking')?.classList.contains('show'); }
// view：{ board, date?, diff? }。from：戻る先のオーバーレイの id
export function openRanking(view, from) {
  build();
  const ov = from || document.querySelector('.overlay.show:not(.panel)')?.id || null;
  openFrom = ov; if (ov) $(ov)?.classList.remove('show');
  dailyDate = (view && view.date) || todayKey();   // 毎回、渡された日（無ければ今日）から
  focusMe = ov === 'result';   // 結果画面の「n位　見る」から：読み終えたら自分の行へ寄せる
  const i = view && view.board === 'normal' ? TABS.findIndex(t => t.diff === view.diff) : 0;
  $('ranking').classList.add('show'); $('ranking').scrollTop = 0;
  selectTab(Math.max(0, i));
  if (!isTouch()) $('rkTabs').querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
}
export function closeRanking() {
  if (!isRankingOpen()) return;
  $('ranking').classList.remove('show');
  if (openFrom) $(openFrom)?.classList.add('show');
  openFrom = null;
}
async function load() {
  const t = TABS[cur], no = ++reqNo;
  const sub = $('rkSub'), body = $('rkBody');
  const today = todayKey();
  if (t.board === 'daily') {
    sub.innerHTML = `<span>${md(dailyDate)}の洞窟・潮${dailyDate === today ? '（今日）' : ''}</span>`;
    const b = document.createElement('button'); b.type = 'button';
    b.textContent = dailyDate === today ? '昨日を見る' : '今日を見る';
    b.onclick = () => { uiSound(); dailyDate = dailyDate === today ? addDays(today, -1) : today; load(); };
    sub.appendChild(b);
  } else sub.innerHTML = `<span>難易度 ${DIFF_NAME[t.diff]}・これまでの記録</span>`;
  body.innerHTML = '<div class="rk-empty">読み込み中…</div>';
  const q = t.board === 'daily' ? { board: 'daily', date: dailyDate } : { board: 'normal', diff: t.diff };
  const { id } = readRank(); if (id) q.id = id;
  const r = await call('GET', q);
  if (no !== reqNo || !isRankingOpen()) return;
  const wantMe = focusMe; focusMe = false;   // 寄せるのは開いて最初の板だけ
  if (!r.ok) {
    if (r.error === 'not_ready') { body.innerHTML = '<div class="rk-empty">ランキングは準備中。</div>'; return; }
    body.innerHTML = '<div class="rk-empty">いまは見られません。<button type="button" class="rk-retry">もう一度読む</button></div>';
    body.querySelector('.rk-retry').onclick = () => { uiSound(); load(); };
    return;
  }
  renderList(body, r);
  if (wantMe) { const me = body.querySelector('tr.me'); if (me) me.scrollIntoView({ block: 'center' }); }
}
const rowHtml = x => `<tr class="${x.me ? 'me ' : ''}${x.rank <= 3 ? 'top' + x.rank : ''}"><td class="r">${x.rank}</td><td class="n">${esc(x.name)}</td>` +
  `<td class="d">第${x.depth}層${x.surfaced ? '↑' : ''}</td><td class="s">${x.score}</td></tr>`;
function renderList(body, r) {
  const top = Array.isArray(r.top) ? r.top : [];
  if (!top.length) { body.innerHTML = `<div class="rk-empty">${TABS[cur].board === 'daily' ? 'まだ誰も潜っていない。' : 'まだ記録がない。'}</div>`; return; }
  let html = `<table class="rk"><tbody>${top.map(rowHtml).join('')}</tbody></table>`;
  if (r.me && !top.some(x => x.me)) html += `<table class="rk rk-me"><tbody>${rowHtml({ ...r.me, me: true })}</tbody></table>`;
  html += `<p class="pnl-note" style="text-align:right">${r.total}人　↑は水面へ帰った記録</p>`;
  body.innerHTML = html;
}

// ---------- つなぐ ----------
function startDaily() {
  uiSound();
  try {
    if (typeof window.kodama?.startRun === 'function') { window.kodama.startRun({ mode: 'daily' }); return; }
  } catch (e) { console.warn('[ranking] startRun', e); }
  const m = document.querySelector('#bestLine'); if (m) m.textContent = '今日の洞窟は、まだ準備中。';
}
// タイトル：今日の洞窟の自己ベスト（kodamakuguri-v1 の daily = { date, best, depth }。堅田さんが書く。ここは読むだけ）
function dailyBestText() {
  const d = loadStore().daily;
  if (d && typeof d === 'object' && d.date === todayKey()) return `今日の洞窟　自己ベスト ${Number(d.best) || 0}点`;
  return '今日の洞窟は、まだ潜っていない';
}
function showDailyBest() {
  let el = $('rkDailyBest');
  const open = document.querySelector('#title .rk-open');
  if (!el && open) { el = document.createElement('div'); el.id = 'rkDailyBest'; open.after(el); }
  if (el) el.textContent = dailyBestText();
}

// キー：一覧・名前の入力が開いている間は main.js にキーを渡さない
window.addEventListener('keydown', e => {
  const nameOpen = $('rkName')?.classList.contains('show');
  if (nameOpen) {
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { e.preventDefault(); closeName(null); }
    else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.isComposing) { e.preventDefault(); submitName(); }
    return;
  }
  if (!isRankingOpen()) return;
  e.stopImmediatePropagation();
  if (e.code === 'Escape') { e.preventDefault(); uiSound(); closeRanking(); }
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault(); uiSound(); selectTab(cur + (e.code === 'ArrowRight' ? 1 : -1));
    $('rkTabs').querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
  }
}, true);
window.addEventListener('kodama:runend', e => onRunEnd(e.detail));
// 結果画面から離れたら、送るボタンを隠す（次の潜行の結果で出し直す）
function boot() {
  build();
  $('dailyBtn')?.addEventListener('click', e => { e.stopPropagation(); startDaily(); });
  $('rankBtn')?.addEventListener('click', e => { e.stopPropagation(); uiSound(); openRanking(null, 'title'); });
  $('rkPostBtn')?.addEventListener('click', e => { e.stopPropagation(); onPostClick(); });
  showDailyBest();
  const ttl = $('title');
  if (ttl) new MutationObserver(() => { if (ttl.classList.contains('show')) showDailyBest(); }).observe(ttl, { attributes: true, attributeFilter: ['class'] });
  const res = $('result');
  if (res) new MutationObserver(() => {
    if (res.classList.contains('show') || isRankingOpen() || nameResolve) return;
    summary = null; hidePost();
  }).observe(res, { attributes: true, attributeFilter: ['class'] });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

// 確かめ用（tools/ranking_mock.html から）
window.__ranking = { onRunEnd, postRun, openRanking, closeRanking, changeName, readRank, get summary() { return summary; } };
