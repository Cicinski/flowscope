import "./styles.css";
import type { Flow } from "./model";
import { categoryOrder, flows } from "./flows";
import { comparisons } from "./compare";
import { glossary, lookup } from "./glossary";
import { parseFlow } from "./lib/dsl";
import { escapeHtml, renderMarkup } from "./lib/markup";
import { decodeShare } from "./lib/share";
import { drafts, store } from "./lib/store";
import { DEPTHS, depth, Player } from "./ui/player";
import { renderCompare } from "./ui/compare";
import { draftTitle, previewable, renderBuilder } from "./ui/builder";

/*
 * Routes (all in the URL fragment, so the static site needs no server routing):
 *   #/<flow>/<step>?break=<id>     built-in flow
 *   #/compare/<a>/<b>              two flows side by side
 *   #/builder/<draft>              flow builder
 *   #/my/<draft>/<step>?break=…    a draft from the builder, full view
 *   #/s/<payload>/<step>?break=…   a flow shared as a link (the flow is inside the payload)
 */

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const main = $("#main");

interface View {
  key: string;
  handleKey(k: string): boolean;
  destroy(): void;
  /** Present for single-flow views: used to update the step without rebuilding. */
  player?: Player;
}
let view: View | undefined;

function navigate(hash: string, replace = false) {
  if (replace) {
    history.replaceState(null, "", hash);
    return;
  }
  if (location.hash === hash) route();
  else location.hash = hash;
}

// ---------- sidebar + mobile select

function currentNavKey(): string {
  const h = location.hash;
  if (h.startsWith("#/compare")) return "compare";
  if (h.startsWith("#/builder")) return "builder";
  const my = h.match(/^#\/my\/([\w-]+)/);
  if (my) return `my:${my[1]}`;
  if (h.startsWith("#/s/")) return "shared";
  return h.match(/^#\/([\w-]+)/)?.[1] ?? flows[0].id;
}

function renderNav() {
  const cur = currentNavKey();
  const link = (href: string, key: string, text: string, tag = "") =>
    `<li><a href="${href}" ${key === cur ? 'aria-current="page"' : ""}><span>${escapeHtml(text)}</span>${tag}</a></li>`;
  const mine = drafts.all();
  $("#flow-nav").innerHTML =
    `<section><h2>Tools</h2><ul>${link("#/compare", "compare", "Compare two flows", `<span class="lvl">${comparisons.length} sets</span>`)}${link(
      "#/builder",
      "builder",
      "Flow builder (for architects)",
      `<span class="lvl">new</span>`,
    )}</ul></section>` +
    categoryOrder
      .map((cat) => {
        const live = flows.filter((f) => f.category === cat);
        if (!live.length) return "";
        return `<section><h2>${escapeHtml(cat)}</h2><ul>${live.map((f) => link(`#/${f.id}`, f.id, f.title, `<span class="lvl l-${f.level}">${f.level}</span>`)).join("")}</ul></section>`;
      })
      .join("") +
    (mine.length ? `<section><h2>My flows (this browser)</h2><ul>${mine.map((d) => link(`#/my/${d.id}`, `my:${d.id}`, draftTitle(d.text))).join("")}</ul></section>` : "");

  const opt = (value: string, text: string) => `<option value="${escapeHtml(value)}" ${value === cur ? "selected" : ""}>${escapeHtml(text)}</option>`;
  $<HTMLSelectElement>("#flow-select").innerHTML =
    `<optgroup label="Tools">${opt("compare", "Compare two flows")}${opt("builder", "Flow builder")}</optgroup>` +
    categoryOrder
      .map((cat) => {
        const live = flows.filter((f) => f.category === cat);
        return live.length ? `<optgroup label="${escapeHtml(cat)}">${live.map((f) => opt(f.id, f.title)).join("")}</optgroup>` : "";
      })
      .join("") +
    (mine.length ? `<optgroup label="My flows">${mine.map((d) => opt(`my:${d.id}`, draftTitle(d.text))).join("")}</optgroup>` : "") +
    (cur === "shared" ? opt("shared", "Shared flow") : "");
}

$<HTMLSelectElement>("#flow-select").addEventListener("change", (e) => {
  const v = (e.target as HTMLSelectElement).value;
  navigate(v === "compare" ? "#/compare" : v === "builder" ? "#/builder" : v.startsWith("my:") ? `#/my/${v.slice(3)}` : `#/${v}`);
});

// ---------- views

function parseStepQuery(rest: string | undefined): { step: number; scenario: string | null } {
  const m = (rest ?? "").match(/^(?:\/(\d+))?(?:\?break=([\w-]+))?$/);
  return { step: Math.max(0, Number(m?.[1] ?? 1) - 1), scenario: m?.[2] ?? null };
}

/** A single-flow view; `base` is the hash prefix the step number is appended to. */
function flowView(key: string, flow: Flow, base: string, step: number, scenario: string | null, banner?: string): View {
  main.innerHTML = "";
  const write = (p: Player) => navigate(`${base}/${p.step + 1}${p.scenario ? `?break=${p.scenario}` : ""}`, true);
  const player = new Player(main, flow, { idPrefix: "main", banner, onChange: write });
  player.show(flow, scenario, step);
  write(player);
  document.title = `${flow.title} · flowscope`;
  return { key, player, handleKey: (k) => player.handleKey(k), destroy: () => player.destroy() };
}

function messageView(key: string, title: string, html: string): View {
  main.innerHTML = `<section class="intro"><h1>${escapeHtml(title)}</h1>${html}</section>`;
  document.title = `${title} · flowscope`;
  return { key, handleKey: () => false, destroy() {} };
}

const SHARED_BANNER = (builder: string) =>
  `<p class="banner">This flow was <strong>shared with you as a link</strong>. It was written by whoever sent it, not by flowscope, so treat its content like any other document from them. <a href="${builder}">Copy it into the flow builder</a></p>`;

let sharedCache: { payload: string; text: string } | undefined;

async function route() {
  const h = location.hash || `#/${flows[0].id}`;
  let m: RegExpMatchArray | null;

  // Same flow, different step (e.g. browser back/forward): just move.
  const sameFlow = (key: string, rest?: string) => {
    if (view?.key !== key || !view.player) return false;
    const q = parseStepQuery(rest);
    if (q.scenario !== view.player.scenario) view.player.show(view.player.flow, q.scenario, q.step);
    else if (q.step !== view.player.step) view.player.go(q.step, false);
    return true;
  };

  let next: View | undefined;
  if ((m = h.match(/^#\/compare(?:\/([\w-]+)\/([\w-]+))?\/?$/))) {
    const a = m[1] ?? comparisons[0].a;
    const b = m[2] ?? comparisons[0].b;
    const key = `compare:${a}:${b}`;
    if (view?.key === key) return;
    view?.destroy();
    const v = renderCompare(main, flows, a, b, (x) => navigate(x));
    document.title = "Compare flows · flowscope";
    next = { key, handleKey: v.handleKey, destroy: v.destroy };
  } else if ((m = h.match(/^#\/builder(?:\/([\w-]+))?\/?$/))) {
    const key = `builder:${m[1] ?? ""}`;
    if (view?.key === key) return;
    view?.destroy();
    document.title = "Flow builder · flowscope";
    const v = renderBuilder(main, flows, m[1], { navigate, draftsChanged: renderNav, present: setPresent });
    // The builder may have picked or created a draft and rewritten the hash.
    next = { key: `builder:${location.hash.match(/^#\/builder\/([\w-]+)/)?.[1] ?? ""}`, ...v };
  } else if ((m = h.match(/^#\/my\/([\w-]+)(.*)$/))) {
    const key = `my:${m[1]}`;
    if (sameFlow(key, m[2])) return;
    view?.destroy();
    const d = drafts.get(m[1]);
    if (!d) next = messageView(key, "Draft not found", `<p>This draft is not in this browser's storage. Drafts are stored per browser; <a href="#/builder">open the flow builder</a>.</p>`);
    else {
      const q = parseStepQuery(m[2]);
      const banner = `<p class="banner mine">Your draft. <a href="#/builder/${escapeHtml(d.id)}">Edit in the flow builder</a></p>`;
      next = flowView(key, previewable(parseFlow(d.text).flow), `#/my/${d.id}`, q.step, q.scenario, banner);
    }
  } else if ((m = h.match(/^#\/s\/([A-Za-z0-9_-]+)(.*)$/))) {
    const payload = m[1];
    const key = `s:${payload}`;
    if (sameFlow(key, m[2])) return;
    view?.destroy();
    view = undefined;
    try {
      const text = sharedCache?.payload === payload ? sharedCache.text : await decodeShare(payload);
      sharedCache = { payload, text };
      const { flow } = parseFlow(text);
      if (!flow.actors.length || !flow.steps.length) throw new Error("the shared flow has no actors or steps");
      const q = parseStepQuery(m[2]);
      next = flowView(key, previewable(flow), `#/s/${payload}`, q.step, q.scenario, SHARED_BANNER("#/import-shared"));
    } catch (e) {
      next = messageView(key, "This shared link does not work", `<p>${escapeHtml((e as Error).message)}. Ask the sender to copy the link again, or to send the exported file.</p>`);
    }
  } else if (h === "#/import-shared") {
    if (sharedCache) {
      const d = { id: drafts.newId(), text: sharedCache.text, updated: Date.now() };
      drafts.save(d);
      navigate(`#/builder/${d.id}`, true);
    } else navigate("#/builder", true);
    return route();
  } else {
    m = h.match(/^#\/([\w-]+)(.*)$/);
    const flow = (m && flows.find((f) => f.id === m![1])) || flows[0];
    const key = `flow:${flow.id}`;
    if (!sameFlow(key, m?.[2])) {
      view?.destroy();
      const q = parseStepQuery(m && flow.id === m[1] ? m[2] : "");
      next = flowView(key, flow, `#/${flow.id}`, q.step, q.scenario);
    } else return;
  }
  view = next;
  renderNav();
  window.scrollTo({ top: 0 });
}

window.addEventListener("hashchange", () => void route());

// ---------- presentation mode (demos): hides navigation, larger text

function setPresent(on: boolean) {
  document.body.classList.toggle("present", on);
  $("#present-btn").setAttribute("aria-pressed", String(on));
}
$("#present-btn").addEventListener("click", () => setPresent(!document.body.classList.contains("present")));

// ---------- keyboard

document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  const tag = t.tagName;
  if (e.altKey || e.ctrlKey || e.metaKey || tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA" || t.isContentEditable) return;
  if (document.querySelector("dialog[open]")) return;
  const k = e.key;
  if (k === " " && tag === "BUTTON") return;
  if (k === "1" || k === "2" || k === "3") depth.set(DEPTHS[Number(k) - 1].id);
  else if (k === "p") setPresent(!document.body.classList.contains("present"));
  else if (k === "Escape" && document.body.classList.contains("present")) setPresent(false);
  else if (!view?.handleKey(k)) return;
  e.preventDefault();
});

// ---------- glossary popover + dialogs

const pop = $("#popover");
document.addEventListener("click", (e) => {
  const term = (e.target as Element).closest<HTMLElement>(".term");
  if (!term) {
    if (!(e.target as Element).closest("#popover")) pop.hidden = true;
    return;
  }
  const entry = lookup(term.dataset.term ?? "");
  if (!entry) return;
  pop.innerHTML = `<strong>${escapeHtml(entry.term)}</strong><p>${renderMarkup(entry.text)}</p>`;
  pop.hidden = false;
  const r = term.getBoundingClientRect();
  const w = Math.min(340, window.innerWidth - 32);
  pop.style.width = `${w}px`;
  pop.style.left = `${Math.min(Math.max(16, r.left + window.scrollX), window.scrollX + window.innerWidth - w - 16)}px`;
  pop.style.top = `${r.bottom + window.scrollY + 8}px`;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") pop.hidden = true;
});

$("#glossary-list").innerHTML = Object.entries(glossary)
  .sort(([a], [b]) => a.localeCompare(b, "en", { sensitivity: "base" }))
  .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${renderMarkup(v)}</dd>`)
  .join("");

for (const [btn, dlg] of [
  ["#glossary-btn", "#glossary-dlg"],
  ["#keys-btn", "#keys-dlg"],
] as const) {
  const d = $<HTMLDialogElement>(dlg);
  $(btn).addEventListener("click", () => d.showModal());
  d.querySelector(".close")!.addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => {
    if (e.target === d) d.close(); // click on backdrop
  });
}

$("#theme-btn").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  store.set("theme", root.dataset.theme);
});

void route();
