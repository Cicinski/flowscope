// Runs before first paint. Kept out of inline script so the CSP can forbid inline JS.

// One public address: Cloudflare Pages also serves every build on *.pages.dev
// (project and per-deployment URLs), which cannot be switched off. Send those visitors to the real domain.
if (/\.pages\.dev$/.test(location.hostname)) {
  location.replace("https://flowscope.cicinski.dev" + location.pathname + location.search + location.hash);
}

// Apply the saved light/dark theme.
try {
  var t = localStorage.getItem("flowscope.theme");
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
} catch (e) {}
