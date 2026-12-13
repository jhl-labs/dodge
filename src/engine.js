// VOID PARCEL — pure game engine, no DOM, no WebGL.
// Grid coordinates: x in [0,W), y in [0,H).
// Cell values: VOID (empty), TRAIL (player trail), OPEN (player-owned),
// SAFE (start zone / border safe area, initially owned by player).

export const VOID = 0;
export const TRAIL = 1;
export const OPEN = 2;
export const SAFE = 3;

export const DIRS = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

export const MAX_LIVES = 3;

// Base board size per stage (grows slowly with stage).
export function stageConfig(stage) {
  const s = Math.max(1, stage);
  return {
    stage: s,
    width: 16 + Math.min(8, Math.floor((s - 1) * 1.5)),
    height: 12 + Math.min(6, Math.floor((s - 1))),
    enemyCount: 1 + Math.min(4, Math.floor((s - 1) / 2)),
    enemySpeed: 2.2 + Math.min(4, (s - 1) * 0.7), // cells per second
    targetPercent: 75,
  };
}

function idx(w, x, y) {
  return y * w + x;
}

export class Game {
  constructor(config) {
    const cfg = typeof config === 'number' ? stageConfig(config) : config;
    this.stage = cfg.stage;
    this.width = cfg.width;
    this.height = cfg.height;
    this.enemyCount = cfg.enemyCount;
    this.enemySpeed = cfg.enemySpeed;
    this.targetPercent = cfg.targetPercent;
    this.score = 0;
    this.lives = MAX_LIVES;
    this.status = 'playing'; // playing | cleared | gameover
    this.events = [];
    this.cells = new Uint8Array(this.width * this.height);
    this.trailCells = []; // [x,y] array for trail rendering order
    // Outer ring is the safe zone.
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const border = x === 0 || y === 0 || x === this.width - 1 || y === this.height - 1;
        this.cells[idx(this.width, x, y)] = border ? SAFE : VOID;
      }
    }
    this.player = { x: Math.floor(this.width / 2), y: this.height - 1 };
    this.direction = 'up';
    this.trailCells.push([this.player.x, this.player.y]);
    this.cells[idx(this.width, this.player.x, this.player.y)] = OPEN;
    this.enemies = spawnEnemies(this);
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  owner(x, y) {
    if (!this.inBounds(x, y)) return SAFE;
    return this.cells[idx(this.width, x, y)];
  }

  isOwned(x, y) {
    return this.inBounds(x, y) && this.cells[idx(this.width, x, y)] >= OPEN;
  }

  ownedCount() {
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] >= OPEN) n++;
    }
    return n;
  }

  percentOwned() {
    return Math.floor((this.ownedCount() / this.cells.length) * 100);
  }

  /** Attempt one player step. Returns true if the player moved. */
  step() {
    if (this.status !== 'playing') return false;
    const [dx, dy] = DIRS[this.direction];
    let nx = this.player.x + dx;
    let ny = this.player.y + dy;
    if (!this.inBounds(nx, ny)) return false;
    const cell = this.owner(nx, ny);
    if (cell === TRAIL) return false; // can't cross own trail: stay
    this.player.x = nx;
    this.player.y = ny;
    if (cell === VOID) {
      this.cells[idx(this.width, nx, ny)] = TRAIL;
      this.trailCells.push([nx, ny]);
      this.onTrail = true;
    } else if (this.onTrail) {
      // Reconnected to owned area: flood fill claim.
      this.onTrail = false;
      this.claim();
    }
    return true;
  }

  /** Returns true only if d is d's own direction key (prototype keys rejected). */
  setDirection(d) {
    if (Object.prototype.hasOwnProperty.call(DIRS, d)) {
      this.direction = d;
      return true;
    }
    return false;
  }

  /**
   * Fill every void component that does NOT contain any enemy or
   * unclaimed-with-enemy cell. Cells reachable from enemies stay void.
   * Trail converts to owned either way.
   */
  claim() {
    const w = this.width, h = this.height;
    const N = w * h;
    const safe = new Uint8Array(N); // 1 = enemy-reachable, stays VOID
    const q = [];
    for (const e of this.enemies) {
      const ex = Math.round(e.x), ey = Math.round(e.y);
      if (this.inBounds(ex, ey)) {
        const s = idx(w, ex, ey);
        if (this.cells[s] === VOID) {
          safe[s] = 1;
          q.push(s);
        }
      }
    }
    while (q.length) {
      const c = q.pop();
      const cx = c % w, cy = (c / w) | 0;
      const neighbors = [
        [cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1],
      ];
      for (const [nx, ny] of neighbors) {
        if (!this.inBounds(nx, ny)) continue;
        const n = idx(w, nx, ny);
        // TRAIL acts as a barrier: the trail converts to owned on claim,
        // so enemy flood must not leak through it.
        if (!safe[n] && this.cells[n] === VOID) {
          safe[n] = 1;
          q.push(n);
        }
      }
    }
    let newlyOwned = 0;
    let trailCells = 0;
    for (let i = 0; i < N; i++) {
      if (this.cells[i] === TRAIL) trailCells++;
    }
    for (let i = 0; i < N; i++) {
      const v = this.cells[i];
      if (v === TRAIL) {
        this.cells[i] = OPEN;
        newlyOwned++;
      } else if (v === VOID && !safe[i]) {
        this.cells[i] = OPEN;
        newlyOwned++;
      }
    }
    this.trailCells.length = 0;
    this.onTrail = false;
    if (newlyOwned > trailCells) {
      this.score += (newlyOwned - trailCells) * 10 * this.stage;
    }
    this.events.push({ type: 'claim', gained: newlyOwned });
    if (this.percentOwned() >= this.targetPercent) {
      this.status = 'cleared';
      this.events.push({ type: 'cleared' });
    }
  }

  /** Move enemies; returns list of {type:'lost-life'} events. Caller applies damage. */
  moveEnemies(dt) {
    if (this.status !== 'playing') return;
    for (const e of this.enemies) {
      moveEnemy(this, e, dt);
    }
  }

  /** Check collisions after enemy movement. */
  checkCollisions() {
    if (this.status !== 'playing') return [];
    const hits = [];
    const px = this.player.x, py = this.player.y;
    for (const e of this.enemies) {
      const ex = Math.round(e.x), ey = Math.round(e.y);
      if (ex === px && ey === py) {
        hits.push({ type: 'hit-player', enemy: e });
        continue;
      }
      // Enemy touching trail (owning the integer cell of the trail).
      if (this.owner(ex, ey) === TRAIL) {
        hits.push({ type: 'hit-trail', enemy: e });
      }
    }
    return hits;
  }

  loseLife() {
    this.lives--;
    this.events.push({ type: 'lost-life', lives: this.lives });
    if (this.lives <= 0) {
      this.status = 'gameover';
      this.events.push({ type: 'gameover' });
    } else {
      // Player returns to safe area, trail erased.
      this.eraseTrail();
      this.player.x = Math.floor(this.width / 2);
      this.player.y = this.height - 1;
      this.onTrail = false;
    }
    return this.status;
  }

  eraseTrail() {
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] === TRAIL) this.cells[i] = VOID;
    }
    this.trailCells.length = 0;
    this.onTrail = false;
  }

  /** Progression: reset board for next stage keeping score/lives. */
  nextStage() {
    const cfg = stageConfig(this.stage + 1);
    const fresh = new Game(cfg);
    fresh.score = this.score + this.stage * 100;
    fresh.lives = this.lives;
    return fresh;
  }
}

export function spawnEnemies(game) {
  const enemies = [];
  for (let i = 0; i < game.enemyCount; i++) {
    // Spawn on owned/void boundary in the upper free area, away from player.
    const angle = (i + 1) * ((Math.PI * 2) / (game.enemyCount + 1)) + 0.7;
    const cx = game.width / 2 + Math.cos(angle) * (game.width / 4);
    const cy = game.height / 2 + Math.sin(angle) * (game.height / 4);
    const x = Math.max(1, Math.min(game.width - 2, Math.round(cx)));
    const y = Math.max(1, Math.min(game.height - 2, Math.round(cy)));
    enemies.push({
      x, y,
      vx: (i % 2 === 0 ? 1 : -1) * game.enemySpeed,
      vy: (i < 2 ? 1 : -1) * game.enemySpeed * 0.8,
    });
  }
  return enemies;
}

function moveEnemy(game, e, dt) {
  const w = game.width, h = game.height;
  let nx = e.x + e.vx * dt;
  let ny = e.y + e.vy * dt;
  // Bounce off walls and owned cells (enemies stay in void/trail).
  const bx = Math.round(nx), by = Math.round(ny);
  if (bx < 1 || bx > w - 2 || game.isOwned(bx, game.clampY(by))) {
    e.vx = -e.vx;
    nx = e.x;
  }
  if (by < 1 || by > h - 2 || game.isOwned(game.clampX(bx), by)) {
    e.vy = -e.vy;
    ny = e.y;
  }
  e.x = nx;
  e.y = ny;
}

Game.prototype.clampX = function (x) {
  return Math.max(1, Math.min(this.width - 2, x));
};
Game.prototype.clampY = function (y) {
  return Math.max(1, Math.min(this.height - 2, y));
};
