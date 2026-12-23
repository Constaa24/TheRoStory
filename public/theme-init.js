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

// The site's own files are renamed with every update. For a few seconds while
// one goes out, a browser can be told that the main file doesn't exist, and
// Chrome then remembers that answer: the page stayed empty, even refreshed.
// Nothing in the app can help, since none of it has started, so it is done
// here: ask again past the browser's memory, and reload once that will help.
// (Files missing later on are src/App.tsx's, lazyWithReload.)
(function () {
  var KEY = "rostory_chunk_reload_at"; // shared with lazyWithReload
  var missing = [];
  var started = function () {
    var root = document.getElementById("root");
    return !!root && root.childElementCount > 0;
  };
  var reload = function () {
    try {
      if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 10000) return false;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch { return false; /* storage blocked: nothing would stop a loop */ }
    window.location.reload();
    return true;
  };
  var check = function (tries) {
    var files = missing.filter(function (url) { return /\.css$/.test(url) || !started(); });
    if (!files.length) return;
    fetch("/", { cache: "no-store" }).then(function (r) {
      return r.ok ? r.text() : "";
    }).then(function (page) {
      // An old page names files that are gone for good, and today's page names
      // others. Those can be missing for a moment too: reloading before they
      // are there only trades one empty page for another.
      var newer = page && files.some(function (url) { return page.indexOf(new URL(url).pathname) < 0; });
      var needed = newer ? page.match(/\/assets\/[^"]+\.(?:js|css)/g) || [] : files;
      return Promise.all(needed.map(function (url) {
        return fetch(url, { cache: "reload" }).then(function (r) { return r.ok; });
      }));
    }).then(function (there) {
      return there.length > 0 && there.every(Boolean) && reload();
    }).catch(function () { return false; }).then(function (done) {
      if (!done && tries < 15) setTimeout(function () { check(tries + 1); }, 2000);
    });
  };
  // Capturing: a file that fails to load says so on its own tag only.
  window.addEventListener("error", function (e) {
    var url = e.target && (e.target.src || e.target.href);
    if (typeof url !== "string" || url.indexOf(window.location.origin + "/assets/") !== 0) return;
    // The page's own stylesheet is index-….css; a chunk's belongs to the app.
    if (/\.css$/.test(url) ? !/\/index-[^/]+$/.test(url) : started()) return;
    if (missing.push(url) === 1) setTimeout(function () { check(1); }, 800);
  }, true);
})();
