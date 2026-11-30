<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { estimateFromColors, guessPalette } from '../core/estimate.ts';
  import { PALETTES, cssGradient, getLut } from '../core/palettes.ts';
  import { renderKelvin } from '../core/render.ts';
  import { UNIT_LABEL, parseTemp } from '../core/units.ts';
  import { app, type PendingPicture } from '../state/app.svelte.ts';
  import Modal from './Modal.svelte';

  let { picture }: { picture: PendingPicture } = $props();

  let original = $state<HTMLCanvasElement>();
  let decoded = $state<HTMLCanvasElement>();
  let rgba = $state.raw<Uint8ClampedArray | null>(null);
  let dims = $state({ w: 0, h: 0 });
  let failed = $state('');
  let palette = $state('iron');
  let invert = $state(false);
  let guess = $state<string | null>(null);
  let loText = $state('20');
  let hiText = $state('40');

  const unit = $derived(app.settings.unit);
  const lo = $derived(parseTemp(loText, unit));
  const hi = $derived(parseTemp(hiText, unit));
  const valid = $derived(lo !== null && hi !== null && hi > lo);

  $effect(() => {
    const blob = new Blob([picture.bytes as BlobPart]);
    let cancelled = false;
    createImageBitmap(blob).then(
      (bmp) => {
        if (cancelled) return;
        // Thermal pictures carry little real detail; a moderate size keeps the estimate fast.
        const k = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * k));
        const h = Math.max(1, Math.round(bmp.height * k));
        const c = original!;
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close();
        rgba = ctx.getImageData(0, 0, w, h).data;
        dims = { w, h };
        const ranked = guessPalette(rgba);
        guess = ranked[0]?.id ?? null;
        if (guess) palette = guess;
      },
      () => (failed = 'This file could not be decoded as a picture.'),
    );
    return () => {
      cancelled = true;
    };
  });

  // Greyscale rendering of the estimate: with the right palette it looks like a clean, continuous heat picture.
  $effect(() => {
    if (!decoded || !rgba) return;
    const k = estimateFromColors(rgba, palette, invert, 0, 1);
    decoded.width = dims.w;
    decoded.height = dims.h;
    const ctx = decoded.getContext('2d')!;
    const img = ctx.createImageData(dims.w, dims.h);
    renderKelvin(k, new Uint32Array(img.data.buffer), { lut: getLut('white-hot').packed, lo: 0, hi: 1 });
    ctx.putImageData(img, 0, 0);
  });

  function skip() {
    app.pending.shift();
  }
  function accept() {
    if (!rgba || !valid) return;
    app.addEstimated(picture, rgba, dims.w, dims.h, palette, invert, lo!, hi!);
    app.pending.shift();
  }
</script>

<Modal title="No thermal data in this picture" width={760} onclose={skip}>
  <p><strong>{picture.name}</strong> — {picture.reason}</p>
  {#if failed}
    <p class="warn">{failed}</p>
  {:else}
    <p class="muted">
      SousVision can still <em>estimate</em> temperatures from the colours if you tell it which palette the picture uses and what the ends of its colour scale are. This is a rough guess: it is thrown off by JPEG compression, overlays, logos and scale bars in the picture, and it will be labelled as an estimate everywhere.
    </p>
    <div class="grid">
      <figure>
        <canvas bind:this={original}></canvas>
        <figcaption>Picture</figcaption>
      </figure>
      <figure>
        <canvas bind:this={decoded}></canvas>
        <figcaption>Decoded heat (white = hot). Should look smooth and plausible.</figcaption>
      </figure>
    </div>
    <div class="form">
      <label class="field wide">
        <span>Palette of the picture {#if guess}<em class="muted">· best match: {PALETTES.find((p) => p.id === guess)?.name}</em>{/if}</span>
        <div class="pals">
          {#each PALETTES as p}
            <button class="pal" class:on={palette === p.id} onclick={() => (palette = p.id)} title={p.name}>
              <span style:background={cssGradient(p.id, invert)}></span>{p.name}
            </button>
          {/each}
        </div>
      </label>
      <label class="check"><input type="checkbox" bind:checked={invert} /> Inverted</label>
      <label class="field">
        <span>Scale minimum ({UNIT_LABEL[unit]})</span>
        <input type="text" inputmode="decimal" bind:value={loText} />
      </label>
      <label class="field">
        <span>Scale maximum ({UNIT_LABEL[unit]})</span>
        <input type="text" inputmode="decimal" bind:value={hiText} />
      </label>
    </div>
    <p class="muted small">Tip: read the two limits off the scale bar in the picture, then crop the scale bar and logos away afterwards with the crop tool.</p>
  {/if}

  {#snippet footer()}
    <button class="btn" onclick={skip}>Skip this file</button>
    <button class="btn primary" disabled={!valid || !rgba} onclick={accept}>Estimate temperatures</button>
  {/snippet}
</Modal>

<style>
  p {
    margin: 0 0 10px;
    line-height: 1.5;
  }
  .warn {
    color: var(--amber);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    margin: 12px 0;
  }
  figure {
    margin: 0;
  }
  canvas {
    display: block;
    width: 100%;
    max-height: 300px;
    object-fit: contain;
    background: #000;
    border-radius: var(--r);
  }
  figcaption {
    margin-top: 4px;
    font-size: 11.5px;
    color: var(--dim);
  }
  .form {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 14px;
    align-items: flex-end;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 150px;
  }
  .field.wide {
    width: 100%;
  }
  .field > span {
    font-size: 11.5px;
    color: var(--dim);
  }
  .pals {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .pal {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 5px;
    border: 1px solid var(--line);
    border-radius: var(--r);
    background: var(--well);
    box-shadow: var(--inset);
    color: var(--dim);
    font-size: 11.5px;
    font-weight: 600;
    text-align: left;
  }
  .pal span {
    height: 10px;
    border-radius: 2px;
  }
  .pal.on {
    color: var(--ink);
    background: var(--panel);
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .small {
    font-size: 11.5px;
    margin-top: 10px;
  }
  .check {
    height: 28px;
  }
</style>
