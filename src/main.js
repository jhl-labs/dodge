// VOID PARCEL — main wiring: loop, input, buttons, HUD, WebGL renderer.
// Pure engine comes from engine.js; rendering from renderer.js (Renderer class).
import { Game, stageConfig } from './engine.js';
import { Renderer } from './renderer.js';

const canvas = document.getElementById('board');
const msgEl = document.getElementById('msg');
const percentEl = document.getElementById('percent');
const barFill = document.getElementById('bar-fill');
const stageEl = document.getElementById('stage');
const livesEl = document.getElementById('lives');
const scoreEl = document.getElementById('score');
const hiEl = document.getElementById('hi');
const glMissing = document.getElementById('gl-missing');
const startBtn = document.getElementById('start');
const pauseBtn = document.getElementById('pause');
const restartBtn = document.getElementById('restart');
const dirBtns = document.querySelectorAll('#dpad button[data-dir]');

const HI_KEY = 'void-parcel-hiscore';
let hiScore = 0;
try { hiScore = Number(localStorage.getItem(HI_KEY) || '0') || 0; } catch { /* private mode */ }
hiEl.textContent = String(hiScore);

const STEP_INTERVAL = 0.12; // seconds per player cell move (auto-run pacing)

let game = null;
let renderer = null;
let glFailed = false;
let started = false;
let paused = false;
let stepAcc = 0;
let last = 0;

function setMsg(text) { msgEl.textContent = text; }

function setStatus() {
  if (!game) return;
  const p = game.percentOwned();
  percentEl.textContent = p + '%';
  barFill.style.width = Math.min(100, p) + '%';
  stageEl.textContent = String(game.stage);
  livesEl.textContent = '❤'.repeat(Math.max(0, game.lives));
  scoreEl.textContent = String(game.score);
}

function saveHiScore() {
  if (!game) return;
  if (game.score > hiScore) {
    hiScore = game.score;
    try { localStorage.setItem(HI_KEY, String(hiScore)); } catch { /* private mode */ }
    hiEl.textContent = String(hiScore);
  }
}

function startGame() {
  game = new Game(stageConfig(1));
  started = true;
  paused = false;
  stepAcc = 0;
  startBtn.disabled = true;
  pauseBtn.disabled = false;
  restartBtn.disabled = false;
  pauseBtn.textContent = 'PAUSE';
  setMsg('가장자리(안전 지대)에서 출발 — 흔적을 그리고 돌아와 점령!');
  setStatus();
}

function togglePause() {
  if (!started || !game || game.status !== 'playing') return;
  paused = !paused;
  pauseBtn.textContent = paused ? 'RESUME' : 'PAUSE';
  setMsg(paused ? '일시정지 — RESUME 또는 SPACE' : '다시 진행');
}

function endRun() {
  saveHiScore();
  started = false;
  startBtn.disabled = false;
  pauseBtn.disabled = true;
  setMsg('게임 오버 — 스코어 ' + game.score + ' · 다시 시작하려면 START');
}

function onLifeLost() {
  if (game.lives <= 0) {
    endRun();
  } else {
    setMsg('적에게 포획됨! 남은 목숨 ' + game.lives);
  }
}

function onCleared() {
  setMsg('스테이지 ' + game.stage + ' 점령 완료 → 스테이지 ' + (game.stage + 1));
  // nextStage() already adds the stage*100 clear bonus in the engine.
  game = game.nextStage();
}

export function tick(dt) {
  if (!game || !started || paused || renderer?.lost) return;
  if (game.status !== 'playing') return;
  stepAcc += dt;
  while (stepAcc >= STEP_INTERVAL) {
    stepAcc -= STEP_INTERVAL;
    if (game.status === 'playing') game.step();
  }
  game.moveEnemies(dt);
  const hits = game.checkCollisions();
  // One life per tick at most: all hits come from the same instant, and the
  // first loseLife() respawns the player and erases the trail, invalidating
  // the remaining stale hit reports.
  if (hits.length > 0) {
    game.loseLife();
    onLifeLost();
  }
  if (game.status === 'cleared') onCleared();
  saveHiScore();
  setStatus();
}

function press(d) {
  if (game && started && !paused && game.status === 'playing') game.setDirection(d);
}

window.addEventListener('keydown', (ev) => {
  const map = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', a: 'left', s: 'down', d: 'right',
    W: 'up', A: 'left', S: 'down', D: 'right',
  };
  const d = map[ev.key];
  if (d) {
    ev.preventDefault();
    press(d);
    return;
  }
  if (ev.repeat || glFailed) return;
  if (ev.target instanceof HTMLButtonElement && ev.key !== 'Escape') return;
  if (ev.key === ' ' || ev.key === 'Escape') {
    ev.preventDefault();
    if (started) togglePause();
    else if (ev.key === ' ') startGame();
  }
  if (ev.key === 'Enter' && !started) startGame();
});

startBtn.addEventListener('click', () => { if (!started) startGame(); });
restartBtn.addEventListener('click', () => { startGame(); });
pauseBtn.addEventListener('click', togglePause);

dirBtns.forEach((b) => {
  b.addEventListener('click', () => press(b.dataset.dir));
});

function tryRenderer() {
  try {
    renderer = new Renderer(canvas);
    renderer.onLost = () => {
      glMissing.textContent = 'WebGL 연결 복구 중…';
      glMissing.hidden = false;
    };
    renderer.onRestored = () => {
      glMissing.hidden = true;
      resizeCanvas();
      setMsg('WebGL 연결이 복구되었습니다');
    };
    return true;
  } catch (err) {
    glFailed = true;
    startBtn.disabled = true;
    canvas.hidden = true;
    glMissing.hidden = false;
    glMissing.textContent = '이 브라우저에서 WebGL을 사용할 수 없습니다. 하드웨어 가속을 켜거나 최신 Chrome/Edge/Firefox에서 다시 시도하세요. (' + (err && err.message ? err.message : '컨텍스트 생성 실패') + ')';
    setMsg('WebGL 미지원 — 보드를 표시할 수 없습니다');
    return false;
  }
}

function resizeCanvas() {
  if (!renderer || renderer.lost) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  renderer.resize(rect.width, rect.height, dpr);
}

function frame(t) {
  if (!last) last = t;
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  tick(dt);
  if (renderer && !canvas.hidden && game) renderer.draw(game);
  requestAnimationFrame(frame);
}

function boot() {
  // Board exists only after START; keep an empty preview behind it.
  game = new Game(stageConfig(1));
  started = false;
  pauseBtn.disabled = true;
  restartBtn.disabled = true;
  setStatus();
  setMsg('시작하려면 START (또는 SPACE/Enter)');
  if (tryRenderer()) {
    new ResizeObserver(resizeCanvas).observe(canvas);
    resizeCanvas();
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);
}

boot();
