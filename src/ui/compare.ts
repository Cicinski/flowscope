import type { Flow } from "../model";
import { comparisons, type Comparison } from "../compare";
import { escapeHtml, renderMarkup } from "../lib/markup";
import { Player } from "./player";

export interface CompareView {
  players: [Player, Player];
  handleKey(k: string): boolean;
  destroy(): void;
}

function flowOptions(flows: Flow[], selected: string): string {
  return flows.map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? "selected" : ""}>${escapeHtml(f.title)}</option>`).join("");
}

export function findComparison(a: string, b: string): { cmp: Comparison; swapped: boolean } | undefined {
  for (const cmp of comparisons) {
    if (cmp.a === a && cmp.b === b) return { cmp, swapped: false };
    if (cmp.a === b && cmp.b === a) return { cmp, swapped: true };
  }
  return undefined;
}

/**
 * Side-by-side view. With a curated comparison, steps that play the same role are linked:
 * moving one side moves the other to the matching step.
 */
export function renderCompare(main: HTMLElement, flows: Flow[], aId: string, bId: string, navigate: (hash: string) => void): CompareView {
  const a = flows.find((f) => f.id === aId) ?? flows[0];
  const b = flows.find((f) => f.id === bId) ?? flows[1];
  const found = findComparison(a.id, b.id);
  const align = found ? found.cmp.align.map(([x, y]) => (found.swapped ? [y, x] : [x, y]) as [string, string]) : [];

  main.innerHTML = `
    <section class="intro">
      <p class="eyebrow">Compare</p>
      <h1>Two flows side by side</h1>
      <p class="summary">Pick two flows, or one of the prepared comparisons. In a prepared comparison, steps that do the same job are linked: move one side and the other follows.</p>
      <div class="cmp-presets" role="list">${comparisons
        .map(
          (c) =>
            `<a role="listitem" class="chip ${found?.cmp.id === c.id ? "on" : ""}" href="#/compare/${c.a}/${c.b}" ${found?.cmp.id === c.id ? 'aria-current="page"' : ""}>${escapeHtml(c.title)}</a>`,
        )
        .join("")}</div>
      <div class="cmp-pick">
        <label><span class="sr">Left flow</span><select id="cmp-a">${flowOptions(flows, a.id)}</select></label>
        <button type="button" id="cmp-swap" aria-label="Swap sides">⇄</button>
        <label><span class="sr">Right flow</span><select id="cmp-b">${flowOptions(flows, b.id)}</select></label>
      </div>
    </section>
    ${
      found
        ? `<section class="cmp-diff">
      <p>${renderMarkup(found.cmp.intro)}</p>
      <div class="table-scroll"><table class="fields cmp-table"><thead><tr><th scope="col">Aspect</th><th scope="col">${escapeHtml(a.title)}</th><th scope="col">${escapeHtml(b.title)}</th></tr></thead><tbody>${found.cmp.rows
        .map(([k, x, y]) => {
          const [l, r] = found.swapped ? [y, x] : [x, y];
          return `<tr><th scope="row">${renderMarkup(k)}</th><td>${renderMarkup(l)}</td><td>${renderMarkup(r)}</td></tr>`;
        })
        .join("")}</tbody></table></div>
    </section>`
        : ""
    }
    ${
      align.length
        ? `<label class="cmp-link"><input type="checkbox" id="cmp-link" checked> Move both sides together (matching steps are linked)</label>`
        : `<p class="cmp-link muted">These two flows have no prepared step matching, so each side moves on its own.</p>`
    }
    <div class="cmp-cols">
      <div class="cmp-col" id="cmp-col-a" role="region" aria-label="Left: ${escapeHtml(a.title)}"></div>
      <div class="cmp-col" id="cmp-col-b" role="region" aria-label="Right: ${escapeHtml(b.title)}"></div>
    </div>`;

  let syncing = false;
  const linked = () => main.querySelector<HTMLInputElement>("#cmp-link")?.checked ?? false;

  /** Index in `other` of the step matched to the nearest aligned step at or before `from`'s current step. */
  function partner(from: Player, other: Player, side: 0 | 1): number | undefined {
    const ids = from.eff.steps.map((s) => s.id);
    for (let i = from.step; i >= 0; i--) {
      const pair = align.find((p) => p[side] === ids[i]);
      if (pair) {
        const j = other.eff.steps.findIndex((s) => s.id === pair[1 - side]);
        if (j >= 0) return j;
      }
    }
    return 0;
  }

  const onChange = (p: Player) => {
    if (syncing || !linked()) return;
    const [other, side] = p === pa ? ([pb, 0] as const) : ([pa, 1] as const);
    const j = partner(p, other, side);
    if (j !== undefined && j !== other.step) {
      syncing = true;
      other.go(j);
      syncing = false;
    }
  };

  const pa = new Player(main.querySelector("#cmp-col-a")!, a, { compact: true, idPrefix: "ca", onChange });
  const pb = new Player(main.querySelector("#cmp-col-b")!, b, { compact: true, idPrefix: "cb", onChange });
  pa.render();
  pb.render();

  main.querySelector("#cmp-a")!.addEventListener("change", (e) => navigate(`#/compare/${(e.target as HTMLSelectElement).value}/${b.id}`));
  main.querySelector("#cmp-b")!.addEventListener("change", (e) => navigate(`#/compare/${a.id}/${(e.target as HTMLSelectElement).value}`));
  main.querySelector("#cmp-swap")!.addEventListener("click", () => navigate(`#/compare/${b.id}/${a.id}`));

  return {
    players: [pa, pb],
    // Keyboard drives the left side; the right side follows when linked.
    handleKey: (k) => (k === "b" ? false : pa.handleKey(k)),
    destroy() {
      pa.destroy();
      pb.destroy();
    },
  };
}
