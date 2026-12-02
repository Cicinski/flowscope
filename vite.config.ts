import { defineConfig } from "vitest/config";

// Strict CSP for the built app: no network access at all (connect-src 'none'), no inline scripts.
// Only added at build time because the dev server needs a websocket for hot reload.
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

export default defineConfig({
  // Relative base so the built app works from any sub-path (e.g. portfolio-site/tools/flowscope/).
  base: "./",
  build: {
    target: "es2022",
    sourcemap: false,
    // Two pages: the viewer, and the flow builder at builder/ (an editor, kept separate from the reading experience).
    rollupOptions: { input: { main: "index.html", builder: "builder/index.html" } },
  },
  plugins: [
    {
      name: "flowscope-csp",
      apply: "build",
      transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
    },
  ],
  test: { environment: "node" },
});
