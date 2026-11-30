<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<!-- Imprint (Impressum) and privacy policy, a German legal requirement
     (§ 5 DDG / Art. 13 DSGVO). Same text as ScanRuler's, with the parts about
     storage describing what SousVision keeps. Opened from the status strip. -->
<script lang="ts">
  import { app } from '../state/app.svelte.ts';
  import Modal from './Modal.svelte';

  const version = __APP_VERSION__;
</script>

<Modal title="Imprint & Privacy Policy" width={680} onclose={() => (app.modal = null)}>
  <p class="muted">SousVision v{version} — quote the number when reporting a problem.</p>

  <h3>Imprint (Impressum)</h3>
  <p>
    CNC Kitchen<br />
    Stefan Hermann<br />
    Bahnhofstr. 2<br />
    88145 Hergatz<br />
    Germany
  </p>
  <p>
    Email: <a href="mailto:contact@cnckitchen.com">contact@cnckitchen.com</a><br />
    Phone: <a href="tel:+491752011824">+49 175 2011824</a><br />
    <span class="muted">The phone number is for legal/business inquiries only — not for support.</span>
  </p>
  <p>
    EU Online Dispute Resolution platform:
    <a href="https://ec.europa.eu/consumers/odr" target="_blank" rel="noopener noreferrer">ec.europa.eu/consumers/odr</a>
  </p>

  <h3>Privacy Policy (Datenschutzerklärung)</h3>
  <p>Responsible party (Verantwortlicher gem. Art. 4 Abs. 7 DSGVO): Stefan Hermann, Bahnhofstr. 2, 88145 Hergatz, Germany.</p>
  <ul>
    <li>
      This website is hosted on Cloudflare (Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, USA). When you visit this site, Cloudflare may process your IP address in server logs to deliver the site and protect it against attacks. Legal basis: Art. 6(1)(f) DSGVO (legitimate interest in providing the website). See
      <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">Cloudflare’s Privacy Policy</a>.
    </li>
    <li>
      Your thermal images, and everything measured or exported from them, are processed entirely in your browser and are never uploaded. Camera files can contain a serial number, a place name and GPS coordinates; SousVision shows these as private and leaves them out of exports by default.
    </li>
    <li>
      This tool stores your settings on your device, in your browser’s localStorage: preferences such as the unit, palette, export options and the appearance, and, for each image you open, its measurements and view settings, filed under a fingerprint of the file's content. The images themselves are not stored. To work offline, the browser also keeps a copy of the app's own files. All of this is deleted when you clear this site’s data in your browser. No personal data is stored.
    </li>
    <li>This website does not use cookies, analytics, or any tracking technologies.</li>
    <li>This site contains links to external websites (e.g., GitHub, CNC Kitchen). These sites have their own privacy policies, over which we have no control.</li>
    <li>Under the GDPR you have the right to access, rectification, erasure, restriction of processing, data portability, and the right to lodge a complaint with a supervisory authority.</li>
  </ul>
</Modal>

<style>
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
    margin-bottom: 5px;
  }
</style>
