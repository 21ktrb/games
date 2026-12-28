// echo.js — 波紋の光線（DDA・壁で1回反射）、残響の管理、音の伝播（距離場）
import { ROCK, MOSS } from './cave.js';

// ---------- 距離場（音の伝播／ミミナリの道しるべ） ----------
// 8近傍のダイクストラ。斜めは両隣が通れるときだけ。
// opts.maxDist: これより先は広げない / opts.mossBlocks: 吸音苔から先へは広げない
const SQ2 = Math.SQRT2;
export function distanceField(cave, sx, sy, opts = {}) {
  const { w, h, grid } = cave;
  const maxDist = opts.maxDist ?? Infinity;
  const mossBlocks = !!opts.mossBlocks;
  // Float64 にすること（Float32 だと丸めで「d0 > dist[i]」が誤って成り立ち、広がりが途中で止まる）
  const dist = new Float64Array(w * h).fill(Infinity);
  const cx = Math.max(0, Math.min(w - 1, Math.floor(sx)));
  const cy = Math.max(0, Math.min(h - 1, Math.floor(sy)));
  const s = cy * w + cx;
  if (grid[s] === ROCK) return dist;
  // 二分ヒープ
  const hk = [], hv = [];
  const push = (k, v) => {
    let i = hk.length; hk.push(k); hv.push(v);
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  };
  const pop = () => {
    const rv = hv[0];
    const lk = hk.pop(), lv = hv.pop();
    const n = hk.length;
    if (n > 0) {
      let i = 0;
      while (true) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= lk) break;
        hk[i] = hk[c]; hv[i] = hv[c]; i = c;
      }
      hk[i] = lk; hv[i] = lv;
    }
    return rv;
  };
  dist[s] = 0; push(0, s);
  while (hk.length) {
    const d0 = hk[0];
    const i = pop();
    if (d0 > dist[i]) continue;
    if (mossBlocks && grid[i] === MOSS && i !== s) continue;
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (grid[j] === ROCK) continue;
      if (dx && dy && (grid[y * w + nx] === ROCK || grid[ny * w + x] === ROCK)) continue;
      const nd = d0 + (dx && dy ? SQ2 : 1);
      if (nd > maxDist || nd >= dist[j]) continue;
      dist[j] = nd; push(nd, j);
    }
  }
  return dist;
}

// ---------- 光線（見える範囲） ----------
// 戻り値: rays（波頭の描画用の折れ線）、hits（壁の当たり点）、cellDist（光線が通った水セルの最短到達距離）
// reflections: 壁ではね返る回数（既定1。恵み「二度の反射」で2）
export function castRays(cave, ox, oy, radius, nRays, bounceKeep = 0.5, reflections = 1) {
  const { w, h, grid } = cave;
  const rays = new Array(nRays);
  const hits = [];
  const cellDist = new Float32Array(w * h).fill(Infinity);
  const cellBounce = new Uint8Array(w * h);
  for (let r = 0; r < nRays; r++) {
    const a = (r + 0.5) / nRays * Math.PI * 2;
    let dx = Math.cos(a), dy = Math.sin(a);
    let x = ox, y = oy, remain = radius, traveled = 0;
    const pts = [x, y];
    for (let bounce = 0; bounce <= reflections && remain > 0.05; bounce++) {
      const res = dda(grid, w, h, x, y, dx, dy, remain, cellDist, cellBounce, traveled, bounce);
      traveled += res.len;
      pts.push(res.x, res.y);
      if (!res.hit) break;
      hits.push({ cell: res.cell, x: res.x, y: res.y, d: traveled, b: bounce, ang: a });
      if (res.side === 0) dx = -dx; else dy = -dy;
      // 壁から少し離して再出発
      x = res.x + dx * 0.001; y = res.y + dy * 0.001;
      remain = (remain - res.len) * bounceKeep;
    }
    rays[r] = pts;
  }
  return { rays, hits, cellDist, cellBounce, radius, ox, oy };
}

function dda(grid, w, h, x, y, dx, dy, maxLen, cellDist, cellBounce, base, bounce) {
  let cx = Math.floor(x), cy = Math.floor(y);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMX = dx !== 0 ? (dx > 0 ? (cx + 1 - x) : (x - cx)) * tDX : Infinity;
  let tMY = dy !== 0 ? (dy > 0 ? (cy + 1 - y) : (y - cy)) * tDY : Infinity;
  let t = 0, side = 0;
  while (true) {
    const ci = cy * w + cx;
    if (base + t < cellDist[ci]) { cellDist[ci] = base + t; cellBounce[ci] = bounce; }
    if (tMX < tMY) { t = tMX; tMX += tDX; cx += stepX; side = 0; }
    else { t = tMY; tMY += tDY; cy += stepY; side = 1; }
    if (t > maxLen) return { hit: false, x: x + dx * maxLen, y: y + dy * maxLen, len: maxLen };
    if (cx >= 0 && cy >= 0 && cx < w && cy < h && grid[cy * w + cx] === MOSS) {
      // 吸音苔：波はそこで止まる（光らず、反射もしない）
      const ci2 = cy * w + cx;
      if (base + t < cellDist[ci2]) { cellDist[ci2] = base + t; cellBounce[ci2] = bounce; }
      return { hit: false, absorbed: true, x: x + dx * t, y: y + dy * t, len: t };
    }
    if (cx < 0 || cy < 0 || cx >= w || cy >= h || grid[cy * w + cx] === ROCK) {
      const cell = (cx < 0 || cy < 0 || cx >= w || cy >= h) ? -1 : cy * w + cx;
      return { hit: true, x: x + dx * t, y: y + dy * t, len: t, side, cell };
    }
  }
}

// 当たり点を12方向にまとめた「こだま」の声（audio.js の echoes に渡す）
export function groupEchoes(cast, strength, speedCells) {
  const groups = Array.from({ length: 12 }, () => ({ n: 0, d: 0 }));
  for (const hit of cast.hits) {
    if (hit.b !== 0) continue;
    const g = Math.floor(((hit.ang % (Math.PI * 2)) / (Math.PI * 2)) * 12) % 12;
    groups[g].n++; groups[g].d += hit.d;
  }
  const out = [];
  groups.forEach((g, k) => {
    if (!g.n) return;
    const d = g.d / g.n;
    const ang = (k + 0.5) / 12 * Math.PI * 2;
    out.push({
      delay: +(0.04 + (d * 2) / speedCells * 0.6).toFixed(3),
      pan: +Math.cos(ang).toFixed(2),
      gain: +Math.max(0.05, strength * (1 - d / (cast.radius + 0.01)) * 0.8 * Math.min(1, g.n / 10)).toFixed(2),
      dist: d,
    });
  });
  out.sort((a, b) => a.dist - b.dist);
  return out.slice(0, 12).map(({ delay, pan, gain }) => ({ delay, pan, gain }));
}

// ---------- 残響（照らされた壁の記憶） ----------
export class EchoField {
  constructor(cave) {
    const n = cave.w * cave.h;
    this.cave = cave;
    this.litAt = new Float32Array(n).fill(-1e9);
    this.litStr = new Float32Array(n);
    this.litB = new Uint8Array(n);
    this.seen = new Uint8Array(n);   // 一度でも照らされた壁（潜行成功の「一枚の絵」用）
    this.mossAt = new Float32Array(n).fill(-1e9);
    this.batches = [];  // 鳴らすごとの到着待ちの当たり点
    this.waves = [];    // 波頭の描画
    // 粒（当たり点）のリングバッファ
    this.cap = 4000;
    this.px = new Float32Array(this.cap); this.py = new Float32Array(this.cap);
    this.pt = new Float32Array(this.cap).fill(-1e9); this.ps = new Float32Array(this.cap);
    this.pb = new Uint8Array(this.cap); this.pHead = 0;
  }
  // 鳴らした結果を登録。speed: セル/秒。onArrive(cellIndex, time) は水セルに波が届いた時に呼ばれない（entityは別処理）
  add(cast, now, strength, speed) {
    const hits = cast.hits.slice().sort((a, b) => a.d - b.d);
    const moss = [];
    const { grid } = this.cave;
    for (let i = 0; i < cast.cellDist.length; i++) {
      if (grid[i] === MOSS && cast.cellDist[i] < Infinity) moss.push({ cell: i, d: cast.cellDist[i] });
    }
    moss.sort((a, b) => a.d - b.d);
    this.batches.push({ t0: now, speed, hits, hi: 0, moss, mi: 0, strength });
    this.waves.push({ t0: now, speed, rays: cast.rays, radius: cast.radius, strength, ox: cast.ox, oy: cast.oy });
  }
  update(now) {
    for (const b of this.batches) {
      while (b.hi < b.hits.length && b.t0 + b.hits[b.hi].d / b.speed <= now) {
        const hit = b.hits[b.hi++];
        const s = b.strength * (hit.b ? 0.55 : 1) * (0.55 + 0.45 * (1 - hit.d / (b.strength * 40 + 8)));
        if (hit.cell >= 0) {
          // まだ明るい場合は強いほうを残す
          const cur = this.brightness(hit.cell, now, 5);
          this.seen[hit.cell] = 1;
          if (s >= cur) { this.litAt[hit.cell] = now; this.litStr[hit.cell] = Math.max(0.25, Math.min(1, s)); this.litB[hit.cell] = hit.b; }
        }
        const k = this.pHead; this.pHead = (this.pHead + 1) % this.cap;
        this.px[k] = hit.x; this.py[k] = hit.y; this.pt[k] = now; this.ps[k] = s; this.pb[k] = hit.b;
        if (this.pull) this.pull[k] = 0;
      }
      while (b.mi < b.moss.length && b.t0 + b.moss[b.mi].d / b.speed <= now) {
        this.mossAt[b.moss[b.mi++].cell] = now;
      }
    }
    this.batches = this.batches.filter(b => b.hi < b.hits.length || b.mi < b.moss.length);
    this.waves = this.waves.filter(wv => (now - wv.t0) * wv.speed < wv.radius + 1);
  }
  brightness(cell, now, life) {
    const age = now - this.litAt[cell];
    if (age < 0 || age > life) return 0;
    return this.litStr[cell] * (1 - age / life);
  }
  clear() {
    this.litAt.fill(-1e9); this.mossAt.fill(-1e9); this.pt.fill(-1e9);
    this.batches = []; this.waves = []; this.sinks = [];
  }
  // ウツロ（TUNING 15-4）：(x, y) から半径 r の当たり点と壁の光の「経過」を extra 秒ぶん進める（早く暗く→消える）。
  // 当たり点は中心へ少しずつ吸い寄せる（合計で最大0.3セル。DESIGN 7-5）。
  // 壁の光が食べられて消えた所は this.sinks に {x, y, t} を残す（描画で0.2秒の黒い点。main.js drawUtsuroEat）。
  // 戻り値：いま食べている光の数（描画・音の目安）
  eatAround(x, y, r, extra, now, life) {
    if (!(extra > 0)) return 0;
    const r2 = r * r;
    let n = 0;
    if (!this.pull) this.pull = new Float32Array(this.cap);
    for (let k = 0; k < this.cap; k++) {
      const age = now - this.pt[k];
      if (age < 0 || age >= life) continue;
      const dx = x - this.px[k], dy = y - this.py[k], d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      this.pt[k] -= extra; n++;
      // 吸い寄せ：1つの点につき合計0.3セルまで
      const d = Math.sqrt(d2);
      if (d > 0.05 && this.pull[k] < 0.3) { const s = Math.min(0.3 - this.pull[k], extra * 0.25, d); this.px[k] += dx / d * s; this.py[k] += dy / d * s; this.pull[k] += s; }
    }
    const { w, h } = this.cave;
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(w - 1, Math.floor(x + r));
    const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(h - 1, Math.floor(y + r));
    if (!this.sinks) this.sinks = [];
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const dx = cx + 0.5 - x, dy = cy + 0.5 - y;
      if (dx * dx + dy * dy > r2) continue;
      const i = cy * w + cx;
      const age = now - this.litAt[i];
      if (age < 0 || age >= life) continue;
      this.litAt[i] -= extra; n++;
      if (now - this.litAt[i] >= life) { this.sinks.push({ x: cx + 0.5, y: cy + 0.5, t: now }); if (this.sinks.length > 200) this.sinks.shift(); }
    }
    return n;
  }
}
