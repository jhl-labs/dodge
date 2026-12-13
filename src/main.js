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
const overlayEl = document.getElementById('overlay');
const paneIdle = document.getElementById('overlay-idle');
const panePaused = document.getElementById('overlay-paused');
const paneOver = document.getElementById('overlay-gameover');
const finalScoreEl = document.getElementById('final-score');
const finalHiEl = document.getElementById('final-hi');
const startBtn = document.getElementById('start');
const pauseBtn = document.getElementById('pause');
const resumeBtn = document.getElementById('resume');
const restartBtn = document.getElementById('restart');
const dirBtns = document.querySelectorAll('#dpad button[data-dir]');
// CSS의 ≤720px 모바일 레이아웃과 동일한 조건: 하트 반복 대신 하트 1개 + 숫자.
const narrowLives = window.matchMedia('(max-width: 720px)');
// 창 크기 변경 시에도 일시정지·시작 화면에서 목숨 표기가 즉시 좁은 화면 형식으로 갱신된다.
narrowLives.addEventListener('change', setStatus);

const HI_KEY = 'void-parcel-hiscore';
let hiScore = 0;
try { hiScore = Number(localStorage.getItem(HI_KEY) || '0') || 0; } catch { /* private mode */ }

const STEP_INTERVAL = 0.12; // seconds per player cell move (auto-run pacing)

let game = null;
let renderer = null;
let glFailed = false;
let started = false;
let paused = false;
let awaitingFirstInput = false;
let stepAcc = 0;
let last = 0;

function setMsg(text) { msgEl.textContent = text; }

function setStatus() {
  if (!game) return;
  const p = game.percentOwned();
  percentEl.textContent = p + '%';
  barFill.style.width = Math.min(100, p) + '%';
  stageEl.textContent = String(game.stage);
  // 좁은 화면(≤720px)에서는 하트 반복이 두 줄이 되므로 하트 하나 + 숫자로 한 줄 표기.
  const livesText = narrowLives.matches
    ? '❤' + (game.lives > 0 ? game.lives : '0')
    : '❤'.repeat(Math.max(0, game.lives));
  livesEl.textContent = livesText;
  livesEl.setAttribute('aria-label', '남은 목숨 ' + Math.max(0, game.lives));
  scoreEl.textContent = String(game.score).padStart(5, '0');
  hiEl.textContent = String(hiScore).padStart(5, '0');
}

function saveHiScore() {
  if (!game) return;
  if (game.score > hiScore) {
    hiScore = game.score;
    try { localStorage.setItem(HI_KEY, String(hiScore)); } catch { /* private mode */ }
    hiEl.textContent = String(hiScore);
  }
}

function showPane(mode) {
  // mode: 'idle' | 'paused' | 'over' | null
  paneIdle.hidden = mode !== 'idle';
  panePaused.hidden = mode !== 'paused';
  paneOver.hidden = mode !== 'over';
  if (overlayEl) overlayEl.hidden = mode === null;
}

function setPauseVisible(visible) { pauseBtn.hidden = !visible; }

function canRun() {
  return game && started && !paused && !awaitingFirstInput && game.status === 'playing';
}

function startGame() {
  game = new Game(stageConfig(1));
  started = true;
  paused = false;
  // Wait for the first valid direction input before the board starts moving;
  // the player begins inside the safe zone.
  awaitingFirstInput = true;
  stepAcc = 0;
  pauseBtn.textContent = 'PAUSE';
  setPauseVisible(true);
  showPane(null);
  setMsg('안전 지대에서 출발 — 첫 방향 입력(방향키/WASD/D-pad)을 기다리는 중');
  setStatus();
  pauseBtn.focus({ preventScroll: true });
}

function togglePause() {
  if (!started || !game || game.status !== 'playing') return;
  paused = !paused;
  if (paused) {
    // The pause overlay carries the resume button; hide the HUD pause button
    // so two similar controls are never visible at once.
    setPauseVisible(false);
    showPane('paused');
    setMsg('일시정지 — SPACE / ESC 또는 재개 버튼');
    resumeBtn.focus({ preventScroll: true });
  } else {
    showPane(null);
    setPauseVisible(true);
    setMsg(awaitingFirstInput ? '첫 방향 입력을 기다리는 중' : '다시 진행');
    pauseBtn.focus({ preventScroll: true });
  }
}

/** Accept one direction. Clears the first-input wait and turns the player. */
function press(d) {
  if (!game || !started || paused || game.status !== 'playing') return;
  if (!game.setDirection(d)) return;
  if (awaitingFirstInput) {
    awaitingFirstInput = false;
    setMsg('이동 시작 — 흔적을 그리고 안전 지대로 돌아오세요');
  }
}

function endRun() {
  saveHiScore();
  started = false;
  paused = false;
  finalScoreEl.textContent = String(game.score).padStart(5, '0');
  finalHiEl.textContent = String(hiScore).padStart(5, '0');
  showPane('over');
  setMsg('게임 오버 — 재시작 또는 START');
  setPauseVisible(false);
  restartBtn.focus({ preventScroll: true });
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
  game = game.nextStage();
}

export function tick(dt) {
  if (!canRun() || renderer?.lost) return;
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
  // A focused button keeps its native Space/Enter activation; only Escape is
  // intercepted globally for consistent pause/resume.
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
resumeBtn.addEventListener('click', togglePause);

dirBtns.forEach((b) => {
  b.addEventListener('click', () => press(b.dataset.dir));
});

function tryRenderer() {
  try {
    renderer = new Renderer(canvas);
    renderer.onLost = () => {
      glMissing.textContent = 'WebGL 연결 복구 중… 게임 시간은 멈춥니다';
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
    document.querySelector('.board-frame')?.setAttribute('hidden', '');
    // Keep the recovery/unsupported message readable: the overlay must not cover it.
    showPane(null);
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
  paused = false;
  setPauseVisible(false);
  setStatus();
  setMsg('시작 버튼을 누르세요');
  showPane('idle');
  startBtn.focus({ preventScroll: true });
  if (tryRenderer()) {
    new ResizeObserver(resizeCanvas).observe(canvas);
    resizeCanvas();
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);
}

// Only an in-progress run pauses when the tab is hidden. A run the user
// already paused, or an idle/game-over screen, keeps its own message.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !paused && game && game.status === 'playing') {
    togglePause();
  }
});

boot();
