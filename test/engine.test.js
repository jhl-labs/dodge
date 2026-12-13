// VOID PARCEL engine tests — no DOM, no WebGL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, stageConfig, VOID, TRAIL, OPEN, SAFE } from '../src/engine.js';

test('stage 1 config: board, safe border, initial percent', () => {
  const g = new Game(1);
  assert.equal(g.stage, 1);
  assert.equal(g.width, 16);
  assert.equal(g.height, 12);
  assert.equal(g.enemyCount, 1);
  assert.equal(g.lives, 3);
  assert.ok(g.percentOwned() > 0);
  // Border is safe.
  assert.equal(g.owner(0, 0), SAFE);
  assert.equal(g.owner(g.width - 1, g.height - 1), SAFE);
  // Interior starts void except player start.
  assert.equal(g.owner(5, 5), VOID);
});

test('trail + flood fill claims enemy-free component', () => {
  const g = new Game(1);
  // Clear enemies so the enclosed region has none.
  g.enemies.length = 0;
  // Player at bottom center. Walk up 3, turn right 3, down 3, back to trail start.
  const seq = ['up', 'up', 'up', 'right', 'right', 'right', 'down', 'down', 'down', 'left', 'left', 'left'];
  // Starting point becomes OPEN when walked; walk the loop.
  for (const d of seq) {
    g.setDirection(d);
    g.step();
  }
  // After the loop the player reconnected: flood fill claimed a pocket.
  assert.equal(g.percentOwned() > 0, true, 'percent should exceed border-only');
  const cells = [...g.cells];
  assert.ok(cells.filter((v) => v === OPEN).length > 0);
  assert.ok(g.events.some((e) => e.type === 'claim'));
  // Score increased by a claim.
  assert.ok(g.score > 0);
});

test('flood fill keeps enemy-reachable region void', () => {
  const g = new Game(2);
  // Force one enemy deep into the middle interior.
  g.enemies.length = 0;
  g.enemies.push({ x: 8, y: 6, vx: 0, vy: 0 });
  // Enclose a big region around the enemy: draw a loop.
  const seq = ['left', 'left', 'left', 'left', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'up',
    'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right',
    'down', 'down', 'down', 'down', 'down', 'down', 'down', 'down', 'down', 'down'];
  for (const d of seq) {
    g.setDirection(d);
    g.step();
  }
  // Enemy at (8,6) is inside the loop: its region must remain VOID.
  assert.equal(g.owner(8, 6), VOID, 'enemy region stays void');
  // Trail area near the loop path converts to OPEN.
  assert.ok([...g.cells].some((v) => v === OPEN));
});

test('step blocks crossing own trail', () => {
  const g = new Game(1);
  g.setDirection('up');
  g.step(); g.step();
  assert.equal(g.owner(g.player.x, g.player.y), TRAIL);
  // Walk left along the row, then try to walk back: the trail cell at
  // (player.x, player.y+2... ) blocks re-entry into that column.
  g.setDirection('left');
  for (let i = 0; i < 5; i++) g.step();
  assert.equal(g.player.x, 3, 'walked left freely to x=3');
  g.setDirection('right');
  for (let i = 0; i < 10; i++) g.step();
  // The trail drawn while walking left occupies this row: retracing is blocked.
  assert.ok(g.player.x < g.trailCells[0][0] || g.owner(g.player.x + 1, g.player.y) === TRAIL,
    'blocked by own trail when retracing');
});

test('enemy touching trail loses a life and respawns player', () => {
  const g = new Game(1);
  g.setDirection('up');
  g.step();
  g.step();
  // Place an enemy directly on the trail cell.
  g.enemies.length = 0;
  g.enemies.push({ x: g.player.x, y: g.player.y - 1, vx: 0, vy: 0 });
  const cell = [g.player.x, g.player.y - 1];
  g.cells[cell[1] * g.width + cell[0]] = TRAIL;
  g.trailCells.push([cell[0], cell[1]]);
  const hits = g.checkCollisions();
  assert.equal(hits.length, 1);
  assert.equal(hits[0].type, 'hit-trail');
  g.loseLife();
  assert.equal(g.lives, 2);
  assert.ok(g.player.y >= g.height - 1, 'player respawns on safe border');
  // Player status still playing.
  assert.equal(g.status, 'playing');
});

test('enemy touching player loses a life', () => {
  const g = new Game(1);
  g.enemies.length = 0;
  g.enemies.push({ x: g.player.x, y: g.player.y, vx: 0, vy: 0 });
  const hits = g.checkCollisions();
  assert.equal(hits.length, 1);
  assert.equal(hits[0].type, 'hit-player');
});

test('lives exhausted → gameover', () => {
  const g = new Game(1);
  g.loseLife(); g.loseLife(); g.loseLife();
  assert.equal(g.status, 'gameover');
  assert.equal(g.lives, 0);
});

test('75% claimed → cleared and nextStage advances', () => {
  const g = new Game(1);
  // Simulate reaching target by claiming cells directly.
  const target = Math.ceil(g.cells.length * g.targetPercent / 100);
  for (let i = 0; i < target; i++) g.cells[i] = OPEN;
  g.claim();
  assert.equal(g.status, 'cleared');
  const next = g.nextStage();
  assert.equal(next.stage, 2);
  assert.ok(next.score > g.score);
  assert.equal(next.lives, g.lives);
  assert.ok(next.width >= g.width);
});

test('stageConfig scales difficulty', () => {
  const s1 = stageConfig(1);
  const s5 = stageConfig(5);
  assert.ok(s5.enemyCount > s1.enemyCount);
  assert.ok(s5.enemySpeed > s1.enemySpeed);
  assert.ok(s5.width >= s1.width);
});

test('trail erase on respawn clears TRAIL cells', () => {
  const g = new Game(1);
  g.setDirection('up');
  g.step(); g.step();
  assert.ok(g.trailCells.length > 0);
  g.loseLife();
  assert.ok([...g.cells].every((v) => v !== TRAIL));
  assert.equal(g.trailCells.length, 0);
});

// Regression: an enemy alive on one side must NOT let the opposite side be
// captured. With one enemy anywhere (e.g. bottom-right region), painting a
// 75% majority area on the opposite side and closing it must leave the
// enemy's reachable region VOID even though the claimed share alone is
// large — and 75% must not clear while the enemy still holds its zone.
test('enemy alive on one side: capturing opposite region does not exceed 75% or clear', () => {
  const g = new Game(1);
  g.enemies.length = 0;
  // Animate a static enemy in the lower half.
  g.enemies.push({ x: g.width - 3, y: g.height - 2, vx: 0, vy: 0 });
  // Preclaim the top 6 rows directly (96/192 = 50%, below the 75% target),
  // leaving the enemy's bottom rows untouched: their connected void region
  // must stay uncapturable while the enemy holds it.
  const rowsToClaim = 6;
  for (let y = 0; y < rowsToClaim; y++) {
    for (let x = 0; x < g.width; x++) {
      g.cells[y * g.width + x] = OPEN;
    }
  }
  // Force a claim tick with the enemy still alive on the untouched row.
  g.onTrail = false;
  g.claim();
  const ey = g.height - 2;
  // The enemy's row region (reachable from the enemy) must remain VOID even
  // though the heavily claimed opposite side dominates the board.
  assert.equal(g.owner(g.width - 3, ey), VOID, 'enemy region stays void');
  assert.equal(g.owner(1, ey), VOID, 'cells reachable from enemy stay void');
  // The share stays below the target so nothing clears yet.
  assert.ok(g.percentOwned() < g.targetPercent, 'percent stays below 75 while enemy region survives');
  assert.equal(g.status, 'playing', 'no clear while an enemy zone remains');
});

// Regression: the clear bonus must be applied exactly once.
// nextStage() already adds stage*100; a caller must not add it again.
test('nextStage adds clear bonus exactly once', () => {
  const g = new Game(1);
  g.score = 500;
  const next = g.nextStage();
  assert.equal(next.score, 600, 'bonus applied once: score + stage*100');
  const n2 = next.nextStage();
  assert.equal(n2.score, next.score + next.stage * 100, 'second bonus also single-applied');
});

// setDirection boolean contract: valid directions return true and set the
// direction; invalid names — including Object.prototype keys like
// 'toString' — must return false and not change the direction.
test('setDirection returns true only for own directions, rejects prototype keys', () => {
  const g = new Game(1);
  g.setDirection('left');
  assert.equal(g.direction, 'left');
  assert.equal(g.setDirection('up'), true, 'valid direction returns true');
  assert.equal(g.direction, 'up');
  assert.equal(g.setDirection('toString'), false, 'prototype key rejected');
  assert.equal(g.direction, 'up', 'direction unchanged after invalid input');
  assert.equal(g.setDirection('hasOwnProperty'), false, 'another prototype key rejected');
  assert.equal(g.setDirection('nonsense'), false, 'unknown key rejected');
  assert.equal(g.direction, 'up', 'direction still unchanged');
});
