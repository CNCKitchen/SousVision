<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { app, type Doc } from '../state/app.svelte.ts';
  import Icon from './Icon.svelte';

  let { onopen }: { onopen: () => void } = $props();

  function thumb(canvas: HTMLCanvasElement, doc: Doc) {
    $effect(() => doc.paint(canvas));
  }
</script>

<div class="strip">
  <div class="items" role="tablist" aria-label="Open images">
    {#each app.docs as doc, i (doc.image.id)}
      <div class="item" class:on={i === app.active}>
        <button class="pick" role="tab" aria-selected={i === app.active} onclick={() => (app.active = i)} title={doc.image.name}>
          <canvas use:thumb={doc}></canvas>
          <span class="name">{doc.image.name}</span>
          {#if doc.image.estimated}<span class="est">estimated</span>{/if}
        </button>
        <button class="x" onclick={() => app.close(i)} title="Close image" aria-label="Close {doc.image.name}"><Icon name="close" size={11} /></button>
      </div>
    {/each}
    <button class="add" onclick={onopen} title="Open more images"><Icon name="plus" size={18} /></button>
  </div>
  {#if app.docs.length > 1}
    <div class="batch">
      <button class="btn small" onclick={() => app.applyLookToAll()} title="Use this image's palette, range and isotherm for every open image"><Icon name="layers" size={13} /> Apply look to all</button>
      <span class="muted">{app.active + 1} / {app.docs.length}</span>
    </div>
  {/if}
</div>

<style>
  .strip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 12px;
    border-top: 1px solid var(--line);
    background: var(--chassis);
  }
  .items {
    display: flex;
    gap: 7px;
    flex: 1;
    overflow-x: auto;
    padding: 2px;
  }
  .item {
    position: relative;
    flex: none;
  }
  .pick {
    display: block;
    position: relative;
    height: 62px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: var(--r);
    background: #000;
    overflow: hidden;
  }
  .item.on .pick {
    border-color: var(--accent);
  }
  .pick canvas {
    display: block;
    height: 100%;
    width: auto;
    min-width: 46px;
    object-fit: cover;
  }
  .name {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 8px 4px 2px;
    font-size: 9.5px;
    color: #fff;
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.8));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
    text-align: left;
  }
  .est {
    position: absolute;
    left: 3px;
    top: 3px;
    padding: 0 4px;
    border-radius: 3px;
    font-size: 9px;
    background: var(--amber);
    color: #1b1104;
    font-weight: 700;
  }
  .x {
    position: absolute;
    top: -3px;
    right: -3px;
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
    background: var(--panel);
    color: var(--dim);
    opacity: 0;
  }
  .item:hover .x,
  .x:focus-visible {
    opacity: 1;
  }
  .add {
    flex: none;
    width: 46px;
    height: 62px;
    border: 1px dashed var(--line-strong);
    border-radius: var(--r);
    background: var(--panel);
    color: var(--dim);
  }
  .add:hover {
    color: var(--accent-d);
    border-color: var(--accent);
  }
  .batch {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    flex: none;
    font-size: 11.5px;
  }
</style>
