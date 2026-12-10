<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { TYPE_NAME, type Annotation, type StatKey } from '../core/annotations.ts';
  import { PALETTES, cssGradient } from '../core/palettes.ts';
  import { C2K } from '../core/radiometry.ts';
  import type { IsothermMode } from '../core/render.ts';
  import { UNIT_LABEL, deltaToUnit, fmtDelta, fmtNum, fmtTemp, kToUnit, parseTemp, unitToDelta } from '../core/units.ts';
  import { baseName, csvJoin, downloadBlob } from '../export/download.ts';
  import { app, newId, type Doc } from '../state/app.svelte.ts';
  import Icon, { type IconName } from './Icon.svelte';
  import ProfilePlot from './ProfilePlot.svelte';

  let { doc }: { doc: Doc } = $props();

  const unit = $derived(app.settings.unit);
  const adjustable = $derived(doc.image.radiometry.adjustable);
  let reveal = $state(false);

  // Typical emissivities; real surfaces vary, so these are starting points only.
  const PRESETS: [string, number][] = [
    ['Matte paint / tape', 0.95],
    ['Human skin', 0.98],
    ['Plastics (PLA, ABS, PETG)', 0.92],
    ['Circuit board (solder mask)', 0.9],
    ['Rubber', 0.93],
    ['Glass', 0.92],
    ['Wood', 0.9],
    ['Concrete / brick', 0.93],
    ['Water', 0.96],
    ['Anodised aluminium', 0.8],
    ['Oxidised steel', 0.8],
    ['Polished metal (unreliable)', 0.1],
  ];

  const ICON: Record<Annotation['type'], IconName> = { spot: 'spot', line: 'line', rect: 'rect', ellipse: 'ellipse', polygon: 'polygon', wand: 'wand' };

  function setEps(v: number) {
    if (!Number.isFinite(v)) return;
    doc.s.emissivity = Math.min(1, Math.max(0.01, v));
    doc.commit();
  }
  function setRefl(text: string) {
    const k = parseTemp(text, unit);
    if (k !== null) {
      doc.s.reflectedK = k;
      doc.commit();
    }
  }
  function patch(a: Annotation, p: Partial<Annotation>) {
    doc.replace({ ...($state.snapshot(a) as Annotation), ...p } as Annotation);
    doc.commit();
  }
  function addDelta() {
    const list = doc.s.annotations;
    if (list.length < 2) return;
    const a = doc.selected ?? list[list.length - 1];
    const b = list.filter((x) => x.id !== a.id).pop()!;
    doc.s.deltas.push({ id: newId(), a: a.id, b: b.id, statA: a.type === 'spot' ? 'avg' : 'max', statB: b.type === 'spot' ? 'avg' : 'max' });
    doc.commit();
  }
  const statLabel: Record<StatKey, string> = { avg: 'avg', max: 'max', min: 'min' };
  const typeOf = (id: string) => doc.s.annotations.find((a) => a.id === id)?.type;

  function exportProfile(a: Annotation) {
    const p = doc.measures.get(a.id)?.profile;
    if (!p) return;
    const rows: (string | number)[][] = [['distance_px', `temperature_${unit}`]];
    for (let i = 0; i < p.values.length; i++) rows.push([+p.dist[i].toFixed(2), +kToUnit(p.values[i], unit).toFixed(3)]);
    downloadBlob(new Blob([csvJoin(rows, app.settings.csvSemicolon)], { type: 'text/csv' }), `${baseName(doc.image.name)}_${a.label}_profile.csv`);
  }

  const isoModes: [IsothermMode, string][] = [
    ['off', 'Off'],
    ['above', 'Above'],
    ['below', 'Below'],
    ['between', 'Between'],
  ];
  function setIso(key: 't1' | 't2', text: string) {
    const k = parseTemp(text, unit);
    if (k !== null) {
      doc.s.isotherm[key] = k;
      doc.commit();
    }
  }
  /** Changes the out-of-range colours and remembers them for images opened later. */
  function setOut(p: Partial<typeof doc.s.outOfRange>) {
    Object.assign(doc.s.outOfRange, p);
    app.settings.outOfRange = { ...doc.s.outOfRange };
    app.saveSettings();
    doc.commit();
  }
  const toggle = (key: 'smooth' | 'showHot' | 'showCold' | 'showLabels' | 'showHistogram') => {
    app.settings[key] = !app.settings[key];
    app.saveSettings();
  };
</script>

<aside class="panel">
  <details open>
    <summary>Palette</summary>
    <div class="palettes">
      {#each PALETTES as p}
        <button
          class="swatch"
          class:on={doc.s.palette === p.id}
          onclick={() => {
            doc.s.palette = p.id;
            app.settings.palette = p.id;
            app.saveSettings();
            doc.commit();
          }}
          title={p.name}
        >
          <span class="grad" style:background={cssGradient(p.id, doc.s.invert)}></span>
          <span class="name">{p.name}</span>
        </button>
      {/each}
    </div>
    <div class="row wrap">
      <label class="check"
        ><input
          type="checkbox"
          checked={doc.s.invert}
          onchange={() => {
            doc.s.invert = !doc.s.invert;
            app.settings.invert = doc.s.invert;
            app.saveSettings();
            doc.commit();
          }}
        /> Invert</label
      >
      <label class="check" title="Spreads the colours by how many pixels have each temperature, which brings out detail in crowded parts of the range. The scale bar becomes non-linear."
        ><input
          type="checkbox"
          checked={doc.s.histEq}
          onchange={() => {
            doc.s.histEq = !doc.s.histEq;
            doc.commit();
          }}
        /> Histogram equalisation</label
      >
    </div>
    <div class="row wrap outside">
      <label class="check" title="Paint everything hotter or colder than the colour scale in its own colour instead of the palette's end colours."
        ><input type="checkbox" checked={doc.s.outOfRange.on} onchange={() => setOut({ on: !doc.s.outOfRange.on })} /> Own colours outside the range</label
      >
      {#if doc.s.outOfRange.on}
        <label class="chip" title="Colour for temperatures above the range"><input type="color" aria-label="Colour above the range" value={doc.s.outOfRange.above} onchange={(e) => setOut({ above: e.currentTarget.value })} /> Above</label>
        <label class="chip" title="Colour for temperatures below the range"><input type="color" aria-label="Colour below the range" value={doc.s.outOfRange.below} onchange={(e) => setOut({ below: e.currentTarget.value })} /> Below</label>
      {/if}
    </div>
  </details>

  <details open>
    <summary>Display</summary>
    <div class="row wrap">
      <label class="check" title="Smooth interpolation between sensor pixels, or the true pixels"><input type="checkbox" checked={app.settings.smooth} onchange={() => toggle('smooth')} /> Smooth</label>
      <label class="check"><input type="checkbox" checked={app.settings.showHot} onchange={() => toggle('showHot')} /> <span class="tri hot"></span> Hot spot</label>
      <label class="check"><input type="checkbox" checked={app.settings.showCold} onchange={() => toggle('showCold')} /> <span class="tri cold"></span> Cold spot</label>
      <label class="check"><input type="checkbox" checked={app.settings.showLabels} onchange={() => toggle('showLabels')} /> Labels</label>
      <label class="check"><input type="checkbox" checked={app.settings.showHistogram} onchange={() => toggle('showHistogram')} /> Histogram</label>
    </div>
  </details>

  <details open={doc.s.isotherm.mode !== 'off'}>
    <summary>Isotherm / alarm {#if doc.s.isotherm.mode !== 'off'}<span class="badge warn">on</span>{/if}</summary>
    <div class="seg">
      {#each isoModes as [mode, label]}
        <button
          class:on={doc.s.isotherm.mode === mode}
          onclick={() => {
            doc.s.isotherm.mode = mode;
            if (mode === 'below' && doc.s.isotherm.t1 > doc.dataRange.min + (doc.dataRange.max - doc.dataRange.min) * 0.5) doc.s.isotherm.t1 = doc.dataRange.min + (doc.dataRange.max - doc.dataRange.min) * 0.2;
            doc.commit();
          }}>{label}</button
        >
      {/each}
    </div>
    {#if doc.s.isotherm.mode !== 'off'}
      <div class="row">
        <label class="field">
          <span>{doc.s.isotherm.mode === 'between' ? 'From' : 'Threshold'}</span>
          <input type="text" inputmode="decimal" value={fmtNum(doc.s.isotherm.t1, unit)} onchange={(e) => setIso('t1', e.currentTarget.value)} />
        </label>
        {#if doc.s.isotherm.mode === 'between'}
          <label class="field">
            <span>To</span>
            <input type="text" inputmode="decimal" value={fmtNum(doc.s.isotherm.t2, unit)} onchange={(e) => setIso('t2', e.currentTarget.value)} />
          </label>
        {/if}
        <label class="field narrow">
          <span>Colour</span>
          <input
            type="color"
            value={doc.s.isotherm.color}
            onchange={(e) => {
              doc.s.isotherm.color = e.currentTarget.value;
              doc.commit();
            }}
          />
        </label>
      </div>
      <label class="check"
        ><input
          type="checkbox"
          checked={doc.s.isotherm.dimRest}
          onchange={() => {
            doc.s.isotherm.dimRest = !doc.s.isotherm.dimRest;
            doc.commit();
          }}
        /> Show the rest in greyscale</label
      >
    {/if}
  </details>

  <details open>
    <summary>Measurements <b class="tally">{doc.s.annotations.length}</b></summary>
    {#if !doc.s.annotations.length}
      <p class="muted empty">Pick a tool above and click or drag on the image. Spots, lines and areas show up here with their readings.</p>
    {/if}
    <ul class="measures">
      {#each doc.s.annotations as a (a.id)}
        {@const m = doc.measures.get(a.id)}
        {@const sel = doc.selectedId === a.id}
        <li class:sel>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="mrow" onclick={() => (doc.selectedId = sel ? null : a.id)}>
            <span class="ico"><Icon name={ICON[a.type]} size={14} /></span>
            <span class="lbl">{a.label}</span>
            {#if m}
              {#if a.type === 'spot'}
                <span class="val">{fmtTemp(m.stats.avg, unit)}</span>
              {:else}
                <span class="val three">
                  <span title="Maximum"><i class="tri hot"></i>{fmtNum(m.stats.max, unit)}</span>
                  <span title="Average">⌀ {fmtNum(m.stats.avg, unit)}</span>
                  <span title="Minimum"><i class="tri cold"></i>{fmtNum(m.stats.min, unit)}</span>
                </span>
              {/if}
            {/if}
            <button
              class="btn ghost small icon"
              title="Delete"
              onclick={(e) => {
                e.stopPropagation();
                doc.remove(a.id);
              }}><Icon name="trash" size={13} /></button
            >
          </div>
          {#if sel}
            <div class="detail">
              <div class="row">
                <label class="field">
                  <span>Name</span>
                  <input type="text" value={a.label} maxlength="24" onchange={(e) => patch(a, { label: e.currentTarget.value.trim() || a.label })} />
                </label>
                {#if adjustable}
                  <label class="field narrow" title="Emissivity for this measurement only. Leave empty to use the image-wide value.">
                    <span>ε</span>
                    <input
                      type="number"
                      min="0.01"
                      max="1"
                      step="0.01"
                      placeholder={doc.s.emissivity.toFixed(2)}
                      value={a.eps ?? ''}
                      onchange={(e) => {
                        const v = e.currentTarget.valueAsNumber;
                        patch(a, { eps: Number.isFinite(v) ? Math.min(1, Math.max(0.01, v)) : null });
                      }}
                    />
                  </label>
                  <label class="field narrow" title="Reflected temperature for this measurement only. Leave empty to use the image-wide value.">
                    <span>T refl.</span>
                    <input type="text" inputmode="decimal" placeholder={fmtNum(doc.s.reflectedK, unit)} value={a.reflK != null ? fmtNum(a.reflK, unit) : ''} onchange={(e) => patch(a, { reflK: parseTemp(e.currentTarget.value, unit) })} />
                  </label>
                {/if}
              </div>
              {#if a.type === 'wand'}
                <label class="field">
                  <span>Tolerance ± {deltaToUnit(a.tol, unit).toFixed(1)} {unit === 'F' ? '°F' : 'K'}</span>
                  <input
                    type="range"
                    min="0.1"
                    max="15"
                    step="0.1"
                    value={a.tol}
                    oninput={(e) => doc.replace({ ...($state.snapshot(a) as Annotation), tol: e.currentTarget.valueAsNumber } as Annotation)}
                    onchange={(e) => {
                      app.settings.wandTol = e.currentTarget.valueAsNumber;
                      app.saveSettings();
                      doc.commit();
                    }}
                  />
                </label>
              {/if}
              {#if m}
                <div class="muted small">
                  {TYPE_NAME[a.type]} · {m.stats.n} px{#if a.type !== 'spot'} · span {fmtDelta(m.stats.max - m.stats.min, unit).slice(1)}{/if}
                  {#if a.eps != null || a.reflK != null}· own ε / T refl.{/if}
                </div>
              {/if}
              {#if a.type !== 'spot'}
                <div class="row">
                  <button class="btn small" onclick={() => doc.fitRangeTo(a.id)}>Fit range to this</button>
                  {#if a.type === 'line'}<button class="btn small" onclick={() => exportProfile(a)}>Profile CSV</button>{/if}
                </div>
              {/if}
              {#if a.type === 'line' && m?.profile}
                <ProfilePlot profile={m.profile} {unit} label={a.label} />
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>

    {#if doc.s.deltas.length}
      <ul class="deltas">
        {#each doc.s.deltas as d (d.id)}
          <li>
            <span class="ico"><Icon name="delta" size={13} /></span>
            <select
              aria-label="First measurement"
              value={d.a}
              onchange={(e) => {
                d.a = e.currentTarget.value;
                doc.commit();
              }}
            >
              {#each doc.s.annotations as a}<option value={a.id}>{a.label}</option>{/each}
            </select>
            {#if typeOf(d.a) !== 'spot'}<select
              aria-label="Statistic of first measurement"
              value={d.statA}
              onchange={(e) => {
                d.statA = e.currentTarget.value as StatKey;
                doc.commit();
              }}
            >
              {#each Object.entries(statLabel) as [k, l]}<option value={k}>{l}</option>{/each}
            </select>{/if}
            <span class="muted">−</span>
            <select
              aria-label="Second measurement"
              value={d.b}
              onchange={(e) => {
                d.b = e.currentTarget.value;
                doc.commit();
              }}
            >
              {#each doc.s.annotations as a}<option value={a.id}>{a.label}</option>{/each}
            </select>
            {#if typeOf(d.b) !== 'spot'}<select
              aria-label="Statistic of second measurement"
              value={d.statB}
              onchange={(e) => {
                d.statB = e.currentTarget.value as StatKey;
                doc.commit();
              }}
            >
              {#each Object.entries(statLabel) as [k, l]}<option value={k}>{l}</option>{/each}
            </select>{/if}
            <strong class="dval">{fmtDelta(doc.deltaValue(d), unit)}</strong>
            <button
              class="btn ghost small icon"
              title="Remove difference"
              onclick={() => {
                doc.s.deltas = doc.s.deltas.filter((x) => x.id !== d.id);
                doc.commit();
              }}><Icon name="close" size={12} /></button
            >
          </li>
        {/each}
      </ul>
    {/if}

    <div class="row">
      <button class="btn small" disabled={doc.s.annotations.length < 2} onclick={addDelta} title="Difference between two measurements"><Icon name="delta" size={13} /> Add difference</button>
      {#if doc.s.annotations.length}
        <button class="btn small ghost" onclick={() => doc.clearAnnotations()}>Clear all</button>
      {/if}
    </div>
  </details>

  <details open>
    <summary>Object parameters</summary>
    {#if adjustable}
      <div class="row">
        <label class="field narrow" title="Emissivity of the surface (0.01 – 1). Shiny metal is low, most other materials are 0.9 – 0.98.">
          <span>Emissivity ε</span>
          <input type="number" min="0.01" max="1" step="0.01" value={+doc.s.emissivity.toFixed(3)} onchange={(e) => setEps(e.currentTarget.valueAsNumber)} />
        </label>
        <label class="field narrow" title="Temperature of the surroundings that the surface reflects.">
          <span>Reflected {UNIT_LABEL[unit]}</span>
          <input type="text" inputmode="decimal" value={fmtNum(doc.s.reflectedK, unit)} onchange={(e) => setRefl(e.currentTarget.value)} />
        </label>
      </div>
      <div class="row">
        <select
          aria-label="Material presets"
          onchange={(e) => {
            const v = Number(e.currentTarget.value);
            if (v) setEps(v);
            e.currentTarget.selectedIndex = 0;
          }}
        >
          <option value="">Typical materials…</option>
          {#each PRESETS as [name, eps]}<option value={eps}>{name} · {eps.toFixed(2)}</option>{/each}
        </select>
        <button
          class="btn small"
          disabled={doc.s.emissivity === doc.image.radiometry.defaults.emissivity && doc.s.reflectedK === doc.image.radiometry.defaults.reflectedK}
          onclick={() => {
            doc.s.emissivity = doc.image.radiometry.defaults.emissivity;
            doc.s.reflectedK = doc.image.radiometry.defaults.reflectedK;
            doc.commit();
          }}
          title="Back to the values stored in the file">Reset</button
        >
      </div>
      <p class="muted small">File values: ε {doc.image.radiometry.defaults.emissivity.toFixed(2)}, reflected {fmtTemp(doc.image.radiometry.defaults.reflectedK, unit)}. Preset values are typical, not exact.</p>
    {:else}
      <p class="muted small">Emissivity cannot be re-applied to this image: {doc.image.radiometry.description.charAt(0).toLowerCase() + doc.image.radiometry.description.slice(1)}.</p>
    {/if}
  </details>

  {#if doc.image.visible}
    <details open={doc.s.blend.on}>
      <summary>Visible photo {#if doc.s.blend.on}<span class="badge warn">on</span>{/if}</summary>
      <label class="check"
        ><input
          type="checkbox"
          checked={doc.s.blend.on}
          disabled={!doc.photo}
          onchange={() => {
            doc.s.blend.on = !doc.s.blend.on;
            doc.commit();
          }}
        /> Blend with the embedded photo</label
      >
      {#if !doc.photo}<p class="muted small">Decoding the photo…</p>{/if}
      {#if doc.s.blend.on}
        <label class="field">
          <span>Thermal ↔ photo · {Math.round(doc.s.blend.opacity * 100)} %</span>
          <input type="range" min="0" max="1" step="0.01" value={doc.s.blend.opacity} oninput={(e) => (doc.s.blend.opacity = e.currentTarget.valueAsNumber)} onchange={() => doc.commit()} />
        </label>
        <div class="row">
          <label class="field narrow" title="Shift the photo horizontally (thermal pixels)">
            <span>Shift X</span>
            <input
              type="number"
              step="1"
              value={doc.s.blend.dx}
              onchange={(e) => {
                doc.s.blend.dx = e.currentTarget.valueAsNumber || 0;
                doc.commit();
              }}
            />
          </label>
          <label class="field narrow" title="Shift the photo vertically (thermal pixels)">
            <span>Shift Y</span>
            <input
              type="number"
              step="1"
              value={doc.s.blend.dy}
              onchange={(e) => {
                doc.s.blend.dy = e.currentTarget.valueAsNumber || 0;
                doc.commit();
              }}
            />
          </label>
          <label class="field narrow" title="Fine-tune the size of the photo">
            <span>Scale</span>
            <input
              type="number"
              step="0.01"
              min="0.5"
              max="2"
              value={doc.s.blend.scale}
              onchange={(e) => {
                doc.s.blend.scale = Math.min(2, Math.max(0.5, e.currentTarget.valueAsNumber || 1));
                doc.commit();
              }}
            />
          </label>
        </div>
        <p class="muted small">Alignment comes from the file. The two lenses sit side by side, so close objects need a manual shift (parallax).</p>
      {/if}
    </details>
  {/if}

  <details>
    <summary>File info</summary>
    <dl class="meta">
      <dt>File</dt>
      <dd>{doc.image.name}</dd>
      {#each doc.image.meta as m}
        <dt>{m.label} {#if m.private}<span class="badge private">private</span>{/if}</dt>
        <dd>{m.private && !reveal ? '•••••• (hidden)' : m.value}</dd>
      {/each}
    </dl>
    {#if doc.image.meta.some((m) => m.private)}
      <label class="check small"><input type="checkbox" bind:checked={reveal} /> Show private values</label>
      <p class="muted small">Private values stay in the original file. Exports from SousVision leave them out unless you switch that off in the export dialog.</p>
    {/if}
    {#each doc.image.warnings as w}
      <p class="warn small">{w}</p>
    {/each}
    <p class="muted small">
      Detail is limited to the sensor ({doc.image.sensor ? `${doc.image.sensor.width} × ${doc.image.sensor.height}, upscaled by the camera` : `${doc.image.width} × ${doc.image.height}`}). Changing colours or range does not add detail or accuracy.
      <button class="link" onclick={() => (app.modal = 'about')}>All limitations</button>
    </p>
  </details>
</aside>

<style>
  .panel {
    width: 336px;
    flex: none;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    border-left: 1px solid var(--line);
    background: var(--panel);
    padding: 6px 15px 22px;
  }
  details {
    padding: 0;
  }
  details[open] {
    padding-bottom: 14px;
  }
  /* Section heads: condensed small caps over a seam, the way every
     CNC Kitchen tool labels its faceplate. */
  summary {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 10px 0 5px;
    margin-bottom: 9px;
    border-bottom: 1px solid var(--line);
    font-family: var(--cond);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink);
    cursor: pointer;
    list-style: none;
    user-select: none;
  }
  details:not([open]) > summary {
    margin-bottom: 0;
    color: var(--dim);
  }
  summary:hover {
    color: var(--accent-d);
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary::before {
    content: '';
    width: 0;
    height: 0;
    border: 4px solid transparent;
    border-left-color: var(--faint);
    margin-right: -2px;
    transition: transform 0.12s;
  }
  details[open] > summary::before {
    transform: rotate(90deg) translateX(2px);
  }
  /* A tally beside the heading, pushed to the far end of the seam. */
  .tally {
    margin-left: auto;
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
    color: var(--dim);
  }
  summary .badge {
    margin-left: auto;
  }

  /* The palettes, each shown as the ramp it paints. */
  .palettes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
    margin-bottom: 10px;
  }
  .swatch {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding: 5px 6px 4px;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.2;
    text-align: left;
    color: var(--dim);
    background: var(--well);
    border: 1px solid var(--line);
    border-radius: var(--r);
    box-shadow: var(--inset);
  }
  .swatch:hover {
    color: var(--ink);
    border-color: var(--line-strong);
  }
  .swatch.on,
  .swatch.on:hover {
    color: var(--ink);
    background: var(--panel);
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .grad {
    height: 14px;
    border-radius: 2px;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.18);
  }
  .name {
    padding-left: 1px;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: flex-end;
    margin-top: 8px;
  }
  .row.wrap {
    flex-wrap: wrap;
    gap: 7px 14px;
    align-items: center;
    margin-top: 0;
  }
  .outside {
    margin-top: 8px;
  }
  .chip {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--dim);
    cursor: pointer;
  }
  .chip input {
    width: 30px;
    height: 22px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1;
    min-width: 0;
    margin-top: 8px;
  }
  .row .field {
    margin-top: 0;
  }
  .field.narrow {
    flex: 0 1 92px;
  }
  .field > span {
    font-size: 11.5px;
    color: var(--dim);
  }
  .field input[type='color'] {
    width: 100%;
    height: 28px;
  }
  .row select {
    flex: 1;
  }
  .seg + .row {
    margin-top: 10px;
  }
  .row + .check {
    margin-top: 8px;
  }
  .small {
    font-size: 11.5px;
  }
  p.small,
  p.empty {
    margin: 8px 0 0;
    line-height: 1.45;
  }
  p.empty {
    font-size: 11.5px;
  }
  .tri {
    display: inline-block;
    width: 0;
    height: 0;
    border: 4.5px solid transparent;
    margin-right: 3px;
  }
  .tri.hot {
    border-bottom: 7px solid var(--hot);
    border-top: 0;
  }
  .tri.cold {
    border-top: 7px solid var(--cold);
    border-bottom: 0;
  }
  .measures,
  .deltas {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .measures li {
    border-radius: var(--r);
  }
  .measures li.sel {
    background: var(--well);
    box-shadow: inset 2px 0 0 var(--accent);
  }
  .mrow {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 3px 2px 3px 7px;
    cursor: pointer;
    border-radius: var(--r);
    font-size: 12px;
  }
  .mrow:hover {
    background: var(--well);
  }
  .ico {
    color: var(--dim);
    display: flex;
  }
  .sel .ico {
    color: var(--accent);
  }
  .lbl {
    font-weight: 600;
    min-width: 30px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Readings in the data face. */
  .val {
    margin-left: auto;
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 700;
    white-space: nowrap;
  }
  .val.three {
    display: flex;
    gap: 9px;
    font-weight: 400;
    font-size: 11px;
  }
  .detail {
    padding: 2px 8px 9px 9px;
  }
  .detail .row:first-child {
    margin-top: 2px;
  }
  .detail .muted {
    margin-top: 7px;
  }
  .deltas {
    margin-top: 8px;
    border-top: 1px dashed var(--line);
    padding-top: 6px;
  }
  .deltas li {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 0 2px 7px;
  }
  .deltas select {
    height: 24px;
    padding: 0 4px;
    max-width: 62px;
    font-size: 12px;
  }
  .dval {
    margin-left: auto;
    font-family: var(--mono);
    font-size: 11.5px;
    white-space: nowrap;
  }
  .meta {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 3px 10px;
    margin: 0;
    font-size: 12px;
  }
  .meta dt {
    color: var(--dim);
    white-space: nowrap;
  }
  .meta dd {
    margin: 0;
    font-family: var(--mono);
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .meta + .check {
    margin-top: 8px;
  }
  @media (max-width: 900px) {
    .panel {
      width: 100%;
      border-left: 0;
      border-top: 1px solid var(--line);
      max-height: 42vh;
    }
  }
</style>
