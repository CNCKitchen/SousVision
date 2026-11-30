<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { getLut } from '../core/palettes.ts';
  import { colorPosition, histogram, inIsotherm, parseColor } from '../core/render.ts';
  import { niceTicks } from '../core/ticks.ts';
  import { UNIT_LABEL, fmtNum, kToUnit, parseTemp, unitToK } from '../core/units.ts';
  import { app, type Doc } from '../state/app.svelte.ts';
  import { theme, token } from '../state/theme.svelte.ts';

  let { doc }: { doc: Doc } = $props();

  let track = $state<HTMLDivElement>();
  let bar = $state<HTMLCanvasElement>();
  let hist = $state<HTMLCanvasElement>();
  let H = $state(0);
  let frozen = $state<{ t0: number; t1: number } | null>(null);
  let dragging = $state<null | 'lo' | 'hi' | 'window'>(null);
  let grab = { y: 0, lo: 0, hi: 0 };

  const unit = $derived(app.settings.unit);

  /** Temperature extent of the whole track: data range, widened to include the chosen range. */
  const ext = $derived.by(() => {
    if (frozen) return frozen;
    const lo = Math.min(doc.dataRange.min, doc.lo);
    const hi = Math.max(doc.dataRange.max, doc.hi);
    const pad = Math.max(0.5, (hi - lo) * 0.07);
    return { t0: lo - pad, t1: hi + pad };
  });

  const yOf = (t: number) => (1 - (t - ext.t0) / (ext.t1 - ext.t0)) * H;
  const tOf = (y: number) => ext.t0 + (1 - y / H) * (ext.t1 - ext.t0);

  const ticks = $derived.by(() => {
    const a = kToUnit(ext.t0, unit);
    const b = kToUnit(ext.t1, unit);
    const t = niceTicks(a, b, Math.max(2, Math.floor(H / 44)));
    return t.values.map((v) => ({ y: yOf(unitToK(v, unit)), label: v.toFixed(t.digits) })).filter((t) => t.y > 8 && t.y < H - 8);
  });

  $effect(() => {
    if (!bar || H < 2) return;
    const h = Math.round(H);
    bar.width = 1;
    bar.height = h;
    const ctx = bar.getContext('2d')!;
    const img = ctx.createImageData(1, h);
    const px = new Uint32Array(img.data.buffer);
    const lut = getLut(doc.s.palette, doc.s.invert).packed;
    const iso = doc.s.isotherm;
    const packed = (css: string) => {
      const [r, g, b] = parseColor(css);
      return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    };
    const isoColor = packed(iso.color);
    const out = doc.s.outOfRange;
    const over = packed(out.above);
    const under = packed(out.below);
    for (let y = 0; y < h; y++) {
      const t = tOf(y + 0.5);
      if (iso.mode !== 'off' && inIsotherm(t, iso)) px[y] = isoColor;
      else if (out.on && t > doc.hi) px[y] = over;
      else if (out.on && t < doc.lo) px[y] = under;
      else px[y] = lut[Math.round(colorPosition(t, doc.lo, doc.hi, doc.eq) * (lut.length - 1))];
    }
    ctx.putImageData(img, 0, 0);
  });

  $effect(() => {
    if (!hist || H < 2) return;
    const w = 46;
    const h = Math.round(H);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    hist.width = w * dpr;
    hist.height = h * dpr;
    const ctx = hist.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    if (!app.settings.showHistogram) return;
    // Bars in the ink of the chassis; read again when the theme changes.
    void theme.dark;
    const ink = token('--ink');
    const rows = Math.max(8, Math.floor(h / 2));
    const counts = histogram(doc.kelvin, ext.t0, ext.t1, rows);
    let max = 1;
    for (const c of counts) if (c > max) max = c;
    const rh = h / rows;
    for (let i = 0; i < rows; i++) {
      if (!counts[i]) continue;
      const t = ext.t0 + ((i + 0.5) / rows) * (ext.t1 - ext.t0);
      const len = Math.max(1, Math.sqrt(counts[i] / max) * (w - 2));
      ctx.fillStyle = ink;
      ctx.globalAlpha = t >= doc.lo && t <= doc.hi ? 0.5 : 0.16;
      ctx.fillRect(w - len, h - (i + 1) * rh, len, Math.max(1, rh - 0.4));
    }
  });

  function start(kind: 'lo' | 'hi' | 'window', e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    frozen = { ...ext };
    dragging = kind;
    grab = { y: e.clientY, lo: doc.lo, hi: doc.hi };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  function move(e: PointerEvent) {
    if (!dragging || !frozen) return;
    const dT = (-(e.clientY - grab.y) / H) * (frozen.t1 - frozen.t0);
    const min = 0.1;
    if (dragging === 'window') doc.setRange(grab.lo + dT, grab.hi + dT);
    else if (dragging === 'hi') doc.setRange(grab.lo, Math.max(grab.lo + min, grab.hi + dT));
    else doc.setRange(Math.min(grab.hi - min, grab.lo + dT), grab.hi);
  }

  function end() {
    if (!dragging) return;
    dragging = null;
    frozen = null;
    doc.commit();
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    const r = track!.getBoundingClientRect();
    const pivot = Math.min(doc.hi, Math.max(doc.lo, tOf(e.clientY - r.top)));
    const f = Math.exp(e.deltaY * 0.0015);
    doc.setRange(pivot - (pivot - doc.lo) * f, pivot + (doc.hi - pivot) * f);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => doc.commit(), 400);
  }
  let wheelTimer: ReturnType<typeof setTimeout>;

  function typed(which: 'lo' | 'hi', e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const k = parseTemp(input.value, unit);
    if (k !== null) {
      if (which === 'lo') doc.setRange(k, Math.max(doc.hi, k + 0.1));
      else doc.setRange(Math.min(doc.lo, k - 0.1), k);
      doc.commit();
    }
    input.value = fmtNum(which === 'lo' ? doc.lo : doc.hi, unit);
  }

  const sel = $derived(doc.selected);
  const canFit = $derived(!!sel && (doc.measures.get(sel.id)?.stats.n ?? 0) > 1);
</script>

<div class="scalebar">
  <div class="lab">Scale</div>
  <label class="limit" title="Upper limit of the colour scale">
    <input type="text" inputmode="decimal" aria-label="Range maximum" value={fmtNum(doc.hi, unit)} onchange={(e) => typed('hi', e)} onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
    <span>{UNIT_LABEL[unit]}</span>
  </label>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="track" bind:this={track} bind:clientHeight={H} onwheel={wheel} ondblclick={() => doc.autoRange()}>
    <canvas class="hist" bind:this={hist} style:height="{H}px"></canvas>
    <div class="bar">
      <canvas bind:this={bar}></canvas>
      {#if !doc.s.outOfRange.on}
        <!-- Without own colours, the clamped ends of the palette are dimmed outside the range. -->
        <div class="shade" style:top="0" style:height="{Math.max(0, yOf(doc.hi))}px"></div>
        <div class="shade" style:top="{yOf(doc.lo)}px" style:bottom="0"></div>
      {/if}
      <div
        class="window"
        class:active={dragging === 'window'}
        style:top="{yOf(doc.hi)}px"
        style:height="{Math.max(2, yOf(doc.lo) - yOf(doc.hi))}px"
        onpointerdown={(e) => start('window', e)}
        onpointermove={move}
        onpointerup={end}
        onpointercancel={end}
        title="Drag to shift the range · scroll to narrow or widen · double-click for auto"
      ></div>
      <div class="grip hi" class:active={dragging === 'hi'} style:top="{yOf(doc.hi)}px" onpointerdown={(e) => start('hi', e)} onpointermove={move} onpointerup={end} onpointercancel={end} role="slider" aria-label="Range maximum" aria-valuenow={kToUnit(doc.hi, unit)} tabindex="-1"></div>
      <div class="grip lo" class:active={dragging === 'lo'} style:top="{yOf(doc.lo)}px" onpointerdown={(e) => start('lo', e)} onpointermove={move} onpointerup={end} onpointercancel={end} role="slider" aria-label="Range minimum" aria-valuenow={kToUnit(doc.lo, unit)} tabindex="-1"></div>
    </div>
    <div class="ticks">
      {#each ticks as t}
        <span style:top="{t.y}px">{t.label}</span>
      {/each}
    </div>
  </div>

  <label class="limit" title="Lower limit of the colour scale">
    <input type="text" inputmode="decimal" aria-label="Range minimum" value={fmtNum(doc.lo, unit)} onchange={(e) => typed('lo', e)} onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
    <span>{UNIT_LABEL[unit]}</span>
  </label>

  <div class="actions">
    <button class="btn small" class:on={doc.s.auto} onclick={() => doc.autoRange()} title="Use the full temperature range of the image (A)">Auto</button>
    <button class="btn small" disabled={!canFit} onclick={() => sel && doc.fitRangeTo(sel.id)} title="Set the range to the min/max of the selected line or area (F)">Fit sel.</button>
  </div>
  <!-- Always present so the track does not change height (and the handles do not jump) while dragging. -->
  <div
    class="note"
    class:show={doc.levelsInRange < 100}
    title="The file only stores about {doc.levelsInRange} distinct temperature levels inside this range, so smooth gradients turn into visible bands. This is a limit of the captured data."
  >
    ≈ {Math.max(1, doc.levelsInRange)} levels · banding
  </div>
</div>

<style>
  .scalebar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 136px;
    padding: 12px 10px;
    border-left: 1px solid var(--line);
    background: var(--panel);
  }
  .lab {
    text-align: center;
  }
  .limit {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--dim);
  }
  /* The limits are readouts you can type into: the DRO window. */
  .limit input {
    width: 100%;
    text-align: right;
    font-size: 13px;
    font-weight: 700;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.1);
  }
  .limit span {
    width: 18px;
    flex: none;
    font-family: var(--mono);
    font-size: 10px;
  }
  .track {
    position: relative;
    flex: 1;
    min-height: 60px;
    display: grid;
    grid-template-columns: 46px 22px 1fr;
    gap: 4px;
  }
  .hist {
    width: 46px;
    display: block;
  }
  .bar {
    position: relative;
    border-radius: 2px;
    background: #000;
    box-shadow: 0 0 0 1px var(--line-strong);
  }
  .bar canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 2px;
  }
  .shade {
    position: absolute;
    left: 0;
    right: 0;
    background: rgba(var(--glass), 0.7);
    pointer-events: none;
  }
  .window {
    position: absolute;
    left: -2px;
    right: -2px;
    border: 1px solid rgba(255, 255, 255, 0.85);
    border-radius: 3px;
    cursor: grab;
    touch-action: none;
  }
  .window.active {
    cursor: grabbing;
  }
  .grip {
    position: absolute;
    left: -7px;
    right: -7px;
    height: 16px;
    margin-top: -8px;
    cursor: ns-resize;
    touch-action: none;
  }
  .grip::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 6px;
    height: 4px;
    border-radius: 2px;
    background: #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.7);
  }
  .grip:hover::after,
  .grip.active::after {
    background: var(--accent);
  }
  .ticks {
    position: relative;
    color: var(--dim);
    font-family: var(--mono);
    font-size: 10px;
  }
  .ticks span {
    position: absolute;
    left: 5px;
    transform: translateY(-50%);
  }
  .ticks span::before {
    content: '';
    position: absolute;
    left: -6px;
    top: 50%;
    width: 4px;
    border-top: 1px solid var(--faint);
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .note {
    font-size: 11px;
    color: var(--amber);
    text-align: center;
    cursor: help;
    visibility: hidden;
  }
  .note.show {
    visibility: visible;
  }
</style>
