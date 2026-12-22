// Runs before the page is painted, so a reader who chose the light theme
// doesn't see the dark one first. next-themes (src/main.tsx) takes over once
// the app loads, using the same storage key ("theme") and the same classes.
// This is an external file, not inline, because the Content-Security-Policy
// allows scripts from this site only.
(function () {
  try {
    var saved = localStorage.getItem("theme");
    var light = saved === "light" ||
      (saved === "system" && window.matchMedia("(prefers-color-scheme: light)").matches);
    var root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(light ? "light" : "dark");
    root.style.colorScheme = light ? "light" : "dark";
    // The browser's own bars, in the page's colour (App.tsx keeps it in step).
    var bar = document.querySelector('meta[name="theme-color"]');
    if (bar && light) bar.setAttribute("content", "#f6f1e6");
  } catch { /* storage blocked: the default (dark) stays */ }
})();
