// Light/dark theme. Follows the system setting until the player picks one with
// the toggle; picking the same mode as the system clears the saved choice, so
// the game goes back to following the system.
// Loaded as a classic script in <head> so the theme is set before first paint.

(function () {
  const STORAGE_KEY = "marblemath_theme";
  const THEME_COLORS = { light: "#f0f8ff", dark: "#0f1723" };
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  function readSaved() {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  }

  function systemTheme() {
    return systemDark.matches ? "dark" : "light";
  }

  function current() {
    return readSaved() || systemTheme();
  }

  function apply(theme = current()) {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_COLORS[theme]);
    updateButton();
  }

  function setTheme(theme) {
    try {
      if (theme === systemTheme()) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, theme);
      }
    } catch {
      // Storage unavailable: the choice lasts until the page reloads
    }
    apply(theme);
  }

  // Drawn icons in the button's text colour, matching the sound toggle
  const svg = (inner) =>
    `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const SUN = svg(
    '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>' +
      '<path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>'
  );
  const MOON = svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" fill="currentColor" stroke="none"/>');

  function updateButton() {
    const btn = document.getElementById("theme-btn");
    if (!btn) return;
    const dark = document.documentElement.dataset.theme === "dark";
    btn.innerHTML = dark ? MOON : SUN;
    btn.setAttribute("aria-pressed", String(dark));
  }

  apply();

  // Follow system changes while no choice is saved
  systemDark.addEventListener("change", () => {
    if (!readSaved()) apply();
  });

  document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("theme-btn");
    if (!btn) return;
    updateButton();
    btn.addEventListener("click", () => {
      setTheme(current() === "dark" ? "light" : "dark");
    });
  });
})();
