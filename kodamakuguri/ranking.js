// ranking.js（柏木）：オンラインランキングの画面と送受信
//
// 板：難易度（凪・潮・嵐）ごとに「デイリー（日本時間のその日）・ウィークリー（月曜はじまりの週）・今まで」の3つ
// つなぎ方
//   index.html：<script type="module" src="./ranking.js"></script>（main.js の後）
//     タイトル  … #rankBtn（ランキング）→ 一覧
//     結果画面  … 「タイトルへ」の横の #rkPostBtn。潜行が終わったら**自動で送り**、ここに結果（今日・今週・今までの順位）を出す
//   main.js（堅田）：結果画面のとき CustomEvent 'kodama:runend'（detail = 潜行の要約）を出す。ここはそれを受けるだけ
//     debug:true の要約は送らない。名前がまだ無ければ、潜行が終わったときに名前を聞く（やめたらその回は送らず、次の潜行でまた聞く）
//   settings.js：設定画面の「ランキングの名前」から changeName()、「ランキングに自動で載せる（入／切）」は rank.auto
// サーバー：Cloudflare Worker の /api/ranking（worker/src/index.js）。場所は下の API_BASE の1か所だけ
//   API_BASE が空なら「ランキングは準備中」（送らない・一覧も出さない）。通じないときは「送れなかった（もう一度送る）」
// 保存：kodamakuguri-v1 の rank: { id, name, posted, auto }（id はこの端末のランダムな文字列。auto が false なら送らない。既定は送る）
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
const DIFFS = ['nagi', 'shio', 'arashi'];
const PERIODS = [
  { board: 'daily', label: 'デイリー', short: '今日' },
  { board: 'weekly', label: 'ウィークリー', short: '今週' },
  { board: 'all', label: '今まで', short: '今まで' },
];
// 「今まで」の期（design8 4-2）。第一期は見るだけ。SEASON1_UNTIL は第一期の終わりの日（第二期を始めた公開の日。'YYYY-MM-DD'。公開のときに PMO が入れる。null なら日付を出さない）
const SEASON1_UNTIL = '2026-12-28';
// 釣鐘の印（20層を越えた記録。サーバーが bell:true を付ける）。金の釣鐘の小さな絵（文字ではなく絵なので、端末のフォントに左右されない）
const BELL_SVG = '<svg class="rk-bell" viewBox="0 0 12 12" role="img" aria-label="釣鐘の印"><title>釣鐘の印（20層を越えた）</title><path d="M6 1.2c.5 0 .8.3.8.7v.4c1.6.4 2.6 1.8 2.6 3.6v2.3l1 1.1v.6H1.6v-.6l1-1.1V5.9c0-1.8 1-3.2 2.6-3.6v-.4c0-.4.3-.7.8-.7z" fill="currentColor"/><circle cx="6" cy="10.6" r="1" fill="currentColor"/></svg>';
const RETRY_MS = 30500;   // 連投（30秒に1回）に当たったら、少し待って1回だけ送り直す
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
  return r && typeof r === 'object' ? { id: typeof r.id === 'string' ? r.id : null, name: typeof r.name === 'string' ? r.name : '', posted: !!r.posted, auto: r.auto !== false } : { id: null, name: '', posted: false, auto: true };
}
function writeRank(patch) { const st = loadStore(); st.rank = { ...readRank(), ...patch }; saveStore(st); }
function newId() {
  const b = new Uint8Array(18);
  (globalThis.crypto || window.msCrypto).getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function playerId() { let { id } = readRank(); if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) { id = newId(); writeRank({ id }); } return id; }
export function getName() { return readRank().name; }
// 設定画面から：ランキングに自動で載せるか（既定は入）
export function getAutoPost() { return readRank().auto; }
export function setAutoPost(on) { writeRank({ auto: !!on }); }

// ---------- 日付（表示用。板の期間はサーバーが決める。ここは見出しと「前の日／前の週」のため） ----------
const jstDate = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const weekStart = d => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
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
/* 結果画面：「タイトルへ」と、ランキングの結果（#rkPostBtn）を横に並べる（高さを増やさない） */
#result .stack .rkrow { display: flex; justify-content: center; gap: 10px; margin: 10px auto; }
#result .stack .rkrow button { margin: 0; }
#result .stack .rkrow.two button { min-width: 0; flex: 0 1 172px; padding-left: 8px; padding-right: 8px; letter-spacing: 0.04em; font-size: 14px; }
#rkPostBtn[hidden] { display: none; }
#rkPostBtn { border-color: var(--gold); }
#rkPostBtn:hover:not(:disabled) { background: rgba(255, 209, 102, 0.14); }
#rkPostBtn.good { color: var(--gold); }
#rkPostBtn:disabled { border-color: rgba(127, 232, 255, 0.25); color: var(--dim); cursor: default; background: transparent; }
/* 送った結果は2行：「今日 3位・今週 5位」／「今まで 12位　見る」（360 幅のボタン 158px に収まる大きさ） */
#result .stack .rkrow.two #rkPostBtn.ranks { font-size: 13px; line-height: 1.35; letter-spacing: 0.02em; padding-top: 4px; padding-bottom: 4px; }
#rkPostBtn .ln { display: block; white-space: nowrap; }
.rksr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
#ranking .card { max-width: 520px; }
.rk-tabs { display: flex; justify-content: center; align-items: flex-end; gap: 6px; flex-wrap: nowrap; margin: 0 0 8px; }
.rk-tabs.per button { min-width: 84px; }
.rk-tabs.dif { margin-bottom: 10px; }
.rk-tabs.dif button { min-width: 52px; }
.rk-tabs button { font: inherit; font-size: 14px; color: var(--dim); background: transparent; border: 1px solid rgba(127, 232, 255, 0.3); border-radius: 6px; padding: 6px 11px; cursor: pointer; min-height: 40px; min-width: 44px; }
.rk-tabs button[aria-selected=true] { color: #ffffff; border-color: var(--cyan); background: rgba(127, 232, 255, 0.15); }
.rk-tabs.per button[aria-selected=true] { border-color: var(--gold); background: rgba(255, 209, 102, 0.14); }
.rk-sub { display: flex; justify-content: space-between; align-items: center; color: var(--dim); font-size: 12px; margin: 0 0 6px; min-height: 30px; gap: 8px; }
.rk-sub button { font: inherit; font-size: 12px; color: var(--cyan); background: transparent; border: 1px solid rgba(127, 232, 255, 0.3); border-radius: 5px; padding: 5px 12px; cursor: pointer; min-height: 36px; }
table.rk { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
table.rk td { padding: 5px 4px; border-bottom: 1px solid rgba(127, 232, 255, 0.08); }
table.rk td.r { width: 2.6em; text-align: right; color: var(--dim); padding-right: 8px; }
table.rk td.n { word-break: break-all; font-family: var(--mincho); }
table.rk td.d { width: 5.2em; text-align: right; color: var(--dim); font-size: 12px; white-space: nowrap; }
table.rk td.s { width: 5em; text-align: right; }
table.rk tr.top1 td.r, table.rk tr.top2 td.r, table.rk tr.top3 td.r { color: var(--gold); }
table.rk td.n.bl { font-size: 12px; letter-spacing: -0.02em; }   /* 印の付いた長い名前（全角8字〜）は字を少し小さく：360 幅でも1行に（QA4 千早 L-6） */
.rk-tail { white-space: nowrap; }   /* 名前の最後の1文字と印を離さない */
.rk-bell { display: inline-block; width: 0.95em; height: 0.95em; vertical-align: -0.1em; margin-left: 4px; color: var(--gold); }
table.rk tr.me td { background: rgba(255, 209, 102, 0.16); color: #ffffff; }
table.rk tr.me td.n::after { content: '（あなた）'; display: inline-block; white-space: nowrap; font-family: var(--gothic); font-size: 11px; color: var(--gold); margin-left: 4px; }
.rk-retry { display: block; margin: 10px auto 0; font: inherit; font-size: 14px; color: var(--cyan); background: transparent; border: 1px solid rgba(127, 232, 255, 0.4); border-radius: 6px; padding: 6px 16px; min-height: 40px; cursor: pointer; }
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
@media (max-width: 380px) { .rk-tabs button { padding: 6px 6px; font-size: 13px; } .rk-tabs.per button { min-width: 76px; } table.rk { font-size: 13px; } table.rk td.d { width: 4.4em; }
  /* 名前の欄を広げる（全角10字＋釣鐘の印が1行に収まるように。スクロールバーが出ても。QA4 千早 L-6） */
  table.rk td { padding-left: 3px; padding-right: 3px; } table.rk td.r { width: 2.1em; padding-right: 5px; } table.rk td.s { width: 4.3em; } }
`;

const RANKING_HTML = `
<div class="card" role="dialog" aria-modal="true" aria-labelledby="rkTitle">
  <h2 id="rkTitle">ランキング</h2>
  <div class="rk-tabs per" id="rkPeriods" role="tablist" aria-label="期間"></div>
  <div class="rk-tabs dif" id="rkDiffs" role="tablist" aria-label="難易度"></div>
  <div class="rk-sub" id="rkSub"></div>
  <div class="pnl-sec" id="rkBody"></div>
  <div class="pnl-foot">
    <button type="button" class="btn main" data-rk-close>閉じる</button>
    <div class="hint"><span class="pc">←→ 難易度　↑↓ 期間　Esc で閉じる</span></div>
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

// ---------- 結果画面：自動で送る ----------
// 「タイトルへ」の横の #rkPostBtn 1つに、送っている間・送った結果・送れなかった理由を出す（結果画面の高さを増やさない）
//   act：'view'（押すと一覧を開く）・'send'（押すともう一度送る）・'name'（押すと名前を聞いて送る）・'off'（押せない）
let shown = null;          // いま結果画面に出している潜行（{ s, state }）。結果画面を離れたら null
let postAct = 'off', postView = null;
function setPost({ text, lines = null, act = 'off', good = false, note = '' }) {
  const b = $('rkPostBtn'); if (!b) return;
  b.hidden = false; $('rkRow')?.classList.add('two');
  if (lines) b.innerHTML = lines.map(l => `<span class="ln">${esc(l)}</span>`).join(''); else b.textContent = text;
  b.classList.toggle('ranks', !!lines);
  b.disabled = act === 'off';
  b.classList.toggle('good', good);
  b.title = note || (lines ? lines.join(' ') : text);
  postAct = act;
  const m = $('rkPostMsg'); if (m) m.textContent = note || b.title;   // 読み上げ用（画面には出さない）
}
function hidePost() {
  const b = $('rkPostBtn'); if (b) { b.hidden = true; b.textContent = ''; b.classList.remove('ranks', 'good'); }
  $('rkRow')?.classList.remove('two');
  postAct = 'off'; postView = null;
}
// 結果画面にまだ出ている潜行のときだけ、表示を変える（送り直しの途中で次の潜行に移っていたら、表示はしない）
const showFor = (run, o) => { if (shown === run) setPost(o); };

function onRunEnd(s) {
  const summary = s && typeof s === 'object' ? s : null;
  shown = null;
  if (!summary || summary.mode !== 'normal') { hidePost(); return; }
  const run = { s: summary, state: 'new', retried: false };
  shown = run;
  postView = { board: 'daily', diff: summary.diff };
  if (summary.debug) { setPost({ text: 'デバッグ中は送らない', note: 'デバッグ中の記録は、ランキングに送りません。' }); return; }
  if (!API) { setPost({ text: 'ランキングは準備中', note: 'ランキングは準備中です。' }); return; }
  if (!readRank().auto) { setPost({ text: '自動で載せない設定', note: 'ランキングに自動で載せない設定です（設定画面で変えられます）。' }); return; }
  autoPost(run);
}
// 名前が無ければ聞く（やめたらその回は送らない。次の潜行が終わったときにまた聞く）
async function autoPost(run, { nameError = '' } = {}) {
  if (run.state === 'sending' || run.state === 'done') return;
  let { name } = readRank();
  for (let tries = 0; tries < 5; tries++) {
    if (!name || nameError) {
      run.state = 'asking';
      name = await openNameDialog({ error: nameError });
      if (name == null) {
        run.state = 'new';
        showFor(run, { text: '名前を決めて載せる', act: 'name', note: '名前を決めると、この記録をランキングに載せます。' });
        return;
      }
    }
    run.state = 'sending';
    showFor(run, { text: '送っています…' });
    const r = await call('POST', null, { id: playerId(), name, summary: run.s });
    run.state = 'new';
    // 名前を覚えるのは、サーバーに名前を断られなかったときだけ（断られた名前は残さない）
    if (NAME_ERR[r.error]) { if (getName() === name) writeRank({ name: '' }); nameError = NAME_ERR[r.error]; continue; }
    writeRank({ name });
    nameError = '';
    if (r.ok) { run.state = 'done'; writeRank({ posted: true }); showRanks(run, r); return; }
    if (r.error === 'too_soon' && !run.retried) {
      // 連投（30秒に1回）：静かに待って、1回だけ送り直す
      run.retried = true; run.state = 'waiting';
      showFor(run, { text: '少し待ってから送ります', note: '続けて送れないため、少し待ってから自動で送ります。' });
      setTimeout(() => { run.state = 'new'; autoPost(run); }, RETRY_MS);
      return;
    }
    if (r.error === 'version') { run.state = 'done'; showFor(run, { text: '古い版のため送れない', note: 'ゲームが新しくなっています。再読み込みしてから遊んでください。' }); return; }
    if (r.error === 'not_ready') { showFor(run, { text: 'ランキングは準備中', note: 'ランキングは準備中です。' }); return; }
    if (r.error === 'offline' || r.error === 'server' || r.error === 'too_soon') {
      showFor(run, { text: '送れなかった（もう一度送る）', act: 'send', note: 'いまは送れませんでした。押すと、もう一度送ります。' }); return;
    }
    run.state = 'done';   // 確かめで弾かれた（形・点・時間など）。理由は伏せる
    showFor(run, { text: '受け付けられなかった', note: 'この記録は受け付けられなかった。' });
    return;
  }
}
// 送った結果：3つの板の順位を2行で
function showRanks(run, r) {
  const b = r.boards || {};
  const rk = p => (b[p] && b[p].rank ? `${b[p].rank}位` : '—');
  const lines = [`今日 ${rk('daily')}・今週 ${rk('weekly')}`, `今まで ${rk('all')}　見る`];
  const where = `いつもの潜行・${DIFF_NAME[run.s.diff] || ''}`;
  const note = `${where}のランキング：` + PERIODS.map(p => `${p.short} ${rk(p.board)}${b[p.board] ? '／' + b[p.board].total + '人' : ''}${b[p.board] && b[p.board].improved === false ? '（前の記録のほうが上）' : ''}`).join('、') + '。押すと一覧を開きます。';
  showFor(run, { lines, act: 'view', good: true, note });
}
function onPostClick() {
  const run = shown;
  if (postAct === 'view' && postView) { uiSound(); openRanking(postView, 'result'); }
  else if (postAct === 'send' && run) { uiSound(); autoPost(run); }
  else if (postAct === 'name' && run) { uiSound(); autoPost(run); }
}

// ---------- 一覧 ----------
// 上に期間（デイリー・ウィークリー・今まで）、その下に難易度（凪・潮・嵐）
let built = false, openFrom = null, curP = 0, curD = 1, dayKey = null, weekKey = null, season = 2, reqNo = 0, focusMe = false;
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
  const mk = (label, data, fn) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = label; Object.assign(b.dataset, data); b.onclick = () => { uiSound(); fn(); }; return b; };
  PERIODS.forEach((p, i) => $('rkPeriods').appendChild(mk(p.label, { p: i }, () => selectTab(i, curD))));
  DIFFS.forEach((d, i) => $('rkDiffs').appendChild(mk(DIFF_NAME[d], { d: i }, () => selectTab(curP, i))));
}
function selectTab(p, d) {
  curP = (p + PERIODS.length) % PERIODS.length; curD = (d + DIFFS.length) % DIFFS.length;
  $('rkPeriods').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.p === curP)));
  $('rkDiffs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.d === curD)));
  load();
}
export function isRankingOpen() { return !!$('ranking')?.classList.contains('show'); }
// タイトルで選んでいる難易度（無ければ潮）
function titleDiff() { const d = document.querySelector('[data-diff].sel')?.dataset.diff; return DIFFS.includes(d) ? d : 'shio'; }
// view：{ board: 'daily'|'weekly'|'all', diff }。from：戻る先のオーバーレイの id
export function openRanking(view, from) {
  build();
  const ov = from || document.querySelector('.overlay.show:not(.panel)')?.id || null;
  openFrom = ov; if (ov) $(ov)?.classList.remove('show');
  const today = jstDate();
  dayKey = today; weekKey = weekStart(today); season = 2;   // 毎回、今日・今週・第二期から
  focusMe = ov === 'result';   // 結果画面から：読み終えたら自分の行へ寄せる
  const p = Math.max(0, PERIODS.findIndex(x => x.board === (view && view.board)));
  const d = DIFFS.indexOf(view && DIFFS.includes(view.diff) ? view.diff : titleDiff());
  $('ranking').classList.add('show'); $('ranking').scrollTop = 0;
  selectTab(p, d);
  if (!isTouch()) $('rkPeriods').querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
}
export function closeRanking() {
  if (!isRankingOpen()) return;
  $('ranking').classList.remove('show');
  if (openFrom) $(openFrom)?.classList.add('show');
  openFrom = null;
}
function subLine(sub) {
  const per = PERIODS[curP].board, today = jstDate(), thisWeek = weekStart(today);
  const btn = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = () => { uiSound(); fn(); load(); }; return b; };
  if (per === 'daily') {
    sub.innerHTML = `<span>${DIFF_NAME[DIFFS[curD]]}・${md(dayKey)}${dayKey === today ? '（今日）' : ''}</span>`;
    sub.appendChild(dayKey === today ? btn('前の日を見る', () => { dayKey = addDays(today, -1); }) : btn('今日を見る', () => { dayKey = today; }));
  } else if (per === 'weekly') {
    sub.innerHTML = `<span>${DIFF_NAME[DIFFS[curD]]}・${md(weekKey)}〜${md(addDays(weekKey, 6))}${weekKey === thisWeek ? '（今週）' : ''}</span>`;
    sub.appendChild(weekKey === thisWeek ? btn('前の週を見る', () => { weekKey = addDays(thisWeek, -7); }) : btn('今週を見る', () => { weekKey = thisWeek; }));
  } else if (season === 2) {
    sub.innerHTML = `<span>${DIFF_NAME[DIFFS[curD]]}・今まで（第二期）</span>`;
    sub.appendChild(btn('第一期を見る', () => { season = 1; }));
  } else {
    sub.innerHTML = `<span>${DIFF_NAME[DIFFS[curD]]}・第一期${SEASON1_UNTIL ? '　〜' + md(SEASON1_UNTIL) : ''}（終わった期）</span>`;
    sub.appendChild(btn('第二期を見る', () => { season = 2; }));
  }
}
async function load() {
  const per = PERIODS[curP].board, diff = DIFFS[curD], no = ++reqNo;
  const sub = $('rkSub'), body = $('rkBody');
  subLine(sub);
  body.innerHTML = '<div class="rk-empty">読み込み中…</div>';
  const q = { board: per, diff };
  if (per === 'daily') q.date = dayKey;
  if (per === 'weekly') q.week = weekKey;
  if (per === 'all' && season === 1) q.season = 1;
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
// 名前の欄。印があるときは、最後の1文字と印をくっつけて折り返さない。長い名前（見た目8字以上）は字を少し小さく
function nameCell(x) {
  const name = String(x.name ?? '');
  if (!x.bell) return `<td class="n">${esc(name)}</td>`;
  const ch = typeof Intl !== 'undefined' && Intl.Segmenter ? Array.from(new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(name), s => s.segment) : Array.from(name);   // 古いブラウザは1文字ずつ
  const wide = ch.reduce((a, c) => a + (/^[A-Z]$/.test(c) ? 0.95 : /^[0-9]$/.test(c) ? 0.6 : /^[\x20-\x7e]$/.test(c) ? 0.55 : 1), 0);   // 半角は約半分の幅（大文字は全角とほぼ同じに見積もる：W×10 でも1行に）
  const last = ch.pop() || '';
  return `<td class="n${wide >= 8 ? ' bl' : ''}">${esc(ch.join(''))}<span class="rk-tail">${esc(last)}${BELL_SVG}</span></td>`;
}
const rowHtml = x => `<tr class="${x.me ? 'me ' : ''}${x.rank <= 3 ? 'top' + x.rank : ''}"><td class="r">${x.rank}</td>${nameCell(x)}` +
  `<td class="d">第${x.depth}層${x.surfaced ? '↑' : ''}</td><td class="s">${x.score}</td></tr>`;
function renderList(body, r) {
  const top = Array.isArray(r.top) ? r.top : [];
  if (!top.length) { body.innerHTML = `<div class="rk-empty">${PERIODS[curP].board === 'all' ? (season === 1 ? '第一期の記録はない。' : 'まだ記録がない。') : 'まだ誰も潜っていない。'}</div>`; return; }
  let html = `<table class="rk"><tbody>${top.map(rowHtml).join('')}</tbody></table>`;
  if (r.me && !top.some(x => x.me)) html += `<table class="rk rk-me"><tbody>${rowHtml({ ...r.me, me: true })}</tbody></table>`;
  // 注は句ごとに折り返す（「記録」の1文字だけが次の行に回らないように）
  const ph = s => `<span style="display:inline-block;white-space:nowrap;margin-left:1em">${s}</span>`;
  const bellNote = [...top, r.me || {}].some(x => x.bell) ? ph(`${BELL_SVG}は20層を越えた記録`) : '';
  html += `<p class="pnl-note" style="text-align:right">${ph(r.total + '人')}${ph('↑は水面へ帰った記録')}${bellNote}</p>`;
  body.innerHTML = html;
}

// ---------- つなぐ ----------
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
    e.preventDefault(); uiSound(); selectTab(curP, curD + (e.code === 'ArrowRight' ? 1 : -1));
    $('rkDiffs').querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
  } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
    e.preventDefault(); uiSound(); selectTab(curP + (e.code === 'ArrowDown' ? 1 : -1), curD);
    $('rkPeriods').querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
  }
}, true);
window.addEventListener('kodama:runend', e => onRunEnd(e.detail));
function boot() {
  build();
  $('rankBtn')?.addEventListener('click', e => { e.stopPropagation(); uiSound(); openRanking(null, 'title'); });
  $('rkPostBtn')?.addEventListener('click', e => { e.stopPropagation(); onPostClick(); });
  // 結果画面から離れたら、結果の表示を隠す（送り直しの途中なら、送るのは続ける）
  const res = $('result');
  if (res) new MutationObserver(() => {
    if (res.classList.contains('show') || isRankingOpen() || nameResolve) return;
    shown = null; hidePost();
  }).observe(res, { attributes: true, attributeFilter: ['class'] });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

// 確かめ用（tools/ranking_mock.html から）
window.__ranking = { onRunEnd, autoPost: () => shown && autoPost(shown), openRanking, closeRanking, changeName, readRank, getAutoPost, setAutoPost, get shown() { return shown; } };
