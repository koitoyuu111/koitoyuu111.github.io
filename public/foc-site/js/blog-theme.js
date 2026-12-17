/* Apply the shell palette in the head, before the course paints any controls. */
(() => {
  "use strict";
  if (window === parent) return;
  let shell;
  try { shell = parent.document.documentElement; } catch { return; }
  if (!shell) return;

  const root = document.documentElement;
  function sync() {
    const dark = shell.dataset.theme === "glass";
    const theme = dark ? "dark" : "light";
    const palette = parent.getComputedStyle(shell);
    const read = (key, fallback) => palette.getPropertyValue(key).trim() || fallback;
    const base = dark ? "#0c121d" : "#f1f0e7";
    const panel = read("--panel", dark ? "#192438" : "#f8f7ee");
    const text = read("--ink", dark ? "#ecf1f8" : "#222a25");
    const muted = read("--muted", dark ? "#93a6c2" : "#626b60");
    const line = read("--line", dark ? "#32425e" : "#cccec0");
    const accent = read("--accent", dark ? "#6eb4ff" : "#d5a348");
    const primary = read("--accent-text", dark ? "#8cc5ff" : "#805600");
    const chip = read("--secondary", dark ? "#202e46" : "#e5e7da");
    const vars = {
      bg: base, bg2: panel, panel, text, muted, border: line,
      accent: primary, accent2: primary, "rhine-rule": accent,
      "accent-soft": "color-mix(in srgb, var(--rhine-rule) 13%, transparent)",
      "hover-bg": "color-mix(in srgb, var(--rhine-rule) 9%, transparent)",
      "btn-text": dark ? "#0c121d" : "#fff", "code-bg": dark ? "#09101c" : "#e5e7da",
      "code-text": text, "ft-chip-bg": chip, "ft-chip-bg-hover": panel, "ft-chip-fg": text,
    };
    root.dataset.theme = theme;
    root.dataset.rhine = shell.dataset.theme;
    root.style.colorScheme = theme;
    for (const [key, value] of Object.entries(vars)) root.style.setProperty("--" + key, value);
    if (window.Viz && typeof COL !== "undefined") {
      Viz.syncCOL(COL, {
        theme, accent, text, muted, grid: line, bg: base, boxFill: panel,
        fb: muted, surface: panel, card: chip,
      });
      document.dispatchEvent(new CustomEvent("canvas-theme-change"));
    }
  }
  window.__focBlogTheme = { sync };
  sync();
  document.addEventListener("DOMContentLoaded", sync, { once: true });
  const observer = new MutationObserver(sync);
  observer.observe(shell, { attributes: true, attributeFilter: ["data-theme"] });
  window.addEventListener("pagehide", () => observer.disconnect());
  window.addEventListener("pageshow", () => {
    observer.observe(shell, { attributes: true, attributeFilter: ["data-theme"] });
    sync();
  });
})();

// The course toolbar still provides its own chapter search.
if (window !== parent) document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
  if (event.key !== '/' && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) return;
  if (!parent.document.getElementById('search-open')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  parent.dispatchEvent(new CustomEvent('rhine:search'));
}, true);
