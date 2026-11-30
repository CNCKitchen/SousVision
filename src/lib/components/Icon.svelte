<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts" module>
  // Simple 24 × 24 line icons drawn for this project.
  const ICONS = {
    open: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    select: 'M5 3l14 8-6 2-2 6z',
    spot: 'M12 2v6M12 16v6M2 12h6M16 12h6M12 12h.01',
    line: 'M4 20L20 4M4 20h.01M20 4h.01',
    rect: 'M4 6h16v12H4z',
    ellipse: 'M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7z',
    polygon: 'M12 3l8 6-3 11H7L4 9z',
    wand: 'M4 20L15 9M15 3v3M15 12v3M9 9h3M18 9h3M19.2 4.8l-1.4 1.4M12.2 4.8l1.4 1.4M19.2 13.2l-1.4-1.4',
    crop: 'M7 2v15h15M2 7h15v15',
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    rotl: 'M3 5v5h5M3.5 10A9 9 0 1 1 5 17',
    rotr: 'M21 5v5h-5M20.5 10A9 9 0 1 0 19 17',
    fliph: 'M12 3v18M8 7l-5 5 5 5zM16 7l5 5-5 5z',
    flipv: 'M3 12h18M7 8l5-5 5 5zM7 16l5 5 5-5z',
    export: 'M12 3v12M7 10l5 5 5-5M4 19h16',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    compare: 'M3 5h8v14H3zM13 5h8v14h-8z',
    trend: 'M3 3v18h18M7 15l4-5 3 3 5-7',
    cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12L4 7.5M12 12v9',
    info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7.5h.01',
    close: 'M6 6l12 12M18 6L6 18',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
    plus: 'M12 5v14M5 12h14',
    fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    report: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
    layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
    reset: 'M4 4v6h6M20 20v-6h-6M5 14a8 8 0 0 0 14 3M19 10A8 8 0 0 0 5 7',
    delta: 'M12 4l8 16H4z',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
    // Drawn from circles below (ScanRuler's gear): a dashed ring makes the teeth.
    settings: '',
  } as const;
  export type IconName = keyof typeof ICONS;
</script>

<script lang="ts">
  let { name, size = 16 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if name === 'settings'}
    <circle cx="12" cy="12" r="8.2" stroke-width="3" stroke-dasharray="3.22 3.22" stroke-linecap="butt" />
    <circle cx="12" cy="12" r="6.4" />
    <circle cx="12" cy="12" r="2.6" stroke="var(--accent)" />
  {:else}
    <path d={ICONS[name]} />
  {/if}
</svg>
