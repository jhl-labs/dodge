// VOID PARCEL — WebGL renderer. Draws board, trail, enemies, player with
// shader programs and a dynamic GL buffer. No DOM, no engine logic.
import { VOID, TRAIL, OPEN, SAFE } from './engine.js';

const VS = `
attribute vec2 aPos;
uniform vec2 uRes;
uniform vec2 uOffset;
uniform vec2 uScale;
varying vec2 vPos;
void main() {
  vec2 p = (aPos * uScale + uOffset) / uRes * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
  vPos = aPos;
}`;

const FS_FLAT = `
precision mediump float;
uniform vec4 uColor;
void main() { gl_FragColor = uColor; }`;

const FS_CELL = `
precision mediump float;
uniform vec4 uColor;
varying vec2 vPos;
void main() {
  vec2 f = fract(vPos);
  vec2 d = min(f, 1.0 - f);
  float m = min(d.x, d.y);
  float alpha = smoothstep(0.06, 0.12, m);
  gl_FragColor = vec4(uColor.rgb, uColor.a * alpha);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error('shader compile: ' + gl.getShaderInfoLog(s));
  }
  return s;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('program link: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

export const createRenderer = (canvas) => new Renderer(canvas); // compat export
export const PALETTE = {
  background: [0.016, 0.043, 0.10],   // deep navy
  grid: [0.10, 0.75, 0.72],
  safe: [0.04, 0.14, 0.22],
  open: [0.06, 0.38, 0.44],
  trail: [0.30, 0.92, 0.85],
  player: [1.0, 0.72, 0.16],          // amber
  enemy: [0.98, 0.40, 0.62],          // pink
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: false })
      || canvas.getContext('experimental-webgl');
    if (!gl) throw new Error('WEBGL_UNAVAILABLE');
    this.gl = gl;
    this.lost = false;
    this.initResources(gl);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.glResourcesReady = false;
      if (this.onLost) this.onLost();
    });
    // Recreate GPU resources on context restore so drawing resumes cleanly.
    canvas.addEventListener('webglcontextrestored', () => {
      const gl = this.canvas.getContext('webgl') || this.canvas.getContext('experimental-webgl');
      this.gl = gl;
      if (!gl) return;
      this.initResources(gl);
      this.lost = false;
      if (this.onRestored) this.onRestored();
    });
  }

  initResources(gl) {
    this.flatProg = program(gl, VS, FS_FLAT);
    this.cellProg = program(gl, VS, FS_CELL);
    // Unit quad [0,1]^2 reused for every rect with uScale/uOffset.
    this.quad = this.createQuad();
    this.fan = this.createFan();
    this.glResourcesReady = true;
  }

  createQuad() {
    const gl = this.gl;
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 0, 1, 0, 0, 1,
      0, 1, 1, 0, 1, 1,
    ]), gl.STATIC_DRAW);
    return quad;
  }

  createFan() {
    // Empty fan buffer filled per-shape by circle()/poly().
    const fan = this.gl.createBuffer();
    return fan;
  }

  /** Draw a filled fan of triangles from pts (polygon vertices). */
  poly(pts, color) {
    const gl = this.gl;
    if (pts.length < 3) return;
    const verts = [];
    for (let i = 1; i < pts.length - 1; i++) {
      verts.push(pts[0][0], pts[0][1], pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    }
    gl.useProgram(this.flatProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fan);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
    const loc = gl.getAttribLocation(this.flatProg, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(gl.getUniformLocation(this.flatProg, 'uRes'), this.canvas.width, this.canvas.height);
    gl.uniform2f(gl.getUniformLocation(this.flatProg, 'uOffset'), 0, 0);
    gl.uniform2f(gl.getUniformLocation(this.flatProg, 'uScale'), 1, 1);
    gl.uniform4f(gl.getUniformLocation(this.flatProg, 'uColor'), color[0], color[1], color[2], color[3] ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 2);
  }

  /** Filled circle as a triangle fan. */
  circle(cx, cy, r, color) {
    const pts = [[cx, cy]];
    const N = 24;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    this.poly(pts, color);
  }

  resize(cssW, cssH, dpr) {
    const width = Math.max(1, Math.round(cssW * dpr));
    const height = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  draw(game) {
    const gl = this.gl;
    if (this.lost || !this.glResourcesReady) return;
    const W = game.width, H = game.height;
    const pxW = this.canvas.width, pxH = this.canvas.height;
    const cell = Math.min(pxW / W, pxH / H);
    const boardW = cell * W, boardH = cell * H;
    const ox = (pxW - boardW) / 2, oy = (pxH - boardH) / 2;

    gl.viewport(0, 0, pxW, pxH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(PALETTE.background[0], PALETTE.background[1], PALETTE.background[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    this.rect = (p, x, y, w, h, color, useCellProg) => {
      const prog = useCellProg ? this.cellProg : this.flatProg;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), pxW, pxH);
      gl.uniform2f(gl.getUniformLocation(prog, 'uOffset'), x, y);
      gl.uniform2f(gl.getUniformLocation(prog, 'uScale'), w, h);
      if (useCellProg) gl.uniform4f(gl.getUniformLocation(prog, 'uColor'), color[0], color[1], color[2], color[3] ?? 1);
      else gl.uniform4f(gl.getUniformLocation(prog, 'uColor'), color[0], color[1], color[2], color[3] ?? 1);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    // Board background.
    this.rect(this.flatProg, ox, oy, boardW, boardH, PALETTE.background);

    // Cells. SAFE/OPEN solid, VOID slight fill, TRAIL bright.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = game.cells[y * W + x];
        if (v === VOID) continue;
        let c;
        if (v === SAFE) c = [...PALETTE.safe, 0.95];
        else if (v === OPEN) c = [...PALETTE.open, 0.95];
        else c = [...PALETTE.trail, 1.0];
        this.rect(null, ox + x * cell, oy + y * cell, cell, cell, c, v !== TRAIL);
      }
    }
    // Thin cyan map grid over void area.
    for (let x = 1; x < W; x++) {
      this.rect(null, ox + x * cell - 0.5, oy, 1, boardH, [...PALETTE.grid, 0.10]);
    }
    for (let y = 1; y < H; y++) {
      this.rect(null, ox, oy + y * cell - 0.5, boardW, 1, [...PALETTE.grid, 0.10]);
    }
    const borderC = [...PALETTE.grid, 0.45];
    this.rect(null, ox - 1, oy - 1, boardW + 2, 1, borderC);
    this.rect(null, ox, oy + boardH, boardW + 1, 1, borderC);
    this.rect(null, ox - 1, oy, 1, boardH + 1, borderC);
    this.rect(null, ox + boardW, oy, 1, boardH + 1, borderC);

    // Enemies: pink circles centered on their rounded cell, matching engine
    // cell coordinates. Distinct shape+color from the square open cells.
    for (const e of game.enemies) {
      const ex = ox + Math.round(e.x) * cell, ey = oy + Math.round(e.y) * cell;
      this.circle(ex + cell / 2, ey + cell / 2, cell * 0.36, [...PALETTE.enemy, 1.0]);
    }

    // Player: amber diamond — distinct from pink round enemies.
    const pcx = ox + game.player.x * cell, pcy = oy + game.player.y * cell;
    const r = cell * 0.42, cx = pcx + cell / 2, cy = pcy + cell / 2;
    this.poly([
      [cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy],
    ], [...PALETTE.player, 1.0]);
  }
}
