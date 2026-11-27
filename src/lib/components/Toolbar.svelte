<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import type { Unit } from '../core/units.ts';
  import { app, type Tool } from '../state/app.svelte.ts';
  import Icon, { type IconName } from './Icon.svelte';

  let { onopen, oncopy }: { onopen: () => void; oncopy: () => void } = $props();

  const doc = $derived(app.doc);
  const tools: [Tool, IconName, string][] = [
    ['select', 'select', 'Select / move (V)'],
    ['spot', 'spot', 'Spot (S)'],
    ['line', 'line', 'Line with profile (L)'],
    ['rect', 'rect', 'Rectangle (R)'],
    ['ellipse', 'ellipse', 'Ellipse (E)'],
    ['polygon', 'polygon', 'Polygon (P)'],
    ['wand', 'wand', 'Magic wand: similar temperatures (W)'],
    ['crop', 'crop', 'Crop (C)'],
  ];
  const units: Unit[] = ['C', 'F', 'K'];
</script>

<header class="toolbar">
  <div class="brand" title="ThermalCheck">
    <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="tcg" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="#3b0f70" /><stop offset=".5" stop-color="#e8533a" /><stop offset="1" stop-color="#ffd43b" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7" fill="url(#tcg)" />
      <path d="M9 17l5 5 9-12" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <span>ThermalCheck</span>
  </div>

  <button class="btn" onclick={onopen} title="Open thermal images (O) — or drop / paste them anywhere"><Icon name="open" /> Open</button>

  {#if doc}
    <div class="group" role="toolbar" aria-label="Tools">
      {#each tools as [id, icon, title]}
        <button class="btn icon" class:on={app.tool === id} {title} aria-label={title} aria-pressed={app.tool === id} onclick={() => (app.tool = id)}><Icon name={icon} /></button>
      {/each}
    </div>

    <div class="group">
      <button class="btn icon" disabled={!doc.canUndo} onclick={() => doc.undo()} title="Undo (Ctrl/⌘ Z)" aria-label="Undo"><Icon name="undo" /></button>
      <button class="btn icon" disabled={!doc.canRedo} onclick={() => doc.redo()} title="Redo (Ctrl/⌘ Shift Z)" aria-label="Redo"><Icon name="redo" /></button>
    </div>

    <div class="group">
      <button class="btn icon" onclick={() => doc.rotate(-1)} title="Rotate left" aria-label="Rotate left"><Icon name="rotl" /></button>
      <button class="btn icon" onclick={() => doc.rotate(1)} title="Rotate right" aria-label="Rotate right"><Icon name="rotr" /></button>
      <button class="btn icon" onclick={() => doc.flip('h')} title="Flip horizontally" aria-label="Flip horizontally"><Icon name="fliph" /></button>
      <button class="btn icon" onclick={() => doc.flip('v')} title="Flip vertically" aria-label="Flip vertically"><Icon name="flipv" /></button>
      {#if doc.s.transform.crop || doc.s.transform.rot || doc.s.transform.flipH}
        <button class="btn icon" onclick={() => doc.resetTransform()} title="Reset rotation, flip and crop" aria-label="Reset orientation and crop"><Icon name="reset" /></button>
      {/if}
    </div>

    <div class="spacer"></div>

    <div class="seg" role="radiogroup" aria-label="Temperature unit">
      {#each units as u}
        <button
          class:on={app.settings.unit === u}
          role="radio"
          aria-checked={app.settings.unit === u}
          onclick={() => {
            app.settings.unit = u;
            app.saveSettings();
          }}>{u === 'K' ? 'K' : `°${u}`}</button
        >
      {/each}
    </div>

    <div class="group">
      <button class="btn" onclick={() => (app.modal = 'compare')} disabled={app.docs.length < 2} title="Side-by-side comparison and difference image (needs two images)"><Icon name="compare" /> <span class="t">Compare</span></button>
      <button class="btn" onclick={() => (app.modal = 'trend')} disabled={app.docs.length < 2 || !doc.s.annotations.length} title="Follow one measurement across all open images"><Icon name="trend" /> <span class="t">Trend</span></button>
      <button class="btn" onclick={() => (app.modal = 'surface')} title="3D surface view"><Icon name="cube" /> <span class="t">3D</span></button>
    </div>

    <div class="group">
      <button class="btn icon" onclick={oncopy} title="Copy annotated image to the clipboard (Ctrl/⌘ C)" aria-label="Copy image"><Icon name="copy" /></button>
      <button class="btn primary" onclick={() => (app.modal = 'export')} title="Export PNG, CSV, PDF… (Ctrl/⌘ E)"><Icon name="export" /> Export</button>
    </div>
  {:else}
    <div class="spacer"></div>
  {/if}
  <button class="btn icon ghost" onclick={() => (app.modal = 'about')} title="About, limitations and shortcuts" aria-label="About"><Icon name="info" size={18} /></button>
</header>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 14px;
    letter-spacing: 0.01em;
    margin-right: 4px;
    flex: none;
  }
  .group {
    display: flex;
    gap: 3px;
    flex: none;
  }
  .spacer {
    flex: 1;
  }
  .seg {
    display: flex;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
    flex: none;
  }
  .seg button {
    height: 28px;
    min-width: 32px;
    border: 0;
    background: var(--panel-2);
    color: var(--muted);
  }
  .seg button.on {
    background: var(--panel-3);
    color: var(--text);
    font-weight: 650;
  }
  @media (max-width: 1180px) {
    .t {
      display: none;
    }
    .brand span {
      display: none;
    }
  }
</style>
