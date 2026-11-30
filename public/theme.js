// SPDX-License-Identifier: AGPL-3.0-or-later
// Sets the dark theme before the first paint, from the same key theme.ts keeps
// it under, so a dark chassis never flashes light on load. A file rather than
// an inline script, so the Content-Security-Policy needs no 'unsafe-inline'.
try {
  var t = localStorage.getItem('sousvision:uitheme');
  if (t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.dataset.theme = 'dark';
} catch (e) {}
