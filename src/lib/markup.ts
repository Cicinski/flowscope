import { lookup } from "../glossary";

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** All [[term]] references in a text. */
export function glossaryRefs(text: string): string[] {
  return [...text.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1]);
}

/**
 * Renders the flow text markup to safe HTML: `code`, **bold**, *italic*, [[glossary term]].
 * Input is escaped first, so flow authors cannot inject HTML.
 */
export function renderMarkup(text: string): string {
  // Split on code spans first so ** and [[ ]] inside code are left alone.
  return text
    .split(/(`[^`]+`)/g)
    .map((part) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 1) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      return escapeHtml(part)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*\s][^*]*)\*/g, "<em>$1</em>")
        .replace(/\[\[([^\]]+)\]\]/g, (_m, term: string) => {
          const entry = lookup(term);
          return entry
            ? `<button type="button" class="term" data-term="${escapeHtml(entry.term)}">${term}</button>`
            : term;
        });
    })
    .join("");
}
