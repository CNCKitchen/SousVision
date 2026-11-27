<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { app } from '../state/app.svelte.ts';
  import Icon from './Icon.svelte';

  let { onopen }: { onopen: () => void } = $props();
</script>

<main class="welcome">
  <div class="card" class:over={app.dragOver}>
    <div class="drop">
      <Icon name="open" size={34} />
      <h1>Drop thermal images here</h1>
      <p class="muted">or paste them, or</p>
      <div class="cta">
        <button class="btn primary" onclick={onopen}>Choose files</button>
        <button class="btn" onclick={() => app.loadDemo()}>Try the demo image</button>
      </div>
    </div>
    <ul class="facts">
      <li><strong>Reads the real temperatures.</strong> Fluke TC01A (iSee app) and FLIR ONE Pro files carry per-pixel data; ThermalCheck uses that, not the colours.</li>
      <li><strong>Stays on your device.</strong> No upload, no account. Works offline once loaded.</li>
      <li><strong>Send the original file.</strong> Messengers and photo apps re-encode pictures and strip the thermal data.</li>
    </ul>
    <p class="muted fine">
      Open-source (AGPL-3.0). Not affiliated with Fluke or FLIR. File formats are reverse-engineered and may change.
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
    background: radial-gradient(circle at 50% 30%, #1a1d23, var(--bg) 70%);
  }
  .card {
    width: min(100%, 600px);
  }
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 44px 24px 36px;
    border: 2px dashed #3a414b;
    border-radius: 16px;
    color: var(--muted);
    transition: border-color 0.15s, background 0.15s;
  }
  .over .drop {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }
  h1 {
    margin: 8px 0 0;
    font-size: 22px;
    font-weight: 650;
    color: var(--text);
  }
  p {
    margin: 0;
  }
  .cta {
    display: flex;
    gap: 10px;
    margin-top: 12px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .cta .btn {
    height: 36px;
    padding: 0 16px;
  }
  .facts {
    margin: 22px 0 14px;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 9px;
    color: var(--muted);
    line-height: 1.5;
  }
  .facts strong {
    color: var(--text);
    font-weight: 600;
  }
  .fine {
    font-size: 12px;
  }
  .link {
    border: 0;
    padding: 0;
    background: none;
    color: var(--accent);
    text-decoration: underline;
  }
</style>
