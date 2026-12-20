// The theme before first paint: the reader's choice, else the device's (followed live while nothing is chosen).
// Loaded in <head>, before the styles.
(function () {
  var root = document.documentElement, device = matchMedia("(prefers-color-scheme: light)"), saved = null;
  try { saved = localStorage.getItem("folio-theme"); } catch (e) { /* private mode */ }
  window.folioTheme = function (mode) {
    root.dataset.mode = mode;
    root.dataset.theme = mode === "system" ? (device.matches ? "light" : "dark") : mode;
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {            // the browser's own bar follows the choice
      m.content = { dark: "#0a0a0b", light: "#f4f5f7" }[mode === "system" ? (/light/.test(m.media) ? "light" : "dark") : mode];
    });
  };
  window.folioTheme(saved === "light" || saved === "dark" ? saved : "system");
  device.addEventListener("change", function () { if (root.dataset.mode === "system") window.folioTheme("system"); });
  root.classList.add("js");
})();
