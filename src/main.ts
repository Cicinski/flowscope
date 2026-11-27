import "./styles.css";
import type { Flow, Step } from "./model";
import { categoryOrder, comingSoon, flows } from "./flows";
import { glossary, lookup } from "./glossary";
import { applyScenario, type EffectiveFlow } from "./lib/scenario";
import { escapeHtml, renderMarkup } from "./lib/markup";
import { renderDiagram } from "./ui/diagram";
import { renderArtefact } from "./ui/artefacts";

type Depth = "new" | "engineer" | "security";
const DEPTHS: { id: Depth; label: string }[] = [
  { id: "new", label: "New to this" },
  { id: "engineer", label: "Engineer" },
  { id: "security", label: "Security" },
];

const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(`flowscope.${k}`);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(`flowscope.${k}`, v);
    } catch {
      /* private mode: fine */
    }
  },
};

const state = {
  flow: flows[0] as Flow,
  scenario: null as string | null,
  step: 0,
  depth: (store.get("depth") as Depth) || "new",
  playing: false,
};
let eff: EffectiveFlow = applyScenario(state.flow);
let timer: number | undefined;
let prevFlowKey = "";
const flowKey = () => `${state.flow.id}?${state.scenario ?? ""}`;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const main = $("#main");

// ---------- routing: #/<flow>/<step>?break=<id>

function readHash() {
  const m = location.hash.match(/^#\/([\w-]+)(?:\/(\d+))?(?:\?break=([\w-]+))?/);
  const flow = (m && flows.find((f) => f.id === m[1])) || flows[0];
  state.flow = flow;
  state.scenario = m?.[3] && flow.breaks?.some((b) => b.id === m[3]) ? m[3] : null;
  eff = applyScenario(flow, state.scenario);
  state.step = Math.min(Math.max(0, Number(m?.[2] ?? 1) - 1), eff.steps.length - 1);
}

function writeHash() {
  const h = `#/${state.flow.id}/${state.step + 1}${state.scenario ? `?break=${state.scenario}` : ""}`;
  if (location.hash !== h) history.replaceState(null, "", h);
}

// ---------- navigation

function renderNav() {
  const cats = [...categoryOrder, ...new Set(comingSoon.map((c) => c.category))].filter((c, i, a) => a.indexOf(c) === i);
  const nav = cats
    .map((cat) => {
      const live = flows.filter((f) => f.category === cat);
      const soon = comingSoon.filter((c) => c.category === cat);
      if (!live.length && !soon.length) return "";
      return `<section><h2>${escapeHtml(cat)}</h2><ul>${live
        .map(
          (f) =>
            `<li><a href="#/${f.id}" ${f.id === state.flow.id ? 'aria-current="page"' : ""}><span>${escapeHtml(f.title)}</span><span class="lvl l-${f.level}">${f.level}</span></a></li>`,
        )
        .join("")}${soon.map((c) => `<li class="soon"><span>${escapeHtml(c.title)}</span><span class="lvl">soon</span></li>`).join("")}</ul></section>`;
    })
    .join("");
  $("#flow-nav").innerHTML = nav;

  $<HTMLSelectElement>("#flow-select").innerHTML = categoryOrder
    .map((cat) => {
      const live = flows.filter((f) => f.category === cat);
      return live.length
        ? `<optgroup label="${escapeHtml(cat)}">${live
            .map((f) => `<option value="${f.id}" ${f.id === state.flow.id ? "selected" : ""}>${escapeHtml(f.title)}</option>`)
            .join("")}</optgroup>`
        : "";
    })
    .join("");
}

// ---------- main view

function actorLabel(id: string) {
  return eff.actors.find((a) => a.id === id)?.label ?? id;
}

function checksHtml(step: Step): string {
  const removed = eff.removed[step.id] ?? [];
  const checks = step.checks ?? [];
  if (!checks.length) return "";
  return `<section class="checks"><h3>What ${escapeHtml(actorLabel(step.to))} checks here</h3><ul>${checks
    .map((c) =>
      removed.includes(c)
        ? `<li class="off"><span class="mark" aria-hidden="true">✕</span><s>${renderMarkup(c)}</s> <em>skipped in this scenario</em></li>`
        : `<li><span class="mark" aria-hidden="true">✓</span>${renderMarkup(c)}</li>`,
    )
    .join("")}</ul></section>`;
}

function explainHtml(step: Step): string {
  const tabs = DEPTHS.map((d) => {
    const disabled = d.id === "security" && !step.explain.security;
    return `<button type="button" role="tab" data-depth="${d.id}" aria-selected="${state.depth === d.id}" ${disabled ? "disabled" : ""}>${d.label}</button>`;
  }).join("");
  const depth: Depth = state.depth === "security" && !step.explain.security ? "engineer" : state.depth;
  return `<div class="depth" role="tablist" aria-label="Explanation level">${tabs}</div>
    <div class="explain d-${depth}" role="tabpanel"><p>${renderMarkup(step.explain[depth] ?? "")}</p>${
      depth === "new" && step.explain.security ? `<p class="hint">There is a security angle to this step: see the <strong>Security</strong> tab.</p>` : ""
    }</div>`;
}

function scenarioHtml(): string {
  const breaks = state.flow.breaks ?? [];
  if (!breaks.length) return "";
  const opts = [`<option value="">Normal flow (everything checked)</option>`]
    .concat(breaks.map((b) => `<option value="${b.id}" ${state.scenario === b.id ? "selected" : ""}>${escapeHtml(b.title)}</option>`))
    .join("");
  const s = eff.scenario;
  return `<div class="break ${s ? "on" : ""}">
      <label><span class="break-label">Break it</span><select id="break-select">${opts}</select></label>
      ${s ? `<p class="change"><strong>What changed:</strong> ${renderMarkup(s.change)}</p>` : `<p class="change">Remove a protection and watch what an attacker can do.</p>`}
    </div>`;
}

function outcomeHtml(step: Step, isLast: boolean): string {
  const s = eff.scenario;
  // Reveal the consequence at the end of the attack, not at its first step.
  const lastAttack = eff.steps.map((x) => !!x.attack).lastIndexOf(true);
  if (!s || !(isLast || (step.attack && eff.steps.indexOf(step) === lastAttack))) return "";
  return `<section class="outcome"><h3>What goes wrong</h3><p>${renderMarkup(s.outcome)}</p><h3>How to prevent it</h3><p>${renderMarkup(
    s.fix,
  )}</p>${refsHtml(s.refs)}</section>`;
}

function refsHtml(refs?: { label: string; url: string }[]): string {
  if (!refs?.length) return "";
  return `<p class="refs">${refs
    .map((r) => `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.label)} ↗</a>`)
    .join("")}</p>`;
}

function render() {
  const f = state.flow;
  const steps = eff.steps;
  const step = steps[state.step];
  const isLast = state.step === steps.length - 1;
  const kindWord: Record<string, string> = {
    request: "request",
    response: "response",
    redirect: "browser redirect",
    internal: "internal processing (no network)",
    human: "human action",
  };

  main.innerHTML = `
    <section class="intro">
      <p class="eyebrow">${escapeHtml(f.category)} · <span class="lvl l-${f.level}">${f.level}</span></p>
      <h1>${escapeHtml(f.title)}</h1>
      <p class="summary">${renderMarkup(f.summary)}</p>
      <details class="where"><summary>Where you meet this in real life</summary><p>${renderMarkup(f.whereYouSeeIt)}</p>${refsHtml(f.refs)}</details>
    </section>
    ${scenarioHtml()}
    <section class="stage">
      <div class="controls" role="toolbar" aria-label="Step controls">
        <button type="button" data-act="first" aria-label="First step">⏮</button>
        <button type="button" data-act="prev" aria-label="Previous step">◀ Prev</button>
        <button type="button" data-act="play" class="play" aria-pressed="${state.playing}">${state.playing ? "❚❚ Pause" : "▶ Play"}</button>
        <button type="button" data-act="next" class="primary" aria-label="Next step">Next ▶</button>
        <span class="counter">Step <strong>${state.step + 1}</strong> of ${steps.length}</span>
        <div class="progress" aria-hidden="true"><span style="width:${((state.step + 1) / steps.length) * 100}%"></span></div>
      </div>
      <div class="diagram-wrap" id="diagram">${renderDiagram({ actors: eff.actors, steps, current: state.step })}</div>
      <p class="legend-line" aria-hidden="true"><span class="lg req">request</span><span class="lg res">response</span><span class="lg red">redirect via browser</span><span class="lg int">internal check</span>${
        eff.scenario ? `<span class="lg atk">attack</span>` : ""
      }</p>
    </section>
    <section class="panel ${step.attack ? "attack" : ""}" id="panel" tabindex="-1" aria-live="polite">
      <p class="route"><span class="num">${state.step + 1}</span><span class="who">${escapeHtml(actorLabel(step.from))}</span>${
        step.from === step.to ? "" : ` <span class="arr">→</span> <span class="who">${escapeHtml(actorLabel(step.to))}</span>`
      } <span class="kind">${kindWord[step.kind]}</span>${step.attack ? `<span class="atk-tag">attack</span>` : ""}${
        step.weakened ? `<span class="weak-tag">weakened</span>` : ""
      }</p>
      <h2>${escapeHtml(step.title)}</h2>
      ${explainHtml(step)}
      ${checksHtml(step)}
      ${outcomeHtml(step, isLast)}
      ${(step.artefacts ?? []).length ? `<section class="artefacts"><h3>What is actually sent</h3>${step.artefacts!.map(renderArtefact).join("")}</section>` : ""}
      ${refsHtml(step.refs)}
      ${isLast && !eff.scenario && f.breaks?.length ? `<p class="next-hint">End of the flow. Now try <button type="button" class="linkish" data-break="${f.breaks[0].id}">Break it: ${escapeHtml(f.breaks[0].title)}</button></p>` : ""}
    </section>`;

  // Keep the current arrow centred in the diagram viewport (matters on phones and in long flows).
  const wrap = main.querySelector<HTMLElement>("#diagram");
  const cur = main.querySelector<SVGGElement>(".step.current");
  if (wrap && cur) {
    wrap.scrollTo({
      left: Number(cur.dataset.cx) - wrap.clientWidth / 2,
      top: Number(cur.dataset.cy) - wrap.clientHeight / 2,
      behavior: prevFlowKey === flowKey() && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    });
  }
  prevFlowKey = flowKey();

  document.title = `${f.title} · flowscope`;
  writeHash();
}

function go(i: number) {
  state.step = Math.min(Math.max(0, i), eff.steps.length - 1);
  if (state.step === eff.steps.length - 1) stop();
  render();
}

function setFlow(id: string) {
  const f = flows.find((x) => x.id === id);
  if (!f) return;
  stop();
  state.flow = f;
  state.scenario = null;
  eff = applyScenario(f);
  state.step = 0;
  renderNav();
  render();
  main.scrollTop = 0;
  window.scrollTo({ top: 0 });
}

function setScenario(id: string | null) {
  stop();
  state.scenario = id || null;
  eff = applyScenario(state.flow, state.scenario);
  state.step = 0;
  render();
}

function play() {
  if (state.step >= eff.steps.length - 1) state.step = 0;
  state.playing = true;
  render();
  timer = window.setInterval(() => go(state.step + 1), 4500);
}

function stop() {
  state.playing = false;
  if (timer) window.clearInterval(timer);
  timer = undefined;
}

// ---------- events

main.addEventListener("click", (e) => {
  const t = e.target as Element;
  const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act === "next") go(state.step + 1);
  else if (act === "prev") go(state.step - 1);
  else if (act === "first") go(0);
  else if (act === "play") state.playing ? (stop(), render()) : play();

  const row = t.closest<SVGGElement>("[data-step]");
  if (row) go(Number(row.dataset.step));

  const depth = t.closest<HTMLElement>("[data-depth]")?.dataset.depth as Depth | undefined;
  if (depth) {
    state.depth = depth;
    store.set("depth", depth);
    render();
  }
  const br = t.closest<HTMLElement>("[data-break]")?.dataset.break;
  if (br) setScenario(br);
});

main.addEventListener("change", (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.id === "break-select") setScenario(t.value);
});

$<HTMLSelectElement>("#flow-select").addEventListener("change", (e) => setFlow((e.target as HTMLSelectElement).value));

window.addEventListener("hashchange", () => {
  const before = state.flow.id;
  readHash();
  if (before !== state.flow.id) renderNav();
  render();
});

document.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (e.altKey || e.ctrlKey || e.metaKey || tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
  if (document.querySelector("dialog[open]")) return;
  const k = e.key;
  if (k === "ArrowRight") go(state.step + 1);
  else if (k === "ArrowLeft") go(state.step - 1);
  else if (k === "Home") go(0);
  else if (k === "End") go(eff.steps.length - 1);
  else if (k === " " && tag !== "BUTTON") state.playing ? (stop(), render()) : play();
  else if (k === "1" || k === "2" || k === "3") {
    state.depth = DEPTHS[Number(k) - 1].id;
    store.set("depth", state.depth);
    render();
  } else if (k === "b" && state.flow.breaks?.length) {
    const ids = [null, ...state.flow.breaks.map((b) => b.id)];
    setScenario(ids[(ids.indexOf(state.scenario) + 1) % ids.length]);
  } else return;
  e.preventDefault();
});

// ---------- glossary popover + dialog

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

readHash();
renderNav();
render();
