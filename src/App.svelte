<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import About from './lib/components/About.svelte';
  import Compare from './lib/components/Compare.svelte';
  import ExportDialog from './lib/components/ExportDialog.svelte';
  import FallbackDialog from './lib/components/FallbackDialog.svelte';
  import Filmstrip from './lib/components/Filmstrip.svelte';
  import ScaleBar from './lib/components/ScaleBar.svelte';
  import SidePanel from './lib/components/SidePanel.svelte';
  import Surface3D from './lib/components/Surface3D.svelte';
  import Toolbar from './lib/components/Toolbar.svelte';
  import Trend from './lib/components/Trend.svelte';
  import Viewer from './lib/components/Viewer.svelte';
  import Welcome from './lib/components/Welcome.svelte';
  import { isTyping } from './lib/core/dom.ts';
  import { fmtTemp } from './lib/core/units.ts';
  import { copyImage } from './lib/export/actions.ts';
  import { app, type Tool } from './lib/state/app.svelte.ts';

  let picker = $state<HTMLInputElement>();
  let dragDepth = 0;

  const doc = $derived(app.doc);
  const open = () => picker?.click();

  function hasFiles(e: DragEvent): boolean {
    return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  }

  function ondrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    app.dragOver = false;
    if (e.dataTransfer?.files.length) app.loadFiles(e.dataTransfer.files);
  }

  function onpaste(e: ClipboardEvent) {
    if (isTyping(e)) return;
    const files = e.clipboardData?.files;
    if (files?.length) {
      e.preventDefault();
      app.loadFiles(files);
    }
  }

  const toolKeys: Record<string, Tool> = { v: 'select', s: 'spot', l: 'line', r: 'rect', e: 'ellipse', p: 'polygon', w: 'wand', c: 'crop' };

  function onkeydown(e: KeyboardEvent) {
    if (isTyping(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (e.key === 'Escape' && app.modal) {
      app.modal = null;
      return;
    }
    if (app.modal || app.pending.length) return;
    if (key === 'o' && !mod) {
      open();
      return;
    }
    if (!doc) return;
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) doc.redo();
      else doc.undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      doc.redo();
    } else if (mod && key === 'e') {
      e.preventDefault();
      app.modal = 'export';
    } else if (mod && key === 'c') {
      if (!window.getSelection()?.toString()) {
        e.preventDefault();
        copyImage(doc);
      }
    } else if (!mod && toolKeys[key]) {
      app.tool = toolKeys[key];
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && doc.selectedId) {
      e.preventDefault();
      doc.remove(doc.selectedId);
    } else if (key === 'a' && !mod) {
      doc.autoRange();
    } else if (key === 'f' && !mod && doc.selectedId) {
      doc.fitRangeTo(doc.selectedId);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const n = app.docs.length;
      app.active = (app.active + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
    }
  }
</script>

<svelte:window {onkeydown} {onpaste} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="app"
  ondragenter={(e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    app.dragOver = true;
  }}
  ondragover={(e) => hasFiles(e) && e.preventDefault()}
  ondragleave={() => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) app.dragOver = false;
  }}
  {ondrop}
>
  <input
    bind:this={picker}
    type="file"
    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png"
    multiple
    hidden
    onchange={(e) => {
      const input = e.currentTarget;
      if (input.files) app.loadFiles(input.files);
      input.value = '';
    }}
  />

  <Toolbar onopen={open} oncopy={() => doc && copyImage(doc)} />

  {#if doc}
    <div class="work">
      <div class="stagecol">
        {#key doc}
          <Viewer {doc} />
        {/key}
        <div class="status">
          <span class="cam">{doc.image.camera}</span>
          <span class="muted">
            {#if doc.image.sensor}{doc.image.sensor.width} × {doc.image.sensor.height} sensor, stored as {doc.image.width} × {doc.image.height}{:else}{doc.image.width} × {doc.image.height} px{/if}
          </span>
          {#if doc.image.estimated}<span class="badge warn" title="This picture has no embedded thermal data. Temperatures are guessed from its colours and can be far off.">Estimated from colours</span>{/if}
          {#if doc.image.warnings.length}<span class="badge warn" title={doc.image.warnings.join('\n')}>⚠ {doc.image.warnings.length === 1 ? doc.image.warnings[0] : `${doc.image.warnings.length} warnings — see File info`}</span>{/if}
          {#if doc.image.capturedAt}<span class="muted">{doc.image.capturedAt}</span>{/if}
          <span class="grow"></span>
          {#if app.cursor}
            <span class="muted">x {app.cursor.x} · y {app.cursor.y}</span>
            <strong class="read">{doc.image.estimated ? '≈ ' : ''}{fmtTemp(app.cursor.k, app.settings.unit, 2)}</strong>
          {:else}
            <span class="muted">{fmtTemp(doc.dataRange.min, app.settings.unit)} … {fmtTemp(doc.dataRange.max, app.settings.unit)}</span>
          {/if}
        </div>
      </div>
      <ScaleBar {doc} />
      <SidePanel {doc} />
    </div>
    <Filmstrip onopen={open} />
  {:else}
    <Welcome onopen={open} />
  {/if}

  {#if app.dragOver && doc}
    <div class="dropveil"><div>Drop to open</div></div>
  {/if}

  {#if app.pending.length}
    {#key app.pending[0]}
      <FallbackDialog picture={app.pending[0]} />
    {/key}
  {:else if app.modal === 'about'}
    <About />
  {:else if doc && app.modal === 'export'}
    <ExportDialog {doc} />
  {:else if doc && app.modal === 'compare'}
    <Compare />
  {:else if doc && app.modal === 'trend'}
    <Trend {doc} />
  {:else if doc && app.modal === 'surface'}
    <Surface3D {doc} />
  {/if}

  <div class="toasts" aria-live="polite">
    {#if app.busy}<div class="toast">Reading files…</div>{/if}
    {#each app.toasts as t (t.id)}
      <div class="toast {t.kind}">{t.text}</div>
    {/each}
  </div>
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .work {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .stagecol {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 14px;
    height: 30px;
    padding: 0 12px;
    border-top: 1px solid var(--line);
    background: var(--panel);
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
  }
  .cam {
    font-weight: 600;
  }
  .status .badge {
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 60px;
  }
  .grow {
    flex: 1;
  }
  .read {
    min-width: 76px;
    text-align: right;
    font-size: 13px;
  }
  .dropveil {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    background: rgba(14, 16, 19, 0.72);
    border: 3px dashed var(--accent);
    pointer-events: none;
    font-size: 20px;
    font-weight: 650;
  }
  .toasts {
    position: fixed;
    left: 50%;
    bottom: 104px;
    transform: translateX(-50%);
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
    pointer-events: none;
  }
  .toast {
    max-width: min(92vw, 560px);
    padding: 8px 14px;
    border-radius: 8px;
    background: #262b33;
    border: 1px solid #3a414b;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
  }
  .toast.error {
    border-color: #7a2f2f;
    background: #3a1c1c;
  }
  @media (max-width: 900px) {
    .work {
      flex-wrap: wrap;
      overflow-y: auto;
    }
    .stagecol {
      flex: 1 1 60%;
      min-height: 52vh;
    }
  }
</style>
