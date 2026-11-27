<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { DIVERGING, buildRgb, cssGradient, getLut, packLut } from '../core/palettes.ts';
  import { renderKelvin } from '../core/render.ts';
  import { UNIT_LABEL, deltaToUnit, fmtDelta, fmtTemp, kToUnit } from '../core/units.ts';
  import { baseName, canvasToBlob, downloadBlob } from '../export/download.ts';
  import { app } from '../state/app.svelte.ts';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let ia = $state(app.active);
  let ib = $state(app.active === 0 ? 1 : 0);
  let mode = $state<'side' | 'diff'>('side');
  let lock = $state<'a' | 'b' | 'both'>('both');
  let diffSpan = $state(0);
  let ca = $state<HTMLCanvasElement>();
  let cb = $state<HTMLCanvasElement>();
  let cd = $state<HTMLCanvasElement>();
  let hover = $state<{ u: number; v: number } | null>(null);

  const A = $derived(app.docs[ia] ?? app.docs[0]);
  const B = $derived(app.docs[ib] ?? app.docs[0]);
  const unit = $derived(app.settings.unit);
  const sameSize = $derived(A.width === B.width && A.height === B.height);

  /** One colour scale for both pictures. */
  const scale = $derived.by(() => {
    if (lock === 'a') return { lo: A.lo, hi: A.hi };
    if (lock === 'b') return { lo: B.lo, hi: B.hi };
    return { lo: Math.min(A.dataRange.min, B.dataRange.min), hi: Math.max(A.dataRange.max, B.dataRange.max) };
  });
  const look = $derived({ palette: A.s.palette, invert: A.s.invert });

  $effect(() => {
    if (ca) A.paint(ca, { ...scale, ...look });
    if (cb) B.paint(cb, { ...scale, ...look });
  });

  /** A − B in Kelvin on A's pixel grid; B is resampled (nearest pixel) when sizes differ. */
  const diff = $derived.by(() => {
    const w = A.width;
    const h = A.height;
    const out = new Float32Array(w * h);
    const ka = A.kelvin;
    const kb = B.kelvin;
    let maxAbs = 0;
    for (let y = 0; y < h; y++) {
      const by = Math.min(B.height - 1, Math.floor(((y + 0.5) / h) * B.height));
      for (let x = 0; x < w; x++) {
        const bx = Math.min(B.width - 1, Math.floor(((x + 0.5) / w) * B.width));
        const d = ka[y * w + x] - kb[by * B.width + bx];
        out[y * w + x] = d;
        if (Math.abs(d) > maxAbs) maxAbs = Math.abs(d);
      }
    }
    return { data: out, maxAbs: Math.max(0.1, maxAbs) };
  });
  const span = $derived(diffSpan > 0 ? Math.min(diffSpan, diff.maxAbs) : diff.maxAbs);
  const divLut = packLut(buildRgb(DIVERGING));

  $effect(() => {
    if (!cd || mode !== 'diff') return;
    cd.width = A.width;
    cd.height = A.height;
    const ctx = cd.getContext('2d')!;
    const img = ctx.createImageData(A.width, A.height);
    renderKelvin(diff.data, new Uint32Array(img.data.buffer), { lut: divLut, lo: -span, hi: span });
    ctx.putImageData(img, 0, 0);
  });

  function track(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = (e.clientY - r.top) / r.height;
    hover = u >= 0 && u < 1 && v >= 0 && v < 1 ? { u, v } : null;
  }
  const sample = (d: typeof A, h: { u: number; v: number }) => d.kelvin[Math.min(d.height - 1, Math.floor(h.v * d.height)) * d.width + Math.min(d.width - 1, Math.floor(h.u * d.width))];
  const read = $derived(hover ? { a: sample(A, hover), b: sample(B, hover) } : null);

  async function save() {
    const pad = 24;
    const head = 44;
    const H = 900;
    const wa = Math.round((A.width / A.height) * H);
    const wb = Math.round((B.width / B.height) * H);
    const out = document.createElement('canvas');
    const barW = 150;
    out.width = mode === 'side' ? pad * 3 + wa + wb + barW : pad * 2 + wa + barW;
    out.height = H + head + pad;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#0e1013';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = app.settings.smooth;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#f2f3f5';
    ctx.font = '600 20px system-ui, sans-serif';
    let bx: number;
    let lo: number;
    let hi: number;
    let lut: Uint8Array;
    let fmt: (v: number) => string;
    if (mode === 'side') {
      ctx.drawImage(ca!, pad, head, wa, H);
      ctx.drawImage(cb!, pad * 2 + wa, head, wb, H);
      ctx.fillText(`A  ${A.image.name}`, pad, 30, wa);
      ctx.fillText(`B  ${B.image.name}`, pad * 2 + wa, 30, wb);
      bx = pad * 3 + wa + wb;
      ({ lo, hi } = scale);
      lut = getLut(look.palette, look.invert).rgb;
      fmt = (k) => fmtTemp(k, unit);
    } else {
      ctx.drawImage(cd!, pad, head, wa, H);
      ctx.fillText(`A − B   ${A.image.name}  −  ${B.image.name}`, pad, 30, wa);
      bx = pad * 2 + wa;
      lo = -span;
      hi = span;
      lut = buildRgb(DIVERGING);
      fmt = (k) => fmtDelta(k, unit);
    }
    const n = lut.length / 3;
    for (let y = 0; y < H; y++) {
      const j = Math.round((1 - y / (H - 1)) * (n - 1)) * 3;
      ctx.fillStyle = `rgb(${lut[j]},${lut[j + 1]},${lut[j + 2]})`;
      ctx.fillRect(bx, head + y, 26, 1.5);
    }
    ctx.fillStyle = '#f2f3f5';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillText(fmt(hi), bx + 36, head + 16);
    ctx.fillText(fmt((lo + hi) / 2), bx + 36, head + H / 2 + 6);
    ctx.fillText(fmt(lo), bx + 36, head + H - 2);
    downloadBlob(await canvasToBlob(out), `${baseName(A.image.name)}_${mode === 'side' ? 'vs' : 'minus'}_${baseName(B.image.name)}.png`);
  }
</script>

<Modal title="Compare images" width={1180} onclose={() => (app.modal = null)}>
  <div class="bar">
    <label>A <select bind:value={ia}>{#each app.docs as d, i}<option value={i}>{d.image.name}</option>{/each}</select></label>
    <label>B <select bind:value={ib}>{#each app.docs as d, i}<option value={i}>{d.image.name}</option>{/each}</select></label>
    <button
      class="btn small"
      title="Swap A and B"
      onclick={() => {
        [ia, ib] = [ib, ia];
      }}>⇄</button
    >
    <div class="seg">
      <button class:on={mode === 'side'} onclick={() => (mode = 'side')}>Side by side</button>
      <button class:on={mode === 'diff'} onclick={() => (mode = 'diff')}>Difference A − B</button>
    </div>
    {#if mode === 'side'}
      <label title="Both pictures always share one colour scale, so equal colours mean equal temperatures."
        ><Icon name="lock" size={13} /> Scale
        <select bind:value={lock}>
          <option value="both">Full range of both</option>
          <option value="a">Range of A</option>
          <option value="b">Range of B</option>
        </select></label
      >
    {:else}
      <label
        >± {deltaToUnit(span, unit).toFixed(1)} {unit === 'F' ? '°F' : 'K'}
        <input type="range" min="0.1" max={diff.maxAbs} step="0.1" value={span} oninput={(e) => (diffSpan = e.currentTarget.valueAsNumber)} /></label
      >
    {/if}
  </div>

  {#if mode === 'diff' && !sameSize}
    <p class="warn">The two views differ in size ({A.width} × {A.height} vs {B.width} × {B.height}); B is stretched to A's grid for the difference.</p>
  {/if}

  <div class="views" class:diff={mode === 'diff'}>
    {#if mode === 'side'}
      {#each [{ c: 'a', d: A }, { c: 'b', d: B }] as v}
        <figure>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="pic" style:aspect-ratio="{v.d.width} / {v.d.height}" onpointermove={track} onpointerleave={() => (hover = null)}>
            {#if v.c === 'a'}<canvas bind:this={ca} class:pixelated={!app.settings.smooth}></canvas>{:else}<canvas bind:this={cb} class:pixelated={!app.settings.smooth}></canvas>{/if}
            {#if hover}<span class="cross" style:left="{hover.u * 100}%" style:top="{hover.v * 100}%"></span>{/if}
          </div>
          <figcaption><strong>{v.c.toUpperCase()}</strong> {v.d.image.name}{#if read} · <strong>{fmtTemp(v.c === 'a' ? read.a : read.b, unit)}</strong>{/if}</figcaption>
        </figure>
      {/each}
    {:else}
      <figure>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="pic" style:aspect-ratio="{A.width} / {A.height}" onpointermove={track} onpointerleave={() => (hover = null)}>
          <canvas bind:this={cd} class:pixelated={!app.settings.smooth}></canvas>
          {#if hover}<span class="cross" style:left="{hover.u * 100}%" style:top="{hover.v * 100}%"></span>{/if}
        </div>
        <figcaption>Red: A is warmer · blue: B is warmer</figcaption>
      </figure>
    {/if}
    <div class="scale">
      <span>{mode === 'side' ? fmtTemp(scale.hi, unit) : fmtDelta(span, unit)}</span>
      <div class="ramp" style:background={mode === 'side' ? cssGradient(look.palette, look.invert, 'to top') : cssGradient(DIVERGING.id, false, 'to top')}></div>
      <span>{mode === 'side' ? fmtTemp(scale.lo, unit) : fmtDelta(-span, unit)}</span>
    </div>
  </div>

  <div class="readout">
    {#if read}
      A <strong>{fmtTemp(read.a, unit)}</strong> · B <strong>{fmtTemp(read.b, unit)}</strong> · A − B <strong>{fmtDelta(read.a - read.b, unit)}</strong>
    {:else}
      <span class="muted">Move over a picture to read both at the same position. A: {kToUnit(A.dataRange.min, unit).toFixed(1)} … {kToUnit(A.dataRange.max, unit).toFixed(1)} {UNIT_LABEL[unit]} · B: {kToUnit(B.dataRange.min, unit).toFixed(1)} … {kToUnit(B.dataRange.max, unit).toFixed(1)} {UNIT_LABEL[unit]}</span>
    {/if}
  </div>

  {#snippet footer()}
    <button class="btn primary" onclick={save}><Icon name="export" /> Download PNG</button>
  {/snippet}
</Modal>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 14px;
    align-items: center;
    margin-bottom: 12px;
  }
  .bar label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
  }
  .bar select {
    max-width: 230px;
    color: var(--text);
  }
  .seg {
    display: flex;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
  }
  .seg button {
    height: 28px;
    padding: 0 12px;
    border: 0;
    background: var(--panel-2);
  }
  .seg button.on {
    background: color-mix(in srgb, var(--accent) 24%, var(--panel-2));
    color: #ffd2a6;
  }
  .views {
    display: grid;
    grid-template-columns: 1fr 1fr 70px;
    gap: 14px;
    align-items: start;
  }
  .views.diff {
    grid-template-columns: 1fr 70px;
  }
  figure {
    margin: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .pic {
    position: relative;
    max-width: 100%;
    max-height: 58vh;
    height: 58vh;
    cursor: crosshair;
    touch-action: none;
  }
  .pic canvas {
    width: 100%;
    height: 100%;
    display: block;
    border-radius: 4px;
  }
  canvas.pixelated {
    image-rendering: pixelated;
  }
  .cross {
    position: absolute;
    width: 17px;
    height: 17px;
    margin: -8.5px;
    border: 1.5px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px #000, inset 0 0 0 1px #000;
    pointer-events: none;
  }
  figcaption {
    margin-top: 6px;
    font-size: 12px;
    color: var(--muted);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  figcaption strong {
    color: var(--text);
  }
  .scale {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    height: 58vh;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .ramp {
    flex: 1;
    width: 22px;
    border-radius: 3px;
    border: 1px solid var(--line);
  }
  .readout {
    margin-top: 10px;
    min-height: 20px;
  }
  .warn {
    color: #ffd166;
    margin: 0 0 10px;
  }
</style>
