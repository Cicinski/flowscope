import type { Actor, ActorKind, Step } from "../model";
import { escapeHtml } from "../lib/markup";

const COL = 196; // horizontal distance between lifelines
const PAD_X = 110;
const HEAD_H = 64;
const ROW = 46;
const PAD_TOP = 26;
const SELF_W = 34;
const CHAR_W = 7.3; // approx. width of one 12px monospace character

const ICONS: Record<ActorKind, string> = {
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0",
  browser: "M3 5h18v14H3zM3 9h18M6 7h.01M8.5 7h.01",
  app: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  idp: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z M9 12l2 2 4-4",
  api: "M8 6l-5 6 5 6M16 6l5 6-5 6M13 4l-2 16",
  service: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
  store: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  policy: "M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z",
  device: "M3 5h18v11H3zM8 20h8M12 16v4",
  attacker: "M12 3c4 0 7 3 7 7v3l-2 2v4h-3v-2h-4v2H7v-4l-2-2v-3c0-4 3-7 7-7ZM9 11h.01M15 11h.01",
};

export interface DiagramModel {
  actors: Actor[];
  steps: Step[];
  current: number;
  /** Prefix for SVG ids, so several diagrams can share one page (compare view). */
  idPrefix?: string;
}

function actorX(actors: Actor[], id: string): number {
  const i = actors.findIndex((a) => a.id === id);
  return PAD_X + Math.max(0, i) * COL;
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** Renders the whole sequence diagram as an SVG string. Each step row is clickable (data-step). */
export function renderDiagram({ actors, steps, current, idPrefix = "d" }: DiagramModel): string {
  const width = PAD_X * 2 + (actors.length - 1) * COL;
  const height = HEAD_H + PAD_TOP + steps.length * ROW + 20;
  const out: string[] = [];

  // Two SVGs sharing one coordinate system: the actor heads (sticky at the top of the scroll area)
  // and the body (lifelines + arrows), which is the same drawing viewed from y = HEAD_H down.
  const heads: string[] = [];
  out.push(
    `<svg class="diagram body" viewBox="0 ${HEAD_H} ${width} ${height - HEAD_H}" width="${width}" height="${height - HEAD_H}" role="group" aria-label="Sequence diagram, step ${current + 1} of ${steps.length}">`,
    `<defs>
      <marker id="${idPrefix}-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah"/></marker>
      <marker id="${idPrefix}-ah-cur" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah-cur"/></marker>
      <marker id="${idPrefix}-ah-atk" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="ah-atk"/></marker>
    </defs>`,
  );

  // Lifelines + actor heads
  const busy = new Set<string>();
  const cur = steps[current];
  if (cur) {
    busy.add(cur.from);
    busy.add(cur.to);
  }
  for (const a of actors) {
    const x = actorX(actors, a.id);
    const cls = ["actor", `k-${a.kind}`, busy.has(a.id) ? "busy" : ""].join(" ");
    out.push(`<line class="lifeline${busy.has(a.id) ? " busy" : ""}" x1="${x}" y1="${HEAD_H}" x2="${x}" y2="${height - 6}"/>`);
    heads.push(
      `<g class="${cls}">`,
      `<rect class="head" x="${x - 88}" y="4" width="176" height="${HEAD_H - 12}" rx="10"/>`,
      `<path class="icon" transform="translate(${x - 80} 13) scale(0.8)" d="${ICONS[a.kind]}"/>`,
      `<text class="name" x="${x - 56}" y="25">${escapeHtml(truncate(a.label, 18))}</text>`,
      a.role ? `<text class="role" x="${x - 56}" y="41">${escapeHtml(truncate(a.role, 25))}</text>` : "",
      `<title>${escapeHtml(a.label + (a.role ? ` (${a.role})` : ""))}</title>`,
      `</g>`,
    );
  }

  steps.forEach((s, i) => {
    const y = HEAD_H + PAD_TOP + i * ROW + 14;
    const state = i < current ? "past" : i === current ? "current" : "future";
    const cls = ["step", state, `t-${s.kind}`, s.attack ? "attack" : "", s.weakened ? "weakened" : ""].join(" ");
    const marker = s.attack ? "ah-atk" : i === current ? "ah-cur" : "ah";
    // pathLength normalises the dash pattern for the "draw" animation, so only solid arrows being drawn get it.
    const pl = i === current && s.kind !== "response" && s.kind !== "redirect" ? ' pathLength="1"' : "";
    const cx = s.from === s.to ? actorX(actors, s.from) + 90 : (actorX(actors, s.from) + actorX(actors, s.to)) / 2;
    out.push(`<g class="${cls}" data-step="${i}" data-cx="${cx}" data-cy="${y}">`);
    // Wide invisible hit area so the whole row is clickable
    out.push(`<rect class="hit" x="0" y="${y - 24}" width="${width}" height="${ROW}"/>`);
    out.push(`<text class="num" x="14" y="${y + 4}">${i + 1}</text>`);

    const x1 = actorX(actors, s.from);
    const x2 = actorX(actors, s.to);
    if (s.from === s.to) {
      const d = `M${x1} ${y - 8} h${SELF_W} v16 h-${SELF_W - 2}`;
      out.push(`<path class="arrow" d="${d}" marker-end="url(#${idPrefix}-${marker})"${pl}/>`);
      out.push(`<text class="label self" x="${x1 + SELF_W + 6}" y="${y + 4}">${escapeHtml(truncate(s.label, Math.floor((width - x1 - SELF_W - 10) / CHAR_W)))}</text>`);
    } else {
      const dir = x2 > x1 ? 1 : -1;
      const xa = x1 + dir * 4;
      const xb = x2 - dir * 4;
      const dash = s.kind === "response" ? " dashed" : s.kind === "redirect" ? " redirect" : "";
      out.push(`<path class="arrow${dash}" d="M${xa} ${y} L${xb} ${y}" marker-end="url(#${idPrefix}-${marker})"${pl}/>`);
      // Labels may run past the arrow (the halo keeps them legible over lifelines) but must stay inside the SVG.
      const text = truncate(s.label, Math.floor((width - 40) / CHAR_W));
      const half = (text.length * CHAR_W) / 2;
      const cx = Math.min(Math.max((x1 + x2) / 2, half + 30), width - half - 4);
      out.push(`<text class="label" x="${cx}" y="${y - 7}" text-anchor="middle">${escapeHtml(text)}</text>`);
      if (i === current) out.push(`<circle class="packet" r="4" cx="${xa}" cy="${y}"><animate attributeName="cx" from="${xa}" to="${xb}" dur="0.7s" fill="freeze"/></circle>`);
    }
    out.push(`<title>${escapeHtml(`${i + 1}. ${s.title}`)}</title>`);
    out.push(`</g>`);
  });

  out.push(`</svg>`);
  const headSvg = `<div class="heads"><svg class="diagram" viewBox="0 0 ${width} ${HEAD_H}" width="${width}" height="${HEAD_H}" aria-hidden="true">${heads.join("")}</svg></div>`;
  return headSvg + out.join("");
}
