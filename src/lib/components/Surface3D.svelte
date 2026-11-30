<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { getLut } from '../core/palettes.ts';
  import { colorPosition, outsideColor, parseColor } from '../core/render.ts';
  import { fmtTemp } from '../core/units.ts';
  import { baseName, canvasToBlob, downloadBlob } from '../export/download.ts';
  import { app, type Doc } from '../state/app.svelte.ts';
  import { token } from '../state/theme.svelte.ts';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { doc }: { doc: Doc } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let az = $state(-0.6);
  let el = $state(0.85);
  let dist = $state(2.6);
  let height = $state(0.35);
  let error = $state('');
  let cw = $state(0);
  let chh = $state(0);

  const VS = `#version 300 es
in vec3 pos; in vec3 col; in vec3 nrm;
uniform mat4 mvp; uniform float zs;
out vec3 vCol; out vec3 vNrm;
void main() { vCol = col; vNrm = normalize(vec3(nrm.xy * zs, nrm.z)); gl_Position = mvp * vec4(pos.xy, pos.z * zs, 1.0); }`;
  const FS = `#version 300 es
precision mediump float;
in vec3 vCol; in vec3 vNrm; out vec4 o;
void main() { float l = 0.72 + 0.28 * max(0.0, dot(normalize(vNrm), normalize(vec3(-0.4, -0.5, 0.75)))); o = vec4(vCol * l, 1.0); }`;

  type Mat = Float32Array;
  function mul(a: Mat, b: Mat): Mat {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function perspective(fov: number, aspect: number, near: number, far: number): Mat {
    const f = 1 / Math.tan(fov / 2);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  }
  function lookAt(eye: number[], target: number[], up: number[]): Mat {
    const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (a: number[]) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    };
    const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = norm(sub(eye, target));
    const xx = norm(cross(up, z));
    const yy = cross(z, xx);
    return new Float32Array([xx[0], yy[0], z[0], 0, xx[1], yy[1], z[1], 0, xx[2], yy[2], z[2], 0, -dot(xx, eye), -dot(yy, eye), -dot(z, eye), 1]);
  }

  let gl: WebGL2RenderingContext | null = null;
  let prog: WebGLProgram | null = null;
  let count = 0;
  let meshVersion = $state(0);

  function setup() {
    if (!canvas) return;
    gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) {
      error = 'This browser does not provide WebGL 2, which the 3D view needs.';
      return;
    }
    const compile = (type: number, src: string) => {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? 'shader error');
      return s;
    };
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link error');
    } catch (e) {
      error = `3D view could not start: ${(e as Error).message}`;
      gl = null;
    }
  }

  /** Height field mesh: at most ~320 vertices per side, coloured like the 2D view. */
  function buildMesh() {
    if (!gl || !prog) return;
    const { width: w, height: h, kelvin } = doc;
    const step = Math.max(1, Math.ceil(Math.max(w, h) / 320));
    const gw = Math.floor((w - 1) / step) + 1;
    const gh = Math.floor((h - 1) / step) + 1;
    const lut = getLut(doc.s.palette, doc.s.invert).rgb;
    const n = lut.length / 3;
    const { min, max } = doc.dataRange;
    const span = max - min || 1;
    const aspect = w / h;
    const sx = aspect >= 1 ? 1 : aspect;
    const sy = aspect >= 1 ? 1 / aspect : 1;
    const data = new Float32Array(gw * gh * 9);
    const zAt = (gx: number, gy: number) => (kelvin[Math.min(h - 1, gy * step) * w + Math.min(w - 1, gx * step)] - min) / span;
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const o = (gy * gw + gx) * 9;
        const t = kelvin[gy * step * w + gx * step];
        data[o] = (gx / (gw - 1) - 0.5) * 2 * sx;
        data[o + 1] = (0.5 - gy / (gh - 1)) * 2 * sy;
        data[o + 2] = (t - min) / span;
        const own = outsideColor(t, doc.lo, doc.hi, doc.s.outOfRange);
        if (own) {
          const c = parseColor(own);
          data[o + 3] = c[0] / 255;
          data[o + 4] = c[1] / 255;
          data[o + 5] = c[2] / 255;
        } else {
          const j = Math.round(colorPosition(t, doc.lo, doc.hi, doc.eq) * (n - 1)) * 3;
          data[o + 3] = lut[j] / 255;
          data[o + 4] = lut[j + 1] / 255;
          data[o + 5] = lut[j + 2] / 255;
        }
        // Normal from central differences (z is scaled later in the shader).
        const dzx = (zAt(Math.min(gw - 1, gx + 1), gy) - zAt(Math.max(0, gx - 1), gy)) / ((4 * sx) / (gw - 1));
        const dzy = (zAt(gx, Math.max(0, gy - 1)) - zAt(gx, Math.min(gh - 1, gy + 1))) / ((4 * sy) / (gh - 1));
        data[o + 6] = -dzx;
        data[o + 7] = -dzy;
        data[o + 8] = 1;
      }
    }
    const idx = new Uint32Array((gw - 1) * (gh - 1) * 6);
    let k = 0;
    for (let gy = 0; gy < gh - 1; gy++) {
      for (let gx = 0; gx < gw - 1; gx++) {
        const a = gy * gw + gx;
        idx[k++] = a;
        idx[k++] = a + gw;
        idx[k++] = a + 1;
        idx[k++] = a + 1;
        idx[k++] = a + gw;
        idx[k++] = a + gw + 1;
      }
    }
    count = idx.length;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    ['pos', 'col', 'nrm'].forEach((name, i) => {
      const loc = gl!.getAttribLocation(prog!, name);
      if (loc < 0) return;
      gl!.enableVertexAttribArray(loc);
      gl!.vertexAttribPointer(loc, 3, gl!.FLOAT, false, 36, i * 12);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    untrack(() => meshVersion++);
  }

  function draw() {
    if (!gl || !prog || !canvas || !count) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(cw * dpr));
    const h = Math.max(2, Math.round(chh * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    // The stage colour of the chassis, so the surface sits where pictures do.
    const bg = (token('--stage').match(/[0-9a-f]{2}/gi) ?? ['2e', '31', '35']).map((h) => parseInt(h, 16) / 255);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const eye = [dist * Math.cos(el) * Math.sin(az), -dist * Math.cos(el) * Math.cos(az), dist * Math.sin(el)];
    const mvp = mul(perspective(0.75, w / h, 0.05, 20), lookAt(eye, [0, 0, height * 0.35], [0, 0, 1]));
    gl.useProgram(prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'mvp'), false, mvp);
    gl.uniform1f(gl.getUniformLocation(prog, 'zs'), height);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
  }

  $effect(() => {
    if (canvas && !gl && !error) setup();
  });
  $effect(() => {
    if (gl) buildMesh();
  });
  $effect(() => {
    void [az, el, dist, height, cw, chh, meshVersion];
    draw();
  });

  let last: { x: number; y: number } | null = null;
  function down(e: PointerEvent) {
    last = { x: e.clientX, y: e.clientY };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!last) return;
    az -= (e.clientX - last.x) * 0.008;
    el = Math.min(1.5, Math.max(0.08, el + (e.clientY - last.y) * 0.006));
    last = { x: e.clientX, y: e.clientY };
  }
  async function save() {
    if (!canvas) return;
    draw();
    downloadBlob(await canvasToBlob(canvas), `${baseName(doc.image.name)}_3d.png`);
  }
</script>

<Modal title="3D surface" width={1000} onclose={() => (app.modal = null)}>
  {#if error}
    <p class="warn">{error}</p>
  {:else}
    <div class="wrap" bind:clientWidth={cw} bind:clientHeight={chh}>
      <canvas
        bind:this={canvas}
        onpointerdown={down}
        onpointermove={move}
        onpointerup={() => (last = null)}
        onpointercancel={() => (last = null)}
        onwheel={(e) => {
          e.preventDefault();
          dist = Math.min(8, Math.max(0.8, dist * Math.exp(e.deltaY * 0.0012)));
        }}
      ></canvas>
    </div>
    <div class="bar">
      <label>Height <input type="range" min="0.02" max="1.2" step="0.01" bind:value={height} /></label>
      <span class="muted">Height = temperature ({fmtTemp(doc.dataRange.min, app.settings.unit)} … {fmtTemp(doc.dataRange.max, app.settings.unit)}), colours as in the 2D view. Drag to rotate, scroll to zoom.</span>
    </div>
  {/if}
  {#snippet footer()}
    <button
      class="btn"
      onclick={() => {
        az = -0.6;
        el = 0.85;
        dist = 2.6;
      }}>Reset view</button
    >
    <button class="btn primary" disabled={!!error} onclick={save}><Icon name="export" /> Download PNG</button>
  {/snippet}
</Modal>

<style>
  .wrap {
    height: min(62vh, 640px);
    border-radius: var(--r);
    overflow: hidden;
    background: var(--stage);
    border: 1px solid var(--line);
  }
  canvas {
    width: 100%;
    height: 100%;
    display: block;
    cursor: grab;
    touch-action: none;
  }
  .bar {
    display: flex;
    gap: 16px;
    align-items: center;
    margin-top: 10px;
    flex-wrap: wrap;
  }
  .bar label {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .warn {
    color: var(--amber);
  }
</style>
