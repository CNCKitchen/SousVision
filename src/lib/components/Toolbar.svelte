<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import type { Unit } from '../core/units.ts';
  import { app, type Tool } from '../state/app.svelte.ts';
  import Icon, { type IconName } from './Icon.svelte';

  let { onopen, oncopy }: { onopen: () => void; oncopy: () => void } = $props();

  const doc = $derived(app.doc);
  const tools: [Tool, IconName, string][] = [
    ['select', 'select', 'Select / move (V)'],
    ['spot', 'spot', 'Spot (S) — Shift-drag a window to place it on the hottest pixel, Ctrl/⌘-drag for the coldest'],
    ['line', 'line', 'Line with profile (L)'],
    ['rect', 'rect', 'Rectangle (R)'],
    ['ellipse', 'ellipse', 'Ellipse (E)'],
    ['polygon', 'polygon', 'Polygon (P)'],
    ['wand', 'wand', 'Magic wand: similar temperatures (W)'],
    ['crop', 'crop', 'Crop (C)'],
  ];
  const units: Unit[] = ['C', 'F', 'K'];
  const version = __APP_VERSION__;
  const repo = __REPO_URL__;
</script>

<header class="top">
  <img class="brandmark" src="./sousvision-mark.svg" alt="" />
  <div class="brand" title="SousVision v{version}">
    <b>SousVision</b>
    <span>CNC Kitchen · thermal image analysis · <i class="ver">v{version}</i></span>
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
  <button class="btn icon ghost" onclick={() => (app.modal = 'about')} title="Settings and about: appearance, limitations and shortcuts" aria-label="Settings"><Icon name="settings" size={18} /></button>
  {#if repo}
    <a class="btn icon ghost" href={repo} target="_blank" rel="noopener noreferrer" title="Source code (AGPL-3.0) on GitHub" aria-label="Source code on GitHub">
      <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
      </svg>
    </a>
  {/if}
</header>

<style>
  .top {
    height: 52px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 12px;
    background: var(--chassis);
    border-bottom: 1px solid var(--line);
    flex: none;
    /* Once everything that can shrink has, the row scrolls sideways rather
       than running off the window. */
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }
  .top::-webkit-scrollbar {
    display: none;
  }
  .brandmark {
    width: 30px;
    height: 30px;
    display: block;
    flex: none;
  }
  .brand {
    line-height: 1.12;
    white-space: nowrap;
    margin-right: 6px;
  }
  .brand b {
    font-size: 14.5px;
    font-weight: 700;
    display: block;
  }
  .brand span {
    font-size: 9.5px;
    color: var(--dim);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    font-weight: 600;
    font-family: var(--cond);
  }
  /* The version is a number, not another word of the caption. */
  .brand .ver {
    font-style: normal;
    text-transform: none;
    letter-spacing: 0.04em;
  }
  .group {
    display: flex;
    gap: 2px;
    flex: none;
  }
  .spacer {
    flex: 1;
  }
  @media (max-width: 1519px) {
    .brand span {
      display: none;
    }
  }
  @media (max-width: 1240px) {
    .t {
      display: none;
    }
  }
  @media (max-width: 760px) {
    .brand {
      display: none;
    }
  }
</style>
