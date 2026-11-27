<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { copyImage, defaultOptions, exportAllZip, exportMatrixCsv, exportMeasurementsCsv, exportPdf, exportPng, exportScaleBar } from '../export/actions.ts';
  import { composeExport, type Background, type ComposeOptions, type Layout } from '../export/compose.ts';
  import { app, type Doc } from '../state/app.svelte.ts';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { doc }: { doc: Doc } = $props();

  let o = $state<ComposeOptions>(defaultOptions());
  let preview = $state<HTMLCanvasElement>();
  let size = $state('');
  let working = $state(false);

  const layouts: [Layout, string][] = [
    ['image', 'Image'],
    ['hd', '1920 × 1080'],
    ['uhd', '3840 × 2160'],
  ];
  const backgrounds: [Background, string][] = [
    ['dark', 'Dark'],
    ['light', 'Light'],
    ['transparent', 'Transparent'],
  ];
  const checks: [keyof ComposeOptions, string][] = [
    ['scaleBar', 'Scale bar'],
    ['annotations', 'Measurements'],
    ['markers', 'Hot / cold markers'],
    ['labels', 'Labels'],
    ['table', 'Measurement table'],
    ['caption', 'Caption (file, ε)'],
    ['smooth', 'Smooth pixels'],
  ];

  $effect(() => {
    if (!preview) return;
    const c = composeExport(doc, { ...o, unit: app.settings.unit });
    preview.width = c.width;
    preview.height = c.height;
    preview.getContext('2d')!.drawImage(c, 0, 0);
    size = `${c.width} × ${c.height} px`;
  });

  async function run(fn: () => Promise<void> | void) {
    working = true;
    try {
      await fn();
    } catch (e) {
      app.toast(`Export failed: ${(e as Error).message}`, 'error');
    } finally {
      working = false;
    }
  }
  const opts = () => ({ ...$state.snapshot(o), unit: app.settings.unit }) as ComposeOptions;
  const close = () => (app.modal = null);
</script>

<Modal title="Export" width={980} onclose={close}>
  <div class="grid">
    <div class="preview" class:checker={o.background === 'transparent'}>
      <canvas bind:this={preview}></canvas>
    </div>
    <div class="opts">
      <div class="lab">Layout</div>
      <div class="seg">
        {#each layouts as [id, label]}<button class:on={o.layout === id} onclick={() => (o.layout = id)}>{label}</button>{/each}
      </div>
      <div class="lab">Background</div>
      <div class="seg">
        {#each backgrounds as [id, label]}<button class:on={o.background === id} onclick={() => (o.background = id)}>{label}</button>{/each}
      </div>
      <div class="checks">
        {#each checks as [key, label]}
          <label class="check"><input type="checkbox" checked={o[key] as boolean} onchange={() => ((o[key] as boolean) = !o[key])} /> {label}</label>
        {/each}
      </div>
      <p class="muted small">{size}{o.layout !== 'image' ? ' · video frame' : ''}{o.background === 'transparent' ? ' · text is outlined for use over footage' : ''}</p>

      <div class="lab">Privacy</div>
      <label class="check" title="Exports never contain the original file's hidden data. With this on, serial number, location and other private fields are also kept out of PNG text fields, CSV and PDF.">
        <input
          type="checkbox"
          checked={app.settings.stripPrivate}
          onchange={() => {
            app.settings.stripPrivate = !app.settings.stripPrivate;
            app.saveSettings();
          }}
        /> Strip private metadata
      </label>
      {#if !app.settings.stripPrivate}
        <p class="warn small">Serial number, location and other file details will be written into exports.</p>
      {/if}

      <div class="lab">CSV format</div>
      <div class="seg">
        <button
          class:on={!app.settings.csvSemicolon}
          onclick={() => {
            app.settings.csvSemicolon = false;
            app.saveSettings();
          }}>1.5 , comma</button
        >
        <button
          class:on={app.settings.csvSemicolon}
          onclick={() => {
            app.settings.csvSemicolon = true;
            app.saveSettings();
          }}>1,5 ; semicolon</button
        >
      </div>
    </div>
  </div>

  {#snippet footer()}
    <div class="more">
      <button class="btn" disabled={working} onclick={() => run(() => exportMatrixCsv(doc, app.settings.unit))} title="Temperature of every pixel">Temperatures CSV</button>
      <button class="btn" disabled={working || !doc.s.annotations.length} onclick={() => run(() => exportMeasurementsCsv(doc, app.settings.unit))}>Measurements CSV</button>
      <button class="btn" disabled={working} onclick={() => run(() => exportScaleBar(doc, app.settings.unit, o.layout === 'uhd' ? 2160 : 1080, o.background === 'light' ? 'light' : 'transparent'))} title="Only the colour scale, on a transparent background, for compositing over video">Scale bar PNG</button>
      <button class="btn" disabled={working} onclick={() => run(() => exportPdf(doc, app.settings.unit))}><Icon name="report" /> PDF report</button>
      {#if app.docs.length > 1}
        <button class="btn" disabled={working} onclick={() => run(() => exportAllZip(opts()))} title="Every open image as PNG with these settings, in one ZIP file">All {app.docs.length} images (ZIP)</button>
      {/if}
    </div>
    <button class="btn" disabled={working} onclick={() => run(() => copyImage(doc))}><Icon name="copy" /> Copy</button>
    <button class="btn primary" disabled={working} onclick={() => run(() => exportPng(doc, opts()))}><Icon name="export" /> Download PNG</button>
  {/snippet}
</Modal>

<style>
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 250px;
    gap: 18px;
  }
  .preview {
    display: grid;
    place-items: center;
    min-height: 300px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #08090b;
  }
  .preview.checker {
    background: repeating-conic-gradient(#3a3f47 0% 25%, #23272e 0% 50%) 50% / 20px 20px;
  }
  .preview canvas {
    max-width: 100%;
    max-height: 56vh;
    display: block;
  }
  .lab {
    margin: 12px 0 5px;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .lab:first-child {
    margin-top: 0;
  }
  .seg {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
  }
  .seg button {
    height: 28px;
    border: 0;
    border-right: 1px solid var(--line);
    background: var(--panel-2);
    font-size: 12px;
    white-space: nowrap;
  }
  .seg button:last-child {
    border-right: 0;
  }
  .seg button.on {
    background: color-mix(in srgb, var(--accent) 24%, var(--panel-2));
    color: #ffd2a6;
  }
  .checks {
    display: grid;
    gap: 5px;
    margin-top: 12px;
  }
  .small {
    font-size: 11.5px;
    margin: 8px 0 0;
  }
  .warn {
    color: #ffd166;
  }
  .more {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-right: auto;
  }
  @media (max-width: 760px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>
