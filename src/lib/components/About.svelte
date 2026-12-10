<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { LIMITATIONS } from '../export/actions.ts';
  import { app } from '../state/app.svelte.ts';
  import { UI_THEMES, theme } from '../state/theme.svelte.ts';
  import Modal from './Modal.svelte';

  const repo = __REPO_URL__;
  const version = __APP_VERSION__;
  const keys: [string, string][] = [
    ['V S L R E P W C', 'Select, spot, line, rectangle, ellipse, polygon, magic wand, crop'],
    ['Shift / Ctrl/⌘ drag', 'With the spot tool: place the spot on the hottest / coldest pixel in the window'],
    ['A / F', 'Auto range / fit range to the selected measurement'],
    ['Ctrl/⌘ Z, Ctrl/⌘ Shift Z', 'Undo, redo'],
    ['Delete', 'Remove the selected measurement'],
    ['← →', 'Previous / next image'],
    ['Scroll, drag, 0', 'Zoom, pan, fit to window'],
    ['Ctrl/⌘ C, Ctrl/⌘ E, O', 'Copy image, export, open files'],
    ['Esc', 'Cancel the current tool or dialog'],
  ];
</script>

<Modal title="Settings & About" width={680} onclose={() => (app.modal = null)}>
  <div class="appearance">
    <span id="uitheme-label" class="lab">Appearance</span>
    <div class="seg" role="radiogroup" aria-labelledby="uitheme-label">
      {#each UI_THEMES as t}
        <button role="radio" aria-checked={theme.choice === t.id} class:on={theme.choice === t.id} onclick={() => theme.set(t.id)}>{t.label}</button>
      {/each}
    </div>
    <small>Light or dark chassis. <b>System</b> follows the operating system.</small>
  </div>

  <p>
    SousVision reads the per-pixel temperature data that thermal cameras embed in their pictures and lets you re-colour, re-scale and measure them. Everything runs in your browser; files are never uploaded.
  </p>

  <h3>Supported cameras</h3>
  <ul>
    <li><strong>Fluke TC01A</strong> with the iSee Android app (192 × 256 values, 1/16 K steps)</li>
    <li><strong>infiRay T3</strong> with the Xtherm Android app: 384 × 288 temperatures in °C, stored as a PNG with an appended data blob. Emissivity is shown as stored, it cannot be re-applied. Other infiRay modules that write the same files may work but are untested. The app is distributed by the module maker rather than through an app store: <a href="http://xinfiray.online/" target="_blank" rel="noopener noreferrer">xinfiray.online</a> (<a href="http://coss.xinfiray.cn/apk/XthermNew_release_v6.9.250714.apk" target="_blank" rel="noopener noreferrer">direct APK link, v6.9.250714</a>).</li>
    <li><strong>FLIR ONE Pro</strong> radiometric JPEG (160 × 120 sensor, stored upscaled as 640 × 480). Other FLIR cameras that write the same format may work but are untested.</li>
    <li>Any other picture: temperatures can be <em>estimated</em> from its colours if you know the palette and the scale limits.</li>
  </ul>

  <h3>Limitations</h3>
  <ul>
    {#each LIMITATIONS as l}<li>{l}</li>{/each}
  </ul>

  <h3>Shortcuts</h3>
  <dl class="keys">
    {#each keys as [k, d]}
      <dt>{k}</dt>
      <dd>{d}</dd>
    {/each}
  </dl>

  <h3>Privacy</h3>
  <p>
    Camera files can contain a serial number, a place name and GPS coordinates. SousVision shows these as private under “File info” and leaves them out of exports by default. Measurements are remembered in this browser's local storage only.
    <button class="link" onclick={() => (app.modal = 'imprint')}>Imprint &amp; privacy policy</button>
  </p>

  <p class="muted fine">
    Version {version} · Free software under the GNU AGPL-3.0-or-later licence, without warranty.
    {#if repo}<a href={repo} target="_blank" rel="noopener noreferrer">Source code</a>{/if}
    · Not affiliated with or endorsed by Fluke, FLIR or infiRay; product names are used only to describe compatibility.
  </p>
</Modal>

<style>
  .appearance {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 14px;
    padding: 2px 0 12px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--line);
  }
  .appearance small {
    font-size: 11.5px;
    color: var(--faint);
  }
  .appearance small b {
    font-weight: 600;
    color: var(--dim);
  }
  p {
    margin: 0 0 8px;
    line-height: 1.55;
  }
  ul {
    margin: 0;
    padding-left: 18px;
    line-height: 1.55;
  }
  li {
    margin-bottom: 3px;
  }
  .keys {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 14px;
    margin: 0;
  }
  .keys dt {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--dim);
    white-space: nowrap;
  }
  .keys dd {
    margin: 0;
  }
  .fine {
    margin-top: 18px;
    font-size: 12px;
  }
</style>
