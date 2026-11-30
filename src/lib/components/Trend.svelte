<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Annotation } from '../core/annotations.ts';
  import { statsFor } from '../core/stats.ts';
  import { niceTicks } from '../core/ticks.ts';
  import { UNIT_LABEL, fmtNum, kToUnit, unitToK } from '../core/units.ts';
  import { baseName, csvJoin, downloadBlob } from '../export/download.ts';
  import { app, type Doc } from '../state/app.svelte.ts';
  import Modal from './Modal.svelte';

  let { doc }: { doc: Doc } = $props();

  // The dialog is created for one image; its selection is only the starting choice.
  let annId = $state(untrack(() => doc.selectedId ?? doc.s.annotations[0]?.id ?? ''));
  let hoverI = $state<number | null>(null);
  const unit = $derived(app.settings.unit);
  const ann = $derived(doc.s.annotations.find((a) => a.id === annId) ?? doc.s.annotations[0]);

  /** The same geometry measured in every open image of the same size, in capture order. */
  const series = $derived.by(() => {
    if (!ann) return { points: [], skipped: 0 };
    const plain = $state.snapshot(ann) as Annotation;
    const usable = app.docs.filter((d) => d.width === doc.width && d.height === doc.height);
    const timed = usable.every((d) => d.image.capturedAt);
    const sorted = [...usable].sort((a, b) => (timed ? a.image.capturedAt!.localeCompare(b.image.capturedAt!) : 0));
    const points = sorted.map((d) => {
      const s = statsFor(plain, d.kelvin, d.width, d.height);
      return { name: d.image.name, time: d.image.capturedAt ?? '', min: s.min, avg: s.avg, max: s.max, current: d === doc };
    });
    return { points, skipped: app.docs.length - usable.length };
  });

  const W = 760;
  const H = 300;
  const m = { l: 46, r: 14, t: 14, b: 40 };
  const ext = $derived.by(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of series.points) {
      lo = Math.min(lo, p.min);
      hi = Math.max(hi, p.max);
    }
    const pad = Math.max(0.2, (hi - lo) * 0.08);
    return { lo: lo - pad, hi: hi + pad };
  });
  const n = $derived(series.points.length);
  const x = (i: number) => m.l + (n > 1 ? i / (n - 1) : 0.5) * (W - m.l - m.r);
  const y = (k: number) => m.t + (1 - (k - ext.lo) / (ext.hi - ext.lo)) * (H - m.t - m.b);
  const path = (key: 'min' | 'avg' | 'max') => series.points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('');
  const yTicks = $derived.by(() => {
    const t = niceTicks(kToUnit(ext.lo, unit), kToUnit(ext.hi, unit), 5);
    return t.values.map((v) => ({ y: y(unitToK(v, unit)), label: v.toFixed(t.digits) }));
  });
  const short = (p: { name: string; time: string }) => (p.time ? p.time.slice(11) : p.name.replace(/\.[a-z]+$/i, '').slice(-10));
  const isSpot = $derived(ann?.type === 'spot');

  function csv() {
    const rows: (string | number)[][] = [['image', 'captured', `min_${unit}`, `avg_${unit}`, `max_${unit}`]];
    for (const p of series.points) rows.push([p.name, p.time, +kToUnit(p.min, unit).toFixed(2), +kToUnit(p.avg, unit).toFixed(2), +kToUnit(p.max, unit).toFixed(2)]);
    downloadBlob(new Blob([csvJoin(rows, app.settings.csvSemicolon)], { type: 'text/csv' }), `${baseName(ann?.label ?? 'trend')}_trend.csv`);
  }
</script>

<Modal title="Trend across images" width={840} onclose={() => (app.modal = null)}>
  <div class="bar">
    <label
      >Measurement
      <select bind:value={annId}>
        {#each doc.s.annotations as a}<option value={a.id}>{a.label}</option>{/each}
      </select></label
    >
    <span class="muted">The same position is measured in all {n} images of matching size, ordered by {series.points.every((p) => p.time) ? 'capture time' : 'the order they were opened'}.</span>
  </div>
  {#if series.skipped}<p class="warn">{series.skipped} image(s) with a different size were left out.</p>{/if}

  <svg viewBox="0 0 {W} {H}" role="img" aria-label="Trend chart">
    {#each yTicks as t}
      <line class="grid" x1={m.l} x2={W - m.r} y1={t.y} y2={t.y} />
      <text class="tick" x={m.l - 6} y={t.y + 4} text-anchor="end">{t.label}</text>
    {/each}
    <text class="tick" x={m.l + 4} y={m.t + 10}>{UNIT_LABEL[unit]}</text>
    {#if !isSpot}
      <path class="ln max" d={path('max')} />
      <path class="ln min" d={path('min')} />
    {/if}
    <path class="ln avg" d={path('avg')} />
    {#each series.points as p, i}
      {#if !isSpot}
        <circle class="pt max" cx={x(i)} cy={y(p.max)} r="3" />
        <circle class="pt min" cx={x(i)} cy={y(p.min)} r="3" />
      {/if}
      <circle class="pt avg" class:cur={p.current} cx={x(i)} cy={y(p.avg)} r={p.current ? 5 : 3.5} />
      {#if n <= 14 || i % Math.ceil(n / 12) === 0}
        <text class="tick" x={x(i)} y={H - m.b + 16} text-anchor={n > 1 && i === n - 1 ? 'end' : n > 1 && i === 0 ? 'start' : 'middle'}>{short(p)}</text>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <rect class="hit" x={x(i) - (W - m.l - m.r) / Math.max(1, n - 1) / 2} y={m.t} width={(W - m.l - m.r) / Math.max(1, n - 1)} height={H - m.t - m.b} onpointerenter={() => (hoverI = i)} onpointerleave={() => (hoverI = null)} />
    {/each}
    {#if hoverI !== null && series.points[hoverI]}
      <line class="cursor" x1={x(hoverI)} x2={x(hoverI)} y1={m.t} y2={H - m.b} />
    {/if}
  </svg>
  <div class="legend">
    {#if !isSpot}<span><i class="max"></i> max</span>{/if}
    <span><i class="avg"></i> {isSpot ? 'value' : 'avg'}</span>
    {#if !isSpot}<span><i class="min"></i> min</span>{/if}
    {#if hoverI !== null && series.points[hoverI]}
      {@const p = series.points[hoverI]}
      <strong class="read">{p.name}: {isSpot ? '' : `max ${fmtNum(p.max, unit)} · `}{isSpot ? '' : 'avg '}{fmtNum(p.avg, unit)}{isSpot ? '' : ` · min ${fmtNum(p.min, unit)}`} {UNIT_LABEL[unit]}</strong>
    {/if}
  </div>

  <div class="tablewrap">
    <table class="data">
      <thead><tr><th>Image</th><th>Captured</th>{#if !isSpot}<th>Max</th>{/if}<th>{isSpot ? 'Value' : 'Avg'}</th>{#if !isSpot}<th>Min</th>{/if}</tr></thead>
      <tbody>
        {#each series.points as p}
          <tr class:cur={p.current}><td>{p.name}</td><td>{p.time || '–'}</td>{#if !isSpot}<td>{fmtNum(p.max, unit)}</td>{/if}<td>{fmtNum(p.avg, unit)}</td>{#if !isSpot}<td>{fmtNum(p.min, unit)}</td>{/if}</tr>
        {/each}
      </tbody>
    </table>
  </div>

  {#snippet footer()}
    <button class="btn" onclick={csv}>Trend CSV</button>
  {/snippet}
</Modal>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    align-items: center;
    margin-bottom: 10px;
  }
  .bar label {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    border: 1px solid var(--line);
    border-radius: var(--r);
    background: var(--well);
    box-shadow: var(--inset);
  }
  .grid {
    stroke: var(--line);
  }
  .tick {
    fill: var(--dim);
    font-family: var(--mono);
    font-size: 10px;
  }
  .ln {
    fill: none;
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .ln.max,
  .pt.max {
    stroke: var(--hot);
    fill: var(--hot);
  }
  .ln.min,
  .pt.min {
    stroke: var(--cold);
    fill: var(--cold);
  }
  .ln.avg {
    stroke: var(--ink);
  }
  .ln.max,
  .ln.min {
    fill: none;
    stroke-width: 1.5;
  }
  .pt.avg {
    fill: var(--ink);
  }
  .pt.cur {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .hit {
    fill: transparent;
  }
  .cursor {
    stroke: var(--faint);
  }
  .legend {
    display: flex;
    gap: 16px;
    align-items: center;
    margin: 8px 0 12px;
    color: var(--dim);
    min-height: 20px;
  }
  .legend i {
    display: inline-block;
    width: 14px;
    height: 3px;
    border-radius: 2px;
    vertical-align: middle;
    margin-right: 4px;
  }
  i.max {
    background: var(--hot);
  }
  i.avg {
    background: var(--ink);
  }
  i.min {
    background: var(--cold);
  }
  .read {
    margin-left: auto;
    color: var(--ink);
  }
  .tablewrap {
    max-height: 190px;
    overflow: auto;
  }
  tr.cur td {
    color: var(--accent-d);
  }
  .warn {
    color: var(--amber);
    margin: 0 0 8px;
  }
</style>
