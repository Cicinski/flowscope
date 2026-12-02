import type { Flow, Ref, Step } from "../model";
import { applyScenario, type EffectiveFlow } from "../lib/scenario";
import { escapeHtml, renderMarkup } from "../lib/markup";
import { store } from "../lib/store";
import { renderDiagram } from "./diagram";
import { renderArtefact } from "./artefacts";

export type Depth = "new" | "engineer" | "security";
export const DEPTHS: { id: Depth; label: string }[] = [
  { id: "new", label: "New to this" },
  { id: "engineer", label: "Engineer" },
  { id: "security", label: "Security" },
];

/** Explanation level is shared by every player on the page and remembered. */
export const depth = {
  value: ((): Depth => {
    const v = store.get("depth");
    return v === "engineer" || v === "security" ? v : "new";
  })(),
  listeners: new Set<() => void>(),
  set(d: Depth) {
    depth.value = d;
    store.set("depth", d);
    for (const l of depth.listeners) l();
  },
};

const KIND_WORD: Record<string, string> = {
  request: "request",
  response: "response",
  redirect: "browser redirect",
  internal: "internal processing (no network)",
  human: "human action",
};

export interface PlayerOptions {
  /** Compare view: no intro and no "break it" selector, smaller panel. */
  compact?: boolean;
  /** Unique per player on a page (SVG ids). */
  idPrefix: string;
  /** Trusted HTML shown above the intro (e.g. "this flow was shared with you"). */
  banner?: string;
  /** Called after the step or scenario changes. */
  onChange?: (p: Player) => void;
}

/** One interactive flow: diagram, step controls and the explanation panel. */
export class Player {
  flow!: Flow;
  scenario: string | null = null;
  step = 0;
  playing = false;
  eff!: EffectiveFlow;
  private timer: number | undefined;
  private prevKey = "";
  private readonly onDepth = () => this.render();

  constructor(
    readonly root: HTMLElement,
    flow: Flow,
    readonly opts: PlayerOptions,
  ) {
    this.load(flow, null, 0);
    depth.listeners.add(this.onDepth);
    root.addEventListener("click", (e) => this.onClick(e));
    root.addEventListener("change", (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.classList.contains("break-select")) this.setScenario(t.value || null);
    });
  }

  destroy() {
    this.stop();
    depth.listeners.delete(this.onDepth);
  }

  private load(flow: Flow, scenario: string | null, step: number) {
    this.flow = flow;
    this.scenario = scenario && flow.breaks?.some((b) => b.id === scenario) ? scenario : null;
    this.eff = applyScenario(flow, this.scenario);
    this.step = Math.min(Math.max(0, step), this.eff.steps.length - 1);
  }

  /** Replace the flow (or just move), then render. */
  show(flow: Flow, scenario: string | null = null, step = 0) {
    this.stop();
    this.load(flow, scenario, step);
    this.render();
  }

  setScenario(id: string | null) {
    this.show(this.flow, id, 0);
    this.opts.onChange?.(this);
  }

  go(i: number, notify = true) {
    this.step = Math.min(Math.max(0, i), this.eff.steps.length - 1);
    if (this.step === this.eff.steps.length - 1) this.stop();
    this.render();
    if (notify) this.opts.onChange?.(this);
  }

  get current(): Step {
    return this.eff.steps[this.step];
  }

  play() {
    if (this.step >= this.eff.steps.length - 1) this.step = 0;
    this.playing = true;
    this.render();
    this.timer = window.setInterval(() => this.go(this.step + 1), 4500);
  }

  stop() {
    this.playing = false;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = undefined;
  }

  toggle() {
    if (this.playing) {
      this.stop();
      this.render();
    } else this.play();
  }

  cycleScenario() {
    if (!this.flow.breaks?.length) return;
    const ids = [null, ...this.flow.breaks.map((b) => b.id)];
    this.setScenario(ids[(ids.indexOf(this.scenario) + 1) % ids.length]);
  }

  /** Keyboard shortcuts for this player. Returns true if the key was handled. */
  handleKey(k: string): boolean {
    if (k === "ArrowRight") this.go(this.step + 1);
    else if (k === "ArrowLeft") this.go(this.step - 1);
    else if (k === "Home") this.go(0);
    else if (k === "End") this.go(this.eff.steps.length - 1);
    else if (k === " ") this.toggle();
    else if (k === "b" && !this.opts.compact && this.flow.breaks?.length) this.cycleScenario();
    else return false;
    return true;
  }

  private onClick(e: Event) {
    const t = e.target as Element;
    const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "next") this.go(this.step + 1);
    else if (act === "prev") this.go(this.step - 1);
    else if (act === "first") this.go(0);
    else if (act === "play") this.toggle();

    const row = t.closest<SVGGElement>("[data-step]");
    if (row) this.go(Number(row.dataset.step));

    const d = t.closest<HTMLElement>("[data-depth]")?.dataset.depth as Depth | undefined;
    if (d) depth.set(d);

    const br = t.closest<HTMLElement>("[data-break]")?.dataset.break;
    if (br) this.setScenario(br);
  }

  // ---------- rendering

  private actorLabel(id: string) {
    return this.eff.actors.find((a) => a.id === id)?.label ?? id;
  }

  private checksHtml(step: Step): string {
    const removed = this.eff.removed[step.id] ?? [];
    const checks = step.checks ?? [];
    if (!checks.length) return "";
    return `<section class="checks"><h3>What ${escapeHtml(this.actorLabel(step.to))} checks here</h3><ul>${checks
      .map((c) =>
        removed.includes(c)
          ? `<li class="off"><span class="mark" aria-hidden="true">✕</span><s>${renderMarkup(c)}</s> <em>skipped in this scenario</em></li>`
          : `<li><span class="mark" aria-hidden="true">✓</span>${renderMarkup(c)}</li>`,
      )
      .join("")}</ul></section>`;
  }

  private explainHtml(step: Step): string {
    const tabs = DEPTHS.map((d) => {
      const disabled = d.id === "security" && !step.explain.security;
      return `<button type="button" role="tab" data-depth="${d.id}" aria-selected="${depth.value === d.id}" ${disabled ? "disabled" : ""}>${d.label}</button>`;
    }).join("");
    let d: Depth = depth.value === "security" && !step.explain.security ? "engineer" : depth.value;
    // User-written flows may leave a level empty: fall back to whatever exists.
    if (!step.explain[d]) d = step.explain.new ? "new" : step.explain.engineer ? "engineer" : d;
    const text = step.explain[d] ?? "";
    return `<div class="depth" role="tablist" aria-label="Explanation level">${tabs}</div>
    <div class="explain d-${d}" role="tabpanel">${text ? `<p>${renderMarkup(text)}</p>` : ""}${
      d === "new" && step.explain.security ? `<p class="hint">There is a security angle to this step: see the <strong>Security</strong> tab.</p>` : ""
    }</div>`;
  }

  private scenarioHtml(): string {
    const breaks = this.flow.breaks ?? [];
    if (!breaks.length || this.opts.compact) return "";
    const opts = [`<option value="">Normal flow (everything checked)</option>`]
      .concat(breaks.map((b) => `<option value="${escapeHtml(b.id)}" ${this.scenario === b.id ? "selected" : ""}>${escapeHtml(b.title)}</option>`))
      .join("");
    const s = this.eff.scenario;
    return `<div class="break ${s ? "on" : ""}">
      <label><span class="break-label">Break it</span><select class="break-select">${opts}</select></label>
      ${s ? `<p class="change"><strong>What changed:</strong> ${renderMarkup(s.change)}</p>` : `<p class="change">Remove a protection and watch what an attacker can do.</p>`}
    </div>`;
  }

  private outcomeHtml(step: Step, isLast: boolean): string {
    const s = this.eff.scenario;
    // Reveal the consequence at the end of the attack, not at its first step.
    const lastAttack = this.eff.steps.map((x) => !!x.attack).lastIndexOf(true);
    if (!s || !(isLast || (step.attack && this.eff.steps.indexOf(step) === lastAttack))) return "";
    return `<section class="outcome"><h3>What goes wrong</h3><p>${renderMarkup(s.outcome)}</p><h3>How to prevent it</h3><p>${renderMarkup(s.fix)}</p>${refsHtml(
      s.refs,
    )}</section>`;
  }

  render() {
    const f = this.flow;
    const steps = this.eff.steps;
    const step = steps[this.step];
    const isLast = this.step === steps.length - 1;
    const compact = !!this.opts.compact;
    const p = this.opts.idPrefix;

    this.root.innerHTML = `
      ${this.opts.banner ?? ""}
      ${
        compact
          ? `<section class="intro compact"><p class="eyebrow">${escapeHtml(f.category)} · <span class="lvl l-${f.level}">${f.level}</span></p><h2 class="cmp-title">${escapeHtml(f.title)}</h2></section>`
          : `<section class="intro">
        <p class="eyebrow">${escapeHtml(f.category)} · <span class="lvl l-${f.level}">${f.level}</span></p>
        <h1>${escapeHtml(f.title)}</h1>
        ${f.summary ? `<p class="summary">${renderMarkup(f.summary)}</p>` : ""}
        ${f.whereYouSeeIt || f.refs?.length ? `<details class="where"><summary>Where you meet this in real life</summary><p>${renderMarkup(f.whereYouSeeIt)}</p>${refsHtml(f.refs)}</details>` : ""}
      </section>`
      }
      ${this.scenarioHtml()}
      <section class="stage" aria-label="Sequence diagram">
        <div class="controls" role="toolbar" aria-label="Step controls">
          <button type="button" data-act="first" aria-label="First step">⏮</button>
          <button type="button" data-act="prev" aria-label="Previous step">◀ Prev</button>
          <button type="button" data-act="play" class="play" aria-pressed="${this.playing}">${this.playing ? "❚❚ Pause" : "▶ Play"}</button>
          <button type="button" data-act="next" class="primary" aria-label="Next step">Next ▶</button>
          <span class="counter">Step <strong>${this.step + 1}</strong> of ${steps.length}</span>
          <div class="progress" aria-hidden="true"><span style="width:${((this.step + 1) / steps.length) * 100}%"></span></div>
        </div>
        <div class="diagram-wrap">${renderDiagram({ actors: this.eff.actors, steps, current: this.step, idPrefix: p })}</div>
        <p class="legend-line" aria-hidden="true"><span class="lg req">request</span><span class="lg res">response</span><span class="lg red">redirect via browser</span><span class="lg int">internal check</span>${
          this.eff.scenario ? `<span class="lg atk">attack</span>` : ""
        }</p>
      </section>
      <section class="panel ${step.attack ? "attack" : ""}" id="${p}-panel" tabindex="-1" aria-live="polite">
        <p class="route"><span class="num">${this.step + 1}</span><span class="who">${escapeHtml(this.actorLabel(step.from))}</span>${
          step.from === step.to ? "" : ` <span class="arr">→</span> <span class="who">${escapeHtml(this.actorLabel(step.to))}</span>`
        } <span class="kind">${KIND_WORD[step.kind]}</span>${step.attack ? `<span class="atk-tag">attack</span>` : ""}${
          step.weakened ? `<span class="weak-tag">weakened</span>` : ""
        }</p>
        <h2>${escapeHtml(step.title)}</h2>
        ${this.explainHtml(step)}
        ${this.checksHtml(step)}
        ${this.outcomeHtml(step, isLast)}
        ${(step.artefacts ?? []).length ? `<section class="artefacts"><h3>What is actually sent</h3>${step.artefacts!.map(renderArtefact).join("")}</section>` : ""}
        ${refsHtml(step.refs)}
        ${
          isLast && !this.eff.scenario && f.breaks?.length && !compact
            ? `<p class="next-hint">End of the flow. Now try <button type="button" class="linkish" data-break="${escapeHtml(f.breaks[0].id)}">Break it: ${escapeHtml(f.breaks[0].title)}</button></p>`
            : ""
        }
      </section>`;

    // Keep the current arrow centred in the diagram viewport (matters on phones and in long flows).
    const wrap = this.root.querySelector<HTMLElement>(".diagram-wrap");
    const cur = this.root.querySelector<SVGGElement>(".step.current");
    const key = `${f.id}?${this.scenario ?? ""}`;
    if (wrap && cur) {
      wrap.scrollTo({
        left: Number(cur.dataset.cx) - wrap.clientWidth / 2,
        top: Number(cur.dataset.cy) - wrap.clientHeight / 2,
        behavior: this.prevKey === key && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
      });
    }
    this.prevKey = key;
  }
}

export function refsHtml(refs?: Ref[]): string {
  // Only https links are rendered: user-written flows must not be able to inject javascript: URLs.
  const safe = (refs ?? []).filter((r) => /^https:\/\/[^\s]+$/.test(r.url));
  if (!safe.length) return "";
  return `<p class="refs">${safe
    .map((r) => `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.label)} ↗</a>`)
    .join("")}</p>`;
}
