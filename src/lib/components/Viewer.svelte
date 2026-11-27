<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { anchor, handles, isArea, moveHandle, nearestHandle, translate, type Annotation } from '../core/annotations.ts';
  import { isTyping } from '../core/dom.ts';
  import type { Transform } from '../core/transform.ts';
  import type { Point } from '../core/types.ts';
  import { fmtNum, fmtTemp } from '../core/units.ts';
  import { drawPhoto } from '../export/photo.ts';
  import { app, newId, type Doc } from '../state/app.svelte.ts';

  let { doc }: { doc: Doc } = $props();

  const PAD = 18;
  let box = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let photoCanvas = $state<HTMLCanvasElement>();
  let cw = $state(0);
  let ch = $state(0);
  let zoom = $state(1);
  let panX = $state(0);
  let panY = $state(0);

  const fit = $derived(Math.max(0.05, Math.min((cw - PAD * 2) / doc.width, (ch - PAD * 2) / doc.height)));
  const scale = $derived(fit * zoom);
  const left = $derived((cw - doc.width * scale) / 2 + panX);
  const top = $derived((ch - doc.height * scale) / 2 + panY);
  const blending = $derived(doc.s.blend.on && !!doc.photo);

  type Drag =
    | { kind: 'pan'; sx: number; sy: number; px: number; py: number }
    | { kind: 'move'; id: string; last: Point; moved: boolean }
    | { kind: 'handle'; id: string; index: number }
    | { kind: 'create'; id: string }
    | { kind: 'crop'; x0: number; y0: number; x1: number; y1: number };
  let drag = $state<Drag | null>(null);
  let poly = $state<Point[] | null>(null);
  let hover = $state<Point | null>(null);
  let spaceDown = $state(false);

  $effect(() => {
    if (canvas) doc.paint(canvas);
  });

  $effect(() => {
    // Re-fit whenever the view size changes (rotate, crop).
    void doc.width;
    void doc.height;
    untrack(() => {
      zoom = 1;
      panX = 0;
      panY = 0;
    });
  });

  $effect(() => {
    if (!photoCanvas || !blending) return;
    const k = Math.min(3, Math.max(1, 1600 / Math.max(doc.width, doc.height)));
    const w = Math.round(doc.width * k);
    const h = Math.round(doc.height * k);
    photoCanvas.width = w;
    photoCanvas.height = h;
    const ctx = photoCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    drawPhoto(ctx, doc, w, h, $state.snapshot(doc.s.transform) as Transform);
  });

  function toImg(e: { clientX: number; clientY: number }): Point {
    const r = box!.getBoundingClientRect();
    return { x: (e.clientX - r.left - left) / scale, y: (e.clientY - r.top - top) / scale };
  }
  const clamp = (p: Point): Point => ({ x: Math.min(doc.width, Math.max(0, p.x)), y: Math.min(doc.height, Math.max(0, p.y)) });
  const inside = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < doc.width && p.y < doc.height;

  function tempAt(p: Point): number {
    return doc.kelvin[Math.floor(p.y) * doc.width + Math.floor(p.x)];
  }

  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    box!.setPointerCapture(e.pointerId);
    const p = toImg(e);
    if (e.button === 1 || spaceDown) {
      drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: panX, py: panY };
      e.preventDefault();
      return;
    }
    const tool = app.tool;
    if (tool === 'select') {
      const target = e.target as Element;
      const handleEl = target.closest('[data-handle]');
      const annEl = target.closest('[data-id]');
      if (handleEl && annEl) {
        drag = { kind: 'handle', id: annEl.getAttribute('data-id')!, index: +handleEl.getAttribute('data-handle')! };
      } else if (annEl) {
        const id = annEl.getAttribute('data-id')!;
        doc.selectedId = id;
        drag = { kind: 'move', id, last: p, moved: false };
      } else {
        doc.selectedId = null;
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: panX, py: panY };
      }
      return;
    }
    if (tool === 'polygon') {
      const q = clamp(p);
      if (!poly) poly = [q];
      else if (poly.length >= 3 && Math.hypot(poly[0].x - q.x, poly[0].y - q.y) * scale < 10) finishPolygon();
      else poly = [...poly, q];
      return;
    }
    if (!inside(p) && tool !== 'crop') return;
    const base = { id: newId(), label: '' };
    if (tool === 'spot') {
      doc.add({ ...base, type: 'spot', label: doc.nextLabel('spot'), x: p.x, y: p.y });
      doc.commit();
    } else if (tool === 'wand') {
      doc.add({ ...base, type: 'wand', label: doc.nextLabel('wand'), x: p.x, y: p.y, tol: app.settings.wandTol });
      doc.commit();
    } else if (tool === 'line') {
      doc.add({ ...base, type: 'line', label: doc.nextLabel('line'), x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      drag = { kind: 'create', id: base.id };
    } else if (tool === 'rect' || tool === 'ellipse') {
      doc.add({ ...base, type: tool, label: doc.nextLabel(tool), x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      drag = { kind: 'handle', id: base.id, index: 2 };
      created = base.id;
    } else if (tool === 'crop') {
      const q = clamp(p);
      drag = { kind: 'crop', x0: q.x, y0: q.y, x1: q.x, y1: q.y };
    }
  }

  /** Id of a shape that is being dragged out for the first time. */
  let created: string | null = null;

  function onpointermove(e: PointerEvent) {
    const p = toImg(e);
    hover = p;
    app.cursor = inside(p) ? { x: Math.floor(p.x), y: Math.floor(p.y), k: tempAt(p) } : null;
    if (!drag) return;
    if (drag.kind === 'pan') {
      panX = drag.px + e.clientX - drag.sx;
      panY = drag.py + e.clientY - drag.sy;
      return;
    }
    if (drag.kind === 'crop') {
      const q = clamp(p);
      drag.x1 = q.x;
      drag.y1 = q.y;
      return;
    }
    const a = doc.s.annotations.find((x) => x.id === (drag as { id: string }).id);
    if (!a) return;
    const plain = $state.snapshot(a) as Annotation;
    if (drag.kind === 'move') {
      const dx = p.x - drag.last.x;
      const dy = p.y - drag.last.y;
      if (!drag.moved && Math.hypot(dx, dy) * scale < 3) return;
      drag.moved = true;
      drag.last = p;
      doc.replace(translate(plain, dx, dy));
    } else if (drag.kind === 'handle') {
      const q = clamp(p);
      const next = moveHandle(plain, drag.index, q);
      doc.replace(next);
      if (next.type === 'rect' || next.type === 'ellipse') drag.index = nearestHandle(next, q);
    } else if (drag.kind === 'create' && plain.type === 'line') {
      const q = clamp(p);
      doc.replace({ ...plain, x2: q.x, y2: q.y });
    }
  }

  function onpointerup(e: PointerEvent) {
    if (box?.hasPointerCapture(e.pointerId)) box.releasePointerCapture(e.pointerId);
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.kind === 'crop') {
      const x = Math.min(d.x0, d.x1);
      const y = Math.min(d.y0, d.y1);
      const w = Math.abs(d.x1 - d.x0);
      const h = Math.abs(d.y1 - d.y0);
      if (w >= 4 && h >= 4) doc.crop({ x, y, w, h });
      app.tool = 'select';
      return;
    }
    if (d.kind === 'create' || (d.kind === 'handle' && created === d.id)) {
      created = null;
      const a = doc.s.annotations.find((x) => x.id === d.id);
      if (a) {
        const tiny = a.type === 'line' ? Math.hypot(a.x2 - a.x1, a.y2 - a.y1) * scale < 4 : a.type === 'rect' || a.type === 'ellipse' ? (a.x1 - a.x0) * scale < 4 || (a.y1 - a.y0) * scale < 4 : false;
        if (tiny) {
          doc.revert();
          doc.selectedId = null;
        } else {
          doc.commit();
          app.tool = 'select';
        }
      }
      return;
    }
    if (d.kind === 'move' || d.kind === 'handle') doc.commit();
  }

  function finishPolygon() {
    if (poly && poly.length >= 3) {
      doc.add({ id: newId(), type: 'polygon', label: doc.nextLabel('polygon'), pts: poly });
      doc.commit();
      app.tool = 'select';
    }
    poly = null;
  }

  function onwheel(e: WheelEvent) {
    e.preventDefault();
    const r = box!.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const p = toImg(e);
    const next = Math.min(40, Math.max(0.5, zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))));
    const s2 = fit * next;
    zoom = next;
    panX = mx - p.x * s2 - (cw - doc.width * s2) / 2;
    panY = my - p.y * s2 - (ch - doc.height * s2) / 2;
    if (next <= 1.001) {
      panX = 0;
      panY = 0;
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (isTyping(e)) return;
    if (e.key === ' ') {
      spaceDown = true;
      e.preventDefault();
    } else if (e.key === 'Enter' && poly) {
      finishPolygon();
    } else if (e.key === 'Escape') {
      if (poly) poly = null;
      else if (drag) {
        drag = null;
        created = null;
        doc.revert();
      } else if (app.tool !== 'select') app.tool = 'select';
      else doc.selectedId = null;
    } else if (e.key === '0') {
      zoom = 1;
      panX = 0;
      panY = 0;
    }
  }

  $effect(() => {
    // Leaving the polygon tool abandons an unfinished polygon.
    if (app.tool !== 'polygon') untrack(() => (poly = null));
  });

  const order = { wand: 0, polygon: 1, rect: 2, ellipse: 3, line: 4, spot: 5 } as const;
  const sorted = $derived([...doc.s.annotations].sort((a, b) => order[a.type] - order[b.type]));

  function labelLines(a: Annotation): string[] {
    const m = doc.measures.get(a.id);
    if (!m) return [a.label];
    const u = app.settings.unit;
    if (a.type === 'spot') return [`${a.label}  ${fmtTemp(m.stats.avg, u)}`];
    return [a.label, `↑${fmtNum(m.stats.max, u)}  ⌀${fmtNum(m.stats.avg, u)}  ↓${fmtNum(m.stats.min, u)}`];
  }

  const S = (v: number) => v * scale;
  const cursorClass = $derived(drag?.kind === 'pan' || spaceDown ? 'pan' : app.tool === 'select' ? 'select' : 'draw');
  const tip = $derived(hover && inside(hover) && !drag && app.cursor ? { x: left + hover.x * scale, y: top + hover.y * scale, text: fmtTemp(app.cursor.k, app.settings.unit, 1) } : null);
</script>

<svelte:window
  {onkeydown}
  onkeyup={(e) => {
    if (e.key === ' ') spaceDown = false;
  }}
/>

<div
  class="viewer {cursorClass}"
  bind:this={box}
  bind:clientWidth={cw}
  bind:clientHeight={ch}
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  onpointercancel={onpointerup}
  onpointerleave={() => {
    hover = null;
    app.cursor = null;
  }}
  {onwheel}
  ondblclick={() => {
    if (poly) finishPolygon();
  }}
  role="application"
  aria-label="Thermal image"
>
  <div class="stage" style:left="{left}px" style:top="{top}px" style:width="{doc.width * scale}px" style:height="{doc.height * scale}px">
    {#if blending}
      <canvas class="photo" bind:this={photoCanvas}></canvas>
    {/if}
    <canvas class="thermal" class:pixelated={!app.settings.smooth || scale > 14} bind:this={canvas} style:opacity={blending ? 1 - doc.s.blend.opacity : 1}></canvas>

    <svg class="overlay" width={doc.width * scale} height={doc.height * scale} overflow="visible">
      {#each sorted as a (a.id)}
        {@const sel = a.id === doc.selectedId}
        {@const m = doc.measures.get(a.id)}
        <g class="ann" class:sel data-id={a.id}>
          {#if a.type === 'spot'}
            <circle class="hit" cx={S(a.x)} cy={S(a.y)} r="13" />
            <g class="shape">
              <circle cx={S(a.x)} cy={S(a.y)} r="6.5" />
              <path d="M{S(a.x) - 12} {S(a.y)}h7M{S(a.x) + 5} {S(a.y)}h7M{S(a.x)} {S(a.y) - 12}v7M{S(a.x)} {S(a.y) + 5}v7" />
            </g>
          {:else if a.type === 'line'}
            <line class="hit" x1={S(a.x1)} y1={S(a.y1)} x2={S(a.x2)} y2={S(a.y2)} />
            <line class="shape" x1={S(a.x1)} y1={S(a.y1)} x2={S(a.x2)} y2={S(a.y2)} />
          {:else if a.type === 'rect'}
            <rect class="hit area" x={S(a.x0)} y={S(a.y0)} width={S(a.x1 - a.x0)} height={S(a.y1 - a.y0)} />
            <rect class="shape" x={S(a.x0)} y={S(a.y0)} width={S(a.x1 - a.x0)} height={S(a.y1 - a.y0)} />
          {:else if a.type === 'ellipse'}
            <ellipse class="hit area" cx={S((a.x0 + a.x1) / 2)} cy={S((a.y0 + a.y1) / 2)} rx={S((a.x1 - a.x0) / 2)} ry={S((a.y1 - a.y0) / 2)} />
            <ellipse class="shape" cx={S((a.x0 + a.x1) / 2)} cy={S((a.y0 + a.y1) / 2)} rx={S((a.x1 - a.x0) / 2)} ry={S((a.y1 - a.y0) / 2)} />
          {:else if a.type === 'polygon'}
            {@const pts = a.pts.map((p) => `${S(p.x)},${S(p.y)}`).join(' ')}
            <polygon class="hit area" points={pts} />
            <polygon class="shape" points={pts} />
          {:else if a.type === 'wand'}
            <g transform="scale({scale})">
              <path class="shape wand" d={m?.outline ?? ''} vector-effect="non-scaling-stroke" />
            </g>
            <circle class="hit" cx={S(a.x)} cy={S(a.y)} r="11" />
            <circle class="shape seed" cx={S(a.x)} cy={S(a.y)} r="3.5" />
          {/if}

          {#if m && a.type !== 'spot' && (sel || isArea(a) || a.type === 'line')}
            <path class="ext hot" d="M{S(m.stats.maxPos.x)} {S(m.stats.maxPos.y) - 5}l4.5 8h-9z" />
            <path class="ext cold" d="M{S(m.stats.minPos.x)} {S(m.stats.minPos.y) + 5}l4.5 -8h-9z" />
          {/if}

          {#if app.settings.showLabels}
            {@const p = anchor(a)}
            {@const lines = labelLines(a)}
            <text class="label" x={S(p.x) + (a.type === 'spot' || a.type === 'wand' ? 13 : 2)} y={S(p.y) - (a.type === 'spot' || a.type === 'wand' ? -4 : lines.length * 14 - 7)}>
              {#each lines as line, i}
                <tspan x={S(p.x) + (a.type === 'spot' || a.type === 'wand' ? 13 : 2)} dy={i ? 14 : 0} class:sub={i > 0}>{line}</tspan>
              {/each}
            </text>
          {/if}

          {#if sel && app.tool === 'select'}
            {#each handles(a) as h, i}
              <rect class="handle" data-handle={i} x={S(h.x) - 5} y={S(h.y) - 5} width="10" height="10" rx="2" />
            {/each}
          {/if}
        </g>
      {/each}

      {#if app.settings.showHot}
        <g class="auto hot">
          <path d="M{S(doc.hot.x)} {S(doc.hot.y) - 7}l6.5 11.5h-13z" />
          {#if app.settings.showLabels}<text class="label" x={S(doc.hot.x) + 10} y={S(doc.hot.y) + 4}>{fmtTemp(doc.dataRange.max, app.settings.unit)}</text>{/if}
        </g>
      {/if}
      {#if app.settings.showCold}
        <g class="auto cold">
          <path d="M{S(doc.cold.x)} {S(doc.cold.y) + 7}l6.5 -11.5h-13z" />
          {#if app.settings.showLabels}<text class="label" x={S(doc.cold.x) + 10} y={S(doc.cold.y) + 4}>{fmtTemp(doc.dataRange.min, app.settings.unit)}</text>{/if}
        </g>
      {/if}

      {#if poly}
        <polyline class="shape draft" points={[...poly, ...(hover ? [hover] : [])].map((p) => `${S(p.x)},${S(p.y)}`).join(' ')} />
        {#each poly as p, i}
          <circle class="vertex" class:first={i === 0} cx={S(p.x)} cy={S(p.y)} r={i === 0 ? 5 : 3} />
        {/each}
      {/if}

      {#if drag?.kind === 'crop'}
        {@const x = S(Math.min(drag.x0, drag.x1))}
        {@const y = S(Math.min(drag.y0, drag.y1))}
        {@const w = S(Math.abs(drag.x1 - drag.x0))}
        {@const h = S(Math.abs(drag.y1 - drag.y0))}
        <path class="crop-dim" fill-rule="evenodd" d="M0 0H{S(doc.width)}V{S(doc.height)}H0zM{x} {y}v{h}h{w}v{-h}z" />
        <rect class="crop-box" {x} {y} width={w} height={h} />
      {/if}
    </svg>
  </div>

  {#if tip}
    <div class="tip" style:left="{tip.x + 14}px" style:top="{tip.y + 16}px">{tip.text}</div>
  {/if}

  {#if app.tool === 'polygon'}
    <div class="hint">Click to add corners · double-click or Enter to finish · Esc to cancel</div>
  {:else if app.tool === 'crop'}
    <div class="hint">Drag a rectangle to crop</div>
  {:else if app.tool === 'wand'}
    <div class="hint">Click a region to select connected pixels of similar temperature</div>
  {/if}

  {#if zoom !== 1}
    <button
      class="btn small zoom"
      onclick={() => {
        zoom = 1;
        panX = 0;
        panY = 0;
      }}
      onpointerdown={(e) => e.stopPropagation()}>{Math.round(zoom * 100)} % · Fit</button
    >
  {/if}
</div>

<style>
  .viewer {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    background:
      radial-gradient(circle at 50% 40%, #171a1f, #0b0c0f 75%);
  }
  .viewer.draw {
    cursor: crosshair;
  }
  .viewer.pan {
    cursor: grab;
  }
  .stage {
    position: absolute;
    box-shadow: 0 8px 40px rgba(0, 0, 0, 0.55);
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  canvas.pixelated {
    image-rendering: pixelated;
  }
  .overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .viewer.select .ann {
    pointer-events: auto;
    cursor: move;
  }
  .shape {
    fill: none;
    stroke: #fff;
    stroke-width: 1.6;
    filter: drop-shadow(0 0 1.2px rgba(0, 0, 0, 0.95));
  }
  .ann.sel .shape {
    stroke: var(--accent);
    stroke-width: 2;
  }
  .shape.seed {
    fill: #fff;
  }
  .shape.draft {
    stroke-dasharray: 5 4;
  }
  .hit {
    fill: none;
    stroke: transparent;
    stroke-width: 14;
  }
  .hit.area {
    fill: transparent;
  }
  .label {
    font: 600 12px var(--font);
    fill: #fff;
    paint-order: stroke;
    stroke: rgba(0, 0, 0, 0.8);
    stroke-width: 3px;
    stroke-linejoin: round;
  }
  .label .sub {
    font-weight: 500;
    font-size: 11.5px;
  }
  .ann.sel .label {
    fill: #ffd9b3;
  }
  .handle {
    fill: #fff;
    stroke: var(--accent);
    stroke-width: 2;
    cursor: pointer;
    pointer-events: auto;
  }
  .ext,
  .auto path {
    stroke: rgba(0, 0, 0, 0.85);
    stroke-width: 1;
  }
  .ext.hot,
  .auto.hot path {
    fill: var(--hot);
  }
  .ext.cold,
  .auto.cold path {
    fill: var(--cold);
  }
  .vertex {
    fill: #fff;
    stroke: #000;
  }
  .vertex.first {
    fill: var(--accent);
  }
  .crop-dim {
    fill: rgba(0, 0, 0, 0.55);
  }
  .crop-box {
    fill: none;
    stroke: #fff;
    stroke-dasharray: 6 4;
  }
  .tip {
    position: absolute;
    pointer-events: none;
    padding: 2px 7px;
    border-radius: 5px;
    background: rgba(10, 11, 13, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.14);
    font-weight: 600;
    white-space: nowrap;
  }
  .hint {
    position: absolute;
    left: 50%;
    bottom: 12px;
    transform: translateX(-50%);
    padding: 5px 12px;
    border-radius: 99px;
    background: rgba(10, 11, 13, 0.85);
    border: 1px solid var(--line);
    color: var(--muted);
    pointer-events: none;
    white-space: nowrap;
  }
  .zoom {
    position: absolute;
    right: 10px;
    bottom: 10px;
  }
</style>
