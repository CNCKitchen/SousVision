<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { app } from '../state/app.svelte.ts';
  import Icon from './Icon.svelte';

  let { onopen }: { onopen: () => void } = $props();
</script>

<main class="welcome">
  <div class="card">
    <div class="starthead">
      <b>Thermal image analysis</b>
      <span>Re-colour, re-scale and measure the temperatures your thermal camera stored in the picture.</span>
    </div>
    <div class="tile" class:over={app.dragOver}>
      <span class="role">Thermal image</span>
      <span class="what">Fluke TC01A · infiRay T3 · FLIR ONE Pro · any picture (estimated)</span>
      <Icon name="open" size={30} />
      <h1>Drop thermal images here</h1>
      <p class="drophint">or paste them, or</p>
      <div class="cta">
        <button class="btn primary" onclick={onopen}>Choose files</button>
        <button class="btn" onclick={() => app.loadDemo()}>Try the demo image</button>
      </div>
    </div>
    <ul class="facts">
      <li><strong>Reads the real temperatures.</strong> Fluke TC01A (iSee app) and FLIR ONE Pro files carry per-pixel data; SousVision uses that, not the colours.</li>
      <li><strong>Stays on your device.</strong> No upload, no account. Works offline once loaded.</li>
      <li><strong>Send the original file.</strong> Messengers and photo apps re-encode pictures and strip the thermal data.</li>
    </ul>
    <p class="fine">
      Open-source (AGPL-3.0). Not affiliated with Fluke, FLIR or infiRay. File formats are reverse-engineered and may change.
      <button class="link" onclick={() => (app.modal = 'about')}>Limitations</button>
    </p>
  </div>
</main>

<style>
  .welcome {
    flex: 1;
    display: grid;
    place-items: center;
    padding: 24px;
    overflow: auto;
    background: var(--chassis);
  }
  .card {
    width: min(100%, 560px);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
  }
  .starthead {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    text-align: center;
  }
  .starthead b {
    font-family: var(--cond);
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--dim);
  }
  .starthead span {
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--faint);
    text-wrap: balance;
  }
  /* A dashed well says "put something in me" without a label to say it. */
  .tile {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 22px 20px 22px;
    background: var(--panel);
    border: 1px dashed var(--line-strong);
    border-radius: 5px;
    color: var(--dim);
    transition:
      border-color 120ms,
      background 120ms;
  }
  .tile.over {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .role {
    font-family: var(--cond);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink);
  }
  .what {
    font-size: 11.5px;
    color: var(--faint);
    margin-bottom: 12px;
    text-align: center;
  }
  h1 {
    margin: 6px 0 0;
    font-size: 20px;
    font-weight: 600;
    color: var(--ink);
  }
  p {
    margin: 0;
  }
  .drophint {
    font-size: 12px;
  }
  .cta {
    display: flex;
    gap: 10px;
    margin-top: 12px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .cta .btn {
    height: 34px;
    padding: 0 16px;
  }
  .facts {
    margin: 0;
    padding: 0 0 0 12px;
    list-style: none;
    display: grid;
    gap: 8px;
    color: var(--dim);
    line-height: 1.5;
    font-size: 12.5px;
    border-left: 2px solid var(--line);
  }
  .facts strong {
    color: var(--ink);
    font-weight: 600;
  }
  .fine {
    font-size: 11.5px;
    color: var(--faint);
    text-align: center;
  }
</style>
