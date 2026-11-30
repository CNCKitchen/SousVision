<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import About from './lib/components/About.svelte';
  import Imprint from './lib/components/Imprint.svelte';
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
      </div>
      <ScaleBar {doc} />
      <SidePanel {doc} />
    </div>
    <Filmstrip onopen={open} />
  {:else}
    <Welcome onopen={open} />
  {/if}

  <footer class="status">
    <div role="status">
      <span class="lamp" class:busy={app.busy} class:err={!app.busy && app.toasts.some((t) => t.kind === 'error')}></span>
      {app.busy ? 'READING' : 'READY'}
    </div>
    {#if doc}
      <div><b>{doc.image.camera}</b></div>
      <div class="dims">
        <span>{#if doc.image.sensor}SENSOR <b>{doc.image.sensor.width} × {doc.image.sensor.height}</b> · STORED {doc.image.width} × {doc.image.height}{:else}<b>{doc.image.width} × {doc.image.height}</b> PX{/if}</span>
      </div>
      {#if doc.image.capturedAt}<div class="when">{doc.image.capturedAt}</div>{/if}
      <div class="msg grow">
        {#if doc.image.estimated}<span class="warn est" title="This picture has no embedded thermal data. Temperatures are guessed from its colours and can be far off.">⚠ ESTIMATED FROM COLOURS</span>{/if}
        {#if doc.image.warnings.length}<span class="warn" title={doc.image.warnings.join('\n')}>⚠ {doc.image.warnings.length === 1 ? doc.image.warnings[0] : `${doc.image.warnings.length} warnings — see File info`}</span>{/if}
      </div>
      <div class="reading">
        {#if app.cursor}
          <span>X <b>{app.cursor.x}</b> · Y <b>{app.cursor.y}</b></span> <strong class="read">{doc.image.estimated ? '≈ ' : ''}{fmtTemp(app.cursor.k, app.settings.unit, 2)}</strong>
        {:else}
          <span>RANGE <b>{fmtTemp(doc.dataRange.min, app.settings.unit)} … {fmtTemp(doc.dataRange.max, app.settings.unit)}</b></span>
        {/if}
      </div>
    {:else}
      <div class="msg grow">DROP, PASTE OR OPEN A THERMAL IMAGE</div>
    {/if}
    <button class="imprint" onclick={() => (app.modal = 'imprint')} title="Impressum & Datenschutzerklärung">§ <span class="ltxt">IMPRINT</span></button>
    <a class="local" href="https://www.cnckitchen.com" target="_blank" rel="noopener noreferrer">LOCAL ONLY <span class="ltxt">· FILES NEVER LEAVE YOUR BROWSER</span></a>
  </footer>

  {#if app.dragOver && doc}
    <div class="dropveil"><div>Drop to open</div></div>
  {/if}

  {#if app.pending.length}
    {#key app.pending[0]}
      <FallbackDialog picture={app.pending[0]} />
    {/key}
  {:else if app.modal === 'about'}
    <About />
  {:else if app.modal === 'imprint'}
    <Imprint />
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

  /* The machine status strip: dark on both chassis, one 30 px row. */
  .status {
    height: 30px;
    background: var(--strip);
    color: #b9bcbe;
    display: flex;
    align-items: center;
    font-family: var(--mono);
    font-size: 10px;
    flex: none;
    overflow: hidden;
  }
  .status > div {
    padding: 0 13px;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 100%;
    border-right: 1px solid #3a3c3e;
    white-space: nowrap;
    min-width: 0;
  }
  .status > div.msg {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    line-height: 30px;
  }
  .status > div.msg span + span {
    margin-left: 12px;
  }
  .status > div.grow {
    flex: 1;
  }
  .status b {
    color: #eceeef;
    font-weight: 400;
  }
  .status strong {
    min-width: 76px;
    margin-left: 6px;
    text-align: right;
    font-size: 12px;
    font-weight: 700;
    color: #fff;
  }
  .status .warn {
    color: #f0a58a;
    font-weight: 600;
  }
  .status a,
  .status button.imprint {
    color: #b9bcbe;
    text-decoration: none;
    padding: 0 13px;
    line-height: 30px;
    border-left: 1px solid #3a3c3e;
    white-space: nowrap;
  }
  .status button.imprint {
    height: 100%;
    background: none;
    border: none;
    border-left: 1px solid #3a3c3e;
    border-radius: 0;
    font: inherit;
    cursor: pointer;
  }
  .status a:hover,
  .status button.imprint:hover {
    color: #fff;
    background: #313335;
  }
  @media (max-width: 1100px) {
    .status .ltxt,
    .status .when {
      display: none;
    }
  }
  @media (max-width: 760px) {
    .status .dims {
      display: none;
    }
  }

  .dropveil {
    position: fixed;
    inset: 10px;
    z-index: 40;
    display: grid;
    place-items: center;
    border: 2px dashed var(--accent);
    border-radius: var(--r);
    background: rgba(var(--glass), 0.8);
    color: var(--accent-d);
    pointer-events: none;
    font-size: 18px;
    font-weight: 600;
  }
  .toasts {
    position: fixed;
    left: 50%;
    bottom: 112px;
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
    padding: 7px 12px;
    font-size: 12px;
    color: var(--ink);
    background: var(--panel);
    border: 1px solid var(--line-strong);
    border-left: 3px solid var(--accent);
    border-radius: var(--r);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
  }
  /* An error is an alarm card, not a quieter message. */
  .toast.error {
    color: #8c2f18;
    background: #f6e7e3;
    border-color: #ddb4a8;
    border-left-color: #c0492b;
  }
  :global(:root[data-theme='dark']) .toast.error {
    color: #f3b3a0;
    background: #3b241d;
    border-color: #6e3b2c;
    border-left-color: var(--red);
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
