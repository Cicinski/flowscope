// Applies the saved theme before first paint (kept out of inline script so the CSP can forbid inline JS).
try {
  var t = localStorage.getItem("flowscope.theme");
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
} catch (e) {}
