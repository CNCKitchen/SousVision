<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import type { Profile } from '../core/stats.ts';
  import { niceTicks } from '../core/ticks.ts';
  import { UNIT_LABEL, fmtTemp, kToUnit, unitToK, type Unit } from '../core/units.ts';

  let { profile, unit, label }: { profile: Profile; unit: Unit; label: string } = $props();

  const W = 268;
  const Hh = 128;
  const m = { l: 34, r: 8, t: 8, b: 20 };
  let hoverI = $state<number | null>(null);

  const stats = $derived.by(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const v of profile.values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const pad = Math.max(0.1, (max - min) * 0.08);
    return { min: min - pad, max: max + pad, len: profile.dist[profile.dist.length - 1] || 1 };
  });
  const x = (d: number) => m.l + (d / stats.len) * (W - m.l - m.r);
  const y = (k: number) => m.t + (1 - (k - stats.min) / (stats.max - stats.min)) * (Hh - m.t - m.b);
  const path = $derived.by(() => {
    let d = '';
    for (let i = 0; i < profile.values.length; i++) d += `${i ? 'L' : 'M'}${x(profile.dist[i]).toFixed(1)} ${y(profile.values[i]).toFixed(1)}`;
    return d;
  });
  const yTicks = $derived.by(() => {
    const t = niceTicks(kToUnit(stats.min, unit), kToUnit(stats.max, unit), 4);
    return t.values.map((v) => ({ y: y(unitToK(v, unit)), label: v.toFixed(t.digits) }));
  });
  const xTicks = $derived(niceTicks(0, stats.len, 4).values);

  function onmove(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const f = ((e.clientX - r.left) * (W / r.width) - m.l) / (W - m.l - m.r);
    hoverI = f < 0 || f > 1 ? null : Math.round(f * (profile.values.length - 1));
  }
</script>

<figure class="plot">
  <svg viewBox="0 0 {W} {Hh}" role="img" aria-label="Temperature profile along {label}" onpointermove={onmove} onpointerleave={() => (hoverI = null)}>
    {#each yTicks as t}
      <line class="grid" x1={m.l} x2={W - m.r} y1={t.y} y2={t.y} />
      <text class="tick" x={m.l - 5} y={t.y + 3.5} text-anchor="end">{t.label}</text>
    {/each}
    {#each xTicks as v}
      <text class="tick" x={x(v)} y={Hh - 6} text-anchor="middle">{v}</text>
    {/each}
    <text class="tick" x={W - m.r} y={Hh - 6} text-anchor="end">px</text>
    <text class="tick" x={m.l + 4} y={m.t + 8}>{UNIT_LABEL[unit]}</text>
    <path class="curve" d={path} />
    {#if hoverI !== null}
      {@const hx = x(profile.dist[hoverI])}
      {@const hy = y(profile.values[hoverI])}
      <line class="cursor" x1={hx} x2={hx} y1={m.t} y2={Hh - m.b} />
      <circle class="dot" cx={hx} cy={hy} r="3.5" />
      <text class="read" x={hx > W / 2 ? hx - 7 : hx + 7} y={Math.max(m.t + 10, hy - 7)} text-anchor={hx > W / 2 ? 'end' : 'start'}>{fmtTemp(profile.values[hoverI], unit)}</text>
    {/if}
  </svg>
</figure>

<style>
  .plot {
    margin: 6px 0 0;
    border: 1px solid var(--line);
    border-radius: var(--r);
    background: var(--well);
    box-shadow: var(--inset);
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    touch-action: none;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .tick {
    fill: var(--dim);
    font-family: var(--mono);
    font-size: 9px;
  }
  .curve {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.6;
    stroke-linejoin: round;
  }
  .cursor {
    stroke: var(--faint);
  }
  .dot {
    fill: var(--ink);
  }
  .read {
    fill: var(--ink);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    paint-order: stroke;
    stroke: var(--well);
    stroke-width: 3px;
  }
</style>
