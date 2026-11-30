// SPDX-License-Identifier: AGPL-3.0-or-later
// Light or dark chassis. "System" follows the operating system and changes
// with it. public/theme.js applies the stored choice before the first paint;
// this module keeps it up to date afterwards.

export type UiTheme = 'light' | 'dark' | 'system';

export const UI_THEMES: { id: UiTheme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const KEY = 'sousvision:uitheme';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

function stored(): UiTheme {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

class Theme {
  choice = $state<UiTheme>(stored());
  #systemDark = $state(media?.matches ?? false);
  /** The chassis actually shown. Canvas drawings read this to redraw on a change. */
  dark = $derived(this.choice === 'dark' || (this.choice === 'system' && this.#systemDark));

  constructor() {
    media?.addEventListener('change', (e) => {
      this.#systemDark = e.matches;
      this.apply();
    });
  }

  set(choice: UiTheme): void {
    this.choice = choice;
    try {
      if (choice === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
    } catch {
      // Storage blocked: the choice holds for this visit only.
    }
    this.apply();
  }

  apply(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (this.dark) root.dataset.theme = 'dark';
    else delete root.dataset.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', this.dark ? '#1b1d20' : '#e7e6e1');
  }
}

export const theme = new Theme();

/** Reads a colour token of the current chassis, for drawings on a canvas. */
export function token(name: string): string {
  if (typeof document === 'undefined') return '#000';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#000';
}
