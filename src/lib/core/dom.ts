// SPDX-License-Identifier: AGPL-3.0-or-later

/** True when a key press belongs to a text field, so global shortcuts must stay out of the way. */
export function isTyping(e: Event): boolean {
  const el = e.target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.closest('textarea, select, [contenteditable="true"]')) return true;
  const input = el.closest('input') as HTMLInputElement | null;
  return !!input && !['checkbox', 'radio', 'range', 'color', 'button', 'file'].includes(input.type);
}
