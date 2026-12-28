// creature.js — ミミナリ（盲目。音のした場所へ距離場を下って泳ぐ）
// 状態: wander(徘徊) → listen(聞き耳) → chase(追跡) → lost(見失い) → wander
// 数値は TUNING.md 6章（main.js から cfg で渡す。難易度の倍率はかけ済み）
import { ROCK } from './cave.js';
import { distanceField } from './echo.js';

export const STATE_LABEL = { wander: '徘徊', listen: '聞き耳', chase: '追跡', lost: '見失い', sleep: '眠り' };

export class Mimi {
  // cfg: { WANDER_SPEED, CHASE_SPEED, LOST_SPEED, LISTEN_TIME, MEMORY_BASE, MEMORY_PER_STRENGTH,
  //        ARRIVE_DIST, LOST_TIME, LOST_SEARCH_R, WANDER_REPATH:[lo,hi], CREATURE_RADIUS }
  constructor(cave, x, y, cfg, rng) {
    this.cave = cave; this.cfg = cfg; this.rng = rng;
    this.spawn = { x, y };
    this.reset(x, y);
  }
  reset(x, y) {
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.forget();
    this.flashAt = -1e9;
    this.tail = [];
  }
  // 記憶を捨てて徘徊へ（捕まえた後など）
  forget() {
    this.state = 'wander'; this.target = null; this.field = null; this.sound = null;
    this.timer = 0; this.memory = 0; this.repath = 0;
  }
  cell() { return Math.floor(this.y) * this.cave.w + Math.floor(this.x); }
  setTarget(tx, ty) {
    this.target = { x: tx, y: ty };
    this.field = distanceField(this.cave, tx, ty);
  }
  // 音を聞いた。evt: { x, y, strength, memMult?, lostMult? }。新しい音には強さに関係なく向き直す
  // memMult・lostMult：恵み「響く石」で石の音を追うときだけ 1.6・1.5（TUNING 15-5）。ほかの音を聞けば 1 に戻る
  hear(evt) {
    const c = this.cfg;
    this.sound = { x: evt.x, y: evt.y };
    this.lostMult = evt.lostMult || 1;
    this.memory = (c.MEMORY_BASE + c.MEMORY_PER_STRENGTH * evt.strength) * (evt.memMult || 1);
    this.setTarget(evt.x, evt.y);
    if (this.state === 'chase') return;     // 追跡中はそのまま新しい方へ
    this.state = 'listen'; this.timer = 0;  // 立ち止まって聞き耳
  }
  update(dt, now) {
    const c = this.cfg;
    let speed = 0;
    switch (this.state) {
      case 'sleep':   // 異変「眠り」（TUNING 15-6）：止まって眠っている。起こすのは main.js（wakeAll）
        speed = 0;
        break;
      case 'listen':
        this.timer += dt;
        speed = 0;
        if (this.timer >= c.LISTEN_TIME) { this.state = 'chase'; this.timer = 0; }
        break;
      case 'chase':
        speed = c.CHASE_SPEED;
        this.memory -= dt;
        if (this.arrived(c.ARRIVE_DIST) || this.memory <= 0) this.toLost();
        break;
      case 'lost':
        speed = c.LOST_SPEED;
        this.timer += dt;
        this.repath -= dt;
        if (this.repath <= 0 || this.arrived(0.6)) { this.pickAround(this.sound || this, c.LOST_SEARCH_R); this.repath = 1.5 + this.rng(); }
        if (this.timer >= c.LOST_TIME * (this.lostMult || 1)) { this.forget(); }
        break;
      default: // wander
        speed = c.WANDER_SPEED;
        this.repath -= dt;
        if (!this.field || this.repath <= 0 || this.arrived(0.6)) {
          this.pickAround(this, 9);
          this.repath = c.WANDER_REPATH[0] + this.rng() * (c.WANDER_REPATH[1] - c.WANDER_REPATH[0]);
        }
    }
    this.steer(dt, now, speed);
  }
  // 距離場を下って speed で進む（ウツロも使う）
  steer(dt, now, speed) {
    // 距離場を下る
    let ax = 0, ay = 0;
    if (this.field && speed > 0) {
      const cave = this.cave, w = cave.w, h = cave.h;
      const cx = Math.floor(this.x), cy = Math.floor(this.y);
      let best = this.field[cy * w + cx], bx = cx, by = cy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const v = this.field[ny * w + nx];
        if (v < best - 1e-4) { best = v; bx = nx; by = ny; }
      }
      const atBottom = bx === cx && by === cy;
      const tx = atBottom && this.target ? this.target.x : bx + 0.5;
      const ty = atBottom && this.target ? this.target.y : by + 0.5;
      const ddx = tx - this.x, ddy = ty - this.y, dl = Math.hypot(ddx, ddy) || 1;
      ax = ddx / dl; ay = ddy / dl;
    }
    const wob = Math.sin(now * 3 + this.spawn.x * 7) * 0.2;
    const ox = ax - ay * wob, oy = ay + ax * wob;
    const k = Math.min(1, dt * 5);
    this.vx += (ox * speed - this.vx) * k;
    this.vy += (oy * speed - this.vy) * k;
    this.moveBy(this.vx * dt, this.vy * dt);
    // 体の後ろの点の連なり（描画用）
    if (!this.tail.length || Math.hypot(this.tail[this.tail.length - 1].x - this.x, this.tail[this.tail.length - 1].y - this.y) > 0.35) {
      this.tail.push({ x: this.x, y: this.y });
      if (this.tail.length > 6) this.tail.shift();
    }
  }
  sleep() { this.forget(); this.state = 'sleep'; this.vx = this.vy = 0; }
  toLost() {
    this.state = 'lost'; this.timer = 0; this.repath = 0;
  }
  arrived(r) {
    if (!this.target) return true;
    return Math.hypot(this.target.x - this.x, this.target.y - this.y) < r;
  }
  pickAround(center, range) {
    const cave = this.cave;
    for (let k = 0; k < 24; k++) {
      const tx = Math.floor(center.x + (this.rng() * 2 - 1) * range);
      const ty = Math.floor(center.y + (this.rng() * 2 - 1) * range);
      if (tx < 1 || ty < 1 || tx >= cave.w - 1 || ty >= cave.h - 1) continue;
      if (cave.grid[ty * cave.w + tx] === ROCK) continue;
      this.setTarget(tx + 0.5, ty + 0.5);
      if (this.field[this.cell()] < range * 3) return;
    }
  }
  moveBy(mx, my) {
    const r = Math.min(0.45, this.cfg.CREATURE_RADIUS) * 0.8, cave = this.cave;
    const solidAt = (x, y) => {
      const cx = Math.floor(x), cy = Math.floor(y);
      if (cx < 0 || cy < 0 || cx >= cave.w || cy >= cave.h) return true;
      return cave.grid[cy * cave.w + cx] === ROCK;
    };
    const blocked = (x, y) => solidAt(x - r, y - r) || solidAt(x + r, y - r) || solidAt(x - r, y + r) || solidAt(x + r, y + r);
    if (!blocked(this.x + mx, this.y)) this.x += mx; else this.vx *= -0.2;
    if (!blocked(this.x, this.y + my)) this.y += my; else this.vy *= -0.2;
  }
}

// ---------- ウツロ（反響喰い。TUNING 15-4）----------
// 音を聞かない。まだ光っている残響（当たり点）を感じて、その重心へ BFS で寄り、まわりの残響を早く消す（食べる）。
// 形は描かない（DESIGN 7-5）。見えるのは「残響が吸い込まれて消える」ことだけ（描画は main.js の drawUtsuroEat）。
export const UTSURO = {
  UTSURO_SENSE_R: 22, UTSURO_SPEED: 1.8, UTSURO_DRIFT_SPEED: 0.7, UTSURO_RETARGET: 0.5,
  UTSURO_EAT_R: 2.5, UTSURO_EAT_RATE: 3.0, UTSURO_CATCH_DIST: 0.8, UTSURO_VOICE_LOSS: 2.5,
  UTSURO_BREATH_DRAIN: 8, UTSURO_HIT_COOLDOWN: 4.0, UTSURO_SPAWN_MIN_DIST: 25, UTSURO_PRESENCE_RANGE: 12,
};

export class Utsuro extends Mimi {
  // opts: { speedMult（恵み「影縫い」×0.8・異変「飢え」×1.2）, eatMult（影縫い ×0.5） }
  constructor(cave, x, y, rng, opts = {}) {
    super(cave, x, y, { CREATURE_RADIUS: 0.45 }, rng);
    this.speedMult = opts.speedMult ?? 1;
    this.eatMult = opts.eatMult ?? 1;
    this.retarget = 0; this.seeking = false;
  }
  hear() { }   // 音は聞かない
  // echo：EchoField、life：その層の残響の長さ（秒）
  update(dt, now, echo, life) {
    const U = UTSURO;
    this.retarget -= dt;
    if (this.retarget <= 0) { this.retarget = U.UTSURO_RETARGET; this.sense(now, echo, life); }
    const speed = (this.seeking ? U.UTSURO_SPEED : U.UTSURO_DRIFT_SPEED) * this.speedMult;
    this.steer(dt, now, speed);
    // 半径内の当たり点の経過を (1 + EAT_RATE) 倍の速さで進める
    if (echo) this.eaten = echo.eatAround(this.x, this.y, U.UTSURO_EAT_R, U.UTSURO_EAT_RATE * this.eatMult * dt, now, life);
  }
  // 感じる範囲の当たり点を「残りの明るさ」で重み付けした重心を目的地にする。無ければただよう
  sense(now, echo, life) {
    const R = UTSURO.UTSURO_SENSE_R, R2 = R * R;
    let sx = 0, sy = 0, sw = 0;
    if (echo) {
      for (let k = 0; k < echo.cap; k++) {
        const age = now - echo.pt[k];
        if (age < 0 || age >= life) continue;
        const dx = echo.px[k] - this.x, dy = echo.py[k] - this.y;
        if (dx * dx + dy * dy > R2) continue;
        const wgt = 1 - age / life;
        sx += echo.px[k] * wgt; sy += echo.py[k] * wgt; sw += wgt;
      }
    }
    if (sw > 0.05) {
      const t = this.nearestWater(sx / sw, sy / sw);
      if (t) { this.setTarget(t.x, t.y); this.seeking = true; return; }
    }
    this.seeking = false;
    if (!this.field || this.arrived(0.6) || this.rng() < 0.1) this.pickAround(this, 9);
  }
  // 重心が岩の中なら、いちばん近い水のセル
  nearestWater(x, y) {
    const { w, h, grid } = this.cave;
    const cx = Math.floor(x), cy = Math.floor(y);
    for (let r = 0; r <= 6; r++) {
      let best = null, bd = Infinity;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const xx = cx + dx, yy = cy + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || grid[yy * w + xx] === ROCK) continue;
        const d = Math.hypot(xx + 0.5 - x, yy + 0.5 - y);
        if (d < bd) { bd = d; best = { x: xx + 0.5, y: yy + 0.5 }; }
      }
      if (best) return best;
    }
    return null;
  }
}
